const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {volumeDemande,construireDemande,delaiRequete}=require('../assets/js/portalis');
test('le volume et le contenu envoyé suivent les rôles actifs sans perdre les documents de la copie',()=>{
  const documents=[{id:'sujet',role:'sujet',caracteres:100,pages:1},{id:'copie',role:'copie',caracteres:200,pages:2}];
  const entree={mode:'corriger',texte:'a'.repeat(2001),copie:'b'.repeat(4001),question:'Une consigne',documents};
  assert.deepEqual(volumeDemande(entree),{chars:6314,pages:5,complet:true});
  const r=construireDemande({...entree,exercice:'cas',demandeId:'test'});assert.deepEqual(r.documents,['sujet']);assert.deepEqual(r.documentsCopie,['copie']);assert.equal(r.copie,entree.copie);
  const rediger={...entree,mode:'rediger'};assert.deepEqual(volumeDemande(rediger),{chars:2113,pages:2,complet:true});
  assert.equal(construireDemande(rediger).copie,undefined);assert.equal(construireDemande(rediger).documentsCopie,undefined);assert.equal(documents.length,2);
  assert.equal(volumeDemande({mode:'corriger',texte:'x'.repeat(30),copie:''}).complet,false);
  assert.equal(volumeDemande({mode:'corriger',texte:'',copie:'x'.repeat(30),question:'Un sujet dans le mauvais champ'}).complet,false);
  assert.equal(delaiRequete({action:'generer',mode:'corriger',exercice:'fiche'}),775000);
});
function navigateur({refus=false,search='?mode=corriger',connecte=true,abonnement,horlogeSimulee=false,essai=false}={}){
  const nodes=new Map(),posts=[],destinations=[],historique=[],stockage=new Map(),minuteries=new Map();
  let changementSession,instant=0,numeroPDF=0,echecImport=false;
  class DateSimulee extends Date{static now(){return instant;}}
  function planifier(callback,delai){
    const id=Symbol();
    minuteries.set(id,{callback,heure:instant+delai});
    return id;
  }
  function avancer(delai){
    instant+=delai;
    for(const [id,minuterie] of [...minuteries]){
      if(minuterie.heure>instant||!minuteries.delete(id))continue;
      minuterie.callback();
    }
  }
  function node(id){
    if(!nodes.has(id))nodes.set(id,{id,value:'',checked:false,hidden:false,disabled:false,textContent:'',style:{setProperty(k,v){this[k]=v;}},events:{},dataset:{},children:[],classList:{toggle(){}},
      addEventListener(n,fn){this.events[n]=fn;},replaceChildren(){this.children=[];},append(...a){this.children.push(...a);},prepend(...a){this.children.unshift(...a);},click(){this.events.click?.();},focus(){},scrollIntoView(){this.defilement=true;},setAttribute(k,v){this[k]=String(v);}});
    return nodes.get(id);
  }
  node('modeRediger').checked=true;
  const exercices=[['commentaire','Commentaire d’arrêt'],['fiche','Fiche d’arrêt']]
    .map(([value,textContent])=>Object.assign(node('exercice-'+value),{value,checked:value==='commentaire',parentElement:{textContent}}));
  function choisirExercice(value){
    exercices.forEach(choix=>{choix.checked=choix.value===value;});
    exercices.find(choix=>choix.checked).events.change();
  }
  node('choix').hidden=true;
  node('payer').addEventListener('click',()=>node('choix').events.submit({preventDefault(){}}));
  const session={user:{id:'10000000-0000-4000-8000-000000000001'},access_token:'fixture'},state=abonnement||{actif:true,formule:'classique',restant:60,recharges:0};
  const choix=['portalis','classique','pro'].map(code=>{const n=node('choisir-'+code);n.dataset.choisir=code;return n;});
  const document={getElementById:node,querySelectorAll:s=>s==='input[name="mode"]'?[node('modeRediger'),node('modeCorriger')]:s==='input[name="exercice"]'?exercices:s==='[data-choisir]'?choix:[],createElement:tag=>node('element-'+nodes.size+'-'+tag),createTextNode:text=>({textContent:text})};
  const storage={getItem:k=>stockage.get(k)||null,setItem:(k,v)=>stockage.set(k,v),removeItem:k=>stockage.delete(k)};
  const sb={auth:{onAuthStateChange(fn){changementSession=fn;},getSession:async()=>({data:{session:connecte?session:null}})},
    storage:{from:()=>({uploadToSignedUrl:async()=>({})})}};
  const location={search,pathname:'/exodroit.html',assign:url=>destinations.push(url)};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/js/portalis.js'),'utf8'),{document,location,history:{replaceState:(_state,_title,url)=>historique.push(url)},localStorage:storage,sessionStorage:storage,AbortController,URL,URLSearchParams,Intl,console,
    Date:horlogeSimulee?DateSimulee:Date,setTimeout:horlogeSimulee?planifier:setTimeout,clearTimeout:horlogeSimulee?id=>minuteries.delete(id):clearTimeout,
    crypto:{randomUUID:()=> '20000000-0000-4000-8000-000000000001'},window:{supabase:{createClient:()=>sb},location},fetch:async(url,options)=>{
    const body=options.body&&JSON.parse(options.body);if(body)posts.push(body);
    if(refus&&body?.action==='generer')return {ok:false,json:async()=>({code:'volume',erreur:'Ta demande est trop longue. Raccourcis-la et réessaie. Aucun crédit utilisé.'})};
    if(body?.action==='upload'){const id=`pdf-${++numeroPDF}`;return {ok:true,json:async()=>({id,chemin:id,token:'fixture'})};}
    if(body?.action==='importer'){
      if(echecImport){echecImport=false;return {ok:false,json:async()=>({code:'pdf',erreur:'Lecture du fichier impossible.'})};}
      return {ok:true,json:async()=>({id:body.documentId,pages:1,caracteres:100})};
    }
    if(url==='/api/create-checkout'&&(!options.headers.Authorization||!state.actif))
      return {ok:true,json:async()=>({url:'https://checkout.stripe.com/c/pay/fixture'})};
    if(['synchroniser','retrouver_abonnement'].includes(body?.action))
      return {ok:true,json:async()=>({...state,actif:true,formule:'pro'})};
    const config=require('../api/_portalis-config').configurationPublique();
    const apresChangement={...state,formule:'pro'};
    if(state.unite==='jetons'){
      apresChangement.quota=config.formules.pro.jetonsMensuels;
      apresChangement.restant=apresChangement.quota-state.utilise;
    }
    const data=url.includes('configuration')?{...config,essai:essai?config.essai:null}
      :url==='/api/create-checkout'?{termine:true,etat:apresChangement}
      :body?{reponse:'Une correction complète.\n\n## Estimation indicative · 14/20',etat:{...state,restant:59}}:state;
    return {ok:true,json:async()=>data};
  }});
  return {node,posts,destinations,historique,avancer,choisirExercice,echouerProchainImport:()=>{echecImport=true;},deconnecter:()=>changementSession('SIGNED_OUT',null)};
}
const attendre=()=>new Promise(r=>setImmediate(r));
test('un ancien lien ne réactive pas le commentaire comparé',async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../exodroit.html'),'utf8');
  assert.doesNotMatch(html,/commentaire-compare|commentaire (?:d’arrêt )?comparé|saisieArrets|nomsArrets/i);
  assert.deepEqual([...html.matchAll(/name="exercice" type="radio" value="([^"]+)"/g)].map(m=>m[1]),
    ['commentaire','fiche','cas','dissertation']);
  const {node,posts}=navigateur({search:'?exercice=commentaire-compare'});await attendre();
  assert.equal(node('exerciceSelectionne').textContent,'Commentaire d’arrêt');
  assert.equal(posts.length,0);
});
test('le formulaire corrige une copie avec son sujet, garde les saisies au changement de mode et débite une seule réponse',async()=>{
  const {node,posts,deconnecter}=navigateur();await attendre();
  assert.equal(node('copieZone').hidden,false);assert.equal(node('generer').textContent,'Corriger ma copie');assert.equal(node('generer').disabled,true);
  node('texte').value='Un sujet suffisamment détaillé pour ce devoir.';node('texte').events.input();assert.equal(node('generer').disabled,true);
  node('copie').value='Le travail rédigé par l’étudiant sur ce sujet.';node('copie').events.input();assert.equal(node('generer').disabled,false);
  node('modeCorriger').checked=false;node('modeRediger').events.change();assert.equal(node('copieZone').hidden,true);assert.equal(node('copie').value,'Le travail rédigé par l’étudiant sur ce sujet.');
  node('modeCorriger').checked=true;node('modeCorriger').events.change();assert.equal(node('copieZone').hidden,false);
  await node('exerciceForm').events.submit({preventDefault(){}});
  assert.equal(posts.length,1);assert.equal(posts[0].mode,'corriger');assert.equal(posts[0].texte,node('texte').value);assert.equal(posts[0].copie,node('copie').value);
  assert.equal(node('resultat').hidden,false);assert.match(node('quota').textContent,/59 réponses/);
  deconnecter();await new Promise(r=>setTimeout(r,5));assert.equal(node('copie').value,'');assert.equal(node('texte').value,'');assert.equal(node('resultat').hidden,true);
});
test('une copie PDF expirée se remplace sur sa ligne et conserve le sujet, la copie et les autres fichiers',async()=>{
  const {node,posts,avancer,echouerProchainImport}=navigateur({horlogeSimulee:true});
  await attendre();
  const selectionner=async(id,nom)=>{
    node(id).files=[{name:nom,size:1000}];
    await node(id).events.change();
  };
  const boutonRemplacer=()=>node('documentsCopie').children[0].children[1];
  node('texte').value='Voici le sujet déjà saisi pour ce devoir.';
  node('copie').value='Voici la copie déjà saisie pour ce devoir.';
  await selectionner('pdfCopie','copie.pdf');
  avancer(10000);
  await selectionner('pdf','sujet.pdf');
  assert.equal(node('generer').disabled,false);

  avancer(3590000);
  assert.equal(node('documentsCopie').children[0].children[0].children[0].textContent,'PDF expiré');
  assert.equal(boutonRemplacer().textContent,'Remplacer le PDF');
  assert.equal(node('generer').disabled,true);
  await node('exerciceForm').events.submit({preventDefault(){}});
  assert.equal(posts.some(post=>post.action==='generer'),false);

  node('modeCorriger').checked=false;node('modeRediger').events.change();
  assert.equal(node('generer').disabled,false);
  node('modeCorriger').checked=true;node('modeCorriger').events.change();
  assert.equal(node('generer').disabled,true);

  echouerProchainImport();
  node('pdfRemplacement').value='copie.pdf';
  boutonRemplacer().events.click();
  assert.equal(node('pdfRemplacement').value,'');
  await selectionner('pdfRemplacement','copie-reessai.pdf');
  assert.equal(node('documentsCopie').children[0].children[0].textContent,'copie.pdf');
  assert.equal(node('generer').disabled,true);
  boutonRemplacer().events.click();await selectionner('pdfRemplacement','copie-renouvelee.pdf');
  assert.equal(node('documentsCopie').children.length,1);
  assert.equal(node('documentsCopie').children[0].children[0].textContent,'copie-renouvelee.pdf · 1 page');
  assert.equal(node('documents').children[0].children[0].textContent,'sujet.pdf · 1 page');
  assert.equal(node('generer').disabled,false);

  await node('exerciceForm').events.submit({preventDefault(){}});
  const demandes=posts.filter(post=>post.action==='generer');
  assert.equal(demandes.length,1);
  assert.deepEqual(demandes[0].documents,['pdf-2']);
  assert.deepEqual(demandes[0].documentsCopie,['pdf-4']);
  assert.equal(demandes[0].texte,'Voici le sujet déjà saisi pour ce devoir.');
  assert.equal(demandes[0].copie,'Voici la copie déjà saisie pour ce devoir.');

  avancer(3600000);
  const ligne=node('documentsCopie').children[0];
  const retrait=ligne.children[2].events.click();
  assert.equal(ligne.children[1].disabled,true);
  await retrait;
  assert.equal(node('documentsCopie').children.length,0);
});
test('une sélection importe plusieurs PDF et traite les autres fichiers malgré un échec',async()=>{
  const {node,posts,echouerProchainImport}=navigateur({horlogeSimulee:true});
  await attendre();
  const selectionner=async(id,noms)=>{
    node(id).files=noms.map(name=>({name,size:1000}));
    await node(id).events.change();
  };

  await selectionner('pdf',['sujet.pdf','annexe.pdf']);
  assert.equal(node('documents').children.length,2);
  assert.equal(node('limiteDemande').hidden,true);

  echouerProchainImport();
  await selectionner('pdfCopie',['invalide.pdf','notes.txt','copie.pdf']);
  assert.equal(node('documentsCopie').children.length,1);
  assert.match(node('travailMessage').textContent,/invalide\.pdf/);
  assert.match(node('travailMessage').textContent,/notes\.txt/);
  assert.equal(node('generer').disabled,false);

  await node('exerciceForm').events.submit({preventDefault(){}});
  const demande=posts.find(post=>post.action==='generer');
  assert.deepEqual(demande.documents,['pdf-1','pdf-2']);
  assert.deepEqual(demande.documentsCopie,['pdf-4']);
});
test('un visiteur peut découvrir les deux modes avant connexion sans lancer de génération',async()=>{
  const {node,posts}=navigateur({connecte:false});await attendre();
  assert.equal(node('modeCorriger').disabled,false);assert.equal(node('champs').disabled,true);assert.equal(node('copieZone').hidden,false);
  await node('exerciceForm').events.submit({preventDefault(){}});assert.equal(posts.length,0);
});
test('un abonné voit les 10 euros de différence avant de payer et retrouve ses 53 réponses en Élite',async()=>{
  const {node,posts}=navigateur({search:'',abonnement:{actif:true,formule:'portalis',restant:53,utilise:17,recharges:0,renouvellement:'2026-12-07T08:41:45Z'}});await attendre();
  assert.equal(node('quota').textContent,'Il te reste 53 réponses dans ton abonnement et 0 réponse dans tes recharges.');
  assert.equal(node('jaugeJetons').hidden,true);
  assert.equal(node('soldeRecharge').hidden,true);
  assert.equal(node('choisir-portalis').disabled,true);assert.equal(node('choisir-pro').textContent,'Passer à Élite');
  node('choisir-pro').events.click();
  assert.match(node('choixDetail').textContent,/10,00.*période en cours/);assert.match(node('choixDetail').textContent,/18,00.*par mois/);
  assert.match(node('choixCompte').textContent,/réponses restantes sont conservées/);assert.match(node('choixCompte').textContent,/7 décembre 2026/);
  node('conditions').checked=true;node('payer').click();await attendre();
  assert.equal(posts.length,1);assert.equal(posts[0].montantChangement,1000);assert.equal(posts[0].formule,'pro');
  assert.match(node('quota').textContent,/53 réponses/);assert.equal(node('choisir-pro').disabled,true);assert.equal(node('payer').disabled,true);
  assert.equal(node('choixDetail').textContent,'18,00 € par mois');
  assert.equal(node('paiementMessage').textContent,'Ta nouvelle formule est disponible.');
});
test('le compteur en jetons affiche le solde du mois et les recharges séparément, même après un changement de formule',async()=>{
  const abonnement={actif:true,formule:'classique',unite:'jetons',quota:3500000,utilise:1200000,restant:2300000,
    recharges:7,renouvellement:'2027-02-03T15:30:00Z'};
  const {node,deconnecter}=navigateur({search:'',abonnement});await attendre();
  const jauge=node('jaugeJetons');
  assert.equal(jauge.hidden,false);
  assert.equal(jauge['aria-valuenow'],'2300000');
  assert.equal(jauge['aria-valuemax'],'3500000');
  assert.equal(jauge.textContent,'65,7 %');
  assert.match(jauge['aria-valuetext'],/2\s300\s000 jetons/);
  assert.match(node('quota').textContent,/2\s300\s000 jetons sur 3\s500\s000/);
  assert.match(node('soldeRecharge').textContent,/7 réponses/);
  assert.match(node('renouvellement').textContent,/3 février 2027/);
  node('choisir-pro').events.click();
  assert.match(node('choixCompte').textContent,/3\s800\s000 jetons/);
  node('conditions').checked=true;
  node('payer').click();await attendre();
  assert.equal(jauge['aria-valuenow'],'3800000');
  assert.equal(jauge['aria-valuemax'],'5000000');
  assert.equal(jauge.textContent,'76 %');
  assert.match(node('soldeRecharge').textContent,/7 réponses/);
  deconnecter();await new Promise(r=>setTimeout(r,5));
  assert.equal(jauge.hidden,true);
  assert.equal(node('soldeRecharge').hidden,true);
});
test('le dernier jeton reste visible et les réponses achetées permettent de continuer à zéro',async()=>{
  for(const [restant,recharges,desactive] of [[1,0,false],[0,7,false],[0,0,true]]){
    const abonnement={actif:true,formule:'portalis',unite:'jetons',quota:2500000,restant,recharges};
    const {node}=navigateur({search:'',abonnement});await attendre();
    assert.equal(node('jaugeJetons').textContent,restant?'< 0,1 %':'0 %');
    assert.equal(node('champs').disabled,desactive);
    if(restant)assert.match(node('quota').textContent,/1 jeton sur/);
  }
});

