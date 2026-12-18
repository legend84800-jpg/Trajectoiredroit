// Les méthodes compilées et leurs exemples restent intégralement dans la rédaction.
// Ces extraits complémentaires sont lus dans l'archive privée, après contrôle SHA-256.
const sections={
  fiche:/^Fiche d'arrêt, structure spécifique/i,
  commentaire:/^(?:PHASE [0123]\b|PHASE 0bis|La structure interne obligatoire|Le seuil de densité|L'introduction \(6 étapes|Le corps du commentaire|Le triptyque|Introduction en DA|Plan, redites|Lecture de la solution)/i,
  dissertation:/^(?:Invariant central|PHASE [0123]\b|PHASE 0bis|L'introduction \(7 étapes|Le corps . structure|Test pédagogique|Pas de conclusion|Plan, redites)/i,
  cas:/^(?:Analyse avant rédaction|Matrice majeure vers mineure|Structure globale|Structure d'une question|Trois contrôles de la question|Condition rappelée|Intitulés directs|Qualification juridique|Zéro article cité|Structuration et autonomie)/i,
  'fiche-detaillee':/^(?:Workflow$|Plan, redites|Incarner le droit|Règles de rédaction|Explication des arrêts|Compléments explicites|Retraits et sous-conditions)/i,
  'fiche-complete':/^(?:Le principe de fond|Les leviers de réduction|Structure d'un document|Contrôle des séries|Numérotation des droits|Plan, redites|Incarner le droit|Explication des arrêts|Compléments explicites|Intitulés des conditions|Régimes proches)/i,
};
const style=/^(?:PAS DE REMPLISSAGE|Auto-vérification avant chaque réponse|Expliciter ce que la phrase|Références juridiques et démonstr|Exemples directs et vocabulaire)/i;
const horsSupport=/^(?:Génération du PDF|PHASE 4|Bibliothèques Python|Palette officielle|Helpers de mise|Structure du PDF|Mise en page|Envoi automatique|Publication |Charte graphique|Header et footer|Modèle des supports|Commentaire comparé|Images d.aperçu|Compilation$)/i;
const termes=s=>new Set(s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().match(/[a-z]{5,}/g)||[]);
const communs=termes('effets droit sujet arrêt cour cassation chambre civile commerciale société partie parties article contrat selon attendu demande juridique décision juge question contre procédure jugement appel pourvoi moyen motifs entre après avant commentaire exercice faits droit chaque clause texte copie rédaction dissertation pratique exemple cours fiche règle solution détails');
function selectionner(exercice,fichiers,sources,sujet='',{planCible=false}={}){
  const resultat=new Map(),complements=[],mots=termes(sujet);
  for(const chemin of sources){
    const texte=fichiers[chemin].texte;
    const redaction=chemin.includes('/redaction-julien/');
    if(chemin.endsWith('/expliquer-comme-julien.md')){
      resultat.set(chemin,[texte]);
      continue;
    }
    if(!chemin.endsWith('/SKILL.md')){
      if(!redaction&&chemin.includes('/references/')&&!chemin.includes('commentaire-compare'))
        complements.push({chemin,titre:chemin.split('/').pop(),texte:texte.split(/^## Paroles sources intégrales\s*$/m)[0],reference:true});
      continue;
    }
    const selection=redaction?style:planCible&&exercice==='commentaire'
      ? /^(?:PHASE 0(?:bis)?\b|PHASE 1\b|Plan, redites|Lecture de la solution|3\. Plan générique)/i
      : sections[exercice];
    const blocs=texte.split(/(?=^#{2,4} )/m);
    const principaux=[];
    for(const bloc of blocs){
      const titre=bloc.match(/^#{2,4} (.+)/)?.[1].trim();
      if(!titre||horsSupport.test(titre))continue;
      if(redaction&&/^### \d+(?: bis| ter)?\./.test(bloc)){
        // Inclure les règles numérotées, sans charger les longs catalogues d’exemples.
        const paragraphes=bloc.trim().split(/\n\s*\n/);
        principaux.push(bloc.length<=1100?bloc.trim():paragraphes.slice(0,2).join('\n\n'));
      }else if(selection?.test(titre))principaux.push(bloc.trim());
      else if(!redaction)complements.push({chemin,titre,texte:bloc});
    }
    // Si une refonte du skill renomme ses titres, conserver la méthode au lieu de la perdre.
    resultat.set(chemin,principaux.length?principaux:[texte]);
  }
  if(planCible)return resultat;
  let restant=9000;
  const pertinence=c=>[...termes(c.titre)].filter(m=>!communs.has(m)&&mots.has(m)).length;
  for(const c of complements.map(c=>({...c,score:pertinence(c)})).filter(c=>c.score).sort((a,b)=>b.score-a.score||Number(!!b.reference)-Number(!!a.reference))){
    if(c.texte.length>restant)continue;
    if(!resultat.has(c.chemin))resultat.set(c.chemin,[]);
    resultat.get(c.chemin).push(c.texte.trim());
    restant-=c.texte.length;
  }
  return resultat;
}
module.exports={selectionner};
