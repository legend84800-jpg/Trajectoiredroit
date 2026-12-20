const empreinte=texte=>require('node:crypto').createHash('sha256').update(texte.trim()).digest('hex');
// Conserver les règles de fond et sélectionner les exemples selon le travail demandé.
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
function profil(exercice,mode,question,texte){
  const correction=mode==='corriger';
  const demande=question.toLowerCase();
  const introduction=!correction&&['commentaire','dissertation'].includes(exercice)&&
    /^(?:(?:rédige|fais|donne|propose)(?:-moi)?\s+)?(?:(?:seulement|juste|uniquement)\s+)?(?:l[’']|une )?intro(?:duction)?(?:\s+(?:seule|seulement|uniquement))?[.! ]*$/i.test(demande);
  const dossierSeul=/(?:uniquement|exclusivement|seulement)\s+(?:à partir (?:de |du )|sur |avec |selon )?(?:mon |le |les |mes |ce |ces )?(?:cours|documents?|dossier|texte|pdf)\b/i.test(demande)&&!/\bpas\b/i.test(demande);
  const large=texte.length>5000||/(?:\n\s*(?:II[.)]|2[.)]|cas n°)|\?[^?]+\?)/i.test(texte)||/(?:plusieurs|tous les|intégral|exhaustif|programme|ensemble du|compar|chapitres|questions)/i.test(demande);
  const taille=large?20000:({fiche:6500,commentaire:10500,dissertation:14000,cas:14000,'fiche-detaillee':12000,'fiche-complete':16000,sujets:7500}[exercice]||20000);
  const juridiction=/cour de cassation|chambre (?:civile|commerciale|sociale|criminelle)/i.test(texte);
  // Une citation isolée ou un simple renvoi à un article ne suffit pas.
  const extrait=/selon l[’']arrêt attaqué/i.test(texte)&&/fait grief à l[’']arrêt/i.test(texte)&&
    /par ces motifs[\s\S]{0,350}casse et annule/i.test(texte)&&/cour d[’']appel/i.test(texte);
  const dossier=texte+' '+question;
  const conflit=/\b(?:CAA|CE|TA|DA|CJUE|CEDH)\b/.test(dossier)||
    /conseil d[’' ](?:é|e)tat|tribunal des conflits|administrati|droit public|conseil constitutionnel|comparaison|comparé|plusieurs arrêts/i.test(dossier);
  const prive=exercice==='commentaire'&&!correction&&!conflit&&(juridiction||extrait);
  return {introduction,dossierSeul,correction,prive,taille,eleves:large?8000:Math.ceil(taille/3)};
}

function methodeCompilee(texte,correction,avecModeles=false,prive=false){
  if(correction)return texte;
  let methode=texte.replace(/<example>\s*<entree>\s*Une copie de commentaire porte sur un arrêt commercial[^]*?<\/example>/,'');
  // Conserver les règles communes à la fin de la rubrique administrative.
  if(prive){
    const debut=methode.indexOf('## Introduction en droit administratif\n');
    const fin=methode.indexOf('Une limite du dossier apparaît',debut);
    const suivant=methode.indexOf('\n## ',debut+1);
    if(debut>=0&&fin>debut&&fin<suivant&&
      empreinte(methode.slice(debut,fin))==='386d8e657f3ef7c9d3851ff1cf3f9d0c9adf989165735fed321633888a119cd2')
      methode=methode.slice(0,debut)+methode.slice(fin);
  }
  // Les extraits TJD remplacent les illustrations fictives, jamais leur enseignement.
  if(!avecModeles)return methode;
  return methode.replace(/<example>[\s\S]*?<\/example>/g,bloc=>
    bloc.match(/<enseignement>[\s\S]*?<\/enseignement>/)?.[0]||bloc);
}

function systemeEnCache(preparation){
  const {system,style,prefixeCommun,prefixeSkill,prefixeExercice}=preparation;
  if(!style)return system;
  const blocs=[];
  let debut=0;
  for(const prefixe of [prefixeCommun,prefixeSkill,prefixeExercice]){
    if(!prefixe||prefixe.length-debut<8000||!system.startsWith(prefixe))continue;
    blocs.push({type:'text',text:system.slice(debut,prefixe.length),cache_control:{type:'ephemeral'}});
    debut=prefixe.length;
  }
  if(debut<system.length)blocs.push({type:'text',text:system.slice(debut)});
  return blocs;
}

// Si le contenu évolue, garder le paragraphe jusqu'à la prochaine vérification.
const fabricationPDF=new Set([
  '5da507d9d396945343945dd352a155c67222a22829376ab1c85abf376347454c', // Greffe des partiels
  '2daeb3fac66eaa88066ca90e2c05c41cd7b77f595aef18798679b38c73e9ddbe', // Verrouillage local
  'b06eec8df5fb472ec441b37fad3e224950c652f78af546746e191f8af0704bac', // Marqueur de coma_engine
  '8ec7792d0a57f3056429688289f1148c11d4648ee10ea61e985a95216e4a8309', // Génération et envoi PDF
]);
function pourLeWeb(bloc){
  return bloc.split('\n\n').filter(p=>!p.startsWith('**')||!fabricationPDF.has(empreinte(p))).join('\n\n');
}

function selectionner(exercice,fichiers,sources,sujet='',{planCible=false,introduction=false,prive=false,variables}={}){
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
      : planCible&&exercice==='dissertation'
      ? /^(?:Invariant central|PHASE 0(?:bis)?\b|PHASE 1\b|Plan, redites|Test pédagogique)/i
      : sections[exercice];
    const blocs=texte.split(/(?=^#{2,4} )/m);
    const principaux=[];
    for(const brut of blocs){
      const bloc=redaction?brut:pourLeWeb(brut);
      const titre=bloc.match(/^#{2,4} (.+)/)?.[1].trim();
      if(!titre||horsSupport.test(titre))continue;
      if(prive&&!redaction&&/^Introduction en DA/i.test(titre))continue;
      if(introduction&&!redaction&&/^(?:Le corps|Le triptyque|La structure interne obligatoire|Le seuil de densité)/i.test(titre))continue;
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
    const cible=variables||resultat;
    if(!cible.has(c.chemin))cible.set(c.chemin,[]);
    cible.get(c.chemin).push(c.texte.trim());
    restant-=c.texte.length;
  }
  return resultat;
}
module.exports={systemeEnCache,selectionner,profil,methodeCompilee};
