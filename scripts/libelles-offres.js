const PRODUITS = require("../api/_produits");
const { reperesIdentifiant } = require("./reperes-produits");

const APERCUS_L2_ET_L3 = new Set(["fiche-commercial-l3-s1", "maj-commercial-l3-s1"]);

function niveauMajeures(id) {
  if (!id.startsWith('maj-')) return '';
  const { niveau, periode } = reperesIdentifiant(id);
  return [niveau, /^S[12]$/.test(periode) ? periode : null].filter(Boolean).join(' ');
}

// Libellés de présentation uniquement, sans modifier les identifiants ni les achats.
function libelleApercu(id) {
  const nom = PRODUITS[id]?.nom;
  const format = nom?.match(/^(Fiche complète|Cours complet|Majeures préparées) /)?.[1];
  if (!format) return null;
  const contenu = nom.slice(format.length + 1).match(/^(.*?) (L[123])(?: (S[12]))?$/);
  if (!contenu) return null;
  const niveau = APERCUS_L2_ET_L3.has(id)
    ? "L2 et/ou L3"
    : [contenu[2], contenu[3]].filter(Boolean).join(" ");
  return `${contenu[1]} · ${niveau} · ${format}`;
}

function presentationPackMatiere(matiere) {
  const id = matiere.packMatiere.id;
  const produit = PRODUITS[id];
  if (!produit) throw new Error(`Pack inconnu, ${id}`);
  const fichiers = produit.blobs.map((url) => url.split("/").pop());
  const fiches = fichiers.filter((f) => /^fiche-.*\.pdf$/.test(f) && !/-plan|cartesmentales|^fiche-arret/.test(f));
  const double = fiches.length === 2;
  const nom = produit.nom.replace(/ complet.*$/, "").replace(/ (L[123])$/, " · $1");
  const ficheNom = PRODUITS[fiches[0]?.replace(/\.pdf$/, "")]?.nom;
  const semestre = double ? "S1 + S2" : ficheNom?.match(/ S([12])$/)?.[1];
  const titre = `${nom}${double ? ` ${semestre}` : semestre ? ` S${semestre}` : ""}`;
  let description;
  if (id === "pack-matiere-constit-l1") {
    description = "Le pack contient les fiches S1 et S2 avec leurs flashcards et QCM. Tu reçois aussi les fiches d'arrêt et deux dissertations corrigées.";
  } else if (double) {
    description = `Le pack contient les fiches S1 et S2 avec leurs flashcards et QCM. Tu reçois aussi les majeures préparées, les cas pratiques corrigés et les fiches d'arrêt.`;
  } else {
    description = "Le pack contient la fiche complète et les flashcards avec QCM. Tu reçois aussi les majeures préparées, les cas pratiques corrigés et les fiches d'arrêt.";
  }
  return { titre, description };
}

module.exports = { libelleApercu, niveauMajeures, presentationPackMatiere };
