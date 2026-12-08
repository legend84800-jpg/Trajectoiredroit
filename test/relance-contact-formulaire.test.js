const test = require("node:test");
const assert = require("node:assert/strict");

process.env.DOWNLOAD_SECRET = process.env.DOWNLOAD_SECRET || "secret-de-test";
const { cookieContact, poserCookieContact, lireEmailContact } = require("../api/_contact-relance");
const { reglerRelance } = require("../api/create-checkout")._test;
const { diagnostiquerRelance } = require("../api/_relance-diagnostic");
const { gererPanierAbandonne } = require("../api/stripe-webhook")._test;

const reqAvec = cookie => ({ headers: { cookie } });

test("le cookie signé rend l'adresse, un cookie modifié ne rend rien", () => {
  const cookie = cookieContact("Etudiant@Example.com");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  const paire = cookie.split(";")[0];
  assert.equal(lireEmailContact(reqAvec(`autre=1; ${paire}`)), "etudiant@example.com");
  const [nom, valeur] = paire.split("=");
  const [contenu, signature] = valeur.split(".");
  const faux = Buffer.from("autre@example.com").toString("base64url");
  assert.equal(lireEmailContact(reqAvec(`${nom}=${faux}.${signature}`)), "");
  assert.equal(lireEmailContact(reqAvec(`${nom}=${contenu}.x${signature.slice(1)}`)), "");
  assert.equal(lireEmailContact(reqAvec("")), "");
  assert.equal(cookieContact("pas-une-adresse"), "");
});

test("poserCookieContact ignore une réponse sans setHeader", () => {
  assert.doesNotThrow(() => poserCookieContact({}, "a@b.fr"));
  const entetes = {};
  poserCookieContact({ setHeader: (k, v) => { entetes[k] = v; } }, "a@b.fr");
  assert.match(entetes["Set-Cookie"], /^tjd_rc=/);
});

test("l'adresse retenue va dans les métadonnées sans pré-remplir Stripe", () => {
  const base = { mode: "payment", metadata: { reminderPlan: "h1-h24-v1" } };
  const suite = reglerRelance(base, { emailAchat: "", accordRelance: false, internalTest: false, contientStage: false, emailContact: "a@b.fr" });
  assert.equal(suite.customer_email, undefined);
  assert.equal(suite.metadata.relanceEmail, "a@b.fr");
  assert.equal(suite.metadata.relanceSource, "formulaire");
  assert.equal(suite.metadata.accordRelance, "1");
  const test = reglerRelance(base, { emailAchat: "", accordRelance: false, internalTest: true, contientStage: false, emailContact: "a@b.fr" });
  assert.equal(test.metadata.relanceEmail, undefined);
  const sansPlan = reglerRelance({ metadata: { reminderPlan: "none" } }, { emailContact: "a@b.fr" });
  assert.equal(sansPlan.metadata.relanceEmail, undefined);
});

const session = { id: "cs_test_formulaire", mode: "payment", status: "expired", payment_status: "unpaid", livemode: true,
  created: 1900000000, customer_details: null, customer_email: null,
  metadata: { produitIds: "fiche-da-l2-s1", source: "site", reminderPlan: "h1-h24-v1", internalTest: "0",
    relanceEmail: "a@b.fr", relanceSource: "formulaire", accordRelance: "1" },
  after_expiration: { recovery: { url: "https://buy.stripe.com/r/fixture" } } };

test("le panier d'un contact connu devient éligible", () => {
  const d = diagnostiquerRelance(session);
  assert.equal(d.eligible, true, d.raisons.join(","));
  assert.equal(d.email, "a@b.fr");
});

test("les deux rappels partent avec la raison du formulaire", async () => {
  const envois = [];
  const r = await gererPanierAbandonne(session, "fixture", {}, "https://trajectoiredroit.com", {
    recuperer: async () => session, mettreAJour: async () => {},
    envoyer: async (email, _p, _u, options) => { envois.push([email, options.etape, options.source]); return {}; },
    estDesinscrit: async () => false, payeDepuis: async () => false,
  });
  assert.equal(r.traite, true);
  assert.deepEqual(envois, [["a@b.fr", "h1", "formulaire"], ["a@b.fr", "h24", "formulaire"]]);
});

test("aucun rappel pour un contact désinscrit ou qui a payé depuis", async () => {
  for (const [estDesinscrit, payeDepuis, raison] of [[async () => true, async () => false, "contact-desinscrit"],
    [async () => false, async () => true, "paye-depuis"]]) {
    const r = await gererPanierAbandonne(session, "fixture", {}, "https://trajectoiredroit.com", {
      recuperer: async () => session, mettreAJour: async () => {},
      envoyer: async () => { throw new Error("unexpected-mail"); }, estDesinscrit, payeDepuis,
    });
    assert.ok(r.raisons.includes(raison));
  }
});
