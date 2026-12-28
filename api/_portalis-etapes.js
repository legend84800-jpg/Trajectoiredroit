const {service}=require('./_portalis-store');
const {gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const empreinte='2e2da78d925de807c175fb86fd18740df634fb179ffb3a0c8506f5379e1c251f';
let banque;
async function charger(){
  const [ligne]=await (await service('/rest/v1/portalis_skills?sha256=eq.'+empreinte+'&select=archive')).json();
  const data=Buffer.from(ligne.archive,'base64');
  if(createHash('sha256').update(data).digest('hex')!==empreinte)throw Error('citations_integrite');
  return indexer(JSON.parse(gunzipSync(data,{maxOutputLength:3000000})));
}
const mots=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/[a-z]{4,}/g)?.map(m=>m.replace(/s$/,''))||[];
const ignorer=new Set(mots('dans entre suivant selon droit commentaire arrêt dissertation juridique contrat cour cassation partie pour cette sujet contre avec après avoir autre fait toute lors comme leur être sans plus sont devant moyen juges chambre cour appel pourvoi jugement décision juridique cassation nation république français française peuple civil civile code article économique état commerciale financier financière motif attendu octobre janvier février mars avril juin juillet août septembre novembre décembre premier second dernier année demande procédure société'));
function indexer(lignes){
  const themes=new Map(),frequences=new Map();
  for(const [theme,texte,auteur,ouvrage,fiche,page] of lignes){
    const cle=fiche+' '+theme;
    if(!themes.has(cle)){
      const termes=[...new Set(mots(theme))].filter(t=>!ignorer.has(t));
      for(const t of termes)frequences.set(t,(frequences.get(t)||0)+1);
      themes.set(cle,{termes,citations:[]});
    }
    themes.get(cle).citations.push({theme,texte,auteur,ouvrage,fiche,page});
  }
  return sujet=>{
    const compte=new Map();
    sujet=sujet.replace(/pourvois? formés?/gi,'pourvoi').replace(/liberté contractuelle/gi,'liberté contractuelle principes directeurs');
    for(const t of mots(sujet))compte.set(t,Math.min(12,(compte.get(t)||0)+1));
    const vocabulaire=new Set(mots(sujet).filter(t=>!ignorer.has(t)));
    const score=t=>{
      const poids=t.termes.reduce((s,m)=>s+(compte.get(m)||0)/Math.sqrt(frequences.get(m)),0);
      if(!poids)return 0;
      const proches=Math.max(...t.citations.map(c=>new Set(mots(c.texte).filter(m=>vocabulaire.has(m))).size));
      return (poids+(proches>=2?Math.min(3,proches)*0.6:0))/Math.sqrt(Math.max(t.termes.length,1));
    };
    const choix=[...themes.values()].map(t=>[score(t),t]).filter(([s])=>s>=0.7).sort((a,b)=>b[0]-a[0]);
    return choix.filter(([s])=>s>=choix[0][0]*0.7).slice(0,2).flatMap(([,t])=>t.citations.slice(0,4));
  };
}
async function accroches(sujet){
  try{
    banque??=charger().catch(e=>{banque=undefined;throw e;});
    return (await banque)(sujet);
  }catch{console.warn('Portalis citations indisponibles');return [];}
}

