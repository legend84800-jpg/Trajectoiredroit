const LIMITES = Object.freeze({ reponses: 70, caracteres: 30000, pages: 15, octetsPDF: 20 * 1024 * 1024, jetonsEntree: 20000, jetonsEntreeCanonique: 420000, jetonsEntreeCorrection: 40000, jetonsEntreeRelecture: 40000, jetonsEntreeRelectureProjet: 80000 });
// Tarifs mensuels choisis par Julien, exprimés en centimes.
const FORMULES = Object.freeze({
  portalis: Object.freeze({ nom: "ExoDroit IA Classique", effort: "medium", prix: 800, recharges: {20:300,60:800} }),
  classique: Object.freeze({ nom: "ExoDroit IA Expert", effort: "high", prix: 1200, recharges: {20:400,60:1100} }),
  pro: Object.freeze({ nom: "ExoDroit IA Élite", effort: "xhigh", prix: 1800, recharges: {20:600,60:1600} }),
});
const ABONNEMENTS_OUVERTS = true;
const MODELE = "claude-sonnet-5-5";
const MODELE_RELECTURE = "claude-opus-5-5";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function formuleValide(v) { return typeof v === "string" && Object.hasOwn(FORMULES, v); }
const EXERCICES_CREATION = Object.freeze(['fiche-detaillee', 'fiche-complete', 'sujets']);
const REDACTION_ELITE_LONGUE = Object.freeze({ exercices: Object.freeze(['cas', 'commentaire']), cible: 24000, plafond: 64000 });
function budgetSortie(exercice,formule,mode='rediger') {
  const creation=EXERCICES_CREATION.includes(exercice);
  if (!formuleValide(formule)||(!creation&&!['fiche','commentaire','commentaire-compare','cas','dissertation'].includes(exercice))) throw new Error('configuration_budget');
  if(!['rediger','corriger'].includes(mode)||(creation&&mode!=='rediger'))throw new Error('configuration_budget');
  if(exercice==='sujets')return {portalis:8000,classique:10000,pro:14000}[formule];
  if(creation)return {portalis:16000,classique:22000,pro:32000}[formule];
  if (mode === 'rediger' && formule === 'pro' && REDACTION_ELITE_LONGUE.exercices.includes(exercice)) {
    return REDACTION_ELITE_LONGUE.plafond;
  }
  if (exercice === 'commentaire-compare') return { portalis:66000, classique:74000, pro:88000 }[formule];
  if (exercice === 'dissertation' && mode === 'rediger') return { portalis:42000, classique:48000, pro:68000 }[formule];
  const budgets=mode==='corriger'?{portalis:42000,classique:48000,pro:60000}:exercice==='fiche'?{portalis:6000,classique:8000,pro:10000}:
    {portalis:12000,classique:14000,pro:24000};
  return budgets[formule];
}
function configurationPublique() {
  return {abonnementsOuverts:ABONNEMENTS_OUVERTS,limites:{reponses:LIMITES.reponses,caracteres:LIMITES.caracteres,pages:LIMITES.pages,octetsPDF:LIMITES.octetsPDF},
    formules:Object.fromEntries(Object.entries(FORMULES).map(([code,p])=>[code,{nom:p.nom,prix:p.prix,recharges:p.recharges}]))};
}
module.exports = { ABONNEMENTS_OUVERTS, LIMITES, FORMULES, MODELE, MODELE_RELECTURE, UUID, EXERCICES_CREATION, REDACTION_ELITE_LONGUE, formuleValide, budgetSortie, configurationPublique };
