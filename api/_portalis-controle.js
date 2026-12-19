// Les vérifications de sens restent dans la génération. Les contrôles locaux
// ne réécrivent jamais une appréciation, une citation ou une règle de droit.
const grilles={
  fiche:['Distingue les parties par leur rôle juridique.', 'Attribue les demandes et moyens à leurs auteurs, sans supposer une procédure absente.', 'Vérifie que la solution répond exactement à la question de droit.'],
  commentaire:['Distingue les arguments du pourvoi, les motifs des juges du fond et la réponse du juge.', 'Rattache chaque titre à un motif précis. Un rappel ne constitue pas une extension.', 'Vérifie séparément les six titres. Retire les qualificatifs décoratifs. Chaque adjectif doit préciser la décision.'],
  dissertation:['Formule une thèse qui répond au sujet et contrôle que les deux parties la démontrent.', 'Justifie le passage de chaque idée à la suivante. Relie chaque exemple à la démonstration.'],
  cas:['Par question, vérifie séparément la qualification, les conditions, les exceptions et les effets.', 'Pour chaque condition, rapproche une règle et un fait. Distingue le fait absent du fait contraire.', 'Vérifie que la conclusion ne contredit ni la majeure ni la mineure. Ne transforme pas une hypothèse en fait.'],
  'fiche-complete':['Compare le plan aux chapitres du cours.', 'Contrôle que chaque distinction, exception et conséquence reste intelligible après synthèse.'],
  'fiche-detaillee':['Vérifie les sous-conditions dans leur ordre logique.', 'Explique la notion avant de la mettre en œuvre et rattache chaque exemple à sa règle.'],
  sujets:['Contrôle chaque énoncé séparément, son niveau, ses données et sa différence avec les autres.', 'Compte les sujets livrés et retire les indices qui dévoilent le corrigé.'],
};
function grille(exercice,mode){
  return [...(grilles[exercice]||[]),
    ...(mode==='corriger'?['Pour chaque reproche, identifie la preuve dans la copie ou la lacune précise. Vérifie séparément chaque point du barème et le total.']:[]),
    'Relis les seuls éléments demandés selon Rédaction Julien. Remplace les expressions vagues, explique les liens manquants et retire les redites. Ne montre ni la liste de contrôle ni les exemples internes.'];
}
function verifier(texte,{exercice,corriger,question='',plan,exemples=[],volume}){
  const alertes=[];
  if(!corriger){
    const blocs=texte.split(/\n{2,}/);
    texte=blocs.filter((bloc,i)=>{
      if(i===0||bloc.length<60||/^[\s]*[>#*0-9-]|[«»“”"\x60]/.test(bloc))return true;
      return bloc.trim()!==blocs[i-1].trim();
    }).join('\n\n');
    if(['fiche','commentaire'].includes(exercice)){
      texte=texte.split('\n').map(l=>/[«»“”"\x60]|^\s*>/.test(l)?l:l
        .replace(/\s*\((?:pourvoi\s+)?n[°º]\s*\d{2}[-‑–]\d{2}\.?\d{3}\)/gi,'')
        .replace(/,\s*(?:pourvoi\s+)?n[°º]\s*\d{2}[-‑–]\d{2}\.?\d{3}(?=[.,;)\s]|$)/gi,'')
        .replace(/[ \t]*\((?:source *: *)?légifrance\)/gi,'')).join('\n');
    }
  }
  const cle=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const normalise=cle(texte);
  if(!corriger&&exemples.some(e=>e.texte.length>=135&&normalise.includes(cle(e.texte))))throw Error('exemple_reproduit');
  if(/<\/?(?:consignes|exemples_tjd|projet_chatgpt_julien|methode_dossier_eleves_droit)\b|\.claude\/skills\//i.test(texte))throw Error('contenu_interne');
  if(/(?:rédaction julien|skill\.md|méthode de julien)/i.test(texte))alertes.push('reference_interne');
  if(!corriger){
    const titres=[...texte.matchAll(/^#{1,6}\s+(II?|A|B)[.)]\s+(.+)$/gm)];
    if(plan&&titres.map(m=>m[1]).join(' ')!=='I A B II A B')alertes.push('plan_incomplet');
    if(titres.length&&new Set(titres.map(m=>cle(m[2]))).size<titres.length)alertes.push('titres_repetes');
    if(exercice==='cas'&&!/uniquement|seulement|juste/i.test(question)){
      if(!/majeure|en droit|aux termes|article \d|selon |en principe/i.test(texte))alertes.push('regle_non_reperee');
      if(!/mineure|en l['’]espèce|en l['’]occurrence|dans le cas/i.test(texte))alertes.push('application_non_reperee');
      if(!/donc|conclusion|par conséquent|ainsi|en définitive/i.test(texte))alertes.push('conclusion_non_reperee');
    }
    if(exercice==='sujets'){
      const n=question.match(/\b(\d+)\s+sujets?\b/i)?.[1];
      if(n&&[...texte.matchAll(/^(?:#+\s*|\*\*)?(?:sujet\s+)?\d+[.):\s]/gim)].length!==Number(n))alertes.push('nombre_sujets');
    }
    if(volume&&texte.split(/\s+/).length>volume.mots)alertes.push('volume_depasse');
  }
  return {texte,alertes};
}
module.exports={grille,verifier};
