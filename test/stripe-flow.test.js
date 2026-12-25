
async function avecStageOuvert(operation) {
  const stage = require('../api/_produits')['stage-methode'];
  const suspendu = stage.venteSuspendue;
  stage.venteSuspendue = false;
  try { return await operation(); } finally { stage.venteSuspendue = suspendu; }
}
const test = require("node:test");
const assert = require("node:assert/strict");
const { fixerHorlogePaiement } = require("../test-support/horloge-paiement");
const fs = require("node:fs");
const path = require("node:path");

const RACINE = path.join(__dirname, "..");

function reponseFactice() {
  return {
    statusCode: 200,
    payload: null,
    headers: {},
    setHeader(nom, valeur) { this.headers[nom] = valeur; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end() { return this; },
  };
}

function sessionPayee(id = "cs_test_tjd_1") {
  return {
    id,
    mode: "payment",
    payment_status: "paid",
    amount_total: 1499,
    metadata: { produitIds: "fiche-da-l2-s1", source: "site" },
    customer_details: { email: "client@example.com" },
    consent: { promotions: "opt_out" },
    discounts: [],
  };
}

function operationsFactices(surcharges = {}) {
  return {
    insererSiAbsent: async () => [{ id: 1 }],
    supprimer: async () => [],
    envoyerEmail: async () => {},
    envoyerConfirmationStage: async () => {},
    notifierJulienStage: async () => {},
    envoyerAchatMeta: async () => {},
    creerRemisePostAchat: async () => null,
    creerContactBrevoAchat: async () => ({ estNouveau: true }),
    reinscrireAcheteurBrevo: async () => {},
    recupererCodePromo: async () => null,
    annulerRelancePlanifiee: async () => {},
    ...surcharges,
  };
}

test("la création Checkout conserve le garde-fou Stripe et l'idempotence", async (t) => {
  fixerHorlogePaiement(t);
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  const appels = [];
  stripeModule.creerClientStripe = () => ({
    checkout: {
      sessions: {
        create: async (params, options) => {
          appels.push({ params, options });
          return { id: "cs_test_ok", url: "https://checkout.stripe.com/c/pay/test" };
        },
      },
    },
  });

  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  const req = {
    method: "POST",
    body: {
      produitId: "fiche-da-l2-s1",
      attemptId: "12345678-1234-1234-1234-123456789012",
      attemptCreatedAt: Math.floor(Date.now() / 1000),
      landingPage: "reussir-sa-l2.html",
      pageActuelle: "droit-administratif-l2.html#fiches",
      deviceType: "mobile",
      viewport: "390x844",
    },
  };
  const res = reponseFactice();

  try {
    await handler(req, res);
    await handler(req, reponseFactice());
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }

  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.sessionId, "cs_test_ok");
  assert.match(res.headers["Set-Cookie"], /^tjd_reprise_cs_test_ok=[0-9a-f]{64}; .*Secure; HttpOnly; SameSite=Lax$/);
  assert.equal(appels.length, 2);
  assert.deepEqual(appels[0], appels[1]);
  const appel = appels[0];
  assert.equal(appel.params.consent_collection, undefined);
  assert.equal(appel.params.payment_method_types, undefined);
  assert.equal(appel.params.locale, "fr");
  assert.deepEqual(appel.params.wallet_options, { link: { display: "never" } });
  assert.equal(appel.params.metadata.source, "site");
  assert.equal(appel.params.expires_at, req.body.attemptCreatedAt + 3600);
  assert.equal(appel.params.metadata.landingPage, "reussir-sa-l2.html");
  assert.equal(appel.params.metadata.currentPage, "droit-administratif-l2.html#fiches");
  assert.equal(appel.params.metadata.deviceType, "mobile");
  assert.equal(appel.params.metadata.viewport, "390x844");
  assert.equal(appel.params.metadata.internalTest, "0");
  assert.equal(appel.params.metadata.reminderPlan, "h1-h24-v1");
  assert.deepEqual(appel.params.after_expiration, {
    recovery: { enabled: true, allow_promotion_codes: true },
  });
  assert.match(appel.params.integration_identifier, /_[a-z]{8}$/);
  assert.equal(appel.options.idempotencyKey, "checkout-12345678-1234-1234-1234-123456789012");
});

test("le panier réunit plusieurs produits dans une seule session, dédoublonnés et sans le stage", async (t) => avecStageOuvert(async () => {
  fixerHorlogePaiement(t);
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  let paramsCrees;
  stripeModule.creerClientStripe = () => ({
    checkout: { sessions: { create: async (params) => {
      paramsCrees = params;
      return { id: "cs_test_panier", url: "https://checkout.stripe.com/c/pay/panier" };
    } } },
  });
  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  const res = reponseFactice();
  try {
    await handler({ method: "POST", body: {
      produitIds: ["fiche-da-l2-s1", "maj-penal-l2-s1", "fiche-da-l2-s1", "stage-methode"],
      attemptId: "panier-1234567890123456",
      pageActuelle: "formations.html",
    } }, res);
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }

  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.sessionId, "cs_test_panier");
  assert.match(res.headers["Set-Cookie"], /^tjd_reprise_cs_test_panier=[0-9a-f]{64}; .*Secure; HttpOnly; SameSite=Lax$/);
  assert.equal(paramsCrees.line_items.length, 2, "dédoublonné, sans le stage");
  assert.equal(paramsCrees.metadata.produitIds, "fiche-da-l2-s1,maj-penal-l2-s1");
  assert.equal(paramsCrees.metadata.panier, "1");
  // Champ code promo masqué sans code ni achat passé (10/10/2026), gardé sur la récupération.
  assert.equal(paramsCrees.allow_promotion_codes, false);
  assert.match(paramsCrees.success_url, /^https:\/\/trajectoiredroit\.com\/merci-achat\.html\?session_id=/);
  assert.deepEqual(paramsCrees.wallet_options, { link: { display: "never" } });
  assert.equal(paramsCrees.consent_collection, undefined);
  assert.deepEqual(paramsCrees.after_expiration, {
    recovery: { enabled: true, allow_promotion_codes: true },
  });
}));

