// Génère la partie "PRODUITS ET SERVICES" du prompt de l'assistant (api/chat.js) à
// partir du vrai catalogue (_produits.js), en réutilisant la même classification par
// famille que les suggestions post achat (_suggestions-post-achat.js), pour n'avoir
// qu'une seule vérité sur "quelle famille est ce produit" dans tout le site.
// But : qu'un format entier (fiches de citations, fiches d'arrêt payantes...) ne
// puisse plus disparaître silencieusement du prompt comme le 11/09/2026, où le
// catalogue tapé à la main dans chat.js ignorait ces deux formats et attribuait les
// flashcards + QCM à la mauvaise page.

const INDEX_RECHERCHE = require("../assets/data/search-index.json");
const PRODUITS = require("./_produits");
const { CATALOGUE_ANALYSE } = require("./_suggestions-post-achat");
const { ABONNEMENTS_OUVERTS, FORMULES, LIMITES } = require("./_portalis-config");

function euros(centimes) {
  return (centimes / 100).toFixed(2).replace(/\.00$/, "").replace(".", ",") + " €";
}

function idsDe(famille) {
  return CATALOGUE_ANALYSE.filter((p) => p.famille === famille && !p.suspendu).map((p) => p.id);
}

// Un seul prix si tout le sous-ensemble est au même tarif, sinon une fourchette :
// reste correct même si une famille se met un jour à varier en prix.
function prixTexte(ids) {
  const valeurs = [...new Set(ids.map((id) => PRODUITS[id].prix))].sort((a, b) => a - b);
  if (valeurs.length === 1) return euros(valeurs[0]);
  return `${euros(valeurs[0])} à ${euros(valeurs[valeurs.length - 1])}`;
}

function liensCatalogue(format) {
  return INDEX_RECHERCHE
    .filter(({ c, u }) => c === format && u.includes("#"))
    .map(({ t, u }) => `${t} (${u})`)
    .join("\n");
}

// Noms, prix et quota lus dans la configuration d'ExoDroit IA : un changement de
// tarif arrive ainsi dans le chat sans retouche.
function genererExoDroit() {
  if (!ABONNEMENTS_OUVERTS) return "";
  const formules = Object.values(FORMULES).map((f) => `${f.nom} à ${euros(f.prix)} par mois`).join(", ");
  return `

EXODROIT IA (abonnement mensuel, à proposer à l'étudiant qui a un exercice à rendre, un sujet à travailler ou une copie à faire corriger) :
exodroit.html : l'outil d'intelligence artificielle de Trajectoire Droit. L'étudiant ajoute son sujet, et ExoDroit IA rédige une copie modèle selon les méthodes de Julien. S'il a déjà rédigé sa copie, il l'envoie avec le sujet et ExoDroit IA lui indique les passages à reprendre.
Exercices : commentaire d'arrêt, fiche d'arrêt, cas pratique et dissertation. ExoDroit IA crée aussi des fiches de révision et des sujets d'entraînement.
Formules : ${formules}. Elles donnent toutes accès aux mêmes exercices et à ${LIMITES.reponses} réponses par mois. Le niveau d'intelligence augmente d'une formule à l'autre.
L'abonnement se résilie depuis l'espace de l'étudiant, qui garde son accès jusqu'à la fin de la période payée.
Lien pour comparer les formules et s'abonner : exodroit.html#formules`;
}

function genererProduitsEtServices() {
  const ficheComplete = idsDe("fiche-complete");
  const majeure = idsDe("majeure");
  const ficheArret = idsDe("fiche-arret");
  const citations = idsDe("citations");
  const flashcards = idsDe("flashcards-qcm");
  const casPratique = idsDe("cas-pratique");
  const commentaire = idsDe("commentaire-arret");
  const dissertation = idsDe("dissertation");
  const exercices = [...casPratique, ...commentaire, ...dissertation];
  const podcasts = idsDe("podcasts-videos");

  return `PRODUITS ET SERVICES (tous les PDF sont couverts par la garantie satisfait ou remboursé 7 jours, un simple email suffit) :
formations.html — les fiches complètes PDF (${prixTexte(ficheComplete)} la matière, ${ficheComplete.length} matières), les packs par année (L1, L2, L3) et le pack licence complète à 179 €
majeures-preparees.html — majeures préparées PDF (la règle de droit condition par condition, pour les cas pratiques, ${prixTexte(majeure)}, ${majeure.length} matières), plus les packs annuels par année
revisions.html — fiches d'arrêt par matière (${prixTexte(ficheArret)}, ${ficheArret.length} matières) et fiches de citations par matière (${prixTexte(citations)}, ${citations.length} matières), plus les packs annuels
flashcards-qcm.html — flashcards + QCM par matière avec deck Anki inclus (${prixTexte(flashcards)}, ${flashcards.length} matières)
corriges.html — cas pratiques corrigés (${casPratique.length} matières), commentaires d'arrêt corrigés (${commentaire.length} matières) et dissertations corrigées (${dissertation.length} matières), ${prixTexte(exercices)} chacun, plus des packs annuels par année
pages matière de L1, L2 et L3 (#podcasts-videos) — podcasts et vidéos par matière, un podcast et une vidéo par leçon du cours, écoutés depuis Mon compte (${prixTexte(podcasts)}, ${podcasts.length} options), inclus dans le Pack Ultra du semestre correspondant
cours-particuliers.html — cours particuliers de droit en visio avec Julien, 98 €/h
quiz-methode.html — quiz gratuit en 3 minutes pour voir où on perd des points (sans inscription)

FICHES COMPLÈTES PAR ANNÉE ET SEMESTRE
${liensCatalogue("Fiche complète")}

FLASHCARDS ET QCM PAR ANNÉE ET SEMESTRE
${liensCatalogue("Flashcards + QCM")}

Cas pratiques corrigés de droit pénal général en L1 S2 (/corriges.html#cas-pratique-penal-general-l1-s2).${genererExoDroit()}`;
}

module.exports = { genererProduitsEtServices };
