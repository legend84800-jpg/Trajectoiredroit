const test = require("node:test");
const assert = require("node:assert/strict");
const { fixerHorlogePaiement } = require("../test-support/horloge-paiement");
const fs = require("node:fs");
const path = require("node:path");
const PRODUITS = require("../api/_produits");
const { IMAGES_PRODUITS, avecImagesProduits } = require("../api/_images-produits");

const VENDUS = Object.entries(PRODUITS).filter(([, p]) => p.prix > 0 && !p.venteSuspendue);

async function capturerCheckout(executer) {
  const stripe = require("../api/_stripe");
  const supabase = require("../api/_supabase");
  const creerOriginal = stripe.creerClientStripe;
  const selectionnerOriginal = supabase.selectionner;
  const ancienneCle = process.env.STRIPE_SECRET_KEY;
  const chemin = require.resolve("../api/create-checkout");
  const appels = [];
  stripe.creerClientStripe = () => ({ checkout: { sessions: { create: async (params, options) => {
    appels.push({ params, options });
    return { id: "cs_test_images", url: "https://checkout.stripe.com/c/pay/test" };
  } } } });
  supabase.selectionner = async () => [];
  process.env.STRIPE_SECRET_KEY = "sk_test_factice";
  delete require.cache[chemin];
  const handler = require(chemin);
  const envoyer = async (body) => {
    const res = {
      statusCode: 200,
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.payload = payload; return this; },
    };
    await handler({ method: "POST", body: {
      internalTest: true,
      attemptId: "images-1234567890123456",
      ...body,
    } }, res);
    assert.equal(res.statusCode, 200, JSON.stringify(body));
    const params = appels.at(-1).params;
    if (body.produitId === "stage-methode") {
      assert.equal(params.custom_fields, undefined, "le stage conserve son parcours sans champ d'emails");
      return params;
    }
    assert.equal(params.custom_fields, undefined, "les coordonnées natives Stripe suffisent au paiement");
    assert.equal(params.consent_collection, undefined, "le choix commercial se fait après paiement");
    return params;
  };
  try {
    await executer(envoyer, appels);
  } finally {
    stripe.creerClientStripe = creerOriginal;
    supabase.selectionner = selectionnerOriginal;
    delete require.cache[chemin];
    if (ancienneCle === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = ancienneCle;
  }
}

test("chaque produit payant possède un visuel existant sur le domaine du site", () => {
  const attendus = Object.entries(PRODUITS).filter(([, p]) => p.prix > 0).map(([id]) => id);
  assert.deepEqual(Object.keys(IMAGES_PRODUITS).sort(), attendus.sort());
  for (const [id, image] of Object.entries(IMAGES_PRODUITS)) {
    const url = new URL(image);
    assert.equal(url.origin, "https://trajectoiredroit.com", id);
    const fichier = path.join(__dirname, "..", decodeURIComponent(url.pathname));
    assert.ok(fs.statSync(fichier).size > 0, id);
    assert.match(url.pathname, /\.(webp|jpg|png)$/, id);
  }
});

test("l'ajout du visuel conserve tous les autres paramètres et le tableau reçu", () => {
  const params = {
    mode: "payment", metadata: { produitIds: "fiche-da-l2-s1" },
    line_items: [{ price_data: {
      currency: "eur", unit_amount: 1499,
      product_data: { name: "Fiche", description: "Description existante", metadata: { exemple: "1" } },
    }, quantity: 1 }],
    success_url: "https://trajectoiredroit.com/merci-achat.html",
  };
  const avant = structuredClone(params);
  const apres = avecImagesProduits(params);
  assert.deepEqual(apres.line_items[0].price_data.product_data.images, [IMAGES_PRODUITS["fiche-da-l2-s1"]]);
  delete apres.line_items[0].price_data.product_data.images;
  assert.deepEqual(apres, avant);
  assert.deepEqual(params, avant);
});

