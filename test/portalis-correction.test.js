const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const correction=require('../api/_portalis-correction');
const config=require('../api/_portalis-config');
const {relireEtVerifier} = require('../api/_portalis-redaction');
const USER='10000000-0000-4000-8000-000000000001',ID='20000000-0000-4000-8000-000000000001',PDF='30000000-0000-4000-8000-000000000001';
const sujet='Sujet fourni. Explique la réponse du juge à partir de cette décision.';
const copie='La Cour rejette la demande pour le motif indiqué dans la décision.';
const feedback='## Lecture de ta copie\n\n> '+copie+'\n\nLe passage doit être confronté au dispositif fourni.';
const critere=(intitule,obtenu,maximum,justification)=>({intitule,maximum,justification,retraits:obtenu<maximum?[{points:maximum-obtenu,motif:justification}]:[]});
const proposition=()=>({origine:'propose',extraitBareme:'',criteres:[critere('Droit',6,8,'Le passage discuté conserve une règle exacte.'),critere('Méthode',4,6,'Une étape de procédure manque.'),critere('Raisonnement',3,4,'Le lien avec les faits reste à préciser.'),critere('Expression',2,2,'La phrase est compréhensible.')],appreciation:'Cette estimation porte sur le travail fourni.'});
function charger({docs=[],rpc,fetch}={}){
  const fichier=path.join(__dirname,'../api/_portalis-generation.js'),real=require('node:module').createRequire(fichier),module={exports:{}};
  const store={...real('./_portalis-store'),documents:async(_user,ids)=>docs.filter(d=>ids.includes(d.id)),rpc:rpc||(async()=>({}))};
  const requireStub=n=>n==='./_portalis-skills'?{chargerMethode:async()=>({system:'',style:''})}:n==='./_portalis-redaction'?{relireEtVerifier:async(_,{reponse,annexes='',note})=>({reponse:reponse+(note?note.rendre(note.textes):'')+annexes,usage:{input_tokens:0,output_tokens:0}})}:n==='./_portalis-store'?store:n==='./_portalis-corpus'?{...real(n),rechercher:async()=>({version:'test',passages:[]})}:real(n);requireStub.resolve=real.resolve;
  vm.runInNewContext(fs.readFileSync(fichier,'utf8'),{module,require:requireStub,Buffer,AbortSignal,setTimeout,clearTimeout,URLSearchParams,console:{error(){}},process:{env:{ANTHROPIC_API_KEY:'fixture'}},fetch});return module.exports;
}
const demande=extra=>({mode:'corriger',exercice:'fiche',demandeId:ID,texte:sujet,copie,...extra});
test('la correction demande le sujet et la copie séparément pour les cinq exercices',async()=>{
  const g=charger();
  for(const exercice of ['fiche','commentaire','commentaire-compare','cas','dissertation']){
    const p=await g.preparer(demande({exercice}),USER);
    assert.match(p.messageBase,/<sujet>[\s\S]*Sujet fourni/);assert.match(p.messageBase,/<copie_etudiant>[\s\S]*repere="C1-p1-1"/);
    assert.equal(p.sourcesCopie[0],copie);assert.equal(p.mode,'corriger');
    await assert.rejects(g.preparer(demande({exercice,texte:''}),USER),{code:'sujet_requis'});
    await assert.rejects(g.preparer(demande({exercice,copie:''}),USER),{code:'copie_requise'});
  }
});
test('les rôles PDF et leurs pages sont attribués selon la demande puis inclus dans les limites',async()=>{
  const date=new Date().toISOString(),docs=[{id:PDF,texte:'Une copie PDF sur la deuxième page.\fLe second passage de cette copie.',pages:2,cree_le:date},{id:ID,texte:sujet,pages:1,cree_le:date}];
  const g=charger({docs});const p=await g.preparer(demande({texte:'',copie:'',documents:[ID],documentsCopie:[PDF]}),USER);
  assert.match(p.messageBase,/<sujet>[\s\S]*Sujet fourni/);assert.match(p.messageBase,/<copie_etudiant>[\s\S]*numero="2"[\s\S]*C1-p2-1/);
  assert.equal(p.sourcesCopie.length,1);assert.equal(p.sourcesCopie[0],docs[0].texte);
  docs[0].pages=15;await assert.rejects(g.preparer(demande({texte:'',copie:'',documents:[ID],documentsCopie:[PDF]}),USER),{code:'pages'});
  docs[0].pages=2;docs[0].texte='x'.repeat(29999);await assert.rejects(g.preparer(demande({documentsCopie:[PDF]}),USER),{code:'caracteres'});
});
test('des documents absents ou partagés entre les deux rôles sont refusés',async()=>{
  const g=charger();assert.throws(()=>g.validerCorps(demande({documents:[ID],documentsCopie:[ID]})),{code:'documents'});
  assert.throws(()=>g.validerCorps(demande({mode:'autre'})),{code:'mode'});
  assert.throws(()=>g.validerCorps(demande({copie:{texte:copie}})),{code:'copie'});
  assert.throws(()=>g.validerCorps(demande({mode:'rediger'})),{code:'mode'});
  await assert.rejects(g.preparer(demande({documentsCopie:[PDF]}),USER),{code:'document_expire'});
  assert.throws(()=>g.validerCorps(demande({copie:'x'.repeat(30000)})),{code:'caracteres'});
});
test('la modification de la copie ou de son rôle change la demande réservée',async()=>{
  const g=charger();const a=await g.preparer(demande(),USER),b=await g.preparer(demande({copie:copie+' Une précision.'}),USER);
  assert.notEqual(a.empreinte,b.empreinte);
  const c=await g.preparer({exercice:'fiche',demandeId:ID,texte:sujet+'\n'+copie},USER);assert.notEqual(a.empreinte,c.empreinte);
});
test('les citations du rapport doivent provenir de la copie et rester continues',()=>{
  assert.doesNotThrow(()=>correction.verifierCitations(feedback,[copie]));
  assert.throws(()=>correction.verifierCitations('> '+sujet,[copie]),/citation_copie_inexacte/);
  assert.throws(()=>correction.verifierCitations('> La Cour […] dans la décision.',[copie]),/citation_copie_inexacte/);
  assert.throws(()=>correction.verifierCitations('Une correction sans extrait.',[copie]),/citations_copie_absentes/);
});
test('la note sur 20 est calculée à partir des critères et le barème fourni est contrôlé dans le sujet',()=>{
  const e=proposition();assert.deepEqual(correction.verifierEvaluation(e,[sujet]),{total:15,maximum:20,note:15});
  assert.match(correction.rendreEvaluation(e,[sujet]),/15\/20/);
  const texte='Barème complet sur 30 points. Le premier critère vaut 30 points.';
  const fourni={origine:'fourni',extraitBareme:texte,criteres:[critere('Travail',25,30,'La réponse comporte les éléments attendus.')],appreciation:'Estimation selon le barème joint.'};
  assert.equal(correction.verifierEvaluation(fourni,[texte]).note,16.67);
  assert.throws(()=>correction.verifierEvaluation(fourni,[sujet]),/bareme_fourni_absent/);
  assert.match(correction.rendreEvaluation(fourni,[texte]),/25\/30/);
  e.criteres[0].retraits[0].points=9;assert.throws(()=>correction.verifierEvaluation(e,[sujet]),/retrait_invalide/);
  e.criteres[0].retraits[0].points=2;e.criteres[0].maximum=10;assert.throws(()=>correction.verifierEvaluation(e,[sujet]),/bareme_propose_invalide/);
});
test('un critère sans retrait garde tous ses points et les décimales sont calculées sans perte arbitraire',()=>{
  const e=proposition();e.criteres=e.criteres.map(c=>({...c,retraits:[]}));assert.equal(correction.verifierEvaluation(e,[sujet]).note,20);
  e.criteres[0].retraits=[{points:.5,motif:''}];assert.throws(()=>correction.verifierEvaluation(e,[sujet]),/retrait_invalide/);
  const texte='Barème complet, un critère de 0,3 point.';
  const d={origine:'fourni',extraitBareme:texte,criteres:[{intitule:'Un critère',maximum:.3,justification:'Deux défauts précis.',retraits:[{points:.1,motif:'Une condition manque.'},{points:.2,motif:'Une application manque.'}]}],appreciation:'Le barème porte ici sur ce seul travail.'};
  assert.equal(correction.verifierEvaluation(d,[texte]).note,0);
});
test('un barème partiel complété garde les critères proposés visibles',()=>{
  const texte='Barème partiel. Introduction sur 5 points.';
  const e={origine:'mixte',extraitBareme:texte,hypotheses:'Les développements sont évalués sur les 15 points complémentaires proposés.',criteres:[{origine:'fourni',...critere('Introduction',4,5,'La question est formulée.')},{origine:'propose',...critere('Développement',10,15,'Un argument reste à expliquer.')}],appreciation:'La note dépend aussi des critères complémentaires proposés.'};
  assert.equal(correction.verifierEvaluation(e,[texte]).note,14);
  assert.match(correction.rendreEvaluation(e,[texte]),/Critère complémentaire proposé/);
  delete e.hypotheses;assert.throws(()=>correction.verifierEvaluation(e,[texte]),/bareme_mixte_invalide/);
});
test('la relecture améliore les justifications de la note sans recalculer les points', async () => {
  const evaluation = proposition();
  const note = correction.preparerRelectureEvaluation(evaluation, [sujet]);
  const phrase = evaluation.criteres[0].justification;
  const versionRelue = evaluation.criteres[1].justification;
  const controles = [];
  let tentatives = 0;
  const resultat = await relireEtVerifier(async (_, requete) => {
    const message = JSON.parse(requete.messages[0].content);
    assert.equal(requete.output_config.format.type, 'json_schema');
    tentatives++;
    const textesEvaluation = tentatives === 1 ? message.textesEvaluation
      : message.textesEvaluation.map(texte => texte === phrase ? versionRelue : texte);
    return {
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify({ reponse: feedback, textesEvaluation }) }],
      usage: { input_tokens: 100, output_tokens: 150 },
    };
  }, { reponse: feedback, style: '', dossier: sujet, note, verifierStructure:()=>'' }, async texte => {
    controles.push(texte);
    return { valide: !texte.includes(phrase), etapes: ['vale','anti-ia','style-positif'], rapport: 'style-positif' };
  });
  assert.equal(controles.length, 3);
  assert.match(controles[0], /- \*\*Droit[\s\S]+\n\n- \*\*/);
  assert.match(resultat.reponse, /^> /m);
  for (const texteControle of controles) assert.doesNotMatch(texteControle, /^> /m);
  assert.match(resultat.reponse, /Estimation indicative · 15\/20/);
  assert.match(resultat.reponse, /Droit · 6\/8/);
  assert.ok(resultat.reponse.includes(versionRelue));
  assert.equal(evaluation.criteres[0].justification, phrase);
  assert.throws(() => note.rendre([]), /redaction_evaluation_incomplete/);
});