test('les liens de l’accueil préparent la carte pour la bonne formule après la connexion',async()=>{
  const accueil=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const liens=[...accueil.matchAll(/class="ph-plan-link" data-tjd-portalis-essai href="exodroit\.html\?formule=([a-z]+)#choix" aria-label="Essayer ([^"]+) gratuitement" data-tjd-portalis-formule="\1">/g)];
  assert.deepEqual(liens.map(([,code,nom])=>[code,nom]),[['portalis','Classique'],['classique','Expert'],['pro','Élite']]);
  for(const [,code] of liens){
    const {node,posts,destinations}=navigateur({search:`?formule=${code}`,abonnement:{actif:false,essaiPossible:true},essai:true});
    await attendre();
    assert.equal(node('choix').hidden,true);
    assert.deepEqual(destinations,['https://checkout.stripe.com/c/pay/fixture']);
    assert.equal(posts.length,1);
    assert.equal(posts[0].formule,code);
    assert.equal(posts[0].essai,true);
  }
});

test('l’essai conserve la formule choisie pendant la connexion et ne crée aucune commande',async()=>{
  const {node,posts,destinations}=navigateur({search:'',connecte:false,essai:true});
  await attendre();
  assert.equal(node('choisir-pro').textContent,'Essayer gratuitement');
  node('choisir-pro').click();
  assert.deepEqual(destinations,['mon-compte.html?retour=portalis&formule=pro']);
  assert.equal(posts.length,0);
});