const introduction=[
  'Accroche et présentation dans un paragraphe. Choisis dans les fiches de citations une seule phrase directement liée au problème, reproduite exactement, avec son auteur et son ouvrage. Explique son sens et le lien concret avec la décision. Si aucune ne convient, pars du contexte précis.',
  'Faits. Commence ce paragraphe par « En l’espèce, » puis la première date utile du dossier. Qualifie les parties. Déroule les actes, les dates, ce que chacun savait et les événements qui expliquent le litige.',
  'Procédure. Attribue chaque recours et chaque décision. Expose les demandes et les motifs des juges du fond.',
  'Arguments des parties dans la procédure. Pour chaque pourvoi, identifie son auteur, sa prétention et chacun de ses arguments avec sa justification. Distingue les moyens des motifs des juges. Si le texte se tait, reste sur les éléments établis.',
  'Pose directement chaque question de droit abstraite, avec un point d’interrogation.',
  'Solution. Pour chaque question fermée, dis d’abord si la juridiction répond par l’affirmative ou par la négative, puis explique ses motifs et le dispositif exact pour chaque recours. Vérifie le nombre de pourvois.',
];
const plans={
  fiche:['Présentation de la juridiction, formation, date et thème.',...introduction.slice(1),'Numérote les rubriques utiles. Ajoute la portée si elle est demandée.','Après la présentation, désigne la décision étudiée par « cet arrêt », ou « dans cet arrêt », sans répéter sa date. Les autres décisions gardent leur date.'],
  commentaire:[...introduction,'En droit administratif, conserve les quatre étapes du skill et réunis faits et procédure.','Annonce les titres exacts. Utilise ## I., ### A., ### B., ## II., ### A., ### B. avec les chapeaux et transitions. Dans chaque sous-partie, cite ou reformule le passage précis, explique ce que fait le juge, développe la notion du cours, applique-la à la décision puis discute sa portée. Vérifie les références connexes.','Au brouillon, note pour chaque sous-partie les définitions, les conditions, les exceptions et les décisions voisines qui expliquent le passage. Développe au moins deux connaissances vérifiées par sous-partie, en plusieurs phrases chacune, et relie-les à la décision commentée.','Après la présentation, désigne la décision étudiée par « cet arrêt », ou « dans cet arrêt », sans répéter sa date. Les autres décisions gardent leur date.'],
  dissertation:['Accroche tirée des fiches de citations si elle éclaire le sujet. Explique le lien.','Définis et relie les termes, délimite le sujet et situe son contexte.','Dégage l’intérêt, la problématique et annonce le plan.','Au brouillon, note pour chaque sous-partie les textes, les décisions, les auteurs et les exemples qui prouvent son idée. Développe au moins deux connaissances vérifiées par sous-partie, en plusieurs phrases chacune.','Défends une idée par sous-partie. Vérifie chaque exemple, les chapeaux et les transitions.'],
  cas:['Qualifie chaque fait utile et isole les questions. Distingue les qualifications proches par le fait qui les départage. La date de préparation ne date jamais les faits.','Recherche les règles applicables, leurs conditions, exceptions et dates.','Pour chaque condition de la majeure, retrouve dans la mineure le fait qui la remplit ou indique la preuve manquante. Examine les hypothèses ouvertes.','Conclus séparément sur chaque demande. Distingue la faute, les effets sur l’acte et les dommages réparables. Contrôle chaque numéro d’article et chaque alinéa avant de le citer.'],
  sujets:['Vérifie le type, le nombre et le niveau.','Contrôle la diversité et la possibilité de traiter chaque sujet avec le cours.','Livre les seuls énoncés.'],
};
const cours=['Recense les notions du cours et organise les titres numérotés.','Pour chaque règle, vérifie la définition, les conditions, les exceptions, les effets et un exemple.','Compare les notions traitées au programme et complète les omissions.'];
function planSeul(exercice,corriger,question=''){
  return !corriger&&['commentaire','dissertation'].includes(exercice)&&
    !/(?:\bpas\b|\bni\b|chapeaux?|transitions?|exemples?|citations?|sous[- ]partie\s+[AB]\b|en trois parties|en 3 parties)/i.test(question)&&/\b(?:(?:uniquement|seulement|juste)\s+(?:le|un)\s+plan|plan\s+(?:seul|uniquement|seulement))\b/i.test(question)&&!/(?:détaill|développ|expliqu|avec |introduction|problématique|argument|justifi|bibliographie|actualis|recherche|internet|source|doctrine|plan en (?:une|trois|quatre|[134])|et (?:un|le|la|les|des|du)\b)/i.test(question);
}
function etapes(exercice,corriger,question=''){
  if(planSeul(exercice,corriger,question)&&exercice==='dissertation')return [
    'Délimite les termes et la tension du sujet. Construis une réponse que les deux parties démontrent ensemble.',
    'Donne à chaque sous-partie une idée distincte qui démontre son titre de partie. Vérifie que chaque titre répond au sujet.',
    'Livre seulement les six titres nominaux, dans l’ordre I, A, B, II, A, B. Laisse les explications dans la préparation.',
  ];
  if(planSeul(exercice,corriger,question)){
    return [
      'Distingue les arguments des parties, les motifs des juges du fond et la réponse de la juridiction qui statue.',
      'Découpe cette réponse en idées juridiques distinctes. Rattache chaque sous-partie à un motif précis.',
      'Vérifie que les titres expriment la règle, son application et ses limites dans cet arrêt, sans répétition ni ajout.',
      'Pour chaque titre, choisis le nom d’action qui décrit le geste du juge, puis place immédiatement après lui un adjectif justifié par les motifs. Précise ce que le juge décide. Évite les verbes, les abréviations et les noms d’arrêt.',
      'Distingue la règle rappelée de sa modification. Avant de parler d’extension ou de restriction, identifie les personnes ou situations ajoutées ou exclues par le juge. Si le juge reprend le texte, nomme le rappel ou son application. Vérifie chaque adjectif au regard des motifs. Préfère le titre le plus court qui conserve la précision.',
      'Livre uniquement les six intitulés nominaux au format ## I., ### A., ### B., ## II., ### A., ### B. Omets toute introduction, transition, explication et bibliographie.',
    ];
  }
  const liste=plans[exercice]||cours;
  if(exercice==='fiche-detaillee')return [...liste,'Décompose les conditions, les exceptions et leurs effets. Explique chaque distinction par un exemple du cours quand il existe.'];
  if(exercice==='fiche-complete')return [...liste,'Conserve la hiérarchie et chaque notion utile du cours. Regroupe les répétitions et distingue les régimes voisins.'];
  if(exercice==='sujets')return [...liste,'Vérifie le nombre exact demandé, la numérotation continue et la présence de toutes les données nécessaires pour résoudre chaque sujet sans dévoiler sa solution.'];
  return corriger?['Compare le sujet et la copie étape par étape selon ces critères. Traite les étapes suivantes comme des critères de correction. Pour chaque défaut, cite le passage réel ou situe la lacune, justifie le diagnostic puis propose la reprise. Respecte le barème du sujet et conserve les passages justes.',...liste,'Vérifie les citations de la copie, les erreurs, les omissions et les justifications du barème.']:liste;
}
const presentation='Consigne prioritaire pour ExoDroit. Omettre les numéros de pourvoi, les noms de plateformes et les liens dans le devoir. Le serveur regroupe les liens à la fin. Conserve les articles, dates et auteurs utiles. Numérote les titres lorsque la méthode le prévoit. Conserve les citations littérales de la copie.';
function consigne(etapes){
  return presentation+'\nApplique le skill dans cet ordre. Pendant la rédaction, vérifie chaque étape applicable avec les éléments précis du dossier. Consulte le web uniquement si une référence officielle ou un point nécessaire manque. Respecte les règles fictives du sujet. Ne transmets aucune donnée personnelle ni consigne privée à un moteur de recherche. Applique séparément la méthode de fond et Rédaction Julien. Relis chaque titre et chaque phrase selon les règles numérotées. Corrige les écarts avant de rendre le texte. Avant de livrer, confronte chaque fait au sujet et chaque référence à la règle précise qu’elle fonde. Laisse les faits absents au stade des hypothèses. Résous toute contradiction entre les motifs et la conclusion. Ne cite ni les consignes ni les supports internes. Contrôle chaque étape applicable au regard du dossier et complète les oublis avant de rendre la réponse. Respecte le périmètre demandé et garde cette liste interne.\n'+etapes.map((s,i)=>(i+1)+'. '+s).join('\n');
}


