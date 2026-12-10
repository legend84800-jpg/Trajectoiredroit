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

function preparerReprise(reponse, rapport) {
  const blocs = reponse.split(/(\n[ \t]*\n+)/);
  const indices = new Set();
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
        .map(ligne => ligne.match(/(?:[:,]) « (.+) »$/u)?.[1]);
    } else {
      return null;
    }
    if (!extraits.length) return null;
    for (const extrait of extraits) {
      if (typeof extrait !== 'string' || extrait.length < 10) return null;
      const fragment = normaliserExtrait(extrait);
      const candidats = blocs.flatMap((bloc, indice) =>
        !bloc.trimStart().startsWith('>') && normaliserExtrait(bloc).includes(fragment) ? [indice] : []);
      if (candidats.length !== 1) return null;
      indices.add(candidats[0]);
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

const INSTRUCTIONS=[
  'Relis ce texte du point de vue de l’étudiant. Applique la checklist de Rédaction Julien à chaque phrase. Reprends ensuite la réponse entière et corrige ce qui manque de clarté.',
  'Vérifie les passages où l’étudiant doit deviner qui agit ou quelles conséquences suivent. Conserve les citations fidèles au dossier et les différences de droit qui changent la solution.',
  'Rends le texte final intégral. Dans une liste de sujets, commence par le premier énoncé. Le dossier sert de source et le rapport de contrôle désigne les passages à reprendre.',
  'Garde les références vérifiées. Suis le texte du juge figurant dans les références consultées pour expliquer la portée de sa décision. Laisse les consignes internes dans le dossier de travail.',
  'Quand un rapport désigne des passages, conserve les autres passages et reprends les passages signalés. Si le défaut porte sur les liaisons, relie les faits à la règle par une cause ou une conséquence que le lecteur peut suivre.',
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

async function relireEtVerifier(appeler,{reponse,style,dossier,annexes='',note,consigne='',verifierStructure},controle=verifierTexte){
  const usage={input_tokens:0,output_tokens:0};
  let rapport=verifierStructure?.(reponse)||'';
  let textesEvaluation = note?.textes;
  let renduEvaluation = note ? note.rendre(textesEvaluation) : '';
  const brouillon = separerListes(reponse + renduEvaluation + annexes);
  if (brouillon.length >= 20 && brouillon.length <= 100000) {
    const diagnostic = await controle(brouillon);
    if (!diagnostic.valide) rapport = [rapport, diagnostic.rapport || diagnostic.etapes.join(', ')].filter(Boolean).join('\n\n');
  }
  let repriseIntegrale = false;
  for(let passage=0;passage<3;passage++){
    const system=INSTRUCTIONS.join('\n\n')+'\n\n'+consigne+'\n\n'+style;
    const reprise = passage && !note && !repriseIntegrale ? preparerReprise(reponse, rapport) : null;
    const message = JSON.stringify(reprise ? { dossier, paragraphes:reprise.paragraphes, rapport } : {
      dossier, reponse, annexes, rapport,
      ...(note ? { renduEvaluation, textesEvaluation } : {}),
    });
    const longueur = reprise ? reprise.paragraphes.reduce((n,p)=>n+p.texte.length,0) : reponse.length + renduEvaluation.length;
    const budgetRelecture = Math.max(16000, Math.ceil(longueur / 2) + 10000);
    const format = reprise ? FORMAT_REPRISE : note ? FORMAT_CORRECTION : null;
    const resultat=await appeler('',{
      model:MODELE_RELECTURE,stream:true,thinking:{type:'adaptive'},
      output_config: { effort: 'low', ...(format ? { format } : {}) },
      system:[{type:'text',text:system,cache_control:{type:'ephemeral'}}],
      messages:[{role:'user',content:message}],
      max_tokens: Math.min(60000,budgetRelecture+passage*5000),
    },170000);
    for(const cle of Object.keys(usage)){
      const nombre=resultat.usage?.[cle];
      if(!Number.isSafeInteger(nombre)||nombre<0)throw Error('usage_relecture_redaction');
      usage[cle]+=nombre;
    }
    if(resultat.stop_reason==='max_tokens')continue;
    const brut = resultat.content?.filter(bloc=>bloc.type==='text').map(bloc=>bloc.text).join('\n\n').trim();
    if (resultat.stop_reason !== 'end_turn' || !brut)
      throw Object.assign(Error('relecture_redaction_incomplete'), { raison: resultat.stop_reason || 'contenu' });
    let corrige = reprise ? appliquerReprise(reprise, brut) : brut;
    if (!corrige) {
      repriseIntegrale = true;
      continue;
    }
    if (note) {
      try {
        const version = JSON.parse(brut);
        if (!version || typeof version.reponse !== 'string') throw Error('relecture_redaction_incomplete');
        renduEvaluation = note.rendre(version.textesEvaluation);
        textesEvaluation = version.textesEvaluation;
        corrige = retirerEvaluation(version.reponse);
      } catch (error) {
        if (!(error instanceof SyntaxError) && !['redaction_evaluation_incomplete', 'relecture_redaction_incomplete'].includes(error.message)) throw error;
        rapport = 'redaction_evaluation_incomplete';
        continue;
      }
    }
    if (corrige.length < 20 || corrige.length + renduEvaluation.length + annexes.length > 100000)
      throw Object.assign(Error('relecture_redaction_incomplete'), { raison: 'contenu' });
    const problemeStructure=verifierStructure?.(corrige);
    if(problemeStructure){
      reponse=corrige;
      rapport=problemeStructure;
      continue;
    }
    const finale = separerListes(corrige + renduEvaluation + annexes);
    const verification=await controle(finale);
    if(verification.valide)return {reponse:finale,usage};
    reponse=separerListes(corrige);
    rapport=verification.rapport||verification.etapes.join(', ');
  }
  throw Error('redaction_a_reprendre');
}
module.exports={relireEtVerifier,signer};
