const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const PRODUITS = require("../api/_produits");
const { MATIERES } = require("../scripts/mapping-matieres");

const enVente = Object.keys(PRODUITS).filter((id) => id.startsWith("pack-matiere-") && !PRODUITS[id].venteSuspendue && !PRODUITS[id].sansCarte);
const ancienPackPenal = "pack-matiere-penal-l2";
const prixAttendu = (id) => (id === "pack-matiere-constit-l1" || id === ancienPackPenal ? 2998 : 3499);
const affiche = (id) => `${(prixAttendu(id) / 100).toFixed(2).replace(".", ",")} €`;

test("les packs matière affichent et facturent 34,99 €, et 29,98 € en droit constitutionnel, sans majeures", () => {
  assert.equal(enVente.length, 14);
  for (const id of enVente) assert.equal(PRODUITS[id].prix, prixAttendu(id), id);
  assert.equal(PRODUITS[ancienPackPenal].prix, 2998);
  assert.equal(PRODUITS[ancienPackPenal].venteSuspendue, true);

  const pages = Object.entries(MATIERES).filter(([, matiere]) => matiere.packMatiere);
  assert.equal(pages.length, 14);
  assert.deepEqual(new Set(pages.map(([, matiere]) => matiere.packMatiere.id)), new Set(enVente));
  for (const [slug, matiere] of pages) {
    assert.equal(PRODUITS[matiere.packMatiere.id].prix, prixAttendu(matiere.packMatiere.id), slug);
    assert.equal(matiere.packMatiere.prix, affiche(matiere.packMatiere.id), slug);
    const html = fs.readFileSync(path.join(__dirname, "..", `${slug}.html`), "utf8");
    assert.match(html, new RegExp(`data-tjd-produit="${matiere.packMatiere.id}"[^>]*>Acheter le pack · ${affiche(matiere.packMatiere.id)}`), slug);
  }
});

test("Stripe Checkout reçoit le prix affiché pour chaque pack matière", async () => {
  const stripeModule = require("../api/_stripe");
  const creerOriginal = stripeModule.creerClientStripe;
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  const appels = [];
  stripeModule.creerClientStripe = () => ({
    checkout: { sessions: { create: async (params) => {
      appels.push(params);
      return { id: "cs_test_pack_matiere", url: "https://checkout.stripe.com/c/pay/test" };
    } } },
  });
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  const cheminHandler = require.resolve("../api/create-checkout");
  delete require.cache[cheminHandler];
  const handler = require("../api/create-checkout");

  try {
    for (const id of [...enVente, ancienPackPenal]) {
      const debut = appels.length;
      const res = {
        statusCode: 200,
        setHeader() {},
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.payload = payload; return this; },
      };
      await handler({ method: "POST", body: {
        produitId: id,
        attemptId: `test-${id}`,
        pageActuelle: "formations.html",
      } }, res);
      if (id === ancienPackPenal) {
        assert.equal(res.statusCode, 400, id);
        assert.equal(res.payload.code, "produit_indisponible");
        assert.equal(appels.length, debut);
        continue;
      }
      assert.equal(res.statusCode, 200, id);
      assert.equal(appels.length, debut + 1);
      assert.equal(appels.at(-1).line_items[0].price_data.unit_amount, prixAttendu(id), id);
      assert.equal(appels.at(-1).metadata.produitIds, id);
    }
  } finally {
    stripeModule.creerClientStripe = creerOriginal;
    delete require.cache[cheminHandler];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }
});