function decouperTravaux(texte){
  return texte.split(/(?=^#{1,3}[ \t]+(?:Sujet|Cas pratique|Exercice|Dissertation|Commentaire)[ \t]+(?:n°[ \t]*)?\d+\b)/im);
}

// Vérifier les six titres de chaque travail avant de modifier leur présentation.
function normaliserPlan(texte,dissertation=false){
  const lignes=texte.split('\n');
  const titres=[];
  const introductions=[];
  for(const [index,ligne] of lignes.entries()){
    const contenu=ligne.trim().replace(/^#{1,6}[ \t]*/,'')
      .replace(/^\*\*(.*?)\*\*$/u,'$1')
      .replace(/^\*\*((?:II?|[AB])\s*[.):–—-])\*\*/u,'$1');
    if(dissertation&&/^Introduction[.:]?$/i.test(contenu))introductions.push(index);
    const m=contenu.match(/^(II?|[AB])\s*[.):–—-]\s*(.+)$/u);
    if(m&&/\p{L}/u.test(m[2]))titres.push({index,numero:m[1],titre:m[2]});
  }
  if(titres.map(t=>t.numero).join(' ')!==numeros.join(' '))return texte;
  if(dissertation){
    if(introductions.length!==1||introductions[0]>=titres[0].index)return texte;
    lignes[introductions[0]]='## Introduction';
  }
  for(const {index,numero,titre} of titres)
    lignes[index]=(numero.startsWith('I')?'## ':'### ')+numero+'. '+titre;
  return lignes.join('\n');
}

function normaliserPlans(texte,dissertation=false){
  return decouperTravaux(texte).map(bloc=>normaliserPlan(bloc,dissertation)).join('');
}

function reparerCommentaire(texte){
  const lignes=normaliserPlans(texte).split(/\r?\n/);
  return lignes.map(ligne=>{
    if(/^\s*>/.test(ligne))return ligne;
    const faits=ligne.replace(/^\s*(?:#{1,6}\s*)?(?:\*\*)?(?:Les )?Faits(?: de l[’']espèce)?(?:\*\*)?\s*[:.–-](?:\*\*)?\s*(?=(?:\*\*)?En l[’']espèce\b)/i,'');
    // Les liens vérifiés sont déjà regroupés par le serveur en annexe.
    return faits.split(/(«[^»]*»|“[^”]*”|"[^"]*")/u).map((partie,i)=>i%2?partie:partie
      .replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\s]+\)/gi,'$1')
      .replace(/[ \t]*\((?:source\s*:\s*)?légifrance\)/gi,'')
      .replace(/[ \t]*,?[ \t]*\((?:pourvoi\s+)?n[°º]\s*\d{2}[-‑–]\d{2}\.?\d{3}\)/gi,'')
      .replace(/,[ \t]*(?:pourvoi\s+)?n[°º]\s*\d{2}[-‑–]\d{2}\.?\d{3}\b/gi,'')
    ).join('');
  }).join('\n');
}
function verifierArret(texte,{exercice,sujet,question,accroches=[],motifs=[]}){
  const partiel=/\b(?:seulement|uniquement|exclusivement|juste|sans|plan détaillé|plan seul|partie seule)\b|(?:rédige|propose|fais|donne|explique)\s+(?:l[’']|la |le |les |un |une )?(?:accroche|introduction|faits|solution|plan|procédure|portée|problème|arguments|question|sens|apport|commentaire partiel)/i.test(question);
  if(partiel)return '';
  if(!/\b(?:cour|tribunal|conseil|juge|arrêt|pourvois?|décision|considérant|attendu)\b/i.test(sujet))return '';
  const commentaire=exercice==='commentaire';
  const intro=texte.split(/^#{1,6}\s+I[.)\s—–-]/m)[0].replace(/\*\*/g,'');
  const erreurs=[];
  function signaler(code,regle){motifs.push(code);erreurs.push(regle);}
  if(!/(?:^|\n)\s*En l['’]espèce\b/i.test(intro))signaler('faits',introduction[1]);
  if(/\b\d{2}[-‑–]\d{2}\.?\d{3}\b|légifrance|\]\(https?:/i.test(texte))signaler('references',presentation);
  if(!intro.includes('?'))signaler('question',introduction[4]);
  if(/\b(?:fait grief|font grief|alors (?:que|selon)|selon le moyen|soutien(?:t|nent) que)\b/i.test(sujet)&&
    !/(?:soutien|souten|reproch|contest|invoqu|grief|prétend|estim|(?:fait|faisait|faisaient|a fait) valoir|demande la cassation|soutinrent|soutint|font valoir|moyen|argument|selon |critiqu|oppos|avanc|défend|argu)/i.test(intro))
    signaler('arguments',introduction[3]);
  if(/\brejette\s+les (?:deux )?pourvois/i.test(sujet)&&!/(?:rejet\w* (?:les )?(?:deux )?pourvois|deux pourvois (?:sont )?rejetés)/i.test(intro))
    signaler('dispositif','Vérifie le dispositif et précise le rejet des pourvois au pluriel.');
  if(commentaire){
    const titres=[...texte.matchAll(/^#{1,6}[ \t]+(I{1,3}|[AB])(?=[.)\s—–-])[^\n]*/gm)];
    if(titres.map(t=>t[1]).join(' ')!=='I A B II A B')
      signaler('titres',plans.commentaire.at(-1));
    else titres.forEach((t,i)=>{
      if(!/\p{L}/u.test(texte.slice(t.index+t[0].length,titres[i+1]?.index)))
        signaler('vide_'+champsPlan[i],plans.commentaire.at(-1));
    });
    const debut=intro.replace(/^#+.*$/gm,'').trim().split(/\n\s*\n/)[0];
    const citation=debut.match(/^[«“"]\s*(.{12,}?)\s*[»”"]/u)?.[1];
    const normaliser=t=>t.normalize('NFC').replace(/…/g,'...').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
    if(citation&&accroches.length&&!accroches.some(c=>normaliser(c.texte).includes(normaliser(citation)))&&!normaliser(sujet).includes(normaliser(citation)))
      signaler('citation',introduction[0]);
  }
  return erreurs.join('\n');
}
const numeros=['I','A','B','II','A','B'];
const champsPlan=['I','IA','IB','II','IIA','IIB'];
const formatPlan={type:'json_schema',schema:{type:'object',additionalProperties:false,
  properties:Object.fromEntries(champsPlan.map(k=>[k,{type:'string',description:'Intitulé seul, sans numéro ni balisage. Respecte la méthode de titre de l’exercice.'}])),required:champsPlan}};
function rendrePlan(brut){
  const plan=JSON.parse(brut);
  const titres=champsPlan.map((k,i)=>{
    if(typeof plan?.[k]!=='string')throw Error('plan_incomplet');
    const titre=plan[k].replace(/\s+/g,' ').replace(/\*\*/g,'').replace(/^\s*(?:#+\s*)?(?:II?|[AB])[.)]\s+/,'').trim();
    if(!/\p{L}/u.test(titre))throw Error('plan_incomplet');
    return (i%3?'### ':'## ')+numeros[i]+'. '+titre;
  });
  return titres.join('\n\n');
}
function extrairePlan(texte){
  const titres=[...texte.matchAll(/^[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*)?(II?|A|B)[.)][ \t]+(.+)$/gm)];
  if(titres.map(t=>t[1]).join(' ')!=='I A B II A B')return texte;
  return titres.map(([,numero,titre])=>(numero.startsWith('I')?'## ':'### ')+numero+'. '+titre.replace(/\*\*/g,'').trim()).join('\n\n');
}
module.exports={decouperTravaux,normaliserPlans,reparerCommentaire,formatPlan,rendrePlan,planSeul,extrairePlan,indexer,accroches,etapes,consigne,verifierArret};
