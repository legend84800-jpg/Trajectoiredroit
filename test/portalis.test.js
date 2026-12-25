const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const lire=f=>fs.readFileSync(path.join(root,f),'utf8');
const USER='10000000-0000-4000-8000-000000000001';
const ID='20000000-0000-4000-8000-000000000001';
function rapportRelecture(payload,corrections=[]){
  const extrait=payload.messages[0].content.match(/<document[^>]*>\n([\s\S]*?)\n<\/document>/)?.[1];
  assert.ok(extrait);
  return {reperes:[{reference:'Décision de test',points:[{statut:'a_rechercher',enonce:'Le sujet doit être examiné.',extrait}]}],corrections,blocages:[]};
}
const res=()=>({headers:{},setHeader(n,v){this.headers[n]=v;},status(c){this.statusCode=c;return this;},json(p){this.payload=p;return this;},end(){}});
function charger(file,stubs,globals={}){
  if(file==='api/_portalis-generation.js')stubs={
    './_portalis-skills':{chargerMethode:async()=>({system:'',style:''})},
    './_portalis-redaction':{relireEtVerifier:async(_,{reponse,annexes=''})=>({reponse:reponse+annexes,usage:{input_tokens:0,output_tokens:0}})},
    ...stubs,
  };
  if(file==='api/_portalis-generation.js'&&!Object.hasOwn(stubs,'./_portalis-corpus')) {
    const corpus=require('../api/_portalis-corpus');
    stubs={...stubs,'./_portalis-corpus':{...corpus,rechercher:async()=>({version:'fixture-vide',passages:[]})}};
  }
  const module={exports:{}};
  const realRequire=require('node:module').createRequire(path.join(root,file));
  const requireStub=name=>Object.hasOwn(stubs,name)?stubs[name]:realRequire(name);
  requireStub.resolve=realRequire.resolve;
  vm.runInNewContext(lire(file),{require:requireStub,module,console:{error(...args){if(process.env.DEBUG_PORTALIS_TEST)console.error(...args);},log(){}},Buffer,AbortSignal,URLSearchParams,setTimeout,clearTimeout,process:{env:{ANTHROPIC_API_KEY:'fixture'}},...globals});
  return module.exports;
}
function chargerStore(fetch){
  return charger('api/_portalis-store.js',{}, {fetch,process:{env:{
    SUPABASE_URL:'https://supabase.example.test',SUPABASE_SERVICE_ROLE_KEY:'fixture'
  }}});
}
test('les RPC sans résultat acceptent HTTP 204 et conservent les résultats JSON',async()=>{
  const responses=[new Response(null,{status:204}),new Response('false'),new Response('true'),new Response('{"actif":true,"restant":60}'),new Response('')];
  const store=chargerStore(async()=>responses.shift());
  assert.equal(await store.rpc('portalis_synchroniser',{}),null);
  assert.equal(await store.rpc('portalis_echouer',{}),false);
  assert.equal(await store.rpc('portalis_terminer',{}),true);
  assert.equal((await store.rpc('portalis_etat',{})).restant,60);
  await assert.rejects(store.rpc('portalis_etat',{}),{name:'SyntaxError'});
});
test('un paiement Pro crédite sa période après une synchronisation HTTP 204',async()=>{
  const calls=[];
  const store=chargerStore(async(url,options)=>{
    calls.push({name:url.split('/').pop(),args:JSON.parse(options.body)});
    return new Response(null,{status:204});
  });
  const billing=charger('api/_portalis-billing.js',{'./_portalis-store':store});
  const metadata={portalis:'abonnement',supabase_user_id:USER,formule:'pro'};
  const stripe={
    checkout:{sessions:{retrieve:async()=>({metadata,payment_status:'paid',subscription:'sub_fixture',customer:'cus_fixture'})}},
    subscriptions:{retrieve:async()=>({id:'sub_fixture',metadata,status:'active',customer:'cus_fixture',created:1760000000,
      latest_invoice:'in_fixture',items:{data:[{current_period_start:1760000000,current_period_end:1762592000}]}})},
    invoices:{retrieve:async()=>({id:'in_fixture',subscription:'sub_fixture',status:'paid',currency:'eur',amount_paid:1800,
      billing_reason:'subscription_create',lines:{data:[{amount:1800,period:{start:1760000000,end:1762592000}}]}})}
  };
  assert.equal(await billing.synchroniserSession(stripe,'cs_live_fixture',USER),true);
  assert.deepEqual(calls.map(call=>call.name),['portalis_synchroniser','portalis_crediter_periode']);
  assert.equal(calls[1].args.p_formule,'pro');
  assert.equal(calls[1].args.p_facture,'in_fixture');
});
test('les anciens liens conduisent à ExoDroit IA et le compte retrouve son espace',()=>{
  const redirects=JSON.parse(lire('vercel.json')).redirects;
  for(const source of ['/portalis.html','/portalis','/exodroit','/outil-fiche-arret.html','/outil-fiche-arret'])assert.equal(redirects.find(r=>r.source===source).destination,'/exodroit.html');
  assert.match(lire('mon-compte.html'),/href="exodroit.html#espace"/);
  assert.match(lire('index.html'),/href="exodroit\.html\?formule=portalis#choix"[^>]*data-tjd-portalis-formule="portalis"/);
  assert.match(lire('sitemap.xml'),/https:\/\/trajectoiredroit.com\/exodroit.html/);
});
test('la génération, la récupération et la gestion refusent une identité non vérifiée',async()=>{
  const store=require('../api/_portalis-store');
  const denied=()=>{throw new store.ErreurPortalis('connexion_requise','Connexion requise',401);};
  const handler=charger('api/generer.js',{'./_portalis-store':{...store,authentifier:denied}});
  const result=res();await handler({method:'POST',headers:{},body:{supabaseUserId:USER}},result);assert.equal(result.statusCode,401);
  const retrouver=res();await handler({method:'POST',headers:{},body:{action:'retrouver_abonnement',supabaseUserId:USER}},retrouver);
  assert.equal(retrouver.statusCode,401);
  const checkout=charger('api/_portalis-checkout.js',{'./_portalis-store':{...store,authentifier:denied},'./_stripe':{creerClientStripe(){assert.fail('Stripe appelé avant Auth');}}}).checkout;
  for(const body of [{type:'portal',supabaseUserId:USER},{type:'portalis_recharge',nombre:60}]){
    const r=res();await checkout({headers:{}},r,body);assert.equal(r.statusCode,401);
  }
  const r=res();
  await checkout({headers:{authorization:'Bearer perime'}},r,{mode:'subscription',formule:'pro',emailAchat:'fixture@example.test'});
  assert.equal(r.statusCode,401);
});
test('les limites incluent documents et consigne, les pages du PDF viennent du serveur',async()=>{
  const doc={id:ID,pages:10,texte:'Texte du PDF suffisamment long.',cree_le:new Date().toISOString()};
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[doc]}});
  await assert.rejects(generation.preparer({exercice:'fiche',demandeId:ID,texte:'a'.repeat(2001),documents:[ID]},USER),{code:'pages'});
  await assert.rejects(generation.preparer({exercice:'fiche',demandeId:ID,texte:'a'.repeat(39999),documents:[ID]},USER),{code:'caracteres'});
  assert.throws(()=>generation.validerCorps({exercice:'cas',demandeId:ID,question:'a'.repeat(2001)}),{code:'consigne'});
  assert.throws(()=>generation.validerCorps({exercice:'cas',demandeId:ID,documents:[ID,ID]}),{code:'documents'});
  await assert.rejects(generation.preparer({exercice:'fiche',demandeId:ID,texte:'',documents:[]},USER),{code:'document_expire'});
});
test('ExoDroit IA examine les sources privées pendant la rédaction et débite seulement la réponse contrôlée',async t=>{
  const {createHash}=require('node:crypto');
  const {gzipSync}=require('node:zlib');
  const sha=texte=>createHash('sha256').update(texte).digest('hex');
  const chemin='.claude/skills/redaction-julien/SKILL.md',canon='Méthode canonique.\nDévelopper les conditions de la règle.\n';
  const archives={fichiers:{[chemin]:{texte:canon,sha256:sha(canon)}},exercices:{sujets:[chemin],'fiche-complete':[chemin]},
    chatgpt:Object.fromEntries(['sujets','fiche-complete'].map(exercice=>[exercice,{titre:'Projet ChatGPT de Julien',texte:'Première source privée.'}])),
    eleves:Object.fromEntries(['sujets','fiche-complete'].map(exercice=>[exercice,{titre:'Dossier Élèves Droit',texte:'Seconde source privée.'}]))};
  const archive=gzipSync(JSON.stringify(archives)),manifeste={sha256:sha(archive),octets:archive.length};
  const skills=charger('api/_portalis-skills.js',{
    './_portalis-skills-manifest.json':manifeste,
    './_portalis-store':{service:async()=>Response.json([{archive:archive.toString('base64')}])},
  });
  const scenarios=[
    {exercice:'sujets',valide:true},
    {exercice:'sujets',valide:false},
    {exercice:'fiche-complete',valide:true,reference:'(Civ. 1re, 6 mai 2010, n°08-14.461).'},
  ];
  for(const scenario of scenarios)await t.test(JSON.stringify(scenario),async()=>{
    const ordre=[];

    const corpus=require('../api/_portalis-corpus');
    const documents=async()=>[{id:ID,texte:'L’offre est ferme lorsque le vendeur est engagé.\fLa réserve objective dépend du stock. '+(scenario.reference||''),
      pages:2,cree_le:new Date().toISOString()}];
    const brouillon='La proposition présente deux questions sur la formation de la vente.';
    const revision=scenario.reference?
      '# Les caractères de l’offre\n\n## I. La formation de la vente\n\n### A. La fermeté\n\nLe vendeur s’engage à vendre si le destinataire accepte.\n\n### B. La précision\n\nLa proposition fixe la chose et le prix.':
      'Exposez les conditions qui permettent à un destinataire d’accepter une offre de vente.';
    const fetch=async(url,options)=>{
      const p=JSON.parse(options.body);
      if(url.endsWith('/count_tokens')){
        if(!p.system)return Response.json({input_tokens:50000});
        assert.ok(p.system.includes(canon));assert.ok(p.system.includes('</consignes>'));
        const message=p.messages[0].content,balises=['<page numero="2">','<projet_chatgpt_julien>','<corpus_pedagogique','<methode_dossier_eleves_droit>'];
        assert.ok(balises.every((balise,i)=>message.indexOf(balise)>(i?message.indexOf(balises[i-1]):-1)));
        return Response.json({input_tokens:192000});
      }
      if(url.endsWith('/portalis-redaction')){
        const diagnostic = p.texte === brouillon;
        ordre.push(diagnostic ? 'diagnostic' : 'contrôles');
        if (!diagnostic) assert.equal(p.texte,revision);
        assert.equal(p.version,manifeste.sha256);
        assert.match(options.headers['X-Portalis-Signature'],/^[a-f0-9]{64}$/);
        return Response.json({valide:scenario.valide&&!diagnostic,sha256:sha(p.texte),
          etapes:['vale','anti-ia','style-positif'],rapport:'Une phrase à reprendre.'});
      }
      let texte;
      assert.equal(p.output_config?.format,undefined);
      if(p.model.includes('sonnet')){
        ordre.push('rédaction');
        assert.equal(Boolean(p.tools),true);
        if(scenario.reference)assert.ok(p.tools.some(outil=>outil.name==='web_fetch'));
        assert.ok(p.system[0].text.includes(canon));
        assert.equal(p.output_config.effort,'medium');
        texte=revision;
      }else{
        assert.fail('relecture IA inattendue');
      }
      return Response.json({stop_reason:'end_turn',content:[{type:'text',text:texte}],usage:{input_tokens:100,output_tokens:20}});
    };
    const relecture=charger('api/_portalis-redaction.js',{'./_portalis-skills-manifest.json':manifeste},
      {fetch,process:{env:{SUPABASE_SERVICE_ROLE_KEY:'fixture'}}});
    const generation=charger('api/_portalis-generation.js',{'./_portalis-skills':skills,'./_portalis-redaction':relecture,
      './_portalis-corpus':{...corpus,rechercher:async()=>({version:'corpus-test',passages:[{id:'premier',sourceId:'cours',titreSource:'Cours de Julien',
        type:'cours',matiere:'contrats',pageDebut:10,pageFin:10,texte:'Contenu pédagogique.'}]})},
      './_portalis-store':{...require('../api/_portalis-store'),documents,rpc:async(name,args)=>{
        if(name==='portalis_etat')return {actif:true,restant:60};
        if(name==='portalis_reserver'){ordre.push('réserver');return {code:'reservee',formule:'portalis'};}
        if(name==='portalis_terminer'){ordre.push('terminer');assert.equal(args.p_reponse,revision);}
        if(name==='portalis_echouer')ordre.push('restituer');
        return true;
      }}},{fetch});
    const demande=generation.generer({exercice:scenario.exercice,demandeId:ID,documents:[ID],question:'Travaille à partir du cours.'},USER);
    assert.equal((await demande).reponse,revision);
    assert.deepEqual(ordre,['réserver','rédaction','contrôles','terminer']);
  });
});
test('une réponse tronquée restitue la réservation et ne se termine jamais',async()=>{
  const calls=[];
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(name)=>{
    calls.push(name);if(name==='portalis_etat')return{actif:true};if(name==='portalis_reserver')return{code:'reservee',formule:'portalis'};return true;
  }}},{fetch:async url=>({ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:{stop_reason:'max_tokens',content:[{type:'thinking',thinking:'Réflexion privée.'},{type:'text',text:'Une réponse coupée qui ne doit pas être facturée.'}],usage:{input_tokens:100,output_tokens:3000}}})});
  await assert.rejects(generation.generer({exercice:'cas',demandeId:ID,texte:'Un sujet suffisamment long pour être traité.'},USER),{code:'generation_echouee'});
  assert.ok(calls.includes('portalis_echouer'));assert.ok(!calls.includes('portalis_terminer'));
});
test('deux rédactions Élite tronquées rendent le crédit une seule fois', async () => {
  const appels = [], redactions = [];
  const generation = charger('api/_portalis-generation.js', {
    './_portalis-store': { ...require('../api/_portalis-store'), documents: async () => [], rpc: async nom => {
      appels.push(nom);
      if (nom === 'portalis_etat') return { actif: true };
      if (nom === 'portalis_reserver') return { code: 'reservee', formule: 'pro' };
      return true;
    } },
  }, { fetch: async (url, options) => {
    if (url.endsWith('/count_tokens')) return Response.json({ input_tokens: 100 });
    const { output_config, max_tokens } = JSON.parse(options.body);
    redactions.push({ effort: output_config.effort, max_tokens });
    return Response.json({
      stop_reason: 'max_tokens', content: [], usage: { input_tokens: 100, output_tokens: max_tokens },
    });
  } });

  await assert.rejects(generation.generer({ exercice: 'cas', demandeId: ID, texte: 'Un sujet de droit des contrats suffisamment long.' }, USER),
    { code: 'generation_echouee' });
  assert.deepEqual(redactions, [{ effort: 'high', max_tokens: 48000 }, { effort: 'high', max_tokens: 20000 }]);
  assert.equal(appels.filter(nom => nom === 'portalis_reserver').length, 1);
  assert.equal(appels.filter(nom => nom === 'portalis_echouer').length, 1);
  assert.ok(!appels.includes('portalis_terminer'));
});