test("un panier vide ou sans produit connu est refusé avant tout appel Stripe", async () => avecStageOuvert(async () => {
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  let appele = false;
  stripeModule.creerClientStripe = () => ({
    checkout: { sessions: { create: async () => { appele = true; return {}; } } },
  });
  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  const res = reponseFactice();
  try {
    await handler({ method: "POST", body: {
      produitIds: ["stage-methode", "produit-invente-qui-nexiste-pas"],
      attemptId: "panier-vide-1234567890",
    } }, res);
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }

  assert.equal(appele, false);
  assert.equal(res.statusCode, 400);
  assert.equal(res.payload.code, "panier_invalide");
}));

test("une erreur Stripe renvoie un code stable sans exposer son message", async () => {
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  stripeModule.creerClientStripe = () => ({
    checkout: {
      sessions: {
        create: async () => {
          const erreur = new Error("message Stripe interne à ne pas envoyer au navigateur");
          erreur.code = "api_connection_error";
          erreur.type = "StripeConnectionError";
          throw erreur;
        },
      },
    },
  });

  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  const res = reponseFactice();

  try {
    await handler({ method: "POST", body: {
      produitId: "fiche-da-l2-s1",
      attemptId: "erreur-stripe-1234567890",
    } }, res);
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }

  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.payload, { erreur: "Erreur Stripe", code: "stripe" });
  assert.equal(Object.hasOwn(res.payload, "detail"), false);
});

test("la protection PDF n'ajoute aucun champ au parcours Checkout", async () => {
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  let paramsCrees;
  stripeModule.creerClientStripe = () => ({
    checkout: { sessions: { create: async (params) => {
      paramsCrees = params;
      return { id: "cs_test_personnalise", url: "https://checkout.stripe.com/c/pay/test" };
    } } },
  });
  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  try {
    await handler({ method: "POST", body: {
      produitId: "maj-penal-l2-s1",
      attemptId: "personnalise-1234567890",
    } }, reponseFactice());
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }

  // La licence reprend les coordonnées Stripe, sans champ commercial ajouté.
  assert.equal(paramsCrees.custom_fields, undefined);
  assert.equal(paramsCrees.consent_collection, undefined);
  // Seul le rappel de livraison par email est affiché, jamais de mention de licence.
  assert.doesNotMatch(JSON.stringify(paramsCrees.custom_text || {}), /licence/i);
  assert.match(paramsCrees.custom_text.submit.message, /email/);
});

test("un lien nominatif est signé avec la commande Stripe", async () => {
  const { construireLiensTelechargement, genererToken } = require("../api/_liens-telechargement");
  const produit = require("../api/_produits")["maj-penal-l2-s1"];
  const sessionId = "cs_test_acheteur_42";
  const liens = construireLiensTelechargement(
    "maj-penal-l2-s1",
    produit,
    "secret_test",
    "https://trajectoiredroit.com",
    900,
    { sessionId }
  );
  const url = new URL(liens[0].url);
  const expiration = Number(url.searchParams.get("exp"));

  assert.equal(url.searchParams.get("sid"), sessionId);
  assert.equal(
    url.searchParams.get("sig"),
    genererToken("maj-penal-l2-s1", 0, expiration, "secret_test", sessionId)
  );
  assert.notEqual(
    url.searchParams.get("sig"),
    genererToken("maj-penal-l2-s1", 0, expiration, "secret_test", "cs_test_autre")
  );
});

test("les fichiers d'un pack portent des noms distincts dans l'email et Mon compte", () => {
  const produits = require("../api/_produits");
  const { construireLiensTelechargement } = require("../api/_liens-telechargement");
  const liensPour = (id) => construireLiensTelechargement(
    id,
    produits[id],
    "secret_test",
    "https://trajectoiredroit.com",
    900
  );

  assert.deepEqual(liensPour("pack-matiere-intro-droit-l1").map((lien) => lien.nom), [
    "Fiche complète Introduction au droit L1 S1",
    "Fiche complète Introduction au droit L1 S1 · le plan",
    "Fiche complète Introduction au droit L1 S1 · la carte mentale",
    "Flashcards + QCM Introduction au droit L1 S1 · les flashcards",
    "Flashcards + QCM Introduction au droit L1 S1 · le QCM",
    "Flashcards + QCM Introduction au droit L1 S1 · le deck Anki",
    "Fiches d'arrêt Introduction au droit L1",
    "Fiches d'arrêt Introduction au droit L1 · le plan",
    "Cas pratiques corrigés Introduction au droit L1 S1",
    "Majeures préparées Introduction au droit L1",
    "Majeures préparées Introduction au droit L1 · le plan",
  ]);
  assert.deepEqual(liensPour("fiche-arret-penal").map((lien) => lien.nom), [
    "les fiches d'arrêt", "le plan de droit pénal général L2", "le plan L2 S1",
  ]);
  assert.deepEqual(liensPour("fiche-arret-administratif").map((lien) => lien.nom), [
    "les fiches d'arrêt", "le plan L2 S1", "le plan L2 S2", "les textes des arrêts",
  ]);

  const coursPenal = liensPour("pack-ultra-l2-s1-revision")
    .filter(({ nom }) => nom.startsWith("Droit pénal général L2 · Leçon "));
  assert.deepEqual(coursPenal.map(({ nom, type }) => [nom, type]), [
    ["Droit pénal général L2 · Leçon 5, Les corollaires du principe de légalité · podcast", "audio"],
    ["Droit pénal général L2 · Leçon 5, Les corollaires du principe de légalité · vidéo", "video"],
    ["Droit pénal général L2 · Leçon 13, La complicité · podcast", "audio"],
    ["Droit pénal général L2 · Leçon 13, La complicité · vidéo", "video"],
  ]);

  const produitsIndividuels = Object.entries(produits)
    .filter(([id]) => !id.startsWith("pack-"));
  for (const [id, produit] of Object.entries(produits)) {
    const liens = liensPour(id);
    const noms = liens.map((lien) => lien.nom);
    assert.equal(new Set(noms).size, noms.length, `Libellés répétés pour ${id}`);
    liens.forEach((lien, index) => {
      const url = new URL(lien.url);
      assert.equal(url.searchParams.get("id"), id);
      assert.equal(url.searchParams.get("b"), String(index));
      assert.equal(produit.blobs[index] !== undefined, true);
      if (id.startsWith("pack-") && !id.startsWith("pack-flashcards-qcm-") && !produit.blobsMeta) {
        const sources = produitsIndividuels.filter(([, source]) =>
          source.blobs.includes(produit.blobs[index]));
        assert.equal(sources.length, 1, `Produit source introuvable pour ${id}, fichier ${index}`);
        assert.ok(lien.nom.startsWith(sources[0][1].nom), `Nom imprécis pour ${id}, fichier ${index}`);
      }
    });
  }
});

