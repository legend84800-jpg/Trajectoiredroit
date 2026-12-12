const test = require("node:test");
const assert = require("node:assert/strict");
const { lireCadeauEleve, codeCadeauEleve, PRODUITS_STRIPE_CADEAUX } = require("../api/_cadeau-eleve");

const PROMO = { id: "promo_cleophee_test", code: "CLEOPHEE", active: true, max_redemptions: 1, times_redeemed: 0 };

test("Cléophée peut choisir un seul produit jusqu'à 20 euros", () => {
  for (const prix of [0, 999, 1499, 1999, 2000]) {
    assert.equal(lireCadeauEleve({ code: " cleophee ", produitId: "fiche" }, { fiche: { prix } }).code, "CLEOPHEE");
  }
  const produits = { a: { prix: 999 }, b: { prix: 999 }, grand: { prix: 2001 }, suspendu: { prix: 1499, venteSuspendue: true } };
  for (const choix of [
    { produitId: "grand" }, { produitId: "inconnu" }, { produitId: "suspendu" },
    { produitIds: ["a", "b"] }, { produitId: "a", bumpId: "b" },
    { produitId: "a", mode: "subscription" }, { produitId: "a", echeances: 2 },
    { produitId: "a", type: "portalis_recharge" },
  ]) assert.equal(lireCadeauEleve({ code: "CLEOPHEE", ...choix }, produits).code, "cadeau_ineligible");
  for (const code of ["POSTA-12345678", "constructor", "__proto__", null]) assert.equal(codeCadeauEleve(code), "");
});

async function avecStripe(operation, { promo = PROMO, erreurCreation = null, montant = 0 } = {}) {
  const moduleStripe = require("../api/_stripe");
  const original = moduleStripe.creerClientStripe;
  const creations = [];
  const recherches = [];
  moduleStripe.creerClientStripe = () => ({
    promotionCodes: { list: async (params) => { recherches.push(params); return { data: promo ? [promo] : [] }; } },
    checkout: { sessions: { create: async (params) => {
      creations.push(params);
      if (erreurCreation) throw erreurCreation;
      return { id: "cs_test_cleophee", url: "https://checkout.stripe.com/test", amount_total: montant };
    } } },
  });
  const chemin = require.resolve("../api/create-checkout");
  delete require.cache[chemin];
  const handler = require("../api/create-checkout");
  const cle = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  const creer = async (body) => {
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this; }, json(value) { this.payload = value; return this; } };
    await handler({ method: "POST", body: { code: "CLEOPHEE", attemptId: "cleophee-test-20261028", ...body } }, res);
    return res;
  };
  try { await operation({ creer, creations, recherches }); }
  finally {
    moduleStripe.creerClientStripe = original;
    delete require.cache[chemin];
    if (cle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = cle;
  }
}

test("le code de Cléophée applique son propre coupon et garde le vrai produit pour la livraison", async () => {
  await avecStripe(async ({ creer, creations, recherches }) => {
    for (const choix of [{ produitId: "fiche-da-l2-s1" }, { produitIds: ["fiche-da-l2-s1"] }]) {
      assert.equal((await creer(choix)).statusCode, 200);
    }
    for (const params of creations) {
      assert.equal(params.line_items.length, 1);
      assert.equal(params.line_items[0].price_data.product, PRODUITS_STRIPE_CADEAUX.CLEOPHEE);
      assert.equal(params.line_items[0].price_data.unit_amount, 1499);
      assert.deepEqual(params.discounts, [{ promotion_code: PROMO.id }]);
      assert.equal(params.metadata.produitIds, "fiche-da-l2-s1");
      assert.equal(params.metadata.codePromoLien, "CLEOPHEE");
      assert.equal(params.allow_promotion_codes, undefined);
    }
    assert.deepEqual(recherches.map(r => r.code), ["CLEOPHEE", "CLEOPHEE"]);
  });
});

for (const [nom, promo] of [
  ["absent", null], ["utilisé", { ...PROMO, times_redeemed: 1 }],
  ["inactif", { ...PROMO, active: false }], ["expiré", { ...PROMO, expires_at: 1 }],
]) test(`un cadeau ${nom} refuse de créer une commande payante`, async () => {
  await avecStripe(async ({ creer, creations }) => {
    assert.equal((await creer({ produitId: "fiche-da-l2-s1" })).statusCode, 400);
    assert.equal(creations.length, 0);
  }, { promo });
});

