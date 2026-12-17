const {createHash,createHmac}=require('node:crypto');
const {MODELE_RELECTURE}=require('./_portalis-config');
const {retirerEvaluation} = require('./_portalis-correction');
const {sha256:version}=require('./_portalis-skills-manifest.json');

const ETAPES=['vale','anti-ia','style-positif'];
const separerListes = texte => texte.replace(/([^\r\n])\r?\n(?=[ \t]*(?:[-+*▪]|\d+[.)])[ \t]+\S)/g, '$1\n\n');
const FORMAT_CORRECTION = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      reponse: {type: 'string'},
      textesEvaluation: {type: 'array', items: {type: 'string'}},
    },
    required: ['reponse', 'textesEvaluation'],
    additionalProperties: false,
  },
};
const FORMAT_REPRISE = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      paragraphes: { type: 'array', items: {
        type: 'object',
        properties: { indice: { type:'integer' }, texte: { type:'string' } },
        required: ['indice','texte'],
        additionalProperties: false,
      } },
    },
    required: ['paragraphes'],
    additionalProperties: false,
  },
};
const normaliserExtrait = texte => texte.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

function preparerReprise(reponse, rapport, texteRedige) {
  const blocs = reponse.split(/(\n[ \t]*\n+)/);
  let document = '';
  // Chercher dans le texte contrôlé, puis modifier le bloc original avec ses citations.
  const plages = blocs.map((bloc, indice) => {
    if (indice%2) return null;
    const visible = normaliserExtrait(texteRedige(bloc));
    if (!visible) return null;
    if (document) document += ' ';
    const debut = document.length;
    document += visible;
    return { debut, fin:document.length };
  });
  const indices = new Set();
  const visibles = plages.flatMap((plage,indice)=>plage ? [{...plage,indice}] : []);
  for (const section of rapport.trim().split(/\n\n(?=(?:anti-ia|style-positif)\n)/)) {
    const [nom, ...lignes] = section.split('\n');
    let extraits;
    if (nom === 'style-positif') {
      try {
        extraits = lignes.filter(Boolean).map(ligne => JSON.parse(ligne).extrait);
      } catch (_) {
        return null;
      }
    } else if (nom === 'anti-ia') {
      extraits = lignes.filter(ligne => /^\s+(?:CERTAIN|PROBABLE)\s*:/.test(ligne))
        .map(ligne => ligne.match(/^\s*CERTAIN\s*:\s*« (.+) »$/u)?.[1]
          ?? ligne.match(/^\s*PROBABLE\s*:.*?, « (.+) »$/u)?.[1]);
    } else {
      return null;
    }
    if (!extraits.length) return null;
    for (const extrait of new Set(extraits)) {
      if (typeof extrait !== 'string' || extrait.length < 10) return null;
      const fragment = normaliserExtrait(extrait);
      if (fragment.length < 10) return null;
      let debut = document.indexOf(fragment);
      if (debut < 0) return null;
      let position = 0;
      do {
        const fin = debut + fragment.length;
        while (position < visibles.length && visibles[position].fin <= debut) position++;
        for (let i=position; i<visibles.length && visibles[i].debut<fin; i++) {
          const {indice} = visibles[i];
          if (!blocs[indice].trimStart().startsWith('>')) indices.add(indice);
        }
        debut = document.indexOf(fragment, fin);
      } while (debut >= 0);
    }
  }
  if (!indices.size) return null;
  const paragraphes = [...indices].sort((a,b)=>a-b).map(indice => ({ indice, texte:blocs[indice] }));
  return { blocs, paragraphes };
}

function appliquerReprise(reprise, brut) {
  try {
    const { paragraphes } = JSON.parse(brut);
    if (!Array.isArray(paragraphes) || paragraphes.length !== reprise.paragraphes.length) return '';
    const corriges = new Map(paragraphes.map(({ indice, texte }) => [indice, texte]));
    for (const { indice } of reprise.paragraphes) {
      const texte = corriges.get(indice);
      if (typeof texte !== 'string' || !texte.trim()) return '';
      reprise.blocs[indice] = texte.trim();
    }
    return reprise.blocs.join('');
  } catch (_) {
    return '';
  }
}