test("chaque fichier vendu passe par la route de stockage privé", async () => {
  const {
    genererToken,
    genererJetonPersonnalisation,
  } = require("../api/_liens-telechargement");
  const produits = require("../api/_produits");
  const handler = require("../api/telecharger");
  const ancienneValeur = process.env.DOWNLOAD_SECRET;
  process.env.DOWNLOAD_SECRET = "secret_test";
  const expiration = Math.floor(Date.now() / 1000) + 900;
  const sessionId = "cs_test_route_personnalisee";
  const nomsTelecharges = {
    "fiche-arret-penal-plan-l1s2.pdf": "fiche-arret-penal-plan-general-l2.pdf",
  };
  for (const nomStockage of Object.values(produits).flatMap(({ blobs }) => blobs)) {
    const nom = decodeURIComponent(new URL(nomStockage).pathname.split("/").pop());
    if (/penal-general-l1(?!-s2)/.test(nom)) nomsTelecharges[nom] = nom.replace("penal-general-l1", "penal-general-l2");
  }

  try {
    for (const [produitId, produit] of Object.entries(produits)) {
      for (let blobIndex = 0; blobIndex < produit.blobs.length; blobIndex += 1) {
        const sourceUrl = produit.blobs[blobIndex];
        const signature = genererToken(
          produitId,
          blobIndex,
          expiration,
          "secret_test",
          sessionId
        );
        let destination = "";
        const reponse = reponseFactice();
        reponse.send = function send(message) { this.payload = message; return this; };
        reponse.redirect = function redirect(code, url) {
          this.statusCode = code;
          destination = url;
          return this;
        };
        await handler({ query: {
          id: produitId,
          b: String(blobIndex),
          exp: String(expiration),
          sig: signature,
          sid: sessionId,
        } }, reponse);

        assert.equal(reponse.statusCode, 302);
        assert.match(sourceUrl, /^r2:\/\/tjd\/.*\.(pdf|mp4|m4a|apkg)$/);
        assert.match(destination, /^\/api\/personnaliser-pdf\?/);
        assert.equal(reponse.headers["Cache-Control"], "private, no-store");
        const url = new URL(destination, "https://trajectoiredroit.com");
        const nomStockage = decodeURIComponent(new URL(sourceUrl).pathname.split("/").pop());
        const nomFichier = nomsTelecharges[nomStockage] ?? nomStockage;
        assert.equal(url.searchParams.get("sid"), sessionId);
        assert.equal(url.searchParams.get("src"), sourceUrl);
        assert.equal(url.searchParams.get("fichier"), nomFichier);
        assert.equal(url.searchParams.get("nom"), produit.nom);
        assert.equal(
          url.searchParams.get("psig"),
          genererJetonPersonnalisation({
            produitId,
            blobIndex,
            expiry: expiration,
            sessionId,
            sourceUrl,
            nomProduit: produit.nom,
            nomFichier,
          }, "secret_test")
        );
      }
    }
  } finally {
    if (ancienneValeur === undefined) delete process.env.DOWNLOAD_SECRET;
    else process.env.DOWNLOAD_SECRET = ancienneValeur;
  }

});

test("un lien sans commande permet toujours de télécharger un PDF offert", async () => {
  const { genererToken } = require("../api/_liens-telechargement");
  const produitId = "fiche-da-l2-s1";
  const produit = require("../api/_produits")[produitId];
  const expiration = Math.floor(Date.now() / 1000) + 900;
  const ancienneValeur = process.env.DOWNLOAD_SECRET;
  process.env.DOWNLOAD_SECRET = "secret_test";
  let destination = "";
  const reponse = reponseFactice();
  reponse.send = function send(message) { this.payload = message; return this; };
  reponse.redirect = function redirect(code, url) {
    this.statusCode = code;
    destination = url;
    return this;
  };
  try {
    await require("../api/telecharger")({ query: {
      id: produitId,
      b: "0",
      exp: String(expiration),
      sig: genererToken(produitId, 0, expiration, "secret_test"),
    } }, reponse);
  } finally {
    if (ancienneValeur === undefined) delete process.env.DOWNLOAD_SECRET;
    else process.env.DOWNLOAD_SECRET = ancienneValeur;
  }
  assert.equal(reponse.statusCode, 302);
  const url = new URL(destination, "https://trajectoiredroit.com");
  assert.equal(url.pathname, "/api/personnaliser-pdf");
  assert.equal(url.searchParams.get("src"), produit.blobs[0]);
  assert.equal(url.searchParams.get("sid"), "");
  assert.ok(url.searchParams.get("psig"));
});