test('une expiration du modèle rend le crédit et signale un délai', async () => {
  const appels = [];
  const generation = charger('api/_portalis-generation.js', {
    './_portalis-store': { ...require('../api/_portalis-store'), documents:async()=>[], rpc:async(nom,args)=>{
      appels.push({nom,args});
      if(nom==='portalis_etat')return {actif:true};
      if(nom==='portalis_reserver')return {code:'reservee',formule:'pro'};
      return true;
    } },
  }, { fetch:async url=>{
    if(url.endsWith('/count_tokens'))return Response.json({input_tokens:100});
    throw new DOMException('Délai de lecture dépassé.','TimeoutError');
  } });
  await assert.rejects(generation.generer({exercice:'commentaire-compare',demandeId:ID,
    texte:'Deux décisions de justice suffisent pour traiter le sujet fictif.'},USER),{code:'generation_echouee'});
  assert.equal(appels.find(a=>a.nom==='portalis_signaler_echec').args.p_code,'delai');
  assert.equal(appels.filter(a=>a.nom==='portalis_echouer').length,1);
  assert.ok(!appels.some(a=>a.nom==='portalis_terminer'));
});

test('une recherche en pause reprend sous la même réservation et enregistre les usages cumulés',async()=>{
  const calls=[],payloads=[];
  const pause={stop_reason:'pause_turn',content:[{type:'server_tool_use',id:'srv1',name:'web_search',input:{query:'article 1117 Legifrance'}},
    {type:'web_search_tool_result',tool_use_id:'srv1',content:[{type:'web_search_result',url:'https://www.legifrance.gouv.fr/',encrypted_content:'contenu-prive'}]}],
    usage:{input_tokens:100,output_tokens:50,server_tool_use:{web_search_requests:1}}};
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(name,args)=>{
    calls.push({name,args});if(name==='portalis_etat')return{actif:true};if(name==='portalis_reserver')return{code:'reservee',formule:'portalis'};return true;
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body);payloads.push(p);
    return{ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:payloads.length===2?pause:
      {stop_reason:'end_turn',content:[{type:'text',text:'La règle est expliquée avec sa source officielle.',citations:[{type:'web_search_result_location',title:'Légifrance',url:'https://www.legifrance.gouv.fr/'}]}],usage:{input_tokens:200,output_tokens:80}}};
  }});
  const result=await generation.generer({exercice:'cas',demandeId:ID,texte:'Un sujet de droit des contrats suffisamment long.'},USER);
  assert.equal(calls.filter(c=>c.name==='portalis_reserver').length,1);
  assert.equal(calls.filter(c=>c.name==='portalis_terminer').length,1);
  assert.ok(!calls.some(c=>c.name==='portalis_echouer'));
  assert.deepEqual(payloads[2].messages.at(-1).content,pause.content);
  assert.deepEqual(payloads[2].tools,payloads[1].tools);
  const termine=calls.find(c=>c.name==='portalis_terminer').args;
  assert.equal(termine.p_entree,300);assert.equal(termine.p_sortie,130);
  assert.match(result.reponse,/\[Source 1\]\(https:\/\/www\.legifrance\.gouv\.fr\/\)/);
  assert.equal(termine.p_reponse,result.reponse);
});
test('une recherche qui reste en pause restitue un seul crédit et conserve aucune réponse partielle',async()=>{
  const calls=[];
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(name)=>{
    calls.push(name);if(name==='portalis_etat')return{actif:true};if(name==='portalis_reserver')return{code:'reservee',formule:'portalis'};return true;
  }}},{fetch:async url=>({ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:
    {stop_reason:'pause_turn',content:[{type:'text',text:'Une analyse provisoire en cours de recherche.'}],usage:{input_tokens:20,output_tokens:10}}})});
  await assert.rejects(generation.generer({exercice:'cas',demandeId:ID,texte:'Un sujet juridique suffisamment long pour être traité.'},USER),{code:'generation_echouee'});
  assert.equal(calls.filter(n=>n==='portalis_reserver').length,1);
  assert.equal(calls.filter(n=>n==='portalis_echouer').length,1);
  assert.ok(!calls.includes('portalis_terminer'));
});
test('les quinze combinaisons utilisent les budgets et les efforts de la formule réservée',async t=>{
  const {budgetSortie}=require('../api/_portalis-config');
  const systemes=new Map();
  for(const exercice of ['fiche','commentaire','commentaire-compare','cas','dissertation'])for(const [formule,effort,index] of [['portalis','medium',0],['classique','medium',1],['pro','high',2]])await t.test(`${exercice} ${formule}`,async()=>{
    const calls=[],payloads=[],timeouts=[],headers=[];
    const compare=exercice==='commentaire-compare';
    const jetonsRedaction = compare ? [32000,36000,45000][index] : [22000,28000,41000][index];
    const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(name)=>{
      calls.push(name);if(name==='portalis_etat')return{actif:true};if(name==='portalis_reserver')return{code:'reservee',formule};return true;
    }}},{AbortSignal:{timeout:ms=>{timeouts.push(ms);return undefined;},any:signals=>signals.find(Boolean)},fetch:async(url,options)=>{const p=JSON.parse(options.body);payloads.push(p);headers.push(options.headers);return{ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:p.system.includes('# Relecture finale du commentaire comparé')?
      {stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(rapportRelecture(p))}],usage:{input_tokens:100,output_tokens:40}}:
      {stop_reason:'end_turn',content:[{type:'thinking',thinking:'Réflexion privée.'},{type:'text',text:'Une première partie complète pour cet exercice.'},{type:'redacted_thinking',data:'fixture'},{type:'text',text:'Une seconde partie qui termine la réponse.'}],usage:{input_tokens:100,output_tokens:jetonsRedaction}}};}});
    const result=await generation.generer({exercice,demandeId:ID,texte:'Un sujet suffisamment long pour être traité.',formule:'pro',effort:'max',max_tokens:99999},USER);
    const budgets=compare?[66000,74000,88000]:[42000,48000,68000];
    const budget=budgets[index];
    assert.equal(budgetSortie(exercice,formule),budget);
    if (!compare) assert.equal(payloads.length, 2);
    assert.equal(payloads[1].stream,true);
    assert.equal(payloads[1].model,'claude-sonnet-5-6');
    assert.equal(payloads[1].output_config.effort,effort);assert.equal(payloads[1].max_tokens,compare?budget-24000:formule==='pro'?48000:budget-4000);
    if(compare){
      assert.equal(payloads.length,6);assert.equal(payloads[3].max_tokens,Math.min(20000,budget-jetonsRedaction-10000));
      assert.equal(payloads[5].max_tokens,20000);assert.match(payloads[5].system,/Dernier contrôle de cohérence/);
      assert.equal(payloads[3].output_config.effort,'low');assert.equal(payloads[5].output_config.effort,'medium');
      for(const i of [3,5]){assert.equal(payloads[i].model,'claude-opus-5-5');assert.equal(payloads[i].stream,true);}
      for(const i of [3,5]){
        assert.deepEqual(payloads[i].output_config.task_budget,{type:'tokens',total:24000});
        assert.equal(payloads[i].output_config.format.type,'json_schema');
        assert.equal(headers[i]['anthropic-beta'],'task-budgets-2026-03-13');
      }
      assert.equal(calls.filter(n=>n==='portalis_prolonger_relecture').length,2);
    }
    assert.equal(payloads[1].system,payloads[0].system);assert.deepEqual(payloads[1].messages,payloads[0].messages);
    if(systemes.has(exercice))assert.equal(payloads[1].system,systemes.get(exercice));else systemes.set(exercice,payloads[1].system);
    assert.doesNotMatch(payloads[1].system,/900\s*mots/i);assert.equal(timeouts[0],15000);assert.ok(timeouts[1]>0&&timeouts[1]<=720000);
    if (compare) assert.ok(timeouts[1]>400000&&timeouts[1]<=480000);
    assert.deepEqual(payloads[0].tools,payloads[1].tools);assert.equal(payloads[1].tools[0].name,'web_search');
    assert.deepEqual(payloads[1].output_config.task_budget, { type: 'tokens', total: 24000 });
    for (const [i, header] of headers.entries()) {
      const utiliseBudgetIndicatif = i === 1 || (compare && [3, 5].includes(i));
      assert.equal(header['anthropic-beta'], utiliseBudgetIndicatif ? 'task-budgets-2026-03-13' : undefined);
    }
    assert.deepEqual(payloads[1].tools[0].allowed_domains,compare?require('../api/_portalis-web').DOMAINES_JURIDIQUES:undefined);
    assert.equal(result.reponse,'Une première partie complète pour cet exercice.\n\nUne seconde partie qui termine la réponse.');
    assert.ok(calls.includes('portalis_terminer'));assert.ok(!calls.includes('portalis_echouer'));
  });
  assert.throws(()=>budgetSortie('inconnu','pro'),{message:'configuration_budget'});
  assert.throws(()=>budgetSortie('cas','inconnu'),{message:'configuration_budget'});
});
test('les deux relectures corrigent successivement la copie avant un seul débit et cumulent les usages',async()=>{
  const calls=[],payloads=[];
  const brouillon='Les juges ont déjà renvoyé l’affaire. Le vendeur doit encore obtenir le renvoi.';
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(nom,args)=>{
    calls.push({nom,args});if(nom==='portalis_etat')return{actif:true};if(nom==='portalis_reserver')return{code:'reservee',formule:'portalis'};return true;
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body);payloads.push(p);
    return{ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:
      p.system.includes('# Relecture finale du commentaire comparé')?{stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(rapportRelecture(p,p.system.includes('Dernier contrôle de cohérence')?
        [{avant:'Les juges ont déjà renvoyé l’affaire.',apres:'La Cour a renvoyé l’affaire devant le juge compétent.'}]:
        [{avant:'Le vendeur doit encore obtenir le renvoi.',apres:'Le juge de renvoi doit encore statuer sur la demande du vendeur.'}]))}],usage:{input_tokens:200,output_tokens:70}}:
      {stop_reason:'end_turn',content:[{type:'text',text:brouillon}],usage:{input_tokens:100,output_tokens:300}}};
  }});
  const resultat=await generation.generer({exercice:'commentaire-compare',demandeId:ID,texte:'Les textes de deux décisions suffisamment longs pour ce test.'},USER);
  assert.equal(calls.filter(c=>c.nom==='portalis_reserver').length,1);assert.equal(calls.filter(c=>c.nom==='portalis_terminer').length,1);
  assert.ok(!calls.some(c=>c.nom==='portalis_echouer'));assert.match(resultat.reponse,/doit encore statuer sur la demande/);assert.doesNotMatch(resultat.reponse,/obtenir le renvoi/);
  assert.match(resultat.reponse,/La Cour a renvoyé/);assert.match(payloads[5].messages[0].content,/Le juge de renvoi doit encore statuer/);
  assert.match(payloads[3].messages[0].content,/<copie_a_relire>/);assert.doesNotMatch(payloads[3].messages[0].content,/<corpus_pedagogique>/);
  const terme=calls.find(c=>c.nom==='portalis_terminer').args;assert.equal(terme.p_reponse,resultat.reponse);assert.equal(terme.p_entree,500);assert.equal(terme.p_sortie,440);
});
test('un commentaire Pro dépassant 18 000 jetons termine ses deux relectures dans le budget de la formule',async()=>{
  const calls=[];let redactions=0,relectures=0;
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(nom,args)=>{
    calls.push({nom,args});if(nom==='portalis_etat')return{actif:true};if(nom==='portalis_reserver')return{code:'reservee',formule:'pro'};return true;
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body);
    if(url.endsWith('count_tokens'))return new Response(JSON.stringify({input_tokens:100}));
    const revue=p.system.includes('# Relecture finale du commentaire comparé');
    if(revue)relectures++;else redactions++;
    return new Response(JSON.stringify({stop_reason:!revue&&p.max_tokens<19000?'max_tokens':'end_turn',
      content:[{type:'text',text:revue?JSON.stringify(rapportRelecture(p)):'Le commentaire complet conserve la comparaison des deux décisions.'}],
      usage:{input_tokens:100,output_tokens:revue?300:19000}}));
  }});
  const r=await generation.generer({demandeId:ID,exercice:'commentaire-compare',texte:'Deux décisions de justice sont fournies pour ce commentaire.',documents:[]},USER);
  assert.match(r.reponse,/commentaire complet/);assert.equal(redactions,1);assert.equal(relectures,2);
  assert.equal(calls.filter(c=>c.nom==='portalis_terminer').length,1);assert.ok(!calls.some(c=>c.nom==='portalis_echouer'));
  assert.equal(calls.find(c=>c.nom==='portalis_terminer').args.p_sortie,19600);
});
test('une relecture reprise termine les deux contrôles avec un seul débit et tous les usages',async()=>{
  const calls=[];let relectures=0;
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(nom,args)=>{
    calls.push({nom,args});if(nom==='portalis_etat')return{actif:true};if(nom==='portalis_reserver')return{code:'reservee',formule:'pro'};return true;
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body);
    if(url.endsWith('count_tokens'))return new Response(JSON.stringify({input_tokens:100}));
    const revue=p.system.includes('# Relecture finale du commentaire comparé');
    const rapport=revue?rapportRelecture(p):null;
    if(revue&&++relectures===1)rapport.blocages=['Le passage doit recevoir une correction avant sa livraison.'];
    return new Response(JSON.stringify({stop_reason:'end_turn',content:[{type:'text',text:revue?JSON.stringify(rapport):'Un commentaire complet qui conserve les décisions du dossier.'}],usage:{input_tokens:100,output_tokens:revue?100:300}}));
  }});
  await generation.generer({demandeId:ID,exercice:'commentaire-compare',texte:'Deux décisions de justice sont fournies pour ce commentaire.',documents:[]},USER);
  assert.equal(relectures,3);
  assert.equal(calls.filter(c=>c.nom==='portalis_reserver').length,1);
  assert.equal(calls.filter(c=>c.nom==='portalis_terminer').length,1);
  assert.ok(!calls.some(c=>c.nom==='portalis_echouer'));
  const termine=calls.find(c=>c.nom==='portalis_terminer').args;
  assert.equal(termine.p_entree,400);assert.equal(termine.p_sortie,600);
});
test('une relecture inachevée restitue le crédit sans enregistrer le premier texte',async()=>{
  const calls=[];
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async nom=>{
    calls.push(nom);if(nom==='portalis_etat')return{actif:true};if(nom==='portalis_reserver')return{code:'reservee',formule:'pro'};return true;
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body);
    return{ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:
      p.system.includes('# Relecture finale du commentaire comparé')?{stop_reason:'max_tokens',content:[{type:'text',text:'{"corrections":['}],usage:{input_tokens:100,output_tokens:100}}:
      {stop_reason:'end_turn',content:[{type:'text',text:'Un premier texte qui attend encore sa vérification.'}],usage:{input_tokens:100,output_tokens:300}}};
  }});
  await assert.rejects(generation.generer({exercice:'commentaire-compare',demandeId:ID,texte:'Les textes de deux décisions suffisamment longs pour ce test.'},USER),{code:'generation_echouee'});
  assert.equal(calls.filter(n=>n==='portalis_reserver').length,1);assert.equal(calls.filter(n=>n==='portalis_echouer').length,1);assert.ok(!calls.includes('portalis_terminer'));
});
test('un extrait inventé dans la relecture restitue le crédit et garde la copie hors affichage',async()=>{
  const calls=[];
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async nom=>{
    calls.push(nom);if(nom==='portalis_etat')return{actif:true};if(nom==='portalis_reserver')return{code:'reservee',formule:'portalis'};return true;
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body),relecture=p.system.includes('# Relecture finale du commentaire comparé');
    const rapport=relecture?rapportRelecture(p):null;
    if(rapport)rapport.reperes[0].points[0].extrait='Un extrait inventé qui apparaît seulement dans la copie.';
    return{ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:{stop_reason:'end_turn',content:[{type:'text',text:rapport?JSON.stringify(rapport):'Une copie initiale qui attend encore sa relecture.'}],usage:{input_tokens:100,output_tokens:300}}};
  }});
  await assert.rejects(generation.generer({exercice:'commentaire-compare',demandeId:ID,texte:'Les textes de deux décisions suffisamment longs pour ce test.'},USER),{code:'generation_echouee'});
  assert.equal(calls.filter(n=>n==='portalis_echouer').length,1);assert.ok(!calls.includes('portalis_terminer'));
});
test('un dernier contrôle interrompu restitue le crédit même après une première relecture terminée',async()=>{
  const calls=[];
  let relectures=0;
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async nom=>{
    calls.push(nom);if(nom==='portalis_etat')return{actif:true};if(nom==='portalis_reserver')return{code:'reservee',formule:'classique'};return true;
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body);
    if(url.endsWith('count_tokens'))return{ok:true,json:async()=>({input_tokens:100})};
    const relecture=p.system.includes('# Relecture finale du commentaire comparé');
    if(relecture)relectures++;
    return{ok:true,json:async()=>({stop_reason:p.system.includes('Dernier contrôle de cohérence')?'max_tokens':'end_turn',
      content:[{type:'text',text:relecture?JSON.stringify(rapportRelecture(p)):'Une copie qui doit encore recevoir ses deux contrôles.'}],usage:{input_tokens:100,output_tokens:100}})};
  }});
  await assert.rejects(generation.generer({exercice:'commentaire-compare',demandeId:ID,texte:'Les textes de deux décisions suffisamment longs pour ce test.'},USER),{code:'generation_echouee'});
  assert.equal(relectures,3);assert.equal(calls.filter(n=>n==='portalis_prolonger_relecture').length,2);
  assert.equal(calls.filter(n=>n==='portalis_echouer').length,1);assert.ok(!calls.includes('portalis_terminer'));
});
test('le dossier conserve les documents dans l’ordre demandé, les pages connues et la date UTC',async()=>{
  const id2='20000000-0000-4000-8000-000000000002';
  const anciens={id:ID,pages:2,texte:'Un ancien PDF sans séparateur de pages.',cree_le:new Date().toISOString()};
  const recent={id:id2,pages:2,texte:'Première page du PDF récent.\fSeconde page du PDF récent.',cree_le:new Date().toISOString()};
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[anciens,recent]}});
  const body={exercice:'cas',demandeId:ID,texte:'Le sujet saisi par l’étudiant.',question:'Que faut-il en déduire ?',documents:[id2,ID]};
  const result=await generation.preparer(body,USER),message=result.messages[0].content;
  assert.match(message,/<date_preparation_utc>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z<\/date_preparation_utc>/);
  assert.ok(message.indexOf('origine="texte_saisi"')<message.indexOf(`id="${id2}"`));
  assert.ok(message.indexOf(`id="${id2}"`)<message.indexOf(`id="${ID}"`));
  assert.match(message,/<page numero="1">\nPremière page du PDF récent\./);
  assert.match(message,/<page numero="2">\nSeconde page du PDF récent\./);
  assert.doesNotMatch(message,/\f/);
  const ancien=message.slice(message.indexOf(`<document origine="pdf" id="${ID}"`),message.indexOf('</dossier>'));
  assert.match(ancien,/pages="2"/);assert.doesNotMatch(ancien,/<page /);
  assert.equal((message.match(/<document /g)||[]).length,3);
  assert.equal((await generation.preparer(body,USER)).empreinte,result.empreinte);
});
test('les limites portent sur le texte brut et conservent les frontières des pages vides',async()=>{
  const doc={id:ID,pages:3,texte:'a'.repeat(19999)+'\f'+'b'.repeat(19999)+'\f',cree_le:new Date().toISOString()};
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[doc]}});
  const body={exercice:'fiche',demandeId:ID,documents:[ID]};
  const result=await generation.preparer(body,USER);
  assert.ok(result.messages[0].content.length>30000);assert.match(result.messages[0].content,/<page numero="3">\n\n<\/page>/);
  doc.texte+='x';await assert.rejects(generation.preparer(body,USER),{code:'caracteres'});
  const config=require('../api/_portalis-config');
  assert.equal(config.LIMITES.reponses,60);assert.equal(config.LIMITES.pages,10);assert.equal(config.LIMITES.caracteres,40000);assert.equal(config.LIMITES.jetonsEntree,20000);
  assert.deepEqual(Object.values(config.FORMULES).map(p=>p.prix),[800,1200,1800]);
  assert.equal(JSON.parse(lire('vercel.json')).functions['api/generer.js'].maxDuration,800);
});
test('la borne de 20 000 jetons et les comptes non entiers sont vérifiés avant réservation',async t=>{
  for(const inputTokens of [20000,20001,19999.5,'20000',null])await t.test(String(inputTokens),async()=>{
    const calls=[],urls=[];
    const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async name=>{
      calls.push(name);if(name==='portalis_etat')return{actif:true};if(name==='portalis_reserver')return{code:'reservee',formule:'portalis'};return true;
    }}},{fetch:async url=>{urls.push(url);return{ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:inputTokens}:{stop_reason:'end_turn',content:[{type:'text',text:'Une réponse complète et utile pour cet exercice.'}],usage:{input_tokens:inputTokens,output_tokens:300}}};}});
    const promise=generation.generer({exercice:'cas',demandeId:ID,texte:'Un sujet suffisamment long pour être traité.'},USER);
    if(inputTokens===20000){await promise;assert.ok(calls.includes('portalis_reserver'));assert.equal(urls.length,2);}
    else{await assert.rejects(promise,{code:inputTokens===20001?'volume':'mesure_indisponible'});assert.deepEqual(calls,['portalis_etat']);assert.equal(urls.length,1);}
  });
});
test('un compteur indisponible après réussite ne rembourse pas une réponse déjà enregistrée',async()=>{
  let statuses=0;const calls=[];
  const generation=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async name=>{
    calls.push(name);if(name==='portalis_etat'){if(++statuses>1)throw new Error('indisponible');return{actif:true};}
    if(name==='portalis_reserver')return{code:'reservee',formule:'portalis'};return true;
  }}},{fetch:async url=>({ok:true,json:async()=>url.endsWith('count_tokens')?{input_tokens:100}:{stop_reason:'end_turn',content:[{type:'text',text:'Une réponse complète et utile pour cet exercice.'}],usage:{input_tokens:100,output_tokens:300}}})});
  const result=await generation.generer({exercice:'cas',demandeId:ID,texte:'Un sujet suffisamment long pour être traité.'},USER);
  assert.equal(result.etat,null);assert.match(result.reponse,/complète/);assert.ok(!calls.includes('portalis_echouer'));
});
test('seule une facture de période payée ouvre le quota, les proratas sont ignorés',async()=>{
  const calls=[];const config=require('../api/_portalis-config');
  const billing=charger('api/_portalis-billing.js',{'./_portalis-store':{...require('../api/_portalis-store'),rpc:async(name,args)=>calls.push({name,args})},
    './_portalis-config':{...config,FORMULES:{portalis:{prix:900,recharges:{20:300}}}}});
  const subscription={id:'sub_fixture',metadata:{portalis:'abonnement',supabase_user_id:USER,formule:'portalis'}};
  let invoice={id:'in_fixture',subscription:'sub_fixture',status:'open',currency:'eur',billing_reason:'subscription_cycle',amount_paid:900,lines:{data:[{amount:900,period:{start:100,end:200}}]}};
  const stripe={invoices:{retrieve:async()=>invoice}};
  assert.equal(await billing.crediterFacture(stripe,invoice,subscription),false);assert.equal(calls.length,0);
  invoice={...invoice,status:'paid'};await billing.crediterFacture(stripe,invoice,subscription);
  assert.equal(calls[0].name,'portalis_crediter_periode');assert.equal(calls[0].args.p_facture,'in_fixture');
  invoice={...invoice,billing_reason:'subscription_update'};await billing.crediterFacture(stripe,invoice,subscription);assert.equal(calls.length,1);
});
test('le chargement public des tarifs survit à la première notification de session vide',async()=>{
  const nodes=new Map();
  function node(id){if(!nodes.has(id))nodes.set(id,{id,value:'',hidden:id==='paiementMessage',disabled:false,textContent:'',classList:{toggle(){}},addEventListener(){},replaceChildren(){},prepend(){},focus(){},scrollIntoView(){}});return nodes.get(id);}
  const prices=['portalis','classique','pro'].map(code=>({...node(code),dataset:{price:code}}));
  const choices=['portalis','classique','pro'].map(code=>({dataset:{choisir:code},addEventListener(){}}));
  let aborted=false;
  const sb={auth:{onAuthStateChange(cb){cb('INITIAL_SESSION',null);},getSession:async()=>({data:{session:null}})}};
  const location={search:'',pathname:'/exodroit.html'};
  const storage={getItem(){return null;},removeItem(){},setItem(){}};
  const exercice={value:'commentaire',checked:true,parentElement:{textContent:'Commentaire d’arrêt'},addEventListener(){}};
  const document={getElementById:node,querySelectorAll:selector=>selector==='[data-price]'?prices:selector==='[data-choisir]'?choices:selector==='input[name="exercice"]'?[exercice]:[]};
  vm.runInNewContext(lire('assets/js/portalis.js'),{document,location,localStorage:storage,sessionStorage:storage,AbortController,URLSearchParams,Intl,console,
    setTimeout,clearTimeout,window:{supabase:{createClient:()=>sb},location},fetch:async(_url,options)=>{
      await new Promise(resolve=>setTimeout(resolve,15));aborted=options.signal.aborted;
      if(aborted)throw new Error('aborted');return{ok:true,json:async()=>({abonnementsOuverts:true,formules:Object.fromEntries(['portalis','classique','pro'].map(code=>[code,{prix:900,nom:code,recharges:{}}]))})};
    }});
  await new Promise(resolve=>setTimeout(resolve,30));assert.equal(aborted,false);assert.match(prices[0].textContent,/9/);assert.equal(node('paiementMessage').hidden,true);assert.ok(choices.every(button=>!button.disabled));
});
test('un retour Checkout appartenant à un autre compte ne peut pas être synchronisé',async()=>{
  const billing=require('../api/_portalis-billing');
  const stripe={checkout:{sessions:{retrieve:async()=>({metadata:{portalis:'abonnement',supabase_user_id:USER}})}}};
  await assert.rejects(billing.synchroniserSession(stripe,'cs_live_fixture','autre'),{code:'paiement'});
});
test('le commentaire simple reste accessible sur un ancien lien',async()=>{
  const nodes=new Map(),posts=[];
  function node(id){
    if(!nodes.has(id))nodes.set(id,{id,value:'',hidden:false,disabled:false,textContent:'',style:{},events:{},children:[],classList:{toggle(){}},
      addEventListener(name,callback){this.events[name]=callback;},replaceChildren(){this.children=[];},append(...children){this.children.push(...children);},prepend(...children){this.children.unshift(...children);},focus(){},scrollIntoView(){}});
    return nodes.get(id);
  }
  const state={actif:true,formule:'pro',restant:60,recharges:0};
  const commentaire=Object.assign(node('commentaire'),{value:'commentaire',checked:true,parentElement:{textContent:'Commentaire d’arrêt'}});
  const document={getElementById:node,querySelectorAll:selector=>selector==='input[name="exercice"]'?[commentaire]:[],createElement:tag=>node('element-'+nodes.size+'-'+tag),createTextNode:text=>({textContent:text})};
  const storage={getItem(){return null;},setItem(){},removeItem(){}};
  const location={search:'?exercice=commentaire-compare',pathname:'/exodroit.html'};
  const sb={auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{user:{id:USER},access_token:'fixture'}}})}};
  vm.runInNewContext(lire('assets/js/portalis.js'),{document,location,localStorage:storage,sessionStorage:storage,AbortController,URLSearchParams,Intl,console,setTimeout,clearTimeout,
    crypto:{randomUUID:()=>ID},window:{supabase:{createClient:()=>sb},location},fetch:async(url,options)=>{
      const body=options.body&&JSON.parse(options.body);if(body)posts.push(body);
      const data=url.includes('configuration')?{formules:{pro:{nom:'Pro',recharges:{}}}}:
        body?{reponse:'Le commentaire rapproche les motifs des deux décisions.',etat:{...state,restant:59}}:state;
      return {ok:true,json:async()=>data};
    }});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(commentaire.checked,true);
  const texte='Une décision de justice suffisamment détaillée pour le commentaire.';
  node('texte').value=texte;
  commentaire.events.change();
  assert.equal(node('generer').textContent,'Rédiger ma copie');
  await node('exerciceForm').events.submit({preventDefault(){}});
  assert.equal(posts.length,1);
  assert.equal(posts[0].exercice,'commentaire');
  assert.equal(posts[0].texte,texte);
  assert.equal(node('resultat').hidden,false);
  assert.match(node('quota').textContent,/59 réponses/);
});
test('les fiches suivent le plan I., A., B., C. et reprennent les séries sous chaque parent',()=>{
  const {verifierPlanFiche}=require('../api/_portalis-fiches');
  const fiche=[
    '# La garde',
    '## I. La garde d’une chose',
    '### A. La garde du propriétaire',
    'Le propriétaire est présumé gardien.',
    '### B. Le transfert de garde',
    '#### 1) Le prêt',
    'Le prêt peut transférer la garde de la chose.',
    '#### 2) La location',
    'Le locataire peut acquérir les trois pouvoirs.',
    '### C. La date du transfert',
    'Les pouvoirs se vérifient au moment du dommage.',
    '## II. Le rôle de la chose',
    '### A. Le contact',
    'La chose en mouvement heurte la victime.',
  ].join('\n\n');
  assert.equal(verifierPlanFiche(fiche),'');
  const avecChapitres='# La garde\n\n## Chapitre 1. L’usage\n\n'+
    fiche.slice(fiche.indexOf('## I.')).replace(/^##/gm,'###')+
    '\n\n## Chapitre 2. Le dommage\n\n### I. Le montant\n\n#### A. Les frais\n\nLa victime justifie les frais.';
  assert.equal(verifierPlanFiche(avecChapitres),'');
  assert.match(verifierPlanFiche('# La garde\n\n## 1. Le gardien\n\nTexte développé.'),/I\./);
  assert.match(verifierPlanFiche('# La garde\n\n## I. Le gardien\n\nTexte développé.'),/sous/);
  assert.match(verifierPlanFiche(fiche.replace('### B.','### C.')),/B\./);
  assert.match(verifierPlanFiche(fiche.replace('#### 2)','#### 3)')),/1\), 2\), 3\)/);
  assert.match(verifierPlanFiche(fiche.replace('### A. Le contact','### D. Le contact')),/A\./);
  assert.match(verifierPlanFiche(fiche.replace('Le propriétaire est présumé gardien.','')),/développement/);
});

