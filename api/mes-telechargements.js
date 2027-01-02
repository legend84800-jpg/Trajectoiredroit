// Accès à vie en self-service (vague 2.16) : régénère des liens de téléchargement
// signés à la demande depuis l'espace compte, plutôt que de dépendre du lien 48h
// envoyé une seule fois par email. Reçoit { accessToken } (session Supabase du front),
// vérifié serveur pour ne retourner que les achats du titulaire réel de cet email.

const PRODUITS = require("./_produits");
const { utilisateurDepuisJWT, selectionner } = require("./_supabase");
const { construireLiensTelechargement } = require("./_liens-telechargement");
const { groupeCasContrats, suggererComplements, suggererSuiteSemestre } = require("./_suggestions-post-achat");
const { offresDeduction } = require("./_deduction-pack");
const { VARIANTES } = require("./_essai-majeures");

const DUREE_LIEN_SECONDES = 15 * 60;
const EXTRAITS_PUBLICS = "https://pub-45b53167be7548aca62650d34a771b47.r2.dev/tjd/essai/majeure/";

// Les liens publics gardent leur adresse même quand la numérotation du recueil change.
const ESSAIS_MAJEURES = [
  {
    fiches: ["fiche-contrats-l2-s1"], recueil: "maj-contrats-l2-s1", nombre: 34,
    situation: "Un vendeur te ment pour te faire signer un contrat.",
    question: "Comment rédiger la règle sur le dol dans ton cas pratique ?",
    extrait: "Lire la majeure sur le dol", url: EXTRAITS_PUBLICS + "maj-contrats-l2-s1/7.pdf",
  },
  {
    fiches: ["fiche-intro-droit-l1"], recueil: "maj-intro-droit-l1", nombre: 21,
    situation: "Une loi est publiée le 10 mai. Elle ne fixe aucune date et peut s’appliquer sans autre texte.",
    question: "À partir de quel jour s’applique-t-elle ?",
    extrait: "Lire les deux majeures sur la loi et le service public", variante: "intro",
  },
  {
    fiches: ["fiche-personnes-l1"], recueil: "maj-personnes-l1", nombre: 25,
    situation: "Les parents choisissent un prénom qui risque de nuire à leur enfant.",
    question: "Qui peut décider de supprimer ce prénom ?",
    extrait: "Lire les deux majeures sur le prénom et le service public", variante: "personnes",
  },
  {
    fiches: ["fiche-penal-l2-s1", "fiche-penal-general-l1", "fiche-penal-general-l2-s1"],
    recueil: "maj-penal-l2-s1", nombre: 17,
    situation: "Un voleur prend un vélo en France puis le revend à l’étranger.",
    question: "La loi pénale française s’applique-t-elle au vol ?",
    extrait: "Lire les deux majeures sur le lieu de l’infraction et le service public", variante: "penal",
  },
  {
    fiches: ["fiche-da-l2-s1"], recueil: "maj-da-l2-s1", nombre: 70,
    question: "Comment distinguer un service public administratif d’un service public industriel et commercial ?",
    extrait: "Lire la majeure sur les deux types de services publics", url: EXTRAITS_PUBLICS + "maj-da-l2-s1/19.pdf",
  },
  {
    fiches: ["fiche-contrats-speciaux-l3"], recueil: "maj-contrats-speciaux-l3", nombre: 72,
    situation: "Un homme vend le vélo de son voisin.",
    question: "L’acheteur peut-il faire annuler la vente ?",
    extrait: "Lire la majeure sur la vente de la chose d’autrui", url: EXTRAITS_PUBLICS + "maj-contrats-speciaux-l3/8.pdf",
  },
  {
    fiches: ["fiche-societes-l3-s1"], recueil: "maj-societes-l3-s1", nombre: 65,
    question: "Les associés qui ont la majorité des voix peuvent-ils toujours imposer leur décision ?",
    extrait: "Lire les deux majeures sur les abus de majorité et de minorité", variante: "societes",
  },
];