test("le panier abandonné prépare une seule relance H+1 et une seule relance H+24", async () => {
  const { gererPanierAbandonne } = require("../api/stripe-webhook")._test;
  const misesAJour = [];
  const envois = [];
  const session = {
    id: "cs_test_abandon",
    mode: "payment",
    status: "expired",
    created: 1_900_000_000,
    metadata: {
      produitIds: "fiche-da-l2-s1",
      reminderPlan: "h1-h24-v1",
      source: "site",
      internalTest: "0",
      currentPage: "droit-administratif-l2.html#fiches",
    },
    customer_details: { email: "eleve@example.com" },
    consent: { promotions: "opt_in" },
    after_expiration: {
      recovery: { url: "https://buy.stripe.com/r/test_recuperation" },
    },
  };
  const resultat = await gererPanierAbandonne(session, "brevo_test", {}, "https://trajectoiredroit.com", {
    recuperer: async () => session,
    mettreAJour: async (_id, params) => { misesAJour.push(params); },
    envoyer: async (_email, _produits, _url, options) => { envois.push(options); },
  });
  assert.equal(resultat.traite, true);
  assert.deepEqual(envois.map(envoi => envoi.etape), ["h1", "h24"]);
  assert.match(envois[1].scheduledAt, /T/);
  assert.equal(misesAJour[0].metadata.rappelH1Status, "sent");
  assert.equal(misesAJour[1].metadata.rappelH24Status, "scheduled");
});

test("une session interne ne déclenche aucune relance", async () => {
  const { gererPanierAbandonne } = require("../api/stripe-webhook")._test;
  let envois = 0;
  const session = {
    id: "cs_test_interne_expire",
    mode: "payment",
    metadata: { produitIds: "fiche-da-l2-s1", reminderPlan: "none", source: "test_interne", internalTest: "1" },
    customer_details: { email: "interne@example.com" },
    consent: { promotions: "opt_in" },
  };
  const resultat = await gererPanierAbandonne(session, "brevo_test", {}, "https://trajectoiredroit.com", {
    recuperer: async () => session,
    envoyer: async () => { envois += 1; },
  });
  assert.equal(resultat.ignore, "non-eligible");
  assert.equal(envois, 0);
});

test("une session interne reste identifiable et ne peut pas déclencher de relance", async () => {
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  let paramsCrees;
  stripeModule.creerClientStripe = () => ({
    checkout: { sessions: { create: async (params) => {
      paramsCrees = params;
      return { id: "cs_test_interne", url: "https://checkout.stripe.com/c/pay/test" };
    } } },
  });
  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  try {
    await handler({ method: "POST", body: {
      produitId: "fiche-da-l2-s1",
      attemptId: "interne-1234567890123456",
      internalTest: true,
    } }, reponseFactice());
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }
  assert.equal(paramsCrees.metadata.source, "test_interne");
  assert.equal(paramsCrees.metadata.internalTest, "1");
  assert.equal(paramsCrees.metadata.reminderPlan, "none");
  assert.equal(paramsCrees.after_expiration, undefined);
});

test("le flux Stripe garde les moyens dynamiques et la récupération native, avec le choix commercial après achat", () => {
  const checkout = fs.readFileSync(path.join(RACINE, "api/create-checkout.js"), "utf8");
  const webhook = fs.readFileSync(path.join(RACINE, "api/stripe-webhook.js"), "utf8");
  assert.doesNotMatch(checkout, /consent_collection\s*:/);
  assert.match(checkout, /after_expiration\s*=\s*\{/);
  assert.doesNotMatch(checkout, /payment_method_types\s*:/);
  assert.doesNotMatch(webhook, /payment_method_types\s*:/);
  assert.doesNotMatch(webhook, /checkout\.sessions\.create/);
});

test("la lecture d'une session refuse le mélange entre test et production", () => {
  const sessionInfo = require("../api/session-info");
  const { modeDepuisCle, sessionCompatibleAvecCle } = sessionInfo._test;

  assert.equal(modeDepuisCle("sk_live_factice"), "live");
  assert.equal(modeDepuisCle("rk_test_factice"), "test");
  assert.equal(sessionCompatibleAvecCle("cs_live_abc123", "sk_live_factice"), true);
  assert.equal(sessionCompatibleAvecCle("cs_test_abc123", "rk_test_factice"), true);
  assert.equal(sessionCompatibleAvecCle("cs_test_abc123", "sk_live_factice"), false);
  assert.equal(sessionCompatibleAvecCle("cs_live_abc123", "rk_test_factice"), false);
});

test("la page de remerciement attend la confirmation Stripe avant d'annoncer le paiement", () => {
  const pageMerci = fs.readFileSync(path.join(RACINE, "merci-achat.html"), "utf8");

  assert.match(pageMerci, /id="purchaseStatusEyebrow"[^>]*>Vérification en cours</);
  assert.match(pageMerci, /id="purchaseConfirmedContent" hidden/);
  assert.match(pageMerci, /if \(r\.status === 404\) return \{ etat: 'introuvable' \}/);
  assert.match(pageMerci, /if \(!d \|\| d\.etat \|\| !Number\.isFinite\(d\.montant\)\)/);
  assert.match(pageMerci, /afficherAchatConfirme\(\);/);
  assert.match(pageMerci, /afficherPaiementNonConfirme\(d && d\.etat, d && d\.packPartiel, d && d\.reprise\);/);
});

test("l’email de livraison donne les liens dans les deux formats et le code du titulaire", async t => {
  const { envoyerEmail } = require("../api/stripe-webhook")._test;
  let payload;
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    payload = JSON.parse(options.body);
    return { ok: true };
  });
  const fichier = "https://trajectoiredroit.com/api/download?id=fiche-da-l2-s1&token=test";
  await envoyerEmail("client@example.com", [{ nom: "Fiche complète Droit administratif L2 S1" }],
    [{ url: fichier, nom: "la fiche complète" }], "brevo-test", null, "PARRAINJULIEN84", "  ÉLODIE  Martin ");
  for (const rendu of [payload.htmlContent, payload.textContent]) {
    assert.match(rendu, /Salut Élodie,/);
    assert.doesNotMatch(rendu, /Élodie Martin/);
    assert.ok(rendu.includes("https://www.youtube.com/@TrajectoireDroit"));
    assert.ok(rendu.includes("https://www.tiktok.com/@trajectoiredroit"));
    assert.ok(rendu.includes("https://trajectoiredroit.com/mon-compte.html"));
    assert.ok(rendu.includes("https://trajectoiredroit.com/?code=PARRAINJULIEN84"));
    const dateLimite = rendu.indexOf("Ils restent valables 48 heures.");
    const compte = rendu.indexOf("https://trajectoiredroit.com/mon-compte.html", dateLimite);
    const premierFichier = rendu.indexOf("https://trajectoiredroit.com/api/download");
    assert.ok(dateLimite >= 0 && dateLimite < compte && compte < premierFichier);
    assert.match(rendu, /environ toutes les deux semaines/);
    assert.match(rendu, /15 % de réduction/);
    assert.match(rendu, /bon d’achat de 10 €/);
    assert.match(rendu, /TrajectoireDroit, les meilleures fiches de droit de France/);
    assert.doesNotMatch(rendu, /mieux vaut les enregistrer|fiche de citations|20 % de commission|mon but est de créer/);
  }
  assert.ok(payload.htmlContent.includes(fichier.replace("&", "&amp;")));
  assert.ok(payload.textContent.includes(fichier));

  await envoyerEmail("client@example.com", [{ nom: "Cours", mediaEnLigne: true }],
    [], "brevo-test", null, null);
  assert.match(payload.htmlContent, />Salut,<\/p>/);
  assert.match(payload.textContent, /^Salut,\n/);
  assert.match(payload.htmlContent, /Écouter mes podcasts et voir mes vidéos/);
  assert.doesNotMatch(payload.htmlContent, /48 heures|bon d’achat|PARRAINJULIEN84/);

  const pageMerci = fs.readFileSync(path.join(RACINE, "merci-achat.html"), "utf8");
  assert.ok(pageMerci.includes("https://www.youtube.com/@TrajectoireDroit"));
  assert.ok(pageMerci.includes("https://www.tiktok.com/@trajectoiredroit"));
  assert.match(pageMerci, /contact@trajectoiredroit\.com/);
  assert.match(pageMerci, /mon-compte\.html/);
});