test('le résultat du modèle est affiché comme texte et les sessions suivent le choix de persistance',()=>{
  const js=lire('assets/js/portalis.js');new vm.Script(js);
  assert.doesNotMatch(js,/innerHTML|insertAdjacentHTML/);
  const {rendreMarkdown,delaiRequete}=require('../assets/js/portalis');
  const doc={createTextNode:text=>({tag:'#text',textContent:text}),createElement:tag=>({tag,style:{},children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];},get textContent(){return this.children.map(n=>n.textContent).join('');},set textContent(text){this.children=[{tag:'#text',textContent:text}];}})};
  const parent=doc.createElement('section');
  rendreMarkdown(parent,'## Une solution expliquée\n\nUn **principe précis** et son *application*.\n\n1. Une condition\n2. Une conséquence\n\n<script>alert(1)</script>',doc);
  const all=[];function visit(node){all.push(node);for(const child of node.children||[])visit(child);}visit(parent);
  assert.ok(all.some(node=>/^h[1-6]$/.test(node.tag)));assert.ok(all.some(node=>node.tag==='strong'&&node.textContent==='principe précis'));
  assert.ok(all.some(node=>node.tag==='em'&&node.textContent==='application'));assert.equal(all.filter(node=>node.tag==='li').length,2);
  assert.ok(all.some(node=>node.tag==='#text'&&node.textContent==='<script>alert(1)</script>'));assert.ok(!all.some(node=>node.tag==='script'));
  rendreMarkdown(parent,[
    '# Le fait d’une chose',
    '## I. La garde',
    '### A. Le transfert',
    '1. **La remise de la chose.**',
    '   a. **Le prêt.**',
    '      i. **Le contrôle.**',
    '         ▪ Le prêteur laisse l’emprunteur décider du trajet.',
    '      ii. **L’usage.**',
    '   b. **La location.**',
    '2. **Le moment de la garde.**',
  ].join('\n'),doc);
  const liste=parent.children.find(node=>node.tag==='ol');
  const lettres=liste.children[0].children.find(node=>node.tag==='ol');
  const romains=lettres.children[0].children.find(node=>node.tag==='ol');
  const carres=romains.children[0].children.find(node=>node.tag==='ul');
  assert.equal(liste.children.length,2);
  assert.equal(liste.className,'conditions-fiche');
  assert.equal(lettres.type,'a');
  assert.equal(lettres.children.length,2);
  assert.equal(romains.type,'i');
  assert.equal(romains.children.length,2);
  assert.equal(carres.style.listStyleType,'square');
  assert.match(carres.textContent,/trajet/);
  assert.equal(delaiRequete({action:'generer'}),775000);assert.equal(delaiRequete({action:'importer'}),115000);
  assert.match(js,/tjd-compte-rester-connecte/);assert.match(js,/sessionStorage/);
  const account=lire('assets/js/compte.js');new vm.Script(account);
  for(const [,id]of account.matchAll(/document\.getElementById\("([^"]+)"\)/g))assert.ok(lire('mon-compte.html').includes(`id="${id}"`),id);
});
function pdfFixture(pages,vides=[],image){
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',''];
  const kids=[];
  const indexImage=4+pages*2;
  const imageRessource=image?` /XObject << /Im1 ${indexImage} 0 R >>`:'';
  for(let i=0;i<pages;i++){
    const num=objects.length+1;kids.push(`${num} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 ${3+pages*2} 0 R >>${imageRessource} >> /Contents ${num+1} 0 R >>`);
    const text=vides.includes(i+1)?'':image?'q 600 0 0 300 0 500 cm /Im1 Do Q':`BT /F1 12 Tf 40 740 Td (Document juridique de test suffisamment long. Page ${i+1}.) Tj ET`;
    objects.push(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
  }
  objects[1]=`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages} >>`;
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  if(image){
    const donnees=image.toString('hex')+'>';
    objects.push(`<< /Type /XObject /Subtype /Image /Width 1200 /Height 600 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${donnees.length} >>\nstream\n${donnees}\nendstream`);
  }
  let text='%PDF-1.4\n';const offsets=[0];
  objects.forEach((obj,i)=>{offsets.push(Buffer.byteLength(text));text+=`${i+1} 0 obj\n${obj}\nendobj\n`;});
  const xref=Buffer.byteLength(text);text+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(n=>{text+=`${String(n).padStart(10,'0')} 00000 n \n`;});
  text+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(text);
}
test('le lecteur PDF accepte 10 pages et refuse 11 pages dans le worker isolé',async()=>{
  const {extrairePDF}=require('../api/_portalis-generation');
  const doc=await extrairePDF(pdfFixture(10));assert.equal(doc.pages,10);assert.ok(doc.texte.length>20);
  assert.equal(doc.texte.split('\f').length,10);assert.doesNotMatch(doc.texte,/<page /);
  assert.match(doc.texte.split('\f')[0],/Page 1\./);assert.match(doc.texte.split('\f')[9],/Page 10\./);
  const vide=await extrairePDF(pdfFixture(3,[1,3]));
  assert.equal(vide.texte.split('\f').length,3);assert.equal(vide.texte.split('\f')[0],'');assert.equal(vide.texte.split('\f')[2],'');assert.match(vide.texte.split('\f')[1],/Page 2\./);
  await assert.rejects(extrairePDF(pdfFixture(11)),{message:'pages'});
});

test('le lecteur PDF reconnaît le texte français d’une page scannée',async()=>{
  const {createCanvas}=require('@napi-rs/canvas');
  const {extrairePDF}=require('../api/_portalis-generation');
  const canvas=createCanvas(1200,600);
  const contexte=canvas.getContext('2d');
  contexte.fillStyle='white';
  contexte.fillRect(0,0,1200,600);
  contexte.fillStyle='black';
  contexte.font='42px sans-serif';
  contexte.fillText('La Cour de cassation confirme la décision.',70,140);
  const scan=await extrairePDF(pdfFixture(2,[1],canvas.toBuffer('image/jpeg')));
  assert.equal(scan.pages,2);
  const [blanche,lue]=scan.texte.split('\f');
  assert.equal(blanche,'');
  assert.match(lue,/La Cour de cassation confirme la décision\./);
});

test('une offre fermée ne crée aucun paiement même avec un compte confirmé',async()=>{
  const store=require('../api/_portalis-store');
  const checkout=charger('api/_portalis-checkout.js',{
    './_portalis-config':{...require('../api/_portalis-config'),ABONNEMENTS_OUVERTS:false},
    './_portalis-store':{...store,authentifier:async()=>({id:USER})},
    './_stripe':{creerClientStripe(){assert.fail('Paiement créé pour une offre fermée');}}
  }).checkout;
  const r=res();await checkout({headers:{authorization:'Bearer fixture'}},r,{mode:'subscription',formule:'portalis',accordConditions:true});
  assert.equal(r.statusCode,503);assert.equal(r.payload.code,'offre_en_preparation');
});
test('le paiement utilise le tarif mensuel serveur et le propriétaire confirmé',async()=>{
  for(const [formule,montant] of [['portalis',800],['classique',1200],['pro',1800]]){
    let priceData,sessionData;
    const stripe={
      customers:{create:async()=>({id:'cus_fixture'})},
      subscriptions:{list:async()=>({data:[]})},
      products:{create:async()=>({id:'prod_fixture'})},
      prices:{list:async()=>({data:[]}),create:async data=>{priceData=data;return{id:'price_fixture'};}},
      checkout:{sessions:{list:async()=>({data:[]}),create:async data=>{sessionData=data;return{url:'https://checkout.stripe.com/c/pay/fixture'};}}}
    };
    const checkout=charger('api/_portalis-checkout.js',{
      './_portalis-config':{...require('../api/_portalis-config'),ABONNEMENTS_OUVERTS:true},
      './_portalis-store':{...require('../api/_portalis-store'),authentifier:async()=>({id:USER,email:'fixture@example.test'}),
        service:async()=>({json:async()=>[]}),rpc:async()=>({actif:false})},
      './_stripe':{creerClientStripe:()=>stripe}
    }).checkout;
    const r=res();await checkout({headers:{authorization:'Bearer fixture'}},r,{mode:'subscription',formule,accordConditions:true,prix:1,supabaseUserId:ID});
    assert.equal(r.statusCode,200);assert.equal(priceData.unit_amount,montant);assert.equal(priceData.currency,'eur');
    assert.equal(priceData.recurring.interval,'month');assert.equal(sessionData.mode,'subscription');
    assert.equal(sessionData.metadata.supabase_user_id,USER);assert.equal(sessionData.locale,'fr');
    assert.equal(sessionData.wallet_options.link.display,'never');
  }
});

test('le visiteur paie la formule demandée avant de créer son compte',async()=>{
  let paiement,existants=[];
  const stripe={
    prices:{list:async params=>{
      assert.equal(params.lookup_keys[0],'portalis-pro-mensuel-1800-v1');
      return {data:[{id:'price_canonique'}]};
    }},
    checkout:{sessions:{
      list:async params=>{
        assert.equal(params.customer_details.email,'achat@example.test');
        return {data:existants};
      },
      create:async args=>{paiement=args;return{url:'https://checkout.stripe.com/c/pay/fixture'};}
    }}
  };
  const checkout=charger('api/_portalis-checkout.js',{
    './_portalis-config':{...require('../api/_portalis-config'),ABONNEMENTS_OUVERTS:true},
    './_portalis-store':{...require('../api/_portalis-store'),authentifier:()=>assert.fail('connexion demandée')},
    './_stripe':{creerClientStripe:()=>stripe}
  }).checkout;
  const corps={mode:'subscription',formule:'pro',supabaseUserId:USER,prix:1};
  const demande=async options=>{const r=res();await checkout({headers:{}},r,{...corps,...options});return r;};

  assert.equal((await demande({formule:'inconnue'})).payload.code,'formule');
  assert.equal(paiement,undefined);

  const r=await demande({});
  assert.equal(r.statusCode,200);
  assert.equal(r.payload.url,'https://checkout.stripe.com/c/pay/fixture');
  assert.equal(paiement.customer_email,undefined);
  const [conditions]=paiement.custom_fields;
  assert.equal(conditions.key,'conditionsvente');
  assert.equal(conditions.optional,false);
  assert.equal(conditions.dropdown.options.length,1);
  assert.equal(conditions.dropdown.options[0].value,'acceptees');
  assert.match(paiement.custom_text.submit.message,/https:\/\/trajectoiredroit\.com\/cgu\.html#exodroit/);
  assert.equal(paiement.metadata.invite,'1');
  assert.equal(paiement.metadata.supabase_user_id,undefined);
  assert.equal(paiement.line_items[0].price,'price_canonique');
  assert.match(paiement.success_url,/session_id=\{CHECKOUT_SESSION_ID\}#espace$/);
  assert.match(paiement.cancel_url,/#formules$/);

  existants=[{metadata:paiement.metadata,mode:'subscription',customer_details:{email:'achat@example.test'},subscription:{status:'active'}}];
  paiement=undefined;
  assert.equal((await demande({emailAchat:'achat@example.test'})).payload.code,'abonnement_existant');
  assert.equal(paiement,undefined);
});

test('le paiement invité réduit crédite une seule période au compte qui vérifie la bonne adresse',async()=>{
  const calls=[];
  const store=chargerStore(async(url,options)=>{
    calls.push({path:new URL(url).pathname,args:JSON.parse(options.body)});
    return url.includes('/rpc/')?new Response(null,{status:204}):new Response('[{}]');
  });
  const billing=charger('api/_portalis-billing.js',{'./_portalis-store':store});
  const email='achat@example.test',id='cs_live_fixture';
  const metadata={portalis:'abonnement',formule:'pro',invite:'1',accord_vente:'checkout'};
  const session={id,mode:'subscription',status:'complete',customer_details:{email},currency:'eur',
    payment_status:'unpaid',customer:'cus_fixture',subscription:'sub_fixture',livemode:true,metadata,
    custom_fields:[{key:'conditionsvente',dropdown:{value:'acceptees'}}]};
  const sub={id:session.subscription,status:'active',customer:session.customer,created:1760000000,latest_invoice:'in_fixture',
    metadata:{...metadata},items:{data:[{quantity:1,current_period_start:1760000000,current_period_end:1762592000,
      price:{currency:'eur',unit_amount:1800,lookup_key:'portalis-pro-mensuel-1800-v1',recurring:{interval:'month',interval_count:1}}}]}};
  const stripe={
    checkout:{sessions:{retrieve:async()=>session,list:async()=>({data:[{...session,subscription:sub}]})}},
    subscriptions:{retrieve:async()=>sub,update:async(key,data,options)=>{
      assert.equal(key,sub.id);
      assert.equal(options.idempotencyKey,'portalis-rattachement-sub_fixture');
      Object.assign(sub.metadata,data.metadata);
    }},
    invoices:{retrieve:async()=>({id:'in_fixture',subscription:sub.id,status:'paid',currency:'eur',amount_paid:1620,
      total_discount_amounts:[{amount:180}],billing_reason:'subscription_create',
      lines:{data:[{amount:1800,period:{start:1760000000,end:1762592000}}]}})}
  };
  assert.equal(await billing.synchroniserSession(stripe,id,{id:USER,email}),true);
  session.payment_status='paid';
  session.custom_fields=[];
  await assert.rejects(billing.synchroniserSession(stripe,id,{id:USER,email}),{code:'conditions'});
  session.custom_fields=[{key:'conditionsvente',dropdown:{value:'acceptees'}}];
  assert.equal(await billing.synchroniserSession(stripe,id),true);
  await assert.rejects(billing.synchroniserSession(stripe,id,{id:ID,email:'autre@example.test'}),{status:403});
  assert.deepEqual(calls,[]);

  assert.equal(await billing.retrouverAbonnementInvite(stripe,{id:USER,email:'ACHAT@EXAMPLE.TEST'}),true);
  assert.deepEqual(calls.map(c=>c.path),['/rest/v1/abonnements','/rest/v1/rpc/portalis_synchroniser','/rest/v1/rpc/portalis_crediter_periode']);
  assert.equal(calls[2].args.p_user,USER);
  await assert.rejects(billing.synchroniserSession(stripe,id,{id:ID,email}),{status:403});
  assert.equal(await billing.synchroniserSession(stripe,id,{id:USER,email}),true);
  assert.equal(calls.filter(c=>c.path==='/rest/v1/abonnements').length,1);
  assert.deepEqual(calls.at(-1).args,calls[2].args);
});

test('les recharges utilisent leur prix serveur et restent liées à la formule active',async()=>{
  for(const [formule,nombre,montant] of [['portalis',20,300],['portalis',60,800],['classique',20,400],['classique',60,1100],['pro',20,600],['pro',60,1600]]){
    let priceData,sessionData;const stripe={
      products:{create:async()=>({id:'prod_fixture'})},
      prices:{list:async()=>({data:[]}),create:async data=>{priceData=data;return{id:'price_fixture'};}},
      checkout:{sessions:{create:async data=>{sessionData=data;return{url:'https://checkout.stripe.com/c/pay/fixture'};}}}
    };
    let active=formule;
    const checkout=charger('api/_portalis-checkout.js',{
      './_portalis-store':{...require('../api/_portalis-store'),authentifier:async()=>({id:USER}),
        service:async()=>({json:async()=>[{stripe_customer_id:'cus_fixture'}]}),rpc:async()=>({actif:true,formule:active})},
      './_stripe':{creerClientStripe:()=>stripe}
    }).checkout;
    const r=res();await checkout({headers:{}},r,{type:'portalis_recharge',formule,nombre,prix:1,supabaseUserId:ID});
    assert.equal(r.statusCode,200);assert.equal(priceData.unit_amount,montant);assert.equal(priceData.currency,'eur');
    assert.equal(priceData.recurring,undefined);assert.equal(sessionData.mode,'payment');
    assert.equal(sessionData.metadata.nombre,String(nombre));assert.equal(sessionData.metadata.supabase_user_id,USER);
    active='autre';const refuse=res();await checkout({headers:{}},refuse,{type:'portalis_recharge',formule,nombre});
    assert.equal(refuse.statusCode,403);assert.equal(refuse.payload.code,'abonnement_requis');
  }
});

test('la reprise Élite écarte le brouillon, conserve les sources et passe la relecture avant le débit',async()=>{
  const appels=[], modeles=[], controles=[];
  const generation=charger('api/_portalis-generation.js',{
    './_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(nom,args)=>{
      appels.push({nom,args});
      if(nom==='portalis_etat')return {actif:true};
      if(nom==='portalis_reserver')return {code:'reservee',formule:'pro'};
      return true;
    }},
    './_portalis-redaction':{relireEtVerifier:async(_,{reponse})=>{
      controles.push(reponse);
      return {reponse:reponse+' Relu.',usage:{input_tokens:10,output_tokens:5}};
    }},
  },{fetch:async(url,options)=>{
    if(url.endsWith('count_tokens'))return Response.json({input_tokens:100});
    modeles.push(JSON.parse(options.body));
    const premier=modeles.length===1;
    return Response.json({stop_reason:premier?'max_tokens':'end_turn',
      content:[{type:'text',text:premier?'Brouillon interrompu':'La réponse complète au sujet.'}],
      usage:{input_tokens:100,output_tokens:premier?48000:15000,server_tool_use:{web_search_requests:premier?2:1}}});
  }});
  const r=await generation.generer({demandeId:ID,exercice:'commentaire',texte:'Un sujet de commentaire suffisamment long.'},USER);
  assert.equal(r.reponse,'La réponse complète au sujet. Relu.');
  assert.deepEqual(controles,['La réponse complète au sujet.']);
  assert.equal(modeles.length,2);
  assert.deepEqual(modeles[1].messages,modeles[0].messages);
  assert.equal(modeles[1].system,modeles[0].system);
  assert.equal(modeles[1].tools[0].max_uses,3);
  assert.equal(modeles[1].output_config.effort,'high');
  assert.equal(modeles[1].max_tokens,20000);
  assert.equal(appels.filter(a=>a.nom==='portalis_reserver').length,1);
  assert.equal(appels.filter(a=>a.nom==='portalis_terminer').length,1);
  assert.equal(appels.find(a=>a.nom==='portalis_terminer').args.p_sortie,63005);
  assert.ok(!appels.some(a=>a.nom==='portalis_echouer'));
});

test('une surcharge passagère ne perd pas la rédaction et une erreur permanente arrête les appels',async t=>{
  for(const statut of [529,400,503])await t.test(String(statut),async()=>{
    let essais=0;
    const appels=[];
    const generation=charger('api/_portalis-generation.js',{
      './_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async nom=>{
        appels.push(nom);
        if(nom==='portalis_etat')return {actif:true};
        if(nom==='portalis_reserver')return {code:'reservee',formule:'pro'};
        return true;
      }},
    },{fetch:async url=>{
      if(url.endsWith('count_tokens'))return Response.json({input_tokens:100});
      if(++essais===1||statut===503)return new Response(null,{status:statut});
      return Response.json({stop_reason:'end_turn',content:[{type:'text',text:'Le raisonnement est complet.'}],usage:{input_tokens:100,output_tokens:200}});
    }});
    const demande=generation.generer({demandeId:ID,exercice:'cas',texte:'Un sujet de droit des contrats assez long.'},USER);
    if(statut===529)assert.equal((await demande).reponse,'Le raisonnement est complet.');
    else await assert.rejects(demande,{code:'generation_echouee'});
    assert.equal(essais,statut===400?1:2);
    assert.equal(appels.filter(n=>n==='portalis_reserver').length,1);
    assert.equal(appels.filter(n=>n==='portalis_echouer').length,statut===529?0:1);
  });
});

