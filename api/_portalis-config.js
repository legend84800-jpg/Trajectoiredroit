const LIMITES = Object.freeze({ documents: 4, caracteres: 40000, pages: 10, jetonsEleve: 50000, octetsPDF: 10 * 1024 * 1024, jetonsEntree: 20000, jetonsEntreeTotal: 300000, jetonsEntreeCorrection: 40000, jetonsEntreeRelecture: 40000, jetonsEntreeRelectureProjet: 80000 });
// Tarifs mensuels choisis par Julien, exprimés en centimes.
const FORMULES = Object.freeze({
  portalis: Object.freeze({ nom: "ExoDroit IA Classique", effort: "medium", prix: 800, jetonsMensuels: 2500000, recharges: {20:300,60:800} }),
  classique: Object.freeze({ nom: "ExoDroit IA Expert", effort: "medium", prix: 1200, jetonsMensuels: 3500000, recharges: {20:400,60:1100} }),
  pro: Object.freeze({ nom: "ExoDroit IA Élite", effort: "high", prix: 1800, jetonsMensuels: 5000000, recharges: {20:600,60:1600} }),
});
const ABONNEMENTS_OUVERTS = true;
const ESSAI = Object.freeze({ jours:8, reponses:5, version:'8j5' });
const MODELE = "claude-sonnet-5-6";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function formuleValide(v) { return typeof v === "string" && Object.hasOwn(FORMULES, v); }
const EXERCICES_CREATION = Object.freeze(['fiche-detaillee', 'fiche-complete', 'sujets']);
const PLAFONDS_REDACTION = Object.freeze({ portalis:42000, classique:48000, pro:68000 });
const PLAFONDS_CORRECTION = Object.freeze({ portalis:42000, classique:48000, pro:60000 });
const PLAFONDS_COMPARAISON = Object.freeze({ portalis:46000, classique:54000, pro:68000 });
function budgetSortie(exercice,formule,mode='rediger') {
  const creation=EXERCICES_CREATION.includes(exercice);
  if (!formuleValide(formule)||(!creation&&!['fiche','commentaire','commentaire-compare','cas','dissertation'].includes(exercice))) throw new Error('configuration_budget');
  if(!['rediger','corriger'].includes(mode)||(creation&&mode!=='rediger'))throw new Error('configuration_budget');
  if (exercice === 'commentaire-compare') return PLAFONDS_COMPARAISON[formule];
  return (mode === 'corriger' ? PLAFONDS_CORRECTION : PLAFONDS_REDACTION)[formule];
}
function configurationPublique() {
  return {abonnementsOuverts:ABONNEMENTS_OUVERTS,essai:ABONNEMENTS_OUVERTS ? {jours:ESSAI.jours,reponses:ESSAI.reponses} : null,
    limites:{jetonsEleve:LIMITES.jetonsEleve,jetonsEntreeTotal:LIMITES.jetonsEntreeTotal,documents:LIMITES.documents,caracteres:LIMITES.caracteres,pages:LIMITES.pages,octetsPDF:LIMITES.octetsPDF},
    formules:Object.fromEntries(Object.entries(FORMULES).map(([code,p])=>[code,{nom:p.nom,prix:p.prix,jetonsMensuels:p.jetonsMensuels,recharges:p.recharges}]))};
}
module.exports = { ABONNEMENTS_OUVERTS, ESSAI, LIMITES, FORMULES, MODELE, UUID, EXERCICES_CREATION, formuleValide, budgetSortie, configurationPublique };