test("l'email de confirmation du stage reprend les horaires publics", () => {
  const webhook = fs.readFileSync(path.join(RACINE, "api/stripe-webhook.js"), "utf8");
  const emailStage = webhook.slice(
    webhook.indexOf("async function envoyerConfirmationStage"),
    webhook.indexOf("// Notifie Julien d'une inscription payée au stage")
  );

  assert.match(emailStage, /mardi 27 octobre, de 18 h à 21 h/);
  assert.match(emailStage, /mercredi 28 octobre, de 18 h à 21 h/);
  assert.match(emailStage, /jeudi 29 octobre, de 18 h 30 à 20 h 30/);
  assert.doesNotMatch(emailStage, /de 16 h à/);
});

test("la remise post-achat est personnelle, unique, valable 15 jours et reliée au coupon de 15 %", async () => {
  const { creerRemisePostAchat } = require("../api/stripe-webhook")._test;
  let appel;
  const stripe = {
    promotionCodes: {
      list: async () => ({ data: [] }),
      create: async (params, options) => {
        appel = { params, options };
        return { code: params.code, expires_at: params.expires_at };
      },
    },
  };
  const avant = Math.floor(Date.now() / 1000);

  const remise = await creerRemisePostAchat("cs_test_remise_15", stripe);
  const apres = Math.floor(Date.now() / 1000);

  assert.match(remise.code, /^POSTA-[A-F0-9]{8}$/);
  assert.equal(appel.params.promotion.coupon, "remise-post-achat-15");
  assert.equal(appel.params.max_redemptions, 1);
  assert.equal(appel.params.active, true);
  assert.equal(appel.params.metadata.campaign, "post-achat-brevo");
  assert.equal(appel.params.metadata.checkout_session, "cs_test_remise_15");
  assert.equal(appel.options.idempotencyKey, "remise-cs_test_remise_15");
  assert.ok(appel.params.expires_at >= avant + (15 * 24 * 60 * 60));
  assert.ok(appel.params.expires_at <= apres + (15 * 24 * 60 * 60));
});

test("un stage daté ne reçoit pas de lien de récupération de 30 jours", async () => avecStageOuvert(async () => {
  const stripeModule = require("../api/_stripe");
  const supabaseModule = require("../api/_supabase");
  const creerOriginal = stripeModule.creerClientStripe;
  const selectionnerOriginal = supabaseModule.selectionner;
  let paramsCrees;
  stripeModule.creerClientStripe = () => ({
    checkout: { sessions: { create: async (params) => {
      paramsCrees = params;
      return { id: "cs_test_stage", url: "https://checkout.stripe.com/c/pay/stage" };
    } } },
  });
  supabaseModule.selectionner = async () => [];
  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  try {
    await handler({ method: "POST", body: {
      produitId: "stage-methode",
      attemptId: "stage-1234567890123456",
      email: "eleve@example.com",
      niveau: "L2",
    } }, reponseFactice());
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    supabaseModule.selectionner = selectionnerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }
  assert.equal(paramsCrees.metadata.reminderPlan, "none");
  assert.equal(paramsCrees.after_expiration, undefined);
  assert.equal(paramsCrees.allow_promotion_codes, false);
}));