test('le serveur refuse les anciennes demandes de comparaison avant toute réservation',async()=>{
  const handler=charger('api/generer.js',{
    './_portalis-store':{...require('../api/_portalis-store'),authentifier:async()=>({id:USER})},
    './_portalis-generation':{generer:async()=>assert.fail('generation')},
  });
  for(const mode of ['rediger','corriger']){
    const r=res();
    await handler({method:'POST',body:{action:'generer',mode,exercice:'commentaire-compare',demandeId:ID}},r);
    assert.equal(r.statusCode,400);
    assert.equal(r.payload.code,'exercice');
  }
});

test('une surcharge en cours de flux est reprise une fois, un solde vide ne déclenche aucun nouvel appel',async()=>{
  for(const [type,message,attendu] of [['overloaded_error','',2],['billing_error','',1],['overloaded_error','credit balance too low',1],['invalid_request_error','',1]]){
    let essais=0;
    const appels=[];
    const g=charger('api/_portalis-generation.js',{
      './_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async n=>{
        appels.push(n);
        if(n==='portalis_etat')return {actif:true};
        if(n==='portalis_reserver')return {code:'reservee',formule:'portalis'};
        return true;
      }},
    },{fetch:async url=>{
      if(url.endsWith('count_tokens'))return Response.json({input_tokens:100});
      if(++essais===1)return new Response('data: '+JSON.stringify({type:'error',error:{type,message}})+'\n\n',{headers:{'Content-Type':'text/event-stream'}});
      return Response.json({stop_reason:'end_turn',content:[{type:'text',text:'Le raisonnement est complet.'}],usage:{input_tokens:100,output_tokens:200}});
    }});
    const demande=g.generer({demandeId:ID,exercice:'cas',texte:'Un sujet de droit des contrats assez long.'},USER);
    if(attendu===2)assert.equal((await demande).reponse,'Le raisonnement est complet.');
    else await assert.rejects(demande,{code:'generation_echouee'});
    assert.equal(essais,attendu);
    assert.equal(appels.filter(n=>n==='portalis_reserver').length,1);
    assert.equal(appels.filter(n=>n==='portalis_echouer').length,attendu===2?0:1);
  }
});

