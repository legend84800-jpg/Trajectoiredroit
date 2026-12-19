const {createHash}=require('node:crypto');
const {gunzipSync}=require('node:zlib');
const {service}=require('./_portalis-store');
const version='43b238b50ce4908baaf42da70a89c2f2b292a76d9c8cadf5ca1b279695f1fe4f';
let banque;
async function charger(){
  const res=await service('/storage/v1/object/portalis-corpus/'+version+'.json.gz');
  const b=Buffer.from(await res.arrayBuffer());
  if(createHash('sha256').update(b).digest('hex')!==version)throw Error('exemples_integrite');
  return JSON.parse(gunzipSync(b,{maxOutputLength:2000000}));
}
const normaliser=t=>t.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const mots=t=>new Set((normaliser(t).match(/[a-z]{4,}/g)||[]).map(m=>m.replace(/s$/,'')).filter(m=>! /^(?:droit|arret|fiche|commentaire|pratique|dissertation|partie|sujet|cour|pour|dans|cette|avec|elle|etre|leur|plus|entre|fait|article|espece|selon|tout|meme|deux|quel|quelle|sont|doit|travailleur|comme|code|cette|texte|donne|plan|uniquement)$/.test(m)));
function choisir(lignes,exercice,sujet){
  const t=normaliser(sujet),q=mots(sujet);
  if(exercice==='sujets'&&/cas pratique|commentaire|fiche d.arr/.test(t))return [];
  const domaines=[
    [/droit du travail|licenciement|salari[eé]|employeur|prud.hom/,/travail/],
    [/droit administratif|conseil d.etat|service public|acte administratif/,/-da-|administratif/],
    [/contrats? specia/,/specia/],
    [/droit des contrats|vice du consentement|\bdol\b|contractuel|retractation|offre|pourparlers|erreur sur|authenticite/,/contrats(?![-_]specia)|obligations/],
    [/constitution|pouvoir constituant|regime parlementaire/,/constit/],
    [/droit de la famille|divorce|filiation|mariage/,/famille/],
    [/droit des societes|associes|dividendes/,/societes/],
    [/droit penal|infraction|delit/,/penal/],
    [/responsabilite civile|dommage|indemnisation/,/obligations/],
  ];
  const domaine=domaines.find(([re])=>re.test(t))?.[1];
  const candidats=[];
  for(const ligne of lignes){
    if(ligne.ex!==exercice||t.includes(normaliser(ligne.texte)))continue;
    if(domaine&&!domaine.test(normaliser(ligne.source)))continue;
    const source=mots(ligne.source.replace(/[-_]da[-_]/,' administratif '));
    const communs=s=>[...s].filter(m=>q.has(m)).length;
    const score=(domaine?2:0)+(/contrats/.test(ligne.source)&&/offre|retractation|consentement|\bdol\b/.test(t)?3:0)+3*communs(source)+communs(mots(ligne.texte));
    if(score>0)candidats.push({ligne,score});
  }
  const selection=[];
  for(const {ligne,score} of candidats.sort((a,b)=>b.score-a.score)){
    if(selection.length&&score<2)break;
    if(selection.some(x=>x.texte===ligne.texte)||selection.reduce((n,x)=>n+x.texte.length,0)+ligne.texte.length>1100)continue;
    selection.push(ligne);
    if(selection.length===2)break;
  }
  return selection;
}
async function exemples(exercice,sujet){
  if(!process.env.SUPABASE_SERVICE_ROLE_KEY)return [];
  banque??=charger().catch(()=>{banque=undefined;console.warn('Portalis exemples indisponibles');return [];});
  let delai;
  try{
    const lignes=await Promise.race([banque,new Promise(resolve=>{delai=setTimeout(()=>resolve([]),1800);})]);
    return choisir(lignes,exercice,sujet);
  }finally{clearTimeout(delai);}
}
module.exports={exemples,choisir};