test("un paiement récupéré annule le rappel H+24 et reste attribué à la relance", async () => {
  const { traiterAchatPaye } = require("../api/stripe-webhook")._test;
  let sessionAnnulee = null;
  let achatEnregistre = null;
  const session = sessionPayee("cs_test_recuperee");
  session.recovered_from = "cs_test_abandon_origine";
  const operations = operationsFactices({
    insererSiAbsent: async (_table, donnees) => {
      achatEnregistre = donnees;
      return [{ id: 1 }];
    },
    annulerRelancePlanifiee: async (id) => { sessionAnnulee = id; },
  });
  await traiterAchatPaye(session, {
    operations,
    stripe: {},
    brevoKey: "brevo_test",
    downloadSecret: "secret_test",
    origin: "https://trajectoiredroit.com",
  });
  assert.equal(sessionAnnulee, "cs_test_abandon_origine");
  assert.equal(achatEnregistre.relance, true);
});

test("un webhook rejoué ne renvoie pas le PDF", async () => {
  const { traiterAchatPaye } = require("../api/stripe-webhook")._test;
  let reserve = false;
  let emails = 0;
  const operations = operationsFactices({
    insererSiAbsent: async () => {
      if (reserve) return [];
      reserve = true;
      return [{ id: 1 }];
    },
    envoyerEmail: async () => { emails += 1; },
  });
  const contexte = {
    operations,
    stripe: {},
    brevoKey: "brevo_test",
    downloadSecret: "secret_test",
    origin: "https://trajectoiredroit.com",
  };

  const premier = await traiterAchatPaye(sessionPayee(), contexte);
  const second = await traiterAchatPaye(sessionPayee(), contexte);

  assert.equal(premier.traite, true);
  assert.equal(second.dejaTraite, true);
  assert.equal(emails, 1);
});

test("une commande gratuite confirmée livre le bon PDF une seule fois et garde le montant zéro", async () => {
  const { traiterAchatPaye } = require("../api/stripe-webhook")._test;
  const session = {
    ...sessionPayee("cs_test_mathilde_livraison"),
    status: "complete",
    payment_status: "no_payment_required",
    amount_total: 0,
    customer_details: { email: "client@example.com", name: "Nom de facturation", individual_name: "Mathilde Bernard" },
  };
  let achat;
  let livraisons = 0;
  const operations = operationsFactices({
    insererSiAbsent: async (_table, donnees) => {
      if (achat) return [];
      achat = donnees;
      return [{ id: 1 }];
    },
    envoyerEmail: async (_email, produits, liens, _brevoKey, _codeAmbassadeur, _codeParrainage, nomAcheteur) => {
      livraisons += 1;
      assert.equal(nomAcheteur, "Mathilde Bernard");
      assert.equal(produits[0].nom, "Fiche complète Droit administratif L2 S1");
      assert.ok(liens.length > 0);
    },
  });
  const contexte = { operations, stripe: {}, brevoKey: "brevo_test", downloadSecret: "secret_test", origin: "https://trajectoiredroit.com" };
  assert.equal((await traiterAchatPaye(session, contexte)).traite, true);
  assert.equal((await traiterAchatPaye(session, contexte)).dejaTraite, true);
  assert.equal(livraisons, 1);
  assert.equal(achat.montant, 0);
});

test("un échec de livraison libère le verrou pour le rejeu Stripe", async () => {
  const { traiterAchatPaye } = require("../api/stripe-webhook")._test;
  let reserve = false;
  let suppressions = 0;
  let tentativesEmail = 0;
  const operations = operationsFactices({
    insererSiAbsent: async () => {
      if (reserve) return [];
      reserve = true;
      return [{ id: 1 }];
    },
    supprimer: async () => {
      reserve = false;
      suppressions += 1;
      return [];
    },
    envoyerEmail: async () => {
      tentativesEmail += 1;
      if (tentativesEmail === 1) throw new Error("Brevo temporairement indisponible");
    },
  });
  const contexte = {
    operations,
    stripe: {},
    brevoKey: "brevo_test",
    downloadSecret: "secret_test",
    origin: "https://trajectoiredroit.com",
  };

  await assert.rejects(traiterAchatPaye(sessionPayee("cs_test_retry"), contexte), /Brevo/);
  const rejeu = await traiterAchatPaye(sessionPayee("cs_test_retry"), contexte);

  assert.equal(suppressions, 1);
  assert.equal(tentativesEmail, 2);
  assert.equal(rejeu.traite, true);
});

test("le webhook attend un paiement asynchrone réussi", () => {
  const source = fs.readFileSync(path.join(RACINE, "api/stripe-webhook.js"), "utf8");
  assert.match(source, /checkout\.session\.async_payment_succeeded/);
  assert.match(source, /checkout\.session\.async_payment_failed/);
  assert.match(source, /session\.payment_status !== "paid"/);
  const webhook = require("../api/stripe-webhook");
  assert.equal(webhook.config.api.bodyParser, false);
});

test("l'accord pour les emails suit le choix prérempli de la page de paiement", () => {
  const { accordEmails } = require("../api/stripe-webhook")._test;
  const avecChoix = (valeur) => ({ custom_fields: [{ key: "emails", dropdown: { value: valeur } }] });
  assert.equal(accordEmails(avecChoix("oui")), true);
  assert.equal(accordEmails(avecChoix("non")), false);
  assert.equal(accordEmails({ custom_fields: [] }), false);
  assert.equal(accordEmails({ consent: { promotions: "opt_in" } }), true);
  assert.equal(accordEmails({ consent: { promotions: "opt_out" }, custom_fields: [] }), false);
});

// ===== Codes promo masqués par défaut et garantie sur l'écran Stripe (10/10/2026) =====