test('plan seul sur arrêt fourni, six champs ordonnés et une seule génération',async()=>{
  const demandes=[],options=[];
  const generation=charger('api/_portalis-generation.js',{
    './_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async n=>{
      if(n==='portalis_etat')return {actif:true};
      if(n==='portalis_reserver')return {code:'reservee',formule:'portalis'};
      return true;
    }},
    './_portalis-skills':{chargerMethode:async(ex,sujet,opt)=>{
      options.push(opt.planCible);
      return {style:'style',system:'Méthode',chatgpt:{texte:'annexe privée'}};
    }},
    './_portalis-etapes':{...require('../api/_portalis-etapes'),accroches:async()=>[]},
  },{fetch:async(url,opts)=>{
    if(url.endsWith('count_tokens'))return Response.json({input_tokens:100});
    const p=JSON.parse(opts.body);
    demandes.push(p);
    const plan={I:'Le principe',IA:'Le rappel',IB:'Son application',II:'La limite',IIA:'La réserve',IIB:'La censure'};
    return Response.json({stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(plan)}],usage:{input_tokens:100,output_tokens:75}});
  }});
  const body={demandeId:ID,exercice:'commentaire',question:'Donne uniquement le plan.',texte:'Réponse de la Cour. La règle reste applicable. Par ces motifs, rejette le pourvoi.'};
  const resultat=await generation.generer(body,USER);
  assert.equal(demandes.length,1);
  const [p]=demandes;
  assert.equal(p.tools,undefined);
  assert.equal(p.system[0].cache_control,undefined);
  assert.match(p.system[0].text,/Rédaction Julien/);
  assert.doesNotMatch(p.messages[0].content,/annexe privée/);
  assert.deepEqual(p.output_config.format.schema.required,['I','IA','IB','II','IIA','IIB']);
  assert.equal(resultat.reponse.split('\n\n').length,6);
  assert.match(resultat.reponse,/### B\. La censure$/);
  for(const modif of [{question:'Commentaire complet'},{question:'Juste le plan détaillé'},{texte:'Un arrêt dont la décision manque.'},{mode:'corriger',copie:'La règle reste applicable dans cette affaire.'}]){
    const prep=await generation.preparer({...body,...modif},USER);
    assert.match(prep.messages[0].content,/annexe privée/);
  }
  assert.deepEqual(options,[true,false,false,false,false]);
});

