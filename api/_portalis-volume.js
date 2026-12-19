const motsParPage=380;
const seuil=8*motsParPage;
const cible=6*motsParPage;
const nombres='zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize'.split(' ');
const quantite=/\b(\d{1,6}|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|cinquante|cent)\s+(cas pratiques?|sujets?|exercices?|dissertations?|commentaires?|fiches?|plans?|questions?|corrigés?|chapitres?|pages?|mots?)\b/giu;
function dimensionner(exercice,mode,texte,question=''){
  const creations=exercice==='sujets';
  const demande=question.trim()||texte.split('\n')[0].slice(0,360);
  if(/\b(?:uniquement|seulement|juste)\s+(?:(?:le|la|un|une)\s+|l['’])?(?:premi[eè]re?|dernier|cas\s+(?:n°\s*)?\d|question\s+\d|sujet\s+\d|introduction|plan\b(?!s))/i.test(demande))return null;
  let charge=0,nb=1;
  const prix={commentaire:3000,dissertation:3000,cas:1700,fiche:1050,'fiche-detaillee':2300,'fiche-complete':2900,sujets:110};
  const poids=creations?(/cas pratique/i.test(demande)?240:90):mode==='corriger'?1800:prix[exercice]||1600;
  if(/(?:en|par|de)\s+(?:une?|deux|\d{1,2})\s+(?:lignes?|phrases?)\s+(?:par|chacun)|(?:très )?brièvement|en quelques mots/i.test(demande)&&!/\b\d{3,}\s+(?:cas|sujets|exercices|questions)/i.test(demande))return null;
  const details=[];
  for(const match of demande.matchAll(quantite)){
    const [,val,nom]=match.map(s=>s.toLowerCase());
    const n=Number(val)||({vingt:20,trente:30,cinquante:50,cent:100}[val])||nombres.indexOf(val);
    if(n<2||/(?:parmi|long de|contient|comprend|comporte|document de|cours de|dossier de|sur les|des|depuis|pendant|dans les)\s*$/i.test(demande.slice(0,match.index)))continue;
    if(/^(page|mot)/.test(nom)){
      const avant=demande.slice(0,match.index).trim();
      const source=/(?:pdf|texte|source|copie|cours|document|arrêt|dossier|pièce jointe|énoncé|article|support|sujet|fichier|polycopié)\s*(?:de|fait|:)?$/i.test(avant)
        || /^(?:résume|analyse|lis|corrige|commente|synthétise)\s+(?:ces|les|mes)?\s*$/i.test(avant)
        || /(?:à partir de|ci-joint|en pièce jointe|sur ces|dans ces)\s*$/i.test(avant);
      const longueurSeule=/^(?:en|sur|environ|au moins|longueur(?: souhaitée)?\s*:?|format\s*:?)?$/i.test(avant)
        && /^\s*(?:minimum|maximum|environ|svp)?[.!\s]*$/i.test(demande.slice(match.index+match[0].length));
      const production=/(?:redige|reponse|rédige|réponse|écris|développe|produis|fais|génère|donne|prépare|rédaction|corrigé|synthèse|résumé|commentaire|dissertation|fiche|plan|introduction|réponds|résume|corrige|résous)/i.test(avant);
      if(!source&&(longueurSeule||production))charge=Math.max(charge,n*(nom.startsWith('page')?motsParPage:1));
      continue;
    }
    if(/chapitre/.test(nom)&&!/(?:rédige|crée|prépare|développe|résume)/i.test(demande))continue;
    const unite=creations?poids:nom.startsWith('question')?480:nom.startsWith('plan')?220:nom.startsWith('chapitre')?750:poids;
    details.push([n,n*unite]);
  }
  let chargeLot=0;
  for(const [n,c] of details){if(c>chargeLot){chargeLot=c;nb=n;}}
  charge=Math.max(charge,chargeLot);
  if(!creations&&!/(?:au choix|un seul|choisis|sélectionne|seulement la|uniquement la|le premier|la première|le dernier|(?:le|au) (?:sujet|cas|devoir|exercice) (?:n° ?)?\d)/i.test(demande)){
    const reperes=new Set([...(texte+"\n"+question).matchAll(/^(?:\s*#{1,4}\s*)?(?:sujet|cas(?: pratique)?|exercice|dissertation|commentaire)\s+(?:n[°º]\s*)?(\d{1,3}|[ivx]+)\s*(?:[.):–-]|$)/gim)].map(m=>m[1]));
    if(reperes.size>nb){nb=reperes.size;charge=Math.max(charge,nb*poids);}
  }
  if(!creations&&/(?:toutes les questions|chaque question|aux questions)/i.test(demande)){
    const questions=new Set([...texte.matchAll(/^[ \t]*(?:question\s+)?(\d{1,3})[.) :\-]+[^\n]*\?/gim)].map(m=>m[1]));
    if(questions.size*480>charge){nb=questions.size;charge=nb*480;}
  }
  if(charge<seuil)return null;
  const mots=cible;
  return {nb,mots,parSujet:Math.max(1,Math.floor(mots/nb))};
}
function consigneVolume(v){
  if(!v)return '';
  return 'La demande cumulée dépasse la capacité d’une réponse. Vise au maximum '+v.mots+' mots au total. '+
    (v.nb>1?'Répartis la place entre les '+v.nb+' éléments, environ '+v.parSujet+' mots chacun. ':'')+
    (v.nb>1?'Utilise un titre de niveau 2 par travail, numéroté dans l’ordre du dossier. ':'')+
    'Traite dans l’ordre chaque élément demandé. Réduis d’abord les répétitions et les exemples secondaires. Préserve pour chaque question la règle, les faits utiles, leur confrontation et la conclusion. Pour des énoncés seuls, ne donne aucune solution. Si tout ne peut tenir, indique explicitement ce qui reste à traiter. Termine toutes les phrases et conserve le format exigé.';
}
module.exports={dimensionner,consigneVolume};