async function creerCheckoutAvecStripeFactice(corps, { promos = [], refuserRemise = false } = {}) {
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  const appels = { create: [], list: [] };
  stripeModule.creerClientStripe = () => ({
    promotionCodes: {
      list: async (params) => {
        appels.list.push(params);
        return { data: promos.filter((p) => p.code.toLowerCase() === String(params.code).toLowerCase()) };
      },
    },
    checkout: {
      sessions: {
        create: async (params, options) => {
          appels.create.push({ params, options });
          if (refuserRemise && params.discounts) {
            const erreur = new Error("This promotion code cannot be redeemed.");
            erreur.type = "StripeInvalidRequestError";
            erreur.code = "promotion_code_invalid";
            throw erreur;
          }
          return { id: "cs_test_code", url: "https://checkout.stripe.com/c/pay/code" };
        },
      },
    },
  });
  const cheminModule = require.resolve("../api/create-checkout");
  delete require.cache[cheminModule];
  const handler = require("../api/create-checkout");
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  const res = reponseFactice();
  try {
    await handler({
      method: "POST",
      body: { attemptId: "code-1234567890123456", pageActuelle: "formations.html", ...corps },
    }, res);
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminModule];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }
  const dernier = appels.create[appels.create.length - 1];
  return { res, appels, params: dernier && dernier.params, options: dernier && dernier.options };
}

const PROMO_POSTA = { id: "promo_test_posta", code: "POSTA-1A2B3C4D" };

test("sans code ni achat passé, le champ code promo disparaît mais reste sur le lien de récupération", async (t) => {
  fixerHorlogePaiement(t);
  const { res, appels, params, options } = await creerCheckoutAvecStripeFactice({ produitId: "fiche-da-l2-s1" });
  assert.equal(res.statusCode, 200);
  assert.equal(appels.list.length, 0);
  assert.equal(params.allow_promotion_codes, false);
  assert.equal(params.discounts, undefined);
  assert.deepEqual(params.after_expiration, { recovery: { enabled: true, allow_promotion_codes: true } });
  assert.equal(options.idempotencyKey, "checkout-code-1234567890123456");
});

test("un code actif venu du lien est appliqué d'office, sans champ ni conflit avec la récupération", async (t) => {
  fixerHorlogePaiement(t);
  const { appels, params, options } = await creerCheckoutAvecStripeFactice(
    { produitId: "fiche-da-l2-s1", code: "posta-1a2b3c4d" },
    { promos: [PROMO_POSTA] }
  );
  assert.deepEqual(appels.list[0], { code: "posta-1a2b3c4d", active: true, limit: 1 });
  assert.deepEqual(params.discounts, [{ promotion_code: "promo_test_posta" }]);
  assert.equal("allow_promotion_codes" in params, false);
  assert.deepEqual(params.after_expiration, { recovery: { enabled: true } });
  assert.equal(params.metadata.codePromoLien, "POSTA-1A2B3C4D");
  assert.equal(options.idempotencyKey, "checkout-code-1234567890123456-remise");
});

test("un code introuvable fait revenir le champ code promo", async (t) => {
  fixerHorlogePaiement(t);
  const { appels, params } = await creerCheckoutAvecStripeFactice({ produitId: "fiche-da-l2-s1", code: "BIDON-2026" });
  assert.equal(appels.list.length, 1);
  assert.equal(params.discounts, undefined);
  assert.equal(params.allow_promotion_codes, true);
});

test("un code mal formé est ignoré sans appel à Stripe", async (t) => {
  fixerHorlogePaiement(t);
  const { appels, params } = await creerCheckoutAvecStripeFactice({ produitId: "fiche-da-l2-s1", code: "<script>" });
  assert.equal(appels.list.length, 0);
  assert.equal(params.allow_promotion_codes, false);
});

test("un visiteur qui a déjà acheté garde le champ code promo", async (t) => {
  fixerHorlogePaiement(t);
  const { params } = await creerCheckoutAvecStripeFactice({ produitId: "fiche-da-l2-s1", dejaAcheteur: true });
  assert.equal(params.allow_promotion_codes, true);
  const { params: chaineNonBooleenne } = await creerCheckoutAvecStripeFactice({ produitId: "fiche-da-l2-s1", dejaAcheteur: "1" });
  assert.equal(chaineNonBooleenne.allow_promotion_codes, false);
});

test("une remise refusée par Stripe repart sans remise, avec le champ affiché", async (t) => {
  fixerHorlogePaiement(t);
  const { appels, params, options, res } = await creerCheckoutAvecStripeFactice(
    { produitId: "fiche-da-l2-s1", code: "POSTA-1A2B3C4D" },
    { promos: [PROMO_POSTA], refuserRemise: true }
  );
  assert.equal(res.statusCode, 200);
  assert.equal(appels.create.length, 2);
  assert.equal(params.discounts, undefined);
  assert.equal(params.allow_promotion_codes, true);
  assert.equal(params.metadata.codePromoLien, undefined);
  assert.deepEqual(params.after_expiration, { recovery: { enabled: true, allow_promotion_codes: true } });
  assert.equal(options.idempotencyKey, "checkout-code-1234567890123456-repli");
});

test("le panier suit la même logique de code promo", async (t) => {
  fixerHorlogePaiement(t);
  const sansCode = await creerCheckoutAvecStripeFactice({ produitIds: ["fiche-da-l2-s1", "maj-penal-l2-s1"] });
  assert.equal(sansCode.params.allow_promotion_codes, false);
  assert.equal(sansCode.options.idempotencyKey, "checkout-panier-code-1234567890123456");
  const avecCode = await creerCheckoutAvecStripeFactice(
    { produitIds: ["fiche-da-l2-s1", "maj-penal-l2-s1"], code: "POSTA-1A2B3C4D" },
    { promos: [PROMO_POSTA] }
  );
  assert.deepEqual(avecCode.params.discounts, [{ promotion_code: "promo_test_posta" }]);
  assert.equal("allow_promotion_codes" in avecCode.params, false);
  const acheteur = await creerCheckoutAvecStripeFactice({ produitIds: ["fiche-da-l2-s1"], dejaAcheteur: true });
  assert.equal(acheteur.params.allow_promotion_codes, true);
});

