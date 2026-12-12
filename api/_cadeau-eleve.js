const PRODUITS_STRIPE_CADEAUX = Object.freeze({
  MATHILDE: "prod_tjd_cadeau_mathilde_20",
  CLEOPHEE: "prod_tjd_cadeau_cleophee_20",
});
const MAXIMUM_CENTIMES = 2000;
const MAXIMUM_CADEAU_15_CENTIMES = 1500;
const CODE_CADEAU_15 = /^CADEAU15-[A-F0-9]{20}$/i;
// Ce produit Stripe affiche le libellé commun « Produit offert par Julien ».
const PRODUIT_STRIPE_CADEAU_15 = PRODUITS_STRIPE_CADEAUX.CLEOPHEE;

const { prixOffrePartiels } = require("./_offre-partiels");

function codeCadeauEleve(valeur) {
  const code = typeof valeur === "string" ? valeur.trim().toUpperCase() : "";
  return Object.hasOwn(PRODUITS_STRIPE_CADEAUX, code) || CODE_CADEAU_15.test(code) ? code : "";
}

function lireCadeauEleve(corps, produits, offre) {
  const code = codeCadeauEleve(corps.code);
  if (!code) {
    return corps.repriseCadeau ? { erreur: "Reprise du paiement indisponible.", code: "cadeau_reprise_invalide" } : null;
  }
  const ids = Array.isArray(corps.produitIds)
    ? corps.produitIds
    : [corps.produitId, corps.bumpId].filter(Boolean);
  const uniques = [...new Set(ids.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()))];
  const produit = uniques.length === 1 ? produits[uniques[0]] : null;
  const cadeau15 = CODE_CADEAU_15.test(code);
  const plafond = cadeau15 ? MAXIMUM_CADEAU_15_CENTIMES : MAXIMUM_CENTIMES;
  let reprise;
  if (ids.length === 1 && uniques[0]?.startsWith("pack-") && !produit?.venteSuspendue
    && Number.isInteger(produit?.prix) && produit.prix > plafond
    && !corps.bumpId && !corps.echeances && !corps.mode && !corps.type
    && !corps.cadeauEmail && !corps.deductionPack) {
    const prix = offre ? prixOffrePartiels(produit.prix, offre) : produit.prix;
    const prixAccepte = corps.repriseCadeau ? corps.repriseCadeau.prixCentimes : corps.prixAfficheSansCadeauMemorise;
    if (prix > 0 && prixAccepte === prix) return { ignorerCode: true };
    if (prix > 0) reprise = { prixCentimes: prix, plafondCentimes: plafond };
  }

  if (corps.repriseCadeau || !produit || produit.venteSuspendue || !Number.isInteger(produit.prix)
    || produit.prix < 0 || produit.prix > plafond || corps.echeances
    || corps.mode === "subscription" || corps.type) {
    const erreur = cadeau15
      ? "Choisis un seul produit dont le prix est de 15 € maximum."
      : `Le code ${code} offre un seul produit par commande, jusqu’à 20 €.`;
    return { erreur, code: "cadeau_ineligible", ...(reprise && { repriseCadeau: reprise }) };
  }
  return { produit, id: uniques[0], code };
}

function avecProduitCadeauEleve(params, produit, code) {
  const ligne = params.line_items[0];
  const { product_data, ...prix } = ligne.price_data;
  const produitStripe = PRODUITS_STRIPE_CADEAUX[code] ?? PRODUIT_STRIPE_CADEAU_15;
  return {
    ...params,
    line_items: [{ ...ligne, price_data: { ...prix, product: produitStripe } }],
    custom_text: {
      ...params.custom_text,
      submit: { message: `Tu as choisi « ${produit.nom} ». Vérifie ton adresse email, car tes fichiers y sont envoyés juste après la confirmation.` },
    },
  };
}

module.exports = { CODE_CADEAU_15, PRODUITS_STRIPE_CADEAUX, codeCadeauEleve, lireCadeauEleve, avecProduitCadeauEleve };