const CLARTE = 'Vérifie les passages où l’étudiant doit deviner qui agit ou quelles conséquences suivent. Conserve les citations fidèles au dossier et les différences de droit qui changent la solution.';
const REFERENCES = 'Garde les références vérifiées. Suis le texte du juge figurant dans les références consultées pour expliquer la portée de sa décision. Laisse les consignes internes dans le dossier de travail.';
const REPRISE = 'Quand un rapport désigne des passages, conserve les autres passages et reprends les passages signalés. Si le défaut porte sur les liaisons, relie les faits à la règle par une cause ou une conséquence que le lecteur peut suivre.';
const INSTRUCTIONS=[
  'Relis ce texte du point de vue de l’étudiant. Applique la checklist de Rédaction Julien à chaque phrase. Reprends ensuite la réponse entière et corrige ce qui manque de clarté.',
  CLARTE,
  'Rends le texte final intégral. Dans une liste de sujets, commence par le premier énoncé. Le dossier sert de source et le rapport de contrôle désigne les passages à reprendre.',
  REFERENCES,
  REPRISE,
];
const INSTRUCTIONS_REPRISE = [CLARTE,REFERENCES,REPRISE,
  'Pour chaque alerte anti-ia, repère la tournure signalée dans son contexte. Reformule la phrase qui contient cette tournure. Conserve les citations du dossier, les titres, les références et le sens juridique. Renvoie chaque paragraphe entier avec son indice initial.',
];

function signer(cle,instant,corps){
  return createHmac('sha256',cle).update('portalis:redaction:v1\n'+instant+'\n'+corps).digest('hex');
}

async function verifierTexte(texte){
  const cle=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!cle)throw Error('configuration_redaction');
  const instant=String(Math.floor(Date.now()/1000));
  const corps=JSON.stringify({texte,version});
  const base=process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_URL?
    'https://'+process.env.VERCEL_URL:'https://trajectoiredroit.com';
  const resultat=await fetch(base+'/api/portalis-redaction',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(55000),
    headers:{'Content-Type':'application/json','X-Portalis-Instant':instant,'X-Portalis-Signature':signer(cle,instant,corps)},
    body:corps,
  });
  if(!resultat.ok)throw Error('verificateurs_indisponibles');
  const donnees=await resultat.json();
  if(donnees.sha256!==createHash('sha256').update(texte).digest('hex')||
    typeof donnees.valide!=='boolean'||!Array.isArray(donnees.etapes)||
    (donnees.valide&&donnees.etapes.join(',')!==ETAPES.join(',')))throw Error('controle_redaction_incomplet');
  return donnees;
}

// Première lecture complète, restitution des seuls paragraphes modifiés.
const INSTRUCTIONS_ETAPES=[
  CLARTE,REFERENCES,
  'Relis chaque paragraphe avec Rédaction Julien et le dossier. Vérifie chaque étape du skill indépendamment du brouillon et des repères préparatoires. Pour chaque étape, indique brièvement le passage et le point vérifié, ou justifie pourquoi elle ne s’applique pas. Corrige les omissions, les erreurs de fond et toutes les alertes du rapport.',
  'Dans paragraphes, rends seulement les paragraphes à remplacer avec leur indice original et leur texte intégral corrigé. Pour ajouter un passage, inclus-le dans le remplacement du paragraphe voisin avec deux sauts de ligne. Un indice apparaît une seule fois. Les autres paragraphes restent en place. Garde les titres et les citations exactes. Le lecteur reçoit la copie assemblée, sans le contrôle.',
].join('\n\n');
function preparerLecture(reponse,etapes,avecNote=false){
  const blocs=reponse.split(/(\n[ \t]*\n+)/);
  const paragraphes=blocs.flatMap((texte,indice)=>indice%2||!texte.trim()?[]:[{indice,texte}]);
  const cles=etapes.map((_,i)=>'etape'+(i+1));
  const properties={...Object.fromEntries(cles.map(c=>[c,{type:'string'}])),...FORMAT_REPRISE.schema.properties};
  if(avecNote)properties.textesEvaluation=FORMAT_CORRECTION.schema.properties.textesEvaluation;
  const format={type:'json_schema',schema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}};
  return {paragraphes,format,assembler(brut){
    try{
      const rapport=JSON.parse(brut);
      if(cles.some(c=>typeof rapport[c]!=='string'||!rapport[c].trim())||!Array.isArray(rapport.paragraphes))return '';
      const disponibles=new Set(paragraphes.map(p=>p.indice)),sortie=blocs.slice();
      for(const {indice,texte} of rapport.paragraphes){
        if(!disponibles.delete(indice)||typeof texte!=='string'||!texte.trim())return '';
        sortie[indice]=texte.trim();
      }
      const copie=sortie.join('');
      return copie.length>=reponse.length*0.8?copie:'';
    }catch{return '';}
  }};
}