test('une alerte localisée reprend seulement le paragraphe que le contrôle refuse', async () => {
  const introduction = 'La liberté contractuelle reste le point de départ de la dissertation.';
  const passage = 'Le juge exerce un contrôle précis sur ce contrat entre les parties.';
  const correction = 'Le juge exerce un contrôle précis. En effet, la loi en fixe les conditions.';
  const texte = introduction + '\n\n' + passage;
  const rapport = 'style-positif\n' + JSON.stringify({ type:'connecteurs', paragraphe:2, extrait:passage });
  const requetes = [], recensements = [];
  const resultat = await relireEtVerifier(async (_, requete) => {
    requetes.push(requete);
    const contenu = JSON.parse(requete.messages[0].content);
    const reponse = requetes.length === 1 ? texte
      : JSON.stringify({ paragraphes:[{ indice:contenu.paragraphes[0].indice, texte:correction }] });
    return { stop_reason:'end_turn', content:[{ type:'text', text:reponse }],
      usage:{ input_tokens:100, output_tokens:140 } };
  }, { reponse:texte, style:'', dossier:sujet }, async resultat => {
    recensements.push(resultat);
    return { valide:resultat.includes(correction), etapes:['vale','anti-ia','style-positif'], rapport };
  });
  assert.equal(requetes.length, 2);
  const demande = JSON.parse(requetes[1].messages[0].content);
  assert.equal(demande.paragraphes.length, 1);
  assert.equal(demande.paragraphes[0].texte, passage);
  assert.equal(demande.reponse, undefined);
  assert.doesNotMatch(requetes[1].system[0].text,/Rends le texte final intégral/);
  assert.equal(resultat.reponse, introduction + '\n\n' + correction);
  assert.deepEqual(recensements, [texte, texte, resultat.reponse]);
  assert.deepEqual(resultat.usage, { input_tokens:200, output_tokens:280 });
});
test('une relecture longue peut réparer des alertes successives sans réécrire tout le devoir', async () => {
  const paragraphes = Array.from({length:5}, (_, i) => 'Ce passage doit encore être relu en entier, repère ' + (i+1) + '.');
  const texte = paragraphes.join('\n\n');
  let reprise = 0;
  const rendu = await relireEtVerifier(async (_, requete) => {
    const entree = JSON.parse(requete.messages[0].content);
    let resultat = texte;
    if (entree.paragraphes) {
      reprise++;
      resultat = JSON.stringify({ paragraphes:entree.paragraphes.map(p=>({
        indice:p.indice, texte:p.texte.replace('doit encore être relu en entier','explique le mécanisme du droit'),
      })) });
    }
    return { stop_reason:'end_turn',content:[{type:'text',text:resultat}],
      usage:{input_tokens:100,output_tokens:200} };
  }, {reponse:texte,style:'',dossier:sujet}, async candidat => {
    const extrait = candidat.split('\n\n').find(p=>p.includes('doit encore être relu'));
    return { valide:!extrait, etapes:['vale','anti-ia','style-positif'],
      rapport:extrait ? 'style-positif\n'+JSON.stringify({type:'connecteurs',paragraphe:1,extrait}) : '' };
  });
  assert.equal(reprise,5);
  assert.equal(rendu.reponse.split('\n\n').length,5);
  assert.doesNotMatch(rendu.reponse,/doit encore être relu/);
});
test('la relecture laisse la citation exacte du dossier hors des alertes de style', async () => {
  const extraitExact = 'Chacun est libre de contracter ou de ne pas contracter, de choisir son cocontractant et de déterminer le contenu du contrat.';
  const autreExtrait = 'Cette phrase absente du dossier reste à contrôler comme du texte rédigé.';
  const reponse = 'L’article pose cette règle. « ' + extraitExact + ' »\n\n« ' + autreExtrait + ' »';
  const textes = [];
  const r = await relireEtVerifier(async () => ({
    stop_reason:'end_turn',content:[{type:'text',text:reponse}],usage:{input_tokens:100,output_tokens:30},
  }), {reponse, style:'', dossier:extraitExact}, async texte => {
    textes.push(texte);
    return {valide:true,etapes:['vale','anti-ia','style-positif']};
  });
  assert.equal(r.reponse,reponse);
  assert.equal(textes.length,2);
  assert.ok(textes.every(t=>!t.includes(extraitExact)&&t.includes(autreExtrait)));
});
test('une lecture insuffisante ne devient pas une note nulle',()=>{
  const e={origine:'non_estimable',extraitBareme:'',criteres:[],appreciation:'Une page du développement manque dans le document disponible.'};
  assert.equal(correction.verifierEvaluation(e,[]).note,null);assert.match(correction.rendreEvaluation(e,[]),/Estimation indisponible/);assert.doesNotMatch(correction.rendreEvaluation(e,[]),/0\/20/);
});
async function cycle({citation=feedback,evaluation=proposition(),premiereEvaluation=evaluation,deuxiemeEvaluation=evaluation,inputTokens=100}={}){
  const calls=[],payloads=[];let messages=0;
  const g=charger({rpc:async(n,args)=>{calls.push({n,args});if(n==='portalis_etat')return{actif:true};if(n==='portalis_reserver')return{code:'reservee',formule:'classique'};return true;},fetch:async(url,options)=>{
    const payload=JSON.parse(options.body);payloads.push(payload);
    if(url.endsWith('count_tokens'))return new Response(JSON.stringify({input_tokens:inputTokens}));
    messages++;const rapport={reperes:[{reference:'Sujet',points:[{statut:'constate',enonce:'Le sujet est fourni.',extrait:sujet}]}],corrections:[],blocages:[],evaluation:messages===3?premiereEvaluation:messages===4?deuxiemeEvaluation:messages>4?evaluation:null};
    return new Response(JSON.stringify({stop_reason:'end_turn',content:[{type:'text',text:messages===1?citation:JSON.stringify(rapport)}],usage:{input_tokens:100,output_tokens:500}}));
  }});
  let result,error;try{result=await g.generer(demande(),USER);}catch(e){error=e;}
  return {result,error,calls,payloads};
}
test('la correction utilise une réservation, deux relectures et une note calculée',async()=>{
  const {result,error,calls,payloads}=await cycle();assert.equal(error,undefined);assert.match(result.reponse,/15\/20/);
  for(const n of ['portalis_reserver','portalis_terminer'])assert.equal(calls.filter(c=>c.n===n).length,1);
  assert.equal(calls.filter(c=>c.n==='portalis_prolonger_relecture').length,2);assert.equal(calls.filter(c=>c.n==='portalis_echouer').length,0);
  assert.equal(calls.find(c=>c.n==='portalis_terminer').args.p_sortie,1500);
  assert.equal(payloads.filter(p=>p.stream).length,3);
  assert.equal(payloads.filter(p=>p.output_config?.format?.type==='json_schema').length,2);
  assert.equal(config.budgetSortie('fiche','classique'),48000);assert.equal(config.budgetSortie('fiche','classique','corriger'),48000);
});
test('une évaluation absente est reprise avant le débit de la réponse', async () => {
  const { result, error, calls, payloads } = await cycle({ premiereEvaluation: null });
  assert.equal(error, undefined);
  assert.match(result.reponse, /15\/20/);
  assert.equal(calls.filter(c => c.n === 'portalis_reserver').length, 1);
  assert.equal(calls.filter(c => c.n === 'portalis_terminer').length, 1);
  assert.equal(calls.filter(c => c.n === 'portalis_echouer').length, 0);

  const relectures = payloads.filter(p => p.output_config?.format);
  assert.equal(relectures.length, 3);
  assert.equal(relectures[0].output_config.format.schema.properties.evaluation.type, 'null');
  assert.equal(relectures[1].output_config.format.schema.properties.evaluation.type, 'object');
  assert.match(relectures[2].messages[0].content, /"code":"evaluation_invalide","evaluation":null/);
});
test('seule la note calculée est affichée et les citations de la copie restent intactes',async()=>{
  const texte=feedback+'\n\n## Ancienne analyse\n\nUne remarque utile.\n\n## Estimation de la copie\n\nAncienne note 10/20.\n\n### Détail ancien\n\nUne justification devenue fausse.\n\n## Reprises\n\nLe prochain devoir.\n\n> ## Note écrite dans la copie\n> Ancienne appréciation de l’enseignant.';
  const net=correction.retirerEvaluation(texte);
  assert.doesNotMatch(net,/Ancienne note 10\/20|justification devenue fausse/);assert.match(net,/Ancienne analyse/);assert.match(net,/prochain devoir/);assert.match(net,/> ## Note écrite dans la copie/);
  const {result,error}=await cycle({citation:feedback+'\n\n## Note indicative\n\n10/20'});assert.equal(error,undefined);assert.doesNotMatch(result.reponse,/10\/20/);assert.equal((result.reponse.match(/## Estimation indicative/g)||[]).length,1);
});
test('une citation inventée ou une évaluation invalide restitue le crédit et conserve le rapport privé',async()=>{
  for(const opts of [{citation:'## Remarques\n\n> Un passage inventé de la copie.'},{evaluation:{...proposition(),origine:'fourni',extraitBareme:'Un faux barème absent du sujet'}}]){
    const {result,error,calls}=await cycle(opts);assert.equal(result,undefined);assert.equal(error.code,'generation_echouee');
    assert.equal(calls.filter(c=>c.n==='portalis_echouer').length,1);assert.equal(calls.filter(c=>c.n==='portalis_terminer').length,0);
  }
});
test('la correction peut lire une copie et son sujet plus longs que la rédaction seule',async()=>{
  const {error,result}=await cycle({inputTokens:30000});assert.equal(error,undefined);assert.match(result.reponse,/15\/20/);
  const {error:refus,calls}=await cycle({inputTokens:40001});assert.equal(refus.code,'volume');assert.equal(calls.filter(c=>c.n==='portalis_reserver').length,0);
  const g=charger({fetch:async()=>new Response(JSON.stringify({input_tokens:30000})),rpc:async n=>{if(n==='portalis_etat')return {actif:true};assert.fail('réservation avant le contrôle du volume');}});
  await assert.rejects(g.generer({exercice:'fiche',demandeId:ID,texte:sujet},USER),{code:'volume'});
});
test('la relecture du commentaire comparé garde les distinctions de conviction et de visa sans imposer une nouvelle copie',()=>{
  const s=correction.consignesRelecture('',true,'commentaire-compare');
  assert.match(s,/Un visa indique/);assert.match(s,/ne peut pas être de Poussin/);assert.match(s,/un seul critère/);
  assert.doesNotMatch(s,/La copie emploie la troisième personne/);
});

test('le rapport anti-ia distingue le libellé cité du passage à corriger et retrouve les répétitions',async()=>{
  const passage='La partie faible peut agir sans passer par le juge. Le contrat est maintenu. La partie conserve sa liberté.';
  const intro='La liberté contractuelle s’applique ici.';
  const dossier='Le texte applicable est celui du dossier.';
  const citation='« '+dossier+' »';
  const texte=[intro,passage,citation,passage,citation].join('\n\n');
  const extrait='ie faible peut agir sans passer par le juge. Le contrat est maintenu. La partie conserve sa liberté.';
  const alerte='    PROBABLE     : « sans passer par le juge » (retirer ou préciser le rôle du juge), « '+extrait+' »';
  const rapport='anti-ia\n1 fichier(s) à examiner\n\n[reponse.md] 0 certain(s), 2 probable(s), 0 à surveiller\n'+alerte+'\n'+alerte;
  let essais=0;
  const r=await relireEtVerifier(async(_,p)=>{
    const demande=JSON.parse(p.messages[0].content);
    let sortie=texte;
    if(++essais>1){
      assert.deepEqual(demande.paragraphes.map(p=>p.indice),[2,6]);
      sortie=JSON.stringify({paragraphes:demande.paragraphes.map(p=>({...p,texte:p.texte.replace('sans passer par le juge','sans saisir le juge')}))});
    }
    return {stop_reason:'end_turn',content:[{type:'text',text:sortie}],usage:{input_tokens:10,output_tokens:20}};
  },{reponse:texte,style:'',dossier},async t=>({valide:!t.includes('sans passer'),rapport,etapes:['vale','anti-ia','style-positif']}));
  assert.equal(essais,2);
  assert.equal(r.reponse,texte.replaceAll('sans passer par le juge','sans saisir le juge'));
});

test('le correcteur recherche le passage dans la version sans les citations du dossier',async()=>{
  const citation='Les parties sont libres de déterminer le contenu du contrat.';
  const extrait='Le juge applique cette règle. La loi précise les conditions.';
  const passage='Le juge applique cette règle. « '+citation+' » La loi précise les conditions.';
  const texte='Une première partie inchangée.\n\n'+passage;
  let n=0;
  const controle=async t=>({valide:t.includes('précise aussi'),etapes:['vale','anti-ia','style-positif'],
    rapport:'anti-ia\n    CERTAIN      : « '+extrait+' »'});
  const r=await relireEtVerifier(async(_,p)=>{
    const message=JSON.parse(p.messages[0].content);
    let sortie=texte;
    if(++n>1){
      assert.deepEqual(message.paragraphes,[{indice:2,texte:passage}]);
      sortie=JSON.stringify({paragraphes:[{indice:2,texte:passage.replace('précise','précise aussi')}]});
    }
    return {stop_reason:'end_turn',content:[{type:'text',text:sortie}],usage:{input_tokens:10,output_tokens:20}};
  },{reponse:texte,style:'',dossier:citation},controle);
  assert.equal(r.reponse,texte.replace('précise','précise aussi'));
});

test('la reprise du barème indique le champ incomplet et reste limitée à trois lectures finales',async()=>{
  const incomplet=proposition();
  incomplet.criteres[1].justification=' ';
  const opts={premiereEvaluation:incomplet,deuxiemeEvaluation:incomplet};
  const {result,calls,payloads}=await cycle(opts);
  assert.match(result.reponse,/15\/20/);
  assert.match(payloads.at(-1).messages[0].content,/criteres\[1\]\.justification/);
  assert.equal(calls.filter(c=>c.n==='portalis_terminer').length,1);
  const echec=await cycle({evaluation:incomplet});
  assert.equal(echec.payloads.filter(p=>p.output_config?.format).length,4);
  assert.equal(echec.calls.filter(c=>c.n==='portalis_echouer').length,1);
  assert.equal(echec.calls.filter(c=>c.n==='portalis_terminer').length,0);
});

test('une dissertation complète exige une introduction et quatre sous-parties rédigées dans l’ordre',async()=>{
  const g=charger(),base={exercice:'dissertation',texte:sujet,demandeId:ID};
  const question='Rédige une dissertation juridique complète de niveau licence.';
  assert.match((await g.preparer({...base,question},USER)).system,/## Introduction/);
  assert.equal((await g.preparer({...base,question:'Rédige seulement une introduction.'},USER)).dissertationComplete,false);
  assert.equal((await g.preparer(demande({exercice:'dissertation',question}),USER)).dissertationComplete,false);
  const texte='## Introduction\nDébut.\n## I. Titre\n### A. Titre\nPremier.\n### B. Titre\nDeuxième.\n## II. Titre\n### A. Titre\nTroisième.\n### B. Titre\nQuatrième.';
  assert.equal(g.verifierPlanDissertation(texte),'');
  for(const erreur of ['## Introduction','Début.','Deuxième.','Quatrième.','## II.','### B.']){
    assert.ok(g.verifierPlanDissertation(texte.replace(erreur,'')));
  }
  assert.ok(g.verifierPlanDissertation(texte.replace('### B.','### A.')));
});