test("si le cadeau est utilisé entre la vérification et la création, aucun paiement sans remise n'est proposé", async () => {
  await avecStripe(async ({ creer, creations }) => {
    assert.equal((await creer({ produitId: "fiche-da-l2-s1" })).statusCode, 502);
    assert.equal(creations.length, 1);
  }, { erreurCreation: { type: "StripeInvalidRequestError", code: "promotion_code_max_redemptions_exceeded" } });
});

const CODE_TEST_CADEAU_15 = "CADEAU15-0123456789ABCDEF0123";
const PROMO_CADEAU_15 = { ...PROMO, id: "promo_cadeau_15_test", code: CODE_TEST_CADEAU_15 };

test("le lien cadeau de 15 euros accepte un seul produit et inclut le prix de 15 euros", () => {
  const produits = {
    fiche: { prix: 1499 },
    plafond: { prix: 1500 },
    tropCher: { prix: 1501 },
  };
  const code = CODE_TEST_CADEAU_15.toLowerCase();
  for (const id of ["fiche", "plafond"]) {
    assert.equal(lireCadeauEleve({ code, produitId: id }, produits).id, id);
  }
  for (const choix of [
    { produitId: "tropCher" },
    { produitIds: ["fiche", "plafond"] },
    { produitId: "fiche", bumpId: "plafond" },
    { produitId: "fiche", mode: "subscription" },
  ]) {
    assert.equal(lireCadeauEleve({ code, ...choix }, produits).code, "cadeau_ineligible");
  }
});

test("le lien cadeau de 15 euros applique la remise et garde le produit choisi pour la livraison", async () => {
  await avecStripe(async ({ creer, creations }) => {
    for (const choix of [{ produitId: "fiche-da-l2-s1" }, { produitIds: ["fiche-da-l2-s1"] }]) {
      assert.equal((await creer({ ...choix, code: CODE_TEST_CADEAU_15 })).statusCode, 200);
    }
    for (const params of creations) {
      assert.equal(params.line_items.length, 1);
      assert.equal(params.line_items[0].price_data.product, PRODUITS_STRIPE_CADEAUX.CLEOPHEE);
      assert.deepEqual(params.discounts, [{ promotion_code: PROMO_CADEAU_15.id }]);
      assert.equal(params.metadata.produitIds, "fiche-da-l2-s1");
    }
  }, { promo: PROMO_CADEAU_15 });
});

test("le lien cadeau de 15 euros ne renvoie aucune adresse Stripe si le total est payant", async () => {
  await avecStripe(async ({ creer, creations }) => {
    const res = await creer({ code: CODE_TEST_CADEAU_15, produitId: "fiche-da-l2-s1" });
    assert.equal(res.statusCode, 502);
    assert.equal(res.payload.url, undefined);
    assert.equal(creations.length, 1);
  }, { promo: PROMO_CADEAU_15, montant: 1499 });
});

test("le cadeau mémorisé trop bas laisse acheter un pack seul au prix affiché", async () => {
  await avecStripe(async ({ creer, creations, recherches }) => {
    for (const [produit, montant] of [["pack-l1-revision", 8700], ["pack-partiel-l1-s1", 6990]]) {
      for (const choix of [{ produitId: produit }, { produitIds: [produit] }]) {
        const res = await creer({
          ...choix, code: CODE_TEST_CADEAU_15, internalTest: true, prixAfficheSansCadeauMemorise: montant,
        });
        assert.equal(res.statusCode, 200);
        const session = creations.at(-1);
        assert.equal(session.metadata.produitIds, produit);
        assert.equal(session.metadata.codePromoLien, undefined);
        assert.equal(session.discounts, undefined);
        assert.equal(session.line_items[0].price_data.unit_amount, montant);
        assert.ok(session.line_items[0].price_data.product_data);
      }
    }
    assert.equal(creations.length, 4);
    assert.equal(recherches.length, 0);
  }, { promo: PROMO_CADEAU_15 });
});