test("le stage ignore tout code et garde son propre texte, sans garantie", async () => avecStageOuvert(async () => {
  const supabaseModule = require("../api/_supabase");
  const selectionnerOriginal = supabaseModule.selectionner;
  supabaseModule.selectionner = async () => [];
  let resultat;
  try {
    resultat = await creerCheckoutAvecStripeFactice(
      { produitId: "stage-methode", code: "POSTA-1A2B3C4D", dejaAcheteur: true },
      { promos: [PROMO_POSTA] }
    );
  } finally {
    supabaseModule.selectionner = selectionnerOriginal;
  }
  assert.equal(resultat.appels.list.length, 0);
  assert.equal(resultat.params.allow_promotion_codes, false);
  assert.equal(resultat.params.discounts, undefined);
  assert.equal(resultat.params.custom_text, undefined);
}));

test("le paiement en plusieurs fois n'accepte aucun code mais affiche la garantie", async (t) => {
  fixerHorlogePaiement(t);
  const { appels, params } = await creerCheckoutAvecStripeFactice(
    { produitId: "pack-ultra-l1-s1-revision", echeances: 2, code: "POSTA-1A2B3C4D" },
    { promos: [PROMO_POSTA] }
  );
  assert.equal(appels.list.length, 0);
  assert.equal(params.mode, "subscription");
  assert.equal(params.allow_promotion_codes, false);
  assert.equal(params.discounts, undefined);
  assert.match(params.custom_text.submit.message, /Tu paies/);
  assert.match(params.custom_text.after_submit.message, /faq\.html#remboursement/);
});

test("l'écran Stripe garde le message sur l'email et ajoute la garantie dans les limites de Stripe", async () => {
  const { TEXTE_GARANTIE } = require("../api/create-checkout")._test;
  const unique = await creerCheckoutAvecStripeFactice({ produitId: "fiche-da-l2-s1" });
  const pack = await creerCheckoutAvecStripeFactice({ produitId: "pack-matiere-da-l2" });
  const panier = await creerCheckoutAvecStripeFactice({ produitIds: ["fiche-da-l2-s1"] });
  for (const { params } of [unique, pack, panier]) {
    assert.match(params.custom_text.submit.message, /^Vérifie ton adresse email/);
    assert.equal(params.custom_text.after_submit.message, TEXTE_GARANTIE);
    for (const { message } of Object.values(params.custom_text)) assert.ok(message.length <= 1200);
  }
  assert.match(TEXTE_GARANTIE, /\[[^\]]+\]\(https:\/\/trajectoiredroit\.com\/faq\.html#remboursement\)/);
  assert.doesNotMatch(TEXTE_GARANTIE, /14 jours|moyenne|examen/i);
  assert.match(TEXTE_GARANTIE, /^Satisfait ou remboursé sous 7 jours\./);
  assert.doesNotMatch(TEXTE_GARANTIE, /[–—]/);
  for (const { params } of [unique, pack, panier]) {
    assert.equal(params.custom_fields, undefined);
    assert.equal(params.consent_collection, undefined);
  }
});

test("achat.js transmet le code du lien et l'achat passé, merci-achat les met à jour", () => {
  const achat = fs.readFileSync(path.join(RACINE, "assets/js/achat.js"), "utf8");
  const merci = fs.readFileSync(path.join(RACINE, "merci-achat.html"), "utf8");
  assert.match(achat, /get\('code'\)/);
  assert.match(achat, /30 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(achat, /faq\.html#remboursement/);
  assert.match(merci, /localStorage\.setItem\('tjd_deja_acheteur', '1'\)/);
  assert.match(merci, /localStorage\.removeItem\('tjd_code_promo'\)/);
});


test("le stage en réserve refuse les ventes seules, en panier et en complément", async () => {
  for (const corps of [
    { produitId: "stage-methode" },
    { produitIds: ["fiche-da-l2-s1", "stage-methode"] },
    { produitId: "fiche-da-l2-s1", bumpId: "stage-methode" },
  ]) {
    const { res, appels } = await creerCheckoutAvecStripeFactice(corps);
    assert.equal(res.statusCode, 400);
    assert.equal(res.payload.code, "produit_indisponible");
    assert.equal(appels.create.length, 0, "aucune session de paiement créée");
  }
});

test("un panier avec un ancien pack indique uniquement la référence suspendue", async () => {
  const reference = "pack-flashcards-qcm-l1";
  const { res, appels } = await creerCheckoutAvecStripeFactice({
    produitIds: [reference, "fiche-da-l2-s1", reference],
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.payload.code, "produit_indisponible");
  assert.deepEqual(res.payload.produitIdsIndisponibles, [reference]);
  assert.equal(appels.create.length, 0);
});

test("les cours complets et packs retirés refusent la création de paiement Stripe", async () => {
  const catalogue = require("../api/_produits");
  const offres = Object.entries(catalogue)
    .filter(([id, p]) => p.nom.startsWith("Cours complet ") ||
      id.startsWith("pack-cours-complets-") || /^pack-ultra-l[123]-s[12]$/.test(id));
  assert.equal(offres.length, 32);
  for (const [id, p] of offres) {
    assert.equal(p.venteSuspendue, true, id);
    assert.ok(p.blobs.length > 0, id);
    for (const corps of [
      { produitId: id },
      { produitIds: ["fiche-da-l2-s1", id] },
      { produitId: "fiche-da-l2-s1", bumpId: id },
    ]) {
      const { res, appels } = await creerCheckoutAvecStripeFactice(corps);
      assert.equal(res.statusCode, 400, id);
      assert.equal(res.payload.code, "produit_indisponible", id);
      assert.equal(appels.create.length, 0, id);
    }
  }
});
