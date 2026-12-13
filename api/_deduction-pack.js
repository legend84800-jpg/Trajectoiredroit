// Déduction du premier achat sur le pack de la matière (test A4 du 10/12/2026).
// Un acheteur qui possède déjà un support contenu dans le pack paie seulement la
// différence entre le prix du pack et ce qu'il a réellement payé pour ce support.
// Le test a commencé le 10/12/2026 sur le droit administratif L2. Le 13/12/2026,
// Julien l'étend à tous les packs matière en vente.
// La déduction ne se cumule avec aucun code promo et ne peut servir qu'une fois,
// puisqu'un acheteur qui possède déjà le pack ne reçoit plus l'offre.
const PRODUITS = require("./_produits");

const PACKS_AVEC_DEDUCTION = new Set(
  Object.keys(PRODUITS).filter((id) => /^pack-matiere-/.test(id) && !PRODUITS[id].venteSuspendue)
);
// Le pack garde un prix plancher : il apporte toujours des fichiers en plus
// (cas pratiques corrigés, fiches d'arrêt, QCM), même après deux fiches achetées.
const PRIX_MINIMUM_CENTIMES = 999;

function fichiersDe(id) {
  const produit = PRODUITS[id];
  return produit && Array.isArray(produit.blobs) ? produit.blobs : [];
}

// Un support compte s'il est entièrement contenu dans le pack.
function contenuDansPack(id, fichiersPack) {
  const fichiers = fichiersDe(id);
  return fichiers.length > 0 && fichiers.every((f) => fichiersPack.has(f));
}

function centimes(montant) {
  const valeur = Number.parseFloat(montant);
  return Number.isFinite(valeur) && valeur > 0 ? Math.round(valeur * 100) : 0;
}

// lignes : achats Supabase { produit_ids, montant, session_id }.
// Retourne null quand l'offre ne s'applique pas.
function calculerDeduction(packId, lignes) {
  if (!PACKS_AVEC_DEDUCTION.has(packId)) return null;
  const pack = PRODUITS[packId];
  if (!pack || pack.venteSuspendue || !Array.isArray(pack.blobs)) return null;
  const fichiersPack = new Set(pack.blobs);
  const achats = Array.isArray(lignes) ? lignes : [];
  if (achats.some((l) => (l.produit_ids || []).includes(packId))) return null;

  let deduction = 0;
  const produitsDeduits = [];
  for (const ligne of achats) {
    // Seuls les paiements réels comptent : un cadeau ou un test vaut zéro.
    if (!/^cs_live_/.test(ligne.session_id || "")) continue;
    const ids = (ligne.produit_ids || []).filter((id) => PRODUITS[id]);
    const contenus = ids.filter((id) => contenuDansPack(id, fichiersPack));
    if (!contenus.length) continue;
    const paye = centimes(ligne.montant);
    if (!paye) continue;
    // Panier mixte : on répartit le montant payé au prorata des prix du catalogue.
    const totalCatalogue = ids.reduce((s, id) => s + (PRODUITS[id].prix || 0), 0);
    const partCatalogue = contenus.reduce((s, id) => s + (PRODUITS[id].prix || 0), 0);
    const part = contenus.length === ids.length || !totalCatalogue
      ? paye
      : Math.round(paye * partCatalogue / totalCatalogue);
    deduction += part;
    for (const id of contenus) produitsDeduits.push({ id, nom: PRODUITS[id].nom });
  }
  if (!deduction) return null;
  const prixFinal = Math.max(PRIX_MINIMUM_CENTIMES, pack.prix - deduction);
  const deductionAppliquee = pack.prix - prixFinal;
  if (deductionAppliquee <= 0) return null;
  return {
    packId,
    nom: pack.nom,
    // « le pack Droit administratif L2 », pour la phrase affichée dans Mon compte.
    nomCourt: "le pack " + pack.nom.replace(/^Pack /, "").replace(/ complet.*$/, "").replace(/ \(.*$/, ""),
    prixPack: pack.prix,
    deduction: deductionAppliquee,
    prixFinal,
    produitsDeduits,
  };
}

// Pour Mon compte : les offres de déduction qui s'appliquent à l'acheteur, la plus
// forte en premier, puisque Mon compte affiche la première.
function offresDeduction(lignes) {
  return [...PACKS_AVEC_DEDUCTION]
    .map((packId) => calculerDeduction(packId, lignes))
    .filter(Boolean)
    .sort((a, b) => b.deduction - a.deduction);
}

module.exports = { calculerDeduction, offresDeduction, PACKS_AVEC_DEDUCTION, PRIX_MINIMUM_CENTIMES };