test('le paiement direct hors essai ouvre toujours Stripe sans formulaire intermédiaire',async()=>{
  const {node,posts,destinations}=navigateur({search:'',connecte:false});
  await attendre();
  node('choisir-pro').click();
  await attendre();
  assert.deepEqual(destinations,['https://checkout.stripe.com/c/pay/fixture']);
  assert.equal(node('choix').hidden,true);
  assert.equal(posts.length,1);
  assert.equal(posts[0].emailAchat,undefined);
  assert.equal(posts[0].accordConditions,undefined);
  assert.equal(posts[0].formule,'pro');
});

test('le retour Stripe propose la connexion puis active le paiement conservé',async()=>{
  const sid='cs_live_fixture';
  const invite=navigateur({search:`?session_id=${sid}`,connecte:false});
  const connecte=navigateur({search:`?session_id=${sid}`,abonnement:{actif:false}});
  await attendre();
  assert.equal(invite.node('connexion').textContent,'Activer mon abonnement');
  assert.equal(invite.node('connexion').href,`mon-compte.html?retour=portalis&session_id=${sid}`);
  assert.deepEqual(invite.posts,[]);
  assert.deepEqual(connecte.posts,[{action:'synchroniser',sessionId:sid}]);
  assert.deepEqual(connecte.historique,['/exodroit.html#espace']);
  assert.equal(connecte.node('travailMessage').textContent,'Ton abonnement est disponible.');
});

