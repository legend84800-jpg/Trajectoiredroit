// Génération des liens de téléchargement signés (HMAC), partagée entre le webhook Stripe
// (liens 48h envoyés par email) et api/mes-telechargements.js (liens courts régénérés à la
// demande depuis l'espace compte, pour un accès "à vie" réel sans lien permanent qui pourrait fuiter).

const crypto = require("crypto");
const PRODUITS = require("./_produits");

// Les fichiers des packs viennent de produits vendus séparément. On reprend
// leur nom dans les boutons pour distinguer chaque ressource du pack.
const PRODUITS_PAR_FICHIER = new Map();
for (const [id, produit] of Object.entries(PRODUITS)) {
  if (id.startsWith("pack-")) continue;
  for (const fichier of produit.blobs) {
    PRODUITS_PAR_FICHIER.set(fichier, produit);
  }
}

function genererToken(produitId, blobIndex, expiry, secret, sessionId = "") {
  const message = sessionId
    ? `${produitId}|${blobIndex}|${expiry}|${sessionId}`
    : `${produitId}|${blobIndex}|${expiry}`;
  return crypto.createHmac("sha256", secret).update(message).digest("hex");
}

function genererJetonPersonnalisation({
  produitId,
  blobIndex,
  expiry,
  sessionId,
  sourceUrl,
  nomProduit,
  nomFichier,
}, secret) {
  const message = [
    "pdf-personnalise-v2",
    produitId,
    String(blobIndex),
    String(expiry),
    sessionId,
    sourceUrl,
    nomProduit,
    nomFichier,
  ].join("|");
  return crypto.createHmac("sha256", secret).update(message).digest("hex");
}

// Le libellé du fichier principal dépend de la famille de produit (identifiée
// par le préfixe de son nom), faute de quoi le nom de fichier brut fuitait
// dans l'email du client (ex: "fiche da l2 s1" au lieu de "la fiche complète").
function libelleFichierPrincipal(nomProduit) {
  if (nomProduit.startsWith("Cours complet")) return "le cours complet";
  if (nomProduit.startsWith("Majeures préparées")) return "les majeures préparées";
  if (nomProduit.startsWith("Fiche complète")) return "la fiche complète";
  if (nomProduit.startsWith("Fiches d'arrêt")) return "les fiches d'arrêt";
  if (nomProduit.startsWith("Pack")) return "le pack";
  return "le PDF principal";
}

function libelleAnnexe(brut, suffixes) {
  if (brut.endsWith("-textes-des-arrets")) return "les textes des arrêts";
  if (brut === "fiche-arret-penal-plan-l1s2") return "le plan de droit pénal général L2";
  const planSemestre = brut.match(/-plan-(l[123])s([12])$/i);
  if (planSemestre) return `le plan ${planSemestre[1].toUpperCase()} S${planSemestre[2]}`;
  const segments = brut.split("-");
  return suffixes[segments.slice(-2).join("-")] || suffixes[segments[segments.length - 1]];
}

function construireLiensTelechargement(
  produitId,
  produit,
  secret,
  origin,
  dureeSecondes,
  { sessionId = "" } = {}
) {
  const suffixes = {
    flashcards: "les flashcards",
    qcm: "le QCM",
    anki: "le deck Anki",
    cartesmentales: "la carte mentale",
    plan: "le plan",
    "plan-general": "le plan de droit pénal général",
    exercice: "l’exercice",
    "seance-1": "le replay séance 1",
    "seance-2": "le replay séance 2",
    "seance-3": "le replay séance 3",
  };
  // Une vidéo se regarde en place (lecteur intégré), pas en téléchargement ponctuel :
  // le lien doit rester valide le temps de tout un visionnage, jamais seulement 15 minutes,
  // faute de quoi le lecteur perd l'accès en pleine lecture dès qu'il cherche à avancer/reculer.
  const DUREE_MIN_VIDEO_SECONDES = 6 * 60 * 60;
  const coursParNomDeLecon = new Map();
  return produit.blobs.map((blobUrl, i) => {
    const estVideo = /\.mp4$/i.test(blobUrl);
    const estAudio = /\.m4a$/i.test(blobUrl);
    const dureeEffective = estVideo || estAudio ? Math.max(dureeSecondes, DUREE_MIN_VIDEO_SECONDES) : dureeSecondes;
    const expiry = Math.floor(Date.now() / 1000) + dureeEffective;
    const sig = genererToken(produitId, i, expiry, secret, sessionId);
    const sessionParam = sessionId ? `&sid=${encodeURIComponent(sessionId)}` : "";
    const url = `${origin}/api/telecharger?id=${encodeURIComponent(produitId)}&b=${i}&exp=${expiry}&sig=${sig}${sessionParam}`;
    const brut = blobUrl.split("/").pop().replace(/\.(pdf|apkg|mp4|m4a)$/i, "");
    const annexe = libelleAnnexe(brut, suffixes);
    let nom = annexe || libelleFichierPrincipal(produit.nom);
    const composant = produit.blobsMeta && produit.blobsMeta[i];
    if (composant && composant.libelle) {
      nom = composant.libelle;
    } else if (composant) {
      nom = annexe ? `${composant.nom} · ${annexe}` : composant.nom;
    } else if (produitId.startsWith("pack-") && !produitId.startsWith("pack-flashcards-qcm-")) {
      const produitSource = PRODUITS_PAR_FICHIER.get(blobUrl);
      if (produitSource) {
        nom = annexe ? `${produitSource.nom} · ${annexe}` : produitSource.nom;
      }
    }
    if (produitId.startsWith("pack-flashcards-qcm-")) {
      const match = blobUrl.match(/\/(flashcards-qcm-[a-z0-9-]+)-(flashcards|qcm|anki)\.(?:pdf|apkg)$/i);
      const matiere = match && PRODUITS[match[1]];
      if (matiere) {
        const format = match[2] === "qcm" ? "le QCM corrigé" : suffixes[match[2]];
        nom = `${format} · ${matiere.nom.replace(/^Flashcards(?: \+ QCM)? /, "")}`;
      }
    }
    if ((estVideo || estAudio) && composant?.nom?.startsWith("Podcasts et vidéos ")) {
      const premierCours = coursParNomDeLecon.get(nom);
      if (premierCours && premierCours !== composant.nom) {
        const matiere = composant.nom.replace(/^Podcasts et vidéos /, "");
        nom = `${matiere} · ${nom}`;
      } else {
        coursParNomDeLecon.set(nom, composant.nom);
      }
    }
    const type = estVideo ? "video" : estAudio ? "audio" : "pdf";
    return {
      nom, url, type,
      ...(/\.apkg$/i.test(blobUrl) ? { format: "apkg" } : {}),
      ...(composant ? { groupe: composant.nom } : {}),
    };
  });
}

module.exports = {
  genererToken,
  genererJetonPersonnalisation,
  libelleFichierPrincipal,
  construireLiensTelechargement,
};