test("les deux fiches aux anciens identifiants et les majeures ont la bonne couverture", () => {
  for (const [id] of VENDUS) {
    if (id.startsWith("maj-")) assert.match(IMAGES_PRODUITS[id], /\/assets\/majeures\//, id);
    if (id.startsWith("cours-fiche-")) assert.match(IMAGES_PRODUITS[id], /\/assets\/covers\/fiche-/, id);
  }
});

test("chaque offre en vente transmet son visuel, son prix et son libellé de paiement", async (t) => {
  fixerHorlogePaiement(t);
  const nomsPartages = {
    "fiche-penal-general-l1": "Fiche complète de droit pénal général",
    "maj-penal-l2-s1": "Majeures préparées de droit pénal général · L’infraction et la responsabilité pénale",
    "maj-penal-l2-s2": "Majeures préparées de droit pénal général · L’infraction, la responsabilité pénale et les peines",
    "cas-pratique-penal-general-l1": "Cas pratiques corrigés de droit pénal général",
    "flashcards-qcm-penal-general-l1": "Flashcards + QCM de droit pénal général",
    "fiche-commercial-l3-s1": "Fiche complète Droit commercial",
    "maj-commercial-l3-s1": "Majeures préparées Droit commercial",
    "cas-pratique-commercial-l3-s1": "Cas pratiques corrigés Droit commercial",
  };
  await capturerCheckout(async (envoyer) => {
    for (const [id, p] of VENDUS) {
      const params = await envoyer({ produitId: id });
      const ligne = params.line_items[0];
      assert.deepEqual(ligne.price_data.product_data.images, [IMAGES_PRODUITS[id]], id);
      assert.equal(ligne.price_data.product_data.name, nomsPartages[id] || p.nom, id);
      assert.equal(ligne.price_data.unit_amount, p.prix, id);
      assert.equal(ligne.price_data.currency, "eur", id);
      assert.equal(ligne.quantity, 1, id);
      assert.equal(params.mode, "payment", id);
    }
  });
});

test("le panier et l'ajout d'un second produit gardent une image par article", async () => {
  await capturerCheckout(async (envoyer) => {
    const ids = ["fiche-da-l2-s1", "maj-penal-l2-s1", "flashcards-qcm-da-l2-s1", "pack-l1-revision"];
    const panier = await envoyer({ produitIds: [...ids, ids[0]] });
    assert.equal(panier.line_items.length, ids.length);
    for (const [i, id] of ids.entries()) {
      assert.deepEqual(panier.line_items[i].price_data.product_data.images, [IMAGES_PRODUITS[id]]);
      assert.equal(panier.line_items[i].price_data.unit_amount, PRODUITS[id].prix);
    }
    const ajout = await envoyer({ produitId: "fiche-da-l2-s1", bumpId: "fiche-da-l2-s2" });
    assert.equal(ajout.line_items.length, 2);
    assert.deepEqual(ajout.line_items.map((l) => l.price_data.product_data.images), [
      [IMAGES_PRODUITS["fiche-da-l2-s1"]], [IMAGES_PRODUITS["fiche-da-l2-s2"]],
    ]);
  });
});

test("les Packs Ultra conservent leur couverture en cadeau et en deux ou trois fois", async (t) => {
  fixerHorlogePaiement(t);
  await capturerCheckout(async (envoyer) => {
    for (const [id, p] of VENDUS.filter(([id]) => id.startsWith("pack-ultra-"))) {
      for (const echeances of [1, 2, 3]) {
        for (const cadeau of [false, true]) {
          const params = await envoyer({
            produitId: id, echeances,
            ...(cadeau ? { cadeauEmail: "etudiant@example.com", cadeauPrenom: "Camille" } : {}),
          });
          const ligne = params.line_items[0].price_data;
          assert.deepEqual(ligne.product_data.images, [IMAGES_PRODUITS[id]], `${id}/${echeances}/${cadeau}`);
          assert.equal(ligne.unit_amount, echeances === 1 ? p.prix : Math.floor(p.prix / echeances));
          assert.equal(params.mode, echeances === 1 ? "payment" : "subscription");
          if (cadeau) assert.equal(params.metadata.cadeauEmail, "etudiant@example.com");
        }
      }
    }
  });
});