test('un abonné peut rattacher un paiement sans retrouver son lien Stripe',async()=>{
  const {node,posts}=navigateur({search:'',abonnement:{actif:false}});
  await attendre();
  assert.equal(node('retrouverAbonnement').hidden,false);
  await node('retrouverAbonnement').events.click();
  assert.deepEqual(posts,[{action:'retrouver_abonnement'}]);
  assert.equal(node('retrouverAbonnement').hidden,true);
});
test('les compteurs cumulent les deux champs et bloquent le cinquième PDF avant le transfert',async()=>{
  const {node,posts}=navigateur({horlogeSimulee:true});
  await attendre();
  node('texte').value='a'.repeat(20000);
  node('copie').value='b'.repeat(20000);
  node('question').value='';
  node('texte').events.input();
  assert.match(node('compteurs').textContent,/10 \/ 10 pages · 40\s000/);
  node('copie').value+='b';
  node('copie').events.input();
  assert.equal(node('generer').disabled,true);
  const avant=posts.length;
  node('pdf').files=Array.from({length:5},()=>({name:'test.pdf',size:100}));
  await node('pdf').events.change();
  assert.match(node('travailMessage').textContent,/4 PDF/);
  assert.equal(posts.length,avant);
});
test('une demande trop longue reste modifiable et le bouton attend une modification',async()=>{
  const {node,posts}=navigateur({refus:true,horlogeSimulee:true});
  await attendre();
  const texte='Un sujet assez long pour être traité.';
  node('texte').value=texte;
  node('copie').value='Une copie assez longue pour être corrigée.';
  const soumettre=()=>node('exerciceForm').events.submit({preventDefault(){}});
  await soumettre();
  const [titre,saut,suite]=node('limiteDemande').children;
  assert.match(titre.id,/-strong$/);
  assert.equal(titre.textContent,'Ta demande est trop longue.');
  assert.match(saut.id,/-br$/);
  assert.equal(suite.textContent,'Raccourcis-la et réessaie. Aucun crédit utilisé.');
  assert.equal(node('limiteDemande').hidden,false);
  assert.equal(node('texte').value,texte);
  assert.equal(node('generer').disabled,true);
  await soumettre();
  assert.equal(posts.filter(p=>p.action==='generer').length,1);
  node('texte').value=texte.slice(0,-5);
  node('texte').events.input();
  assert.equal(node('generer').disabled,false);
  assert.equal(node('limiteDemande').hidden,true);
});