test('les demandes partielles conservent le sujet et changent seulement les ressources nécessaires',async()=>{
  const options=[];
  const gen=charger('api/_portalis-generation.js',{
    './_portalis-skills':{chargerMethode:async(ex,sujet,opt)=>{
      options.push(opt);
      return {style:'style',system:'Méthode',chatgpt:{texte:'Projet'},eleves:{texte:'TD'}};
    }},
    './_portalis-etapes':{...require('../api/_portalis-etapes'),accroches:async()=>[{texte:'Citation'}]},
  });
  const texte='Cour de cassation. Un texte intégral à conserver dans chaque demande.';
  const preparer=(exercice,question)=>gen.preparer({demandeId:ID,exercice,texte,question},USER);
  const plan=await preparer('dissertation','Donne uniquement le plan.');
  assert.equal(plan.planCible,true);
  assert.match(plan.system,/six titres/);
  assert.doesNotMatch(plan.messages[0].content,/fiches_citations/);
  for(const demande of ['Plan détaillé','Juste le plan avec une problématique','Pas uniquement le plan','Dissertation complète']){
    const p=await preparer('dissertation',demande);
    assert.equal(p.planCible,false);
    assert.match(p.messages[0].content,/fiches_citations/);
  }
  const intro=await preparer('commentaire','Introduction');
  assert.equal(options.at(-1).introduction,true);
  assert.equal(options.at(-1).prive,true);
  assert.match(intro.messages[0].content,/fiches_citations/);
  const complet=await preparer("commentaire","Commentaire complet");
  assert.doesNotMatch(complet.system,/Livre uniquement l’introduction/);
  const correction=await gen.preparer({demandeId:ID,exercice:"dissertation",mode:"corriger",texte,question:"Juste le plan",copie:"Ma copie contient un raisonnement à vérifier."},USER);
  assert.equal(correction.planCible,false);
  assert.match(correction.system,/critères de correction/);
  for(const ex of ['fiche','cas','fiche-complete','fiche-detaillee','sujets']){
    const p=await preparer(ex,'Travaille uniquement à partir de mon cours.');
    assert.equal(p.autonome,true);
    assert.ok(p.messages[0].content.includes(texte));
    assert.doesNotMatch(p.messages[0].content,/projet_chatgpt|corpus_pedagogique|methode_dossier_eleves/);
    assert.match(p.system,/Rédaction Julien/);
  }
});