test("le repli garde le plafond cadeau et exige le prix du pack seul", async () => {
  await avecStripe(async ({ creer, creations, recherches }) => {
    for (const choix of [
      { produitId: "pack-l1-revision" },
      { produitId: "pack-l1-revision", prixAfficheSansCadeauMemorise: 1499 },
      { produitId: "pack-l1-revision", prixAfficheSansCadeauMemorise: "8700" },
      { produitId: "pack-l1-revision", prixAfficheSansCadeauMemorise: 8700, echeances: 2 },
      { produitIds: ["pack-l1-revision", "fiche-da-l2-s1"], prixAfficheSansCadeauMemorise: 8700 },
    ]) {
      const res = await creer({ ...choix, code: CODE_TEST_CADEAU_15, internalTest: true });
      assert.equal(res.statusCode, 400);
      assert.equal(res.payload.code, "cadeau_ineligible");
    }
    assert.equal(recherches.length, 0);
    const fiche = await creer({
      produitId: "fiche-da-l2-s1", code: CODE_TEST_CADEAU_15, internalTest: true,
      prixAfficheSansCadeauMemorise: 1499,
    });
    assert.equal(fiche.statusCode, 200);
    assert.equal(creations.length, 1);
    assert.deepEqual(creations[0].discounts, [{ promotion_code: PROMO_CADEAU_15.id }]);
  }, { promo: PROMO_CADEAU_15 });
});

test("le prix affiché tient compte d'une offre active pour le pack", () => {
  const produits = { "pack-test": { prix: 8700 } };
  const offre = { taux: 15, prix_ronds_centimes: { 8700: 7400 } };
  const corps = { code: CODE_TEST_CADEAU_15, produitId: "pack-test" };
  assert.equal(lireCadeauEleve({ ...corps, prixAfficheSansCadeauMemorise: 8700 }, produits, offre).code, "cadeau_ineligible");
  assert.equal(lireCadeauEleve({ ...corps, prixAfficheSansCadeauMemorise: 7400 }, produits, offre).ignorerCode, true);
});

test("la reprise suit le prix accepté et se rattache au refus initial", async (t) => {
  const supabase = require("../api/_supabase");
  const mesures = new Map();
  t.mock.method(supabase, "insererSiAbsent", async (table, ligne, cle) => {
    assert.equal(table, "tentatives_paiement");
    assert.equal(cle, "attempt_id");
    if (!mesures.has(ligne.attempt_id)) mesures.set(ligne.attempt_id, ligne);
  });
  await avecStripe(async ({ creer, creations }) => {
    const corps = {
      produitId: "pack-l1-revision", code: CODE_TEST_CADEAU_15, internalTest: true,
      pageActuelle: "sujets-droit-constitutionnel-l1.html#offre", emplacement: "haut",
    };
    const tentativeInitiale = "premier-clic-cadeau-20261212";
    const refus = await creer({ ...corps, attemptId: tentativeInitiale });
    assert.equal(refus.statusCode, 400);
    assert.deepEqual(refus.payload.repriseCadeau, { prixCentimes: 8700, plafondCentimes: 1500 });
    assert.equal(creations.length, 0);
    assert.equal(mesures.get(tentativeInitiale).motif_refus_cadeau, "cadeau_ineligible");

    const prixChange = await creer({
      ...corps, attemptId: "reprise-prix-perime-20261212",
      repriseCadeau: { tentativeInitiale, prixCentimes: 8699 },
    });
    assert.equal(prixChange.statusCode, 400);
    assert.equal(prixChange.payload.repriseCadeau.prixCentimes, 8700);
    assert.equal(creations.length, 0);

    const attemptId = "reprise-confirmee-20261212";
    const accord = {
      ...corps, attemptId, repriseCadeau: { tentativeInitiale, prixCentimes: 8700 },
    };
    assert.equal((await creer(accord)).statusCode, 200);
    assert.equal(creations[0].line_items[0].price_data.unit_amount, 8700);
    assert.equal(creations[0].discounts, undefined);
    assert.equal(mesures.get(attemptId).reprise_de, tentativeInitiale);
    assert.equal(mesures.get(attemptId).page, "sujets-droit-constitutionnel-l1.html");
    assert.equal(mesures.get(attemptId).test_interne, true);
    assert.equal(mesures.get(attemptId).cadeau_ecarte, true);
    assert.equal(Object.hasOwn(mesures.get(attemptId), "code"), false);
  }, { promo: PROMO_CADEAU_15 });
});