async function relireEtVerifier(appeler,{reponse,sansRelecture=false,mesurer=false,style,dossier,dossierReprise=dossier,annexes='',note,consigne='',etapes,verifierStructure},controle=verifierTexte){
  const usage={input_tokens:0,output_tokens:0};
  const initiale=reponse;
  const defautStructure=verifierStructure?.(reponse)||'';
  let rapport=defautStructure;
  let textesEvaluation = note?.textes;
  let renduEvaluation = note ? note.rendre(textesEvaluation) : '';
  const sources = normaliserExtrait(dossier || '');
  const texteRedige = texte => {
    const prose = note && verifierStructure ? texte.replace(/^ {0,3}>[^\r\n]*$/gm,'') : texte;
    return prose.replace(/«([^»]+)»|“([^”]+)”/gu, (citation, francaise, anglaise) => {
      const extrait = normaliserExtrait(francaise ?? anglaise);
      return extrait.length >= 10 && sources.includes(extrait) ? ' ' : citation;
    }).trim();
  };
  const brouillon = texteRedige(separerListes(reponse + renduEvaluation + annexes));
  if (brouillon.length >= 20 && brouillon.length <= 100000) {
    const diagnostic = await controle(brouillon);
    if (!diagnostic.valide) rapport = [rapport, diagnostic.rapport || diagnostic.etapes.join(', ')].filter(Boolean).join('\n\n');
  }
  if(sansRelecture){
    if(defautStructure)throw Error('structure_invalide');
    const finale=separerListes(reponse+renduEvaluation+annexes);
    if(brouillon.length<20||finale.length>100000)throw Error('relecture_redaction_incomplete');
    if(rapport)console.warn?.('Portalis : alerte de style');
    return {reponse:finale,usage};
  }
  let repriseIntegrale = false, lecturesIntegrales = 0, raison;
  for(let passage=0;passage<7;passage++){
    const reprise = passage && !repriseIntegrale ? preparerReprise(reponse, rapport, texteRedige) : null;
    if (!reprise && ++lecturesIntegrales > 3) break;
    const lecture=!passage&&etapes?.length&&reponse.length>=2200?preparerLecture(reponse,etapes,!!note):null;
    const instructions=lecture?INSTRUCTIONS_ETAPES:(reprise?INSTRUCTIONS_REPRISE:INSTRUCTIONS).join('\n\n');
    const system=[instructions,consigne,style,lecture&&note&&'Relis aussi les justifications de la note. Renvoie tous les textesEvaluation dans le même ordre et en même nombre, sans modifier les points, les citations ni les motifs retenus.'].filter(Boolean).join('\n\n');
    const message = JSON.stringify(lecture ? {dossier,paragraphes:lecture.paragraphes,rapport,annexes,...(note?{renduEvaluation,textesEvaluation}:{})} : reprise ? { dossier:dossierReprise, paragraphes:reprise.paragraphes, rapport,
      ...(passage>1 ? { tentative:passage, consigne:'Le contrôle a de nouveau signalé un passage. Change la construction de la phrase concernée en gardant son sens.' } : {}),
    } : {
      dossier, reponse, annexes, rapport,
      ...(note ? { renduEvaluation, textesEvaluation } : {}),
    });
    const longueur = reprise ? reprise.paragraphes.reduce((n,p)=>n+p.texte.length,0) : reponse.length + renduEvaluation.length;
    const budgetRelecture = Math.max(16000, Math.ceil(longueur / 2) + 10000);
    const format = lecture ? lecture.format : reprise ? FORMAT_REPRISE : note ? FORMAT_CORRECTION : null;
    const resultat=await appeler('',{
      model:MODELE_RELECTURE,stream:true,thinking:{type:'adaptive'},
      output_config: { effort: reprise ? 'medium' : 'low', ...(format ? { format } : {}) },
      system:[{type:'text',text:system,cache_control:{type:'ephemeral'}}],
      messages:[{role:'user',content:message}],
      max_tokens: Math.min(60000,budgetRelecture+passage*5000),
    },reprise?70000:170000);
    for(const cle of Object.keys(usage)){
      const nombre=resultat.usage?.[cle];
      if(!Number.isSafeInteger(nombre)||nombre<0)throw Error('usage_relecture_redaction');
      usage[cle]+=nombre;
    }
    if(resultat.stop_reason==='max_tokens'){raison='max_tokens';continue;}
    const brut = resultat.content?.filter(bloc=>bloc.type==='text').map(bloc=>bloc.text).join('\n\n').trim();
    if (resultat.stop_reason !== 'end_turn' || !brut)
      throw Object.assign(Error('relecture_redaction_incomplete'), { raison: resultat.stop_reason || 'contenu' });
    let corrige = lecture ? lecture.assembler(brut) : reprise ? appliquerReprise(reprise, brut) : brut;
    if (!corrige) {
      repriseIntegrale = true;
      continue;
    }
    if (note && !reprise) {
      try {
        const version = JSON.parse(brut);
        if (!version || (!lecture && typeof version.reponse !== 'string')) throw Error('relecture_redaction_incomplete');
        renduEvaluation = note.rendre(version.textesEvaluation);
        textesEvaluation = version.textesEvaluation;
        corrige = retirerEvaluation(lecture ? corrige : version.reponse);
      } catch (error) {
        if (!(error instanceof SyntaxError) && !['redaction_evaluation_incomplete', 'relecture_redaction_incomplete'].includes(error.message)) throw error;
        repriseIntegrale = true;
        raison = rapport = 'redaction_evaluation_incomplete';
        continue;
      }
    }
    if (corrige.length < 20 || corrige.length + renduEvaluation.length + annexes.length > 100000)
      throw Object.assign(Error('relecture_redaction_incomplete'), { raison: 'contenu' });
    const problemeStructure=verifierStructure?.(corrige);
    if(problemeStructure){
      reponse=corrige;
      raison='structure';
      rapport=problemeStructure;
      continue;
    }
    if (!reprise) repriseIntegrale = false;
    const finale = separerListes(corrige + renduEvaluation + annexes);
    const verification=await controle(texteRedige(finale));
    if(verification.valide)return {reponse:finale,usage,...(mesurer?{comparaison:mesurerRelecture(initiale,corrige)}:{})};
    reponse=separerListes(corrige);
    rapport=verification.rapport||verification.etapes.join(', ');
    raison=ETAPES.filter(etape=>rapport.startsWith(etape+'\n')||rapport.includes('\n\n'+etape+'\n')).join(',')||'controle';
  }
  console.warn?.('Portalis reprises épuisées',{raison,lecturesIntegrales});
  throw Object.assign(Error('redaction_a_reprendre'),{raison});
}
function mesurerRelecture(avant,apres){
  const blocs=texte=>texte.split(/\n\s*\n/).map(p=>p.replace(/\s+/g,' ').trim()).filter(Boolean);
  const originaux=blocs(avant),finaux=blocs(apres),comptes=new Map();
  for(const p of originaux)comptes.set(p,(comptes.get(p)||0)+1);
  let identiques=0;
  for(const p of finaux){
    if(comptes.get(p)>0){
      identiques++;
      comptes.set(p,comptes.get(p)-1);
    }
  }
  return {avant:originaux.length,apres:finaux.length,identiques};
}
module.exports={mesurerRelecture,preparerLecture,relireEtVerifier,signer};
