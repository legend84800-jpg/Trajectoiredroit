const OUTIL_WEB=Object.freeze({type:'web_search_20250305',name:'web_search',max_uses:5});
const OUTIL_LECTURE=Object.freeze({type:'web_fetch_20250910',name:'web_fetch',max_uses:5});
const DOMAINES_JURIDIQUES=Object.freeze(['legifrance.gouv.fr','courdecassation.fr','conseil-etat.fr','conseil-constitutionnel.fr',
  'justice.gouv.fr','justice.fr','service-public.gouv.fr','senat.fr','assemblee-nationale.fr','eur-lex.europa.eu',
  'curia.europa.eu','echr.coe.int','icj-cij.org','dalloz.fr','lextenso.fr','cairn.info','hal.science','persee.fr','openedition.org','theses.fr']);
const MAX_REPRISES=2;
const DELAI_TOTAL=720000;

function urlSource(valeur) {
  if(typeof valeur!=='string'||/[\s\u0000-\u001f\u007f]/u.test(valeur))return null;
  try {
    const url=new URL(valeur);
    if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password)return null;
    return url.href.replace(/[()<>"\\]/g,caractere=>'%'+caractere.charCodeAt(0).toString(16).toUpperCase());
  } catch(_){return null;}
}
function titreSource(valeur,url) {
  const titre=typeof valeur==='string'?valeur.replace(/[\u0000-\u001f\u007f]/g,' ').trim():'';
  return (titre||new URL(url).hostname).replace(/[\\`*_{}\[\]()!]/g,'\\$&');
}
function sansNumero(texte){
  return texte.replace(/[ \t]*,?[ \t]*(?:pourvois?\s+)?(?:n[°º]s?\s*)?\d{2}[-‑–]\d{2}\.?\d{3}(?:\s*(?:,|et)\s*(?:n[°º]s?\s*)?\d{2}[-‑–]\d{2}\.?\d{3})*/gi,'');
}
function cleSource(url){
  const u=new URL(url);
  if(/(^|\.)legifrance\.gouv\.fr$/.test(u.hostname)&&/\/(?:JURITEXT|LEGIARTI|JORFTEXT)\d+/.test(u.pathname))
    return u.pathname.match(/(?:JURITEXT|LEGIARTI|JORFTEXT)\d+/)[0];
  return u.href;
}
function bibliographie(liens,decisions=[]){
  const vus=new Set(decisions.map(d=>cleSource(d.url)));
  const lignes=[];
  for(const {titre,url} of liens){
    const cle=cleSource(url);
    if(vus.has(cle))continue;
    vus.add(cle);
    const nom=sansNumero(typeof titre==='string'?titre:'').replace(/^France,\s*|(?:\s*[-–|]\s*)?L[ée]gifrance\s*$/gi,'').trim();
    const libelle=nom||(/(^|\.)legifrance\.gouv\.fr$/.test(new URL(url).hostname)?'Source '+(lignes.length+1):'');
    lignes.push('- ['+titreSource(libelle,url)+']('+url+')');
  }
  return lignes.length?'\n\n## Sources\n\n'+lignes.join('\n'):'';
}
function separerSources(contenu) {
  const liens=[];
  const lectures=(Array.isArray(contenu)?contenu:[]).filter(b=>b?.type==='web_fetch_tool_result'&&b.content?.type==='web_fetch_result').map(b=>b.content);
  const texte=(Array.isArray(contenu)?contenu:[]).filter(bloc=>bloc?.type==='text'&&typeof bloc.text==='string').map(bloc=>{

    for(const citation of Array.isArray(bloc.citations)?bloc.citations:[]) {
      const lecture=['char_location','page_location','content_block_location'].includes(citation?.type)?lectures[citation.document_index]:null;
      if(citation?.type!=='web_search_result_location'&&!lecture)continue;
      const url=urlSource(lecture?.url||citation.url);
      if(url)liens.push({url,titre:lecture?.content?.title||citation.title});
    }
    return bloc.text;
  }).reduce((texte,bloc)=>texte+(!texte||!bloc||/\s$/u.test(texte)||/^[\s\p{P}]/u.test(bloc)?'':'\n\n')+bloc,'').trim();
  return {texte,liens};
}
function serialiserTexte(contenu){
  const {texte,liens}=separerSources(contenu);
  return texte+bibliographie(liens);
}
function compteur(valeur) {
  if(valeur===undefined)return 0;
  if(!Number.isSafeInteger(valeur)||valeur<0)throw new Error('usage_invalide');
  return valeur;
}
function delaiDepasse() {
  const erreur=new Error('delai');erreur.name='TimeoutError';return erreur;
}
function sourcesLues(contenus){
  let restant=40000;const sources=[],vus=new Set();
  for(const bloc of contenus){
    const doc=bloc?.type==='web_fetch_tool_result'?bloc.content:null,url=urlSource(doc?.url),source=doc?.content?.source;
    if(doc?.type!=='web_fetch_result'||!url||vus.has(url)||source?.type!=='text'||typeof source.data!=='string'||restant<=0)continue;
    vus.add(url);const texte=source.data.slice(0,restant);restant-=texte.length;
    sources.push({url,titre:doc.content.title||'',texte});
  }
  return sources;
}
function outilsRecherche({allowedDomains,lireSources,recherches=OUTIL_WEB.max_uses}){
    const domaine=allowedDomains?.length?{allowed_domains:allowedDomains.slice()}:{};
    return [{...OUTIL_WEB,max_uses:recherches,...domaine},...(lireSources?[{...OUTIL_LECTURE,...domaine}]:[])];
}
async function genererAvecRecherche(anthropic,payload,{timeoutMs=DELAI_TOTAL,maintenant=Date.now,allowedDomains,budgetTotal=payload?.max_tokens,lireSources=false,autoriser=true,maxRecherchesParAppel=OUTIL_WEB.max_uses,reserveReprise=0,signalerReprise=()=>{},observerArret=()=>{},annexer=false}={}) {
  if(typeof anthropic!=='function'||!payload||!Array.isArray(payload.messages)||
    !Number.isSafeInteger(payload.max_tokens)||payload.max_tokens<1||
    !Number.isFinite(timeoutMs)||timeoutMs<=0||!Number.isSafeInteger(budgetTotal)||budgetTotal<payload.max_tokens||
    !Number.isSafeInteger(reserveReprise)||reserveReprise<0||reserveReprise>budgetTotal-payload.max_tokens)throw new Error('configuration_recherche');
  const limite=Math.min(timeoutMs,DELAI_TOTAL),debut=maintenant();
  const usage={input_tokens:0,output_tokens:0,server_tool_use:{web_search_requests:0}};
  const incomplet = raison => Object.assign(new Error('reponse_incomplete'), { raison });
  const erreurs=new Set(),appels=new Set(),termines=new Set(),contenus=[];
  let messages=payload.messages.slice(),reussies=0;
  let secours=false, plafond=budgetTotal-reserveReprise, outils=null;
  for(let reprise=0;reprise<=MAX_REPRISES;reprise++) {
    const restant=Math.floor(limite-(maintenant()-debut));
    if(restant<=0)throw delaiDepasse();
    const jetons=Math.min(payload.max_tokens,plafond-usage.output_tokens);
    const recherches=OUTIL_WEB.max_uses-Math.max(usage.server_tool_use.web_search_requests,termines.size);
    if(jetons<=0||recherches<=0)throw incomplet(jetons<=0?'budget_epuise':'recherches_epuisees');
    // Une conversation reprise garde les mêmes outils, sinon Sonnet 5.6 refuse ses blocs de réflexion (erreur 400).
    outils??=outilsRecherche({allowedDomains,lireSources,recherches:Math.min(recherches,maxRecherchesParAppel)});
    const config=secours ? {output_config:{...payload.output_config,
      task_budget:{type:'tokens',total:reserveReprise}}} : {};
    const resultat=await anthropic('',{...payload,...config,messages,max_tokens:jetons,...(autoriser?{tools:outils}:{})},restant);
    if(maintenant()-debut>=limite)throw delaiDepasse();
    if(!resultat||!Array.isArray(resultat.content))throw incomplet('contenu_absent');
    usage.input_tokens+=compteur(resultat.usage?.input_tokens);
    usage.output_tokens+=compteur(resultat.usage?.output_tokens);
    usage.server_tool_use.web_search_requests+=compteur(resultat.usage?.server_tool_use?.web_search_requests);
    for(const cle of ['cache_creation_input_tokens','cache_read_input_tokens']) {
      if(resultat.usage?.[cle]!==undefined)usage[cle]=(usage[cle]||0)+compteur(resultat.usage[cle]);
    }
    if(usage.output_tokens>plafond)throw incomplet('budget_depasse');
    contenus.push(...resultat.content);
    for(const bloc of resultat.content) {
      if(bloc?.type==='server_tool_use'&&bloc.name==='web_search'&&typeof bloc.id==='string')appels.add(bloc.id);
      if(bloc?.type!=='web_search_tool_result')continue;
      if(typeof bloc.tool_use_id==='string')termines.add(bloc.tool_use_id);
      if(Array.isArray(bloc.content))reussies++;
      else if(bloc.content?.type==='web_search_tool_result_error')
        erreurs.add(typeof bloc.content.error_code==='string'?bloc.content.error_code:'inconnue');
    }
    // Repartir du dossier initial, sans mêler la copie tronquée au nouveau texte.
    // Les deux essais partagent le délai, le quota web et le budget de sortie.
    if (resultat.stop_reason==='max_tokens') {
      const tempsRestant=limite-(maintenant()-debut);
      const recherchesRestantes=OUTIL_WEB.max_uses-Math.max(usage.server_tool_use.web_search_requests,termines.size);
      const reflexion=resultat.usage?.output_tokens_details?.thinking_tokens;
      observerArret({secours,tempsRestant,recherchesRestantes,jetons,sortie:usage.output_tokens,
        reflexion:Number.isSafeInteger(reflexion)?reflexion:null});
      if (!reserveReprise || secours || reprise>=MAX_REPRISES || tempsRestant<180000 || recherchesRestantes<=0)
        throw incomplet('max_tokens');
      secours=true;
      plafond=usage.output_tokens+reserveReprise;
      messages=payload.messages.slice();
      outils=null;
      contenus.length=0;
      erreurs.clear();
      signalerReprise();
      continue;
    }
    if(resultat.stop_reason==='end_turn') {
      const texte=contenus.filter(bloc=>bloc?.type==='text'&&typeof bloc.text==='string').map(bloc=>bloc.text).join('\n\n').trim();
      if(texte.length<20)throw incomplet('texte_absent');
      const {texte:corps,liens}=separerSources(contenus);
      let reponse=corps;
      if(erreurs.size){
        const avertissement='\n\nLa recherche Internet a rencontré une erreur. Les éléments qui en dépendent restent à vérifier.';
        if(payload.output_config?.format?.schema?.properties?.reponse){
          const rapport=JSON.parse(reponse);
          if(typeof rapport?.reponse!=='string')throw incomplet('texte_absent');
          rapport.reponse+=avertissement;
          reponse=JSON.stringify(rapport);
        }else reponse+=avertissement;
      }
      if(!annexer)reponse+=bibliographie(liens);
      return {reponse,liens,usage,stop_reason:'end_turn',sources:sourcesLues(contenus),recherches:{effectuees:usage.server_tool_use.web_search_requests,
        tentatives:appels.size,reussies,erreurs:[...erreurs]}};
    }
    if(resultat.stop_reason!=='pause_turn'||reprise===MAX_REPRISES)throw incomplet(resultat.stop_reason==='pause_turn'?'reprises_epuisees':resultat.stop_reason||'arret_absent');
    // Les blocs signés et chiffrés doivent revenir à Anthropic sans transformation.
    messages=[...messages,{role:'assistant',content:resultat.content}];
  }
  throw new Error('reponse_incomplete');
}
module.exports={outilsRecherche,bibliographie,sansNumero,OUTIL_WEB,OUTIL_LECTURE,DOMAINES_JURIDIQUES,MAX_REPRISES,DELAI_TOTAL,genererAvecRecherche,serialiserTexte,sourcesLues};