test('le plafond baisse pour le lot uniquement et le serveur conserve toutes les pièces',async()=>{
  const appels=[];
  const gen=charger('api/_portalis-generation.js',{
    './_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async n=>{
      if(n==='portalis_etat')return {actif:true};
      if(n==='portalis_reserver')return {code:'reservee',formule:'portalis'};
      return true;
    }},
    './_portalis-exemples':{exemples:async()=>[{texte:'Exemple réservé à la préparation de la méthode.'}]},
  },{fetch:async(url,opts)=>{
    if(url.endsWith('count_tokens'))return Response.json({input_tokens:2500});
    appels.push(JSON.parse(opts.body));
    return Response.json({stop_reason:'end_turn',content:[{type:'text',text:'En droit, la règle exige une preuve. En l’espèce, elle manque. La demande échoue donc.'}],usage:{input_tokens:100,output_tokens:70}});
  }});
  const texte='Le sujet fourni doit être conservé dans chaque appel.';
  for(const question of ['Résous ces six cas pratiques.','Résous ce cas pratique.']){
    await gen.generer({demandeId:ID,exercice:'cas',texte,question},USER);
  }
  assert.equal(appels.length,2);
  assert.equal(appels[0].max_tokens,24000);
  assert.equal(appels[1].max_tokens,38000);
  assert.match(appels[0].system,/380 mots chacun/);
  assert.doesNotMatch(appels[1].system,/2280 mots/);
  for(const p of appels){
    assert.match(p.system,/exemples_tjd/);
    assert.match(p.system,/Vérifie que la conclusion/);
    assert.ok(p.messages[0].content.includes(texte));
  }
});