function essaisDuCompte(ids) {
  // Les anciens packs livrent directement les PDF. Une autre édition du même
  // recueil peut aussi avoir été achetée sous un identifiant différent.
  const fichiers = new Set(ids.flatMap(id => PRODUITS[id]?.blobs || []));
  const references = ids.flatMap(id => [id, ...(PRODUITS[id]?.inclus || [])]);
  const possedes = new Set(references.map(id => PRODUITS[id]?.editionDe || id));
  const essais = new Map();
  for (const { fiches, recueil, nombre, situation, question, extrait, variante, url } of ESSAIS_MAJEURES) {
    const produit = PRODUITS[recueil];
    if (!produit || produit.venteSuspendue || !produit.prix || possedes.has(recueil)
      || fichiers.has(produit.blobs[0])) continue;
    if (variante && VARIANTES[variante]?.recueil !== recueil) continue;
    const fiche = fiches.map(id => PRODUITS[id]?.blobs[0]).find(fichier => fichiers.has(fichier));
    if (!fiche) continue;
    essais.set(fiche, { recueil, nombre, situation, question, extrait, prix: produit.prix,
      url: url || "/api/kit-essai?matiere=" + variante });
  }
  return essais;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Vary", "Origin");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Access-Control-Allow-Origin", "https://trajectoiredroit.com");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") { res.status(200).end(); return; }
  if (req.method !== "POST") { res.status(405).json({ erreur: "Méthode non autorisée" }); return; }

  let corps = req.body;
  if (typeof corps === "string") { try { corps = JSON.parse(corps); } catch { corps = {}; } }
  corps = corps || {};

  const accessToken = typeof corps.accessToken === "string" ? corps.accessToken.trim() : "";
  if (!accessToken) { res.status(401).json({ erreur: "Non connecté" }); return; }

  const downloadSecret = process.env.DOWNLOAD_SECRET;
  if (!downloadSecret) { res.status(500).json({ erreur: "Configuration manquante" }); return; }

  let utilisateur;
  try {
    utilisateur = await utilisateurDepuisJWT(accessToken);
  } catch (e) {
    console.error("mes-telechargements erreur JWT:", e.message);
    res.status(500).json({ erreur: "Erreur interne" });
    return;
  }
  if (!utilisateur || !utilisateur.email) { res.status(401).json({ erreur: "Session invalide" }); return; }

  const origin = "https://trajectoiredroit.com";

  let lignes;
  try {
    lignes = await selectionner(
      "achats",
      `email=eq.${encodeURIComponent(utilisateur.email)}&select=produit_ids,cree_le,session_id,montant&order=cree_le.desc`
    );
  } catch (e) {
    console.error("mes-telechargements erreur Supabase:", e.message);
    res.status(500).json({ erreur: "Erreur interne" });
    return;
  }

  const idsPossedes = [...new Set(lignes.flatMap((ligne) => ligne.produit_ids || []))];
  const essais = essaisDuCompte(idsPossedes);
  const proposes = new Set();
  const achats = lignes.map((ligne) => {
    const produits = (ligne.produit_ids || [])
      .map((id) => {
        const produit = PRODUITS[id];
        if (!produit) return null;
        const fichiers = construireLiensTelechargement(
          id, produit, downloadSecret, origin, DUREE_LIEN_SECONDES, { sessionId: ligne.session_id }
        );
        fichiers.forEach((fichier, index) => {
          const essai = essais.get(produit.blobs[index]);
          if (!essai || proposes.has(essai.recueil)) return;
          fichier.essaiMajeure = essai;
          proposes.add(essai.recueil);
        });
        return { id, nom: produit.nom, fichiers };
      })
      .filter(Boolean);
    return { date: ligne.cree_le, sessionId: ligne.session_id, produits };
  });

  // Depuis le 14/10/2026 : compléments calculés sur tout l'historique d'achats, et
  // code de 15 % du dernier achat s'il peut encore servir (affiché dans Mon compte).
  let suggestions = [];
  try {
    suggestions = suggererComplements(idsPossedes, 4).filter(s => !proposes.has(s.id));
  } catch (e) {
    console.error("mes-telechargements suggestions indisponibles:", e.message);
  }

  const cas = suggestions.find(s => s.id === "cas-pratique-contrats-l2-s1");
  let essaiCasContrats = null;
  if (cas) {
    // Les commandes sont classées de la plus récente à la plus ancienne.
    const premierPaiement = lignes.findLast(ligne => /^cs_live_/.test(ligne.session_id) && ligne.montant > 0);
    const groupe = groupeCasContrats(premierPaiement);
    const age = Date.now() - Date.parse(premierPaiement?.cree_le);
    if (groupe && age >= 0 && age < 7 * 24 * 60 * 60 * 1000) {
      // Retirer la carte habituelle dans les deux groupes pour éviter un doublon.
      suggestions = suggestions.filter(s => s.id !== cas.id);
      essaiCasContrats = { groupe, prix: cas.prix };
    }
  }

  let remise = null;
  const quinzeJours = 15 * 24 * 60 * 60 * 1000;
  const dernier = lignes.find((ligne) => /^cs_live_/.test(ligne.session_id || "")
    && Date.parse(ligne.cree_le) > Date.now() - quinzeJours);
  if (dernier && process.env.STRIPE_SECRET_KEY) {
    try {
      const { lireRemiseActive } = require("./_remise-post-achat");
      const { creerClientStripe } = require("./_stripe");
      const trouvee = await lireRemiseActive(dernier.session_id, creerClientStripe(process.env.STRIPE_SECRET_KEY));
      if (trouvee) remise = { code: trouvee.code, dateFin: trouvee.dateFin, expireLe: trouvee.expireLe, pourcentage: trouvee.pourcentage };
    } catch (e) {
      console.error("mes-telechargements remise indisponible:", e && e.code ? e.code : "erreur inconnue");
    }
  }

  let parrainage = null;
  if (process.env.STRIPE_SECRET_KEY) {
    try {
      const { lireParrainage } = require("./_parrainage");
      const { creerClientStripe } = require("./_stripe");
      parrainage = await lireParrainage(utilisateur.email, creerClientStripe(process.env.STRIPE_SECRET_KEY));
    } catch (e) {
      console.error("mes-telechargements parrainage indisponible:", e.code || e.name);
    }
  }

  let suiteSemestre = null;
  try {
    suiteSemestre = suggererSuiteSemestre(idsPossedes);
    if (suiteSemestre) suggestions = suggestions.filter((s) => !suiteSemestre.produits.some((p) => p.id === s.id));
  } catch (e) {
    console.error("mes-telechargements suite S2 indisponible:", e.message);
  }

  let deductions = [];
  try {
    deductions = offresDeduction(lignes).map((o) => ({
      packId: o.packId,
      nomCourt: o.nomCourt,
      prixPack: o.prixPack,
      deduction: o.deduction,
      prixFinal: o.prixFinal,
      produitsDeduits: o.produitsDeduits.map((p) => p.nom),
    }));
  } catch (e) {
    console.error("mes-telechargements déduction indisponible:", e.message);
  }

  res.status(200).json({ achats, suggestions, remise, parrainage, deductions, suiteSemestre, essaiCasContrats });
};