test('commentaire, la structure déclenche une alerte sans bloquer la livraison',async()=>{
  let appels=0;
  const traces=[],actions=[];
  const titres=['I','A','B','II','A','B'].map(n=>'**'+n+'. Titre**\nDéveloppement.').join('\n\n');
  const commun='Règles communes. '.repeat(600),stable=commun+'Méthode. '.repeat(1200);
  const gen=charger('api/_portalis-generation.js',{
    './_portalis-skills':{chargerMethode:async()=>({commun,stable,style:commun,system:stable,complements:'Variable privée'})},
    './_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async n=>{
      actions.push(n);
      if(n==='portalis_etat')return {actif:true};
      if(n==='portalis_reserver')return {code:'reservee',formule:'portalis'};
      return true;
    }},
    './_portalis-etapes':{...require('../api/_portalis-etapes'),accroches:async()=>[]},
    './_portalis-exemples':{exemples:async()=>[]},
    './_portalis-redaction':{relireEtVerifier:(appel,opt)=>require('../api/_portalis-redaction').relireEtVerifier(appel,opt,async()=>({valide:true}))},
  },{console:{log(){},warn:(nom,data)=>traces.push([nom,data]),error(){}},fetch:async (url,opts)=>{
    if(url.endsWith('count_tokens'))return Response.json({input_tokens:100});
    const {system}=JSON.parse(opts.body);
    assert.equal(system.filter(b=>b.cache_control).length,3);
    assert.ok(system.at(-1).text.includes('Variable privée'));
    assert.equal(system.at(-1).cache_control,undefined);
    assert.ok(system.slice(0,-1).every(b=>!b.text.includes('Variable privée')));
    appels++;
    if(appels===3)return Response.json({stop_reason:'end_turn',content:[{type:'text',text:''}],usage:{input_tokens:100,output_tokens:0}});
    const text='Faits : En l’espèce, le salarié conteste la rupture.\n'+(appels===1?'Est-elle valable ?\n':'')+'La Cour répond par la négative.\n\n'+titres;
    return Response.json({stop_reason:'end_turn',content:[{type:'text',text}],usage:{input_tokens:100,output_tokens:90}});
  }});
  const body={demandeId:ID,exercice:'commentaire',texte:'La Cour de cassation statue sur la rupture du contrat. Il fait grief.'};
  const resultat=await gen.generer(body,USER);
  assert.match(resultat.reponse,/^En l’espèce/);
  assert.match(resultat.reponse,/### B\. Titre/);
  assert.equal(appels,1);
  assert.equal(actions.filter(n=>n==='portalis_terminer').length,1);
  const seconde=await gen.generer({...body,demandeId:USER},USER);
  assert.match(seconde.reponse,/La Cour répond par la négative/);
  assert.equal(actions.filter(n=>n==='portalis_terminer').length,2);
  assert.equal(appels,2);
  assert.equal(actions.filter(n=>n==='portalis_echouer').length,0);
  assert.deepEqual(Array.from(traces.find(([nom])=>nom==='Portalis structure')[1].motifs),['question']);
  assert.doesNotMatch(JSON.stringify(traces),/salarié/);
  await assert.rejects(gen.generer({...body,demandeId:'30000000-0000-4000-8000-000000000001'},USER));
  assert.equal(actions.filter(n=>n==='portalis_echouer').length,1);
  assert.equal(actions.filter(n=>n==='portalis_terminer').length,2);
});
test('la limite de jetons de l’élève précède la réservation',async()=>{
  const texte='Un sujet suffisamment long pour être traité.';
  const g=charger('api/_portalis-generation.js',{'./_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async name=>{
    assert.equal(name,'portalis_etat');return {actif:true};
  }}},{fetch:async(url,options)=>{
    const p=JSON.parse(options.body);
    if(!p.system)assert.equal(p.messages[0].content,texte);
    return Response.json({input_tokens:p.system?192000:50001});
  }});
  await assert.rejects(g.generer({exercice:'sujets',demandeId:ID,texte},USER),{code:'volume',message:'Ta demande est trop longue. Raccourcis-la et réessaie. Aucun crédit utilisé.'});
});

test('le plafond cumulé comprend les lectures et écritures du cache et les reprises',async t=>{
  for(const cas of ['exact','avant','reprise','apres','contexte','http','flux'])await t.test(cas,async()=>{
    const appels=[],mesures=[],envois=[];
    const g=charger('api/_portalis-generation.js',{
      './_portalis-skills':{chargerMethode:async()=>({system:'Méthode',style:'style'})},
      './_portalis-store':{...require('../api/_portalis-store'),documents:async()=>[],rpc:async(n,args)=>{
        appels.push({n,args});
        if(n==='portalis_etat')return {actif:true};
        if(n==='portalis_reserver')return {code:'reservee',formule:'portalis'};
        return true;
      }}
    },{fetch:async(url,options)=>{
      const p=JSON.parse(options.body);
      if(url.endsWith('count_tokens')){
        mesures.push(p);
        const n=!p.system?50000:p.messages.length>1?(cas==='reprise'?100001:100000):cas==='avant'?300001:200000;
        return Response.json({input_tokens:n});
      }
      envois.push(p);
      if(cas==='http')return Response.json({error:{message:'prompt is too long'}},{status:400});
      if(cas==='flux')return new Response('data: {"type":"error","error":{"type":"overloaded_error"}}\n\n',{headers:{'Content-Type':'text/event-stream'}});
      if(cas==='contexte')return Response.json({stop_reason:'model_context_window_exceeded'});
      if(envois.length===1)return Response.json({stop_reason:'pause_turn',content:[{type:'text',text:'Recherche en cours.'}],
        usage:{input_tokens:10000,cache_read_input_tokens:170000,cache_creation_input_tokens:20000,output_tokens:20}});
      return Response.json({stop_reason:'end_turn',content:[{type:'text',text:'Une réponse complète au sujet proposé.'}],
        usage:{input_tokens:cas==='apres'?100001:100000,output_tokens:20}});
    }});
    const demande=g.generer({exercice:'cas',demandeId:ID,texte:'Le sujet comporte assez de texte pour cette demande.'},USER);
    if(cas==='exact'){
      await demande;
      assert.equal(appels.find(a=>a.n==='portalis_terminer').args.p_entree,300000);
      assert.equal(mesures.length,3);
    }else{
      await assert.rejects(demande,{code:'volume',status:422,message:'Ta demande est trop longue. Raccourcis-la et réessaie. Aucun crédit utilisé.'});
      assert.equal(appels.filter(a=>a.n==='portalis_echouer').length,cas==='avant'?0:1);
      assert.equal(appels.filter(a=>a.n==='portalis_reserver').length,cas==='avant'?0:1);
      assert.ok(!appels.some(a=>a.n==='portalis_terminer'));
      assert.equal(envois.length,cas==='avant'?0:cas==='apres'?2:1);
    }
  });
});
