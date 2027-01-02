const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const handler = require('../api/mes-telechargements');

function response() {
  return { statusCode: 200, headers: {}, body: null,
    setHeader(k,v) { this.headers[k]=v; },
    status(n) { this.statusCode=n; return this; },
    json(body) { this.body=body; return this; }, end() {} };
}
async function avecServeur(user, fn, lignes = [{produit_ids:['fiche-da-l2-s1'],cree_le:'2026-10-01',session_id:'cs_test_titulaire'}]) {
  const oldFetch=global.fetch;
  const vars=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','DOWNLOAD_SECRET'];
  const old=Object.fromEntries(vars.map(k=>[k,process.env[k]]));
  process.env.SUPABASE_URL='https://auth.example.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY='cle-service-factice';
  process.env.DOWNLOAD_SECRET='secret-telechargement-factice';
  const calls=[];
  global.fetch=async (url,options)=>{
    calls.push({url,options});
    if(url.endsWith('/auth/v1/user')) return {ok:!!user,json:async()=>user};
    return {ok:true,json:async()=>lignes};
  };
  try { await fn(calls); } finally {
    global.fetch=oldFetch;
    for(const k of vars) { if(old[k]===undefined) delete process.env[k]; else process.env[k]=old[k]; }
  }
}
const verified={id:'titulaire',email:'titulaire@example.invalid',email_confirmed_at:'2026-10-01',is_anonymous:false};

async function achatsDuCompte(...commandes) {
  const lignes = commandes.map((produit_ids, index) => ({
    produit_ids, cree_le: '2026-10-01', session_id: 'cs_test_commande_' + index,
  }));
  const res = response();
  await avecServeur(verified, () => handler({method:'POST',body:{accessToken:'jeton-valide-factice'}},res), lignes);
  assert.equal(res.statusCode, 200);
  return res.body;
}

function essaisDuCompte(compte) {
  return compte.achats.flatMap(a => a.produits.flatMap(p => p.fichiers))
    .map(f => f.essaiMajeure).filter(Boolean);
}

test('le dol apparaît une fois sous la fiche de contrats, y compris dans les packs de fiches', async () => {
  const catalogue = require('../api/_produits');
  for (const id of ['fiche-contrats-l2-s1', 'pack-l2', 'pack-l2-revision', 'pack-complet', 'pack-complet-revision']) {
    const compte = await achatsDuCompte([id], ['fiche-contrats-l2-s1']);
    const produit = compte.achats[0].produits[0];
    const index = catalogue[id].blobs.indexOf(catalogue['fiche-contrats-l2-s1'].blobs[0]);
    const fichier = produit.fichiers[index];
    assert.equal(new URL(fichier.url).searchParams.get('b'), String(index));
    assert.equal(fichier.essaiMajeure.recueil, 'maj-contrats-l2-s1');
    assert.equal(fichier.essaiMajeure.nombre, 34);
    assert.equal(fichier.essaiMajeure.prix, 1499);
    assert.match(fichier.essaiMajeure.url, /\/maj-contrats-l2-s1\/7\.pdf$/);
    assert.equal(essaisDuCompte(compte).filter(e => e.recueil === 'maj-contrats-l2-s1').length, 1);
    assert.ok(!compte.suggestions.some(s => s.id === 'maj-contrats-l2-s1'));
  }
});

test('les majeures déjà livrées, même dans un ancien pack, suppriment la proposition', async () => {
  const fiche = 'fiche-contrats-l2-s1';
  for (const commandes of [
    [[fiche, 'maj-contrats-l2-s1']], [[fiche], ['pack-majeures-l2']], [['pack-majeures-l2'], [fiche]],
    [['pack-matiere-contrats-l2']], [['pack-ultra-l2-s1']], [['pack-ultra-l2-s1-revision-2']],
    [['pack-partiel-l2-s1']], [['pack-kit-partiels-l2--administratif-s1--contrats--responsabilite']],
    [['maj-contrats-l2-s1']], [['fiche-obligations-l2-s2']], [['fiche-arret-contrats']],
  ]) {
    const compte = await achatsDuCompte(...commandes);
    assert.ok(!essaisDuCompte(compte).some(e => e.recueil === 'maj-contrats-l2-s1'), commandes.join(','));
  }
  const autreEdition = await achatsDuCompte(['fiche-penal-general-l2-s1'], ['maj-penal-l1-s2-infraction']);
  assert.deepEqual(essaisDuCompte(autreEdition), []);
});

test('chaque essai mène au recueil de la même matière, avec le prix et le nombre du catalogue', async () => {
  const page = fs.readFileSync(path.join(__dirname,'../majeures-preparees.html'),'utf8');
  const { VARIANTES, cheminKit } = require('../api/_essai-majeures');
  const fiches = ['fiche-contrats-l2-s1', 'fiche-intro-droit-l1', 'fiche-personnes-l1',
    'fiche-penal-general-l2-s1', 'fiche-da-l2-s1', 'fiche-contrats-speciaux-l3', 'fiche-societes-l3-s1'];
  const essais = essaisDuCompte(await achatsDuCompte(fiches));
  assert.equal(essais.length, 7);
  for (const essai of essais) {
    const carte = page.split('id="' + essai.recueil + '"')[1].split('</article>')[0];
    assert.ok(carte.includes(essai.nombre + ' majeures</span>'), essai.recueil);
    assert.ok(carte.includes((essai.prix / 100).toFixed(2).replace('.', ',') + ' €'), essai.recueil);
    const variante = new URL(essai.url, 'https://trajectoiredroit.com').searchParams.get('matiere');
    if (variante) {
      assert.equal(VARIANTES[variante].recueil, essai.recueil);
      assert.equal(cheminKit(variante), '/assets/downloads/deux-majeures-' + variante + '.pdf');
    } else {
      assert.ok(page.includes(essai.recueil + '/' + essai.url.split('/').pop().split('.')[0]));
    }
  }
});

test('seul le premier achat des majeures de contrats ouvre l’essai pendant sept jours', async t => {
  const premier = {
    produit_ids: ['maj-contrats-l2-s1'], montant: 14.99,
    cree_le: '2027-01-03T10:00:00Z', session_id: 'cs_live_factice_1',
  };
  const cas = 'cas-pratique-contrats-l2-s1';
  const semaine = 7 * 24 * 60 * 60 * 1000;
  let maintenant = Date.parse(premier.cree_le) + 1;
  t.mock.method(Date, 'now', () => maintenant);
  async function lire(lignes) {
    const res = response();
    await avecServeur(verified, () => handler({method:'POST', body:{accessToken:'jeton-factice'}}, res), lignes);
    assert.equal(res.statusCode, 200);
    return res.body;
  }
  for (const [session_id, groupe] of [['cs_live_factice_1', 'avec'], ['cs_live_factice_0', 'sans']]) {
    const achat = {...premier, session_id};
    const compte = await lire([achat]);
    assert.deepEqual(compte.essaiCasContrats, {groupe, prix:1499});
    assert.deepEqual((await lire([achat])).essaiCasContrats, compte.essaiCasContrats);
    assert.equal(compte.achats[0].produits[0].fichiers.length, 2);
    assert.ok(!compte.suggestions.some(s => s.id === cas));
    assert.ok(compte.suggestions.some(s => s.id === 'maj-da-l2-s1'));
  }
  for (const achat of [
    {...premier, cree_le:'2026-12-31T10:00:00Z'},
    {...premier, session_id:'cs_test_factice'},
    {...premier, montant:0},
    {...premier, produit_ids:['maj-contrats-l2-s1', 'fiche-contrats-l2-s1']},
  ]) {
    assert.equal((await lire([achat])).essaiCasContrats, null);
  }
  const ancien = {...premier, session_id:'cs_live_factice_2', cree_le:'2026-12-31T10:00:00Z', produit_ids:['fiche-da-l2-s1']};
  assert.equal((await lire([premier, ancien])).essaiCasContrats, null);
  const rachat = {...premier, session_id:'cs_live_factice_3', produit_ids:[cas]};
  assert.equal((await lire([rachat, premier])).essaiCasContrats, null);
  maintenant = Date.parse(premier.cree_le) + semaine;
  const apres = await lire([premier]);
  assert.equal(apres.essaiCasContrats, null);
  assert.ok(apres.suggestions.some(s => s.id === cas));
});

test('une adresse seule ne donne aucun accès aux achats',async()=>{
  await avecServeur(verified,async calls=>{
    const res=response(); await handler({method:'POST',body:{email:'victime@example.invalid',userId:'victime'}},res);
    assert.equal(res.statusCode,401); assert.equal(calls.length,0); assert.equal(res.body.achats,undefined);
  });
});
test('un jeton refusé par Auth ne permet aucune requête vers les achats',async()=>{
  await avecServeur(null,async calls=>{
    const res=response(); await handler({method:'POST',body:{accessToken:'jeton-factice'}},res);
    assert.equal(res.statusCode,401); assert.equal(calls.length,1); assert.match(calls[0].url,/auth\/v1\/user$/);
  });
});
test('les achats suivent l’identité vérifiée, même si le client fournit une autre adresse',async()=>{
  await avecServeur(verified,async calls=>{
    const res=response(); await handler({method:'POST',body:{accessToken:'jeton-valide-factice',email:'victime@example.invalid',userId:'victime'}},res);
    assert.equal(res.statusCode,200);
    const url=new URL(calls[1].url);
    assert.equal(url.searchParams.get('email'),'eq.titulaire@example.invalid');
    assert.equal(calls[0].options.headers.Authorization,'Bearer jeton-valide-factice');
    assert.match(res.headers['Cache-Control'],/private/); assert.match(res.headers['Cache-Control'],/no-store/);
    assert.equal(res.body.achats.length,1);
    const file=new URL(res.body.achats[0].produits[0].fichiers[0].url);
    assert.ok(file.searchParams.get('sig')); assert.equal(file.searchParams.get('sid'),'cs_test_titulaire');
    const restant=Number(file.searchParams.get('exp'))-Math.floor(Date.now()/1000);
    assert.ok(restant>=899 && restant<=900);
  });
});
for (const [label,user] of [
  ['adresse non confirmée',{...verified,email_confirmed_at:null}],
  ['compte anonyme',{...verified,is_anonymous:true}],
  ['adresse absente',{...verified,email:null}],
]) test(label+' ne donne aucun accès aux achats',async()=>{
  await avecServeur(user,async calls=>{
    const res=response(); await handler({method:'POST',body:{accessToken:'jeton-valide-factice'}},res);
    assert.equal(res.statusCode,401); assert.equal(calls.length,1);
  });
});

function deferred() { let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}; }
const tick=()=>new Promise(r=>setImmediate(r));
function browser(options={}) {
  const elements={};const timers=new Map();let callback;let clientOptions;const requests=[];
  let horloge = Date.now();
  let prochainMinuteur = 0;
  class DateSimulee extends Date {
    static now() { return horloge; }
  }
  function storage(initial={}) {const values={...initial}; return {
    values,getItem:key=>values[key]||null,setItem:(key,value)=>{values[key]=value;},removeItem:key=>{delete values[key];}
  };}
  const local=storage(options.localStorage);const temporary=storage(options.sessionStorage);
  for(const id of ['compteIntroduction','connexionIntroduction','connexionLibelle','etatChargement','etatConnexion','etatConnecte','connexionForm','connexionEmail','connexionSubmit','connexionError','connexionSuccess','compteEmail','deconnexionBtn','achatsListe','achatsVide','achatsReessayer','achatsAide','achatsChangerAdresse','resterConnecte','codeForm','connexionCode','codeSubmit','codeDestinataire','renvoyerCode','changerEmail']) {
    const classes=new Set();
    elements[id]={style:{},textContent:'',innerHTML:'',value:'',disabled:false,checked:false,hidden:id==='codeForm',listeners:{},focus(){this.focused=true;},
      classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},
      addEventListener(event,fn){this.listeners[event]=fn;},reset(){this.resetCalled=true;} };
  }
  elements.renvoyerCode.textContent = 'Recevoir un nouveau code';
  const auth={
    getSession:async()=>({data:{session:options.storageSession ? JSON.parse(clientOptions.auth.storage.getItem(clientOptions.auth.storageKey)||'null') : options.session||null}}),
    getUser:async token=> options.getUser ? options.getUser(token) : ({data:{user:verified}}),
    signInWithOtp:async input=>{requests.push({login:input});return options.signInWithOtp ? options.signInWithOtp(input) : {data:{session:null},error:null};},
    verifyOtp:async input=>{
      requests.push({verification:input});
      const res=options.verifyOtp ? await options.verifyOtp(input) : {data:{session:session()},error:null};
      if(!res.error && res.data && res.data.session){clientOptions.auth.storage.setItem(clientOptions.auth.storageKey,JSON.stringify(res.data.session));callback('SIGNED_IN',res.data.session);}
      return res;
    },
    signOut:async input=>{requests.push({logout:input,stored:clientOptions.auth.storage.getItem(clientOptions.auth.storageKey)});clientOptions.auth.storage.removeItem(clientOptions.auth.storageKey);callback('SIGNED_OUT',null);return {error:null};},
    onAuthStateChange(fn){callback=fn;},
  };
  const window={
    supabase:{createClient:(_url,_key,opts)=>{clientOptions=opts;return {auth};}},
    localStorage:local,
    sessionStorage:temporary,
    setTimeout(fn, delai = 0) {
      const id = ++prochainMinuteur;
      timers.set(id, { fn, date: horloge + delai });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    location:{href:'https://trajectoiredroit.com/mon-compte.html?injection=1#injection',search:options.search,
      assign:url=>requests.push({destination:url})}
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/js/compte.js'),'utf8'),{
    window,document:{getElementById:id=>elements[id]},Date:DateSimulee,URLSearchParams,
    fetch:async(url,req)=>{requests.push({url,req});return options.fetch ? options.fetch(url,req) : {ok:true,status:200,json:async()=>({achats:[]})};},
  });
  async function flush(){
    await tick();
    for (const [id, minuteur] of timers) {
      if (minuteur.date <= horloge) {
        timers.delete(id);
        minuteur.fn();
      }
    }
    await tick();
  }
  return {elements,requests,auth,local,temporary,clientOptions,event:(event,session)=>callback(event,session),flush,
    async avancerTemps(ms){horloge += ms;await flush();},
    state:id=>elements[id].classList.contains('is-active')};
}
function session(email='falsifie@example.invalid',token='session-factice') {return {access_token:token,user:{id:'identite-locale',email}};}
function achats(nom) {return {ok:true,status:200,json:async()=>({achats:[{date:'2026-10-01',produits:[{nom,fichiers:[]}]}]})};}

test('les replays de septembre conservent leurs lecteurs et affichent les rectifications des séances concernées', async()=>{
  const fichiers=[0,1,2].map(b=>({nom:'le replay séance '+(b+1),type:'video',url:'https://trajectoiredroit.com/api/telecharger?id=stage-methode-replay-sept2026&b='+b+'&exp=123&sig=factice'}));
  const b=browser({session:session(),fetch:async()=>({ok:true,status:200,json:async()=>({achats:[{date:'2026-09-06',produits:[{nom:'Replays du stage',fichiers}]}]})})});
  await b.flush();
  const html=b.elements.achatsListe.innerHTML;
  assert.equal((html.match(/<video /g)||[]).length,3);
  assert.equal((html.match(/replay-rectification/g)||[]).length,2);
  assert.match(html,/article 259-1/);
  assert.match(html,/article 64/);
  for(const f of fichiers) assert.ok(html.includes(f.url));
});

test('une autre vidéo conserve son lecteur sans recevoir les corrections du stage de septembre',async()=>{
  const fichiers=[{nom:'Vidéo',type:'video',url:'https://trajectoiredroit.com/api/telecharger?id=autre-produit&b=1'}];
  const b=browser({session:session(),fetch:async()=>({ok:true,status:200,json:async()=>({achats:[{date:'2026-10-01',produits:[{nom:'Autre ressource',fichiers}]}]})})});
  await b.flush();
  assert.match(b.elements.achatsListe.innerHTML,/<video /);
  assert.doesNotMatch(b.elements.achatsListe.innerHTML,/replay-rectification/);
});

test('la demande de code ne connecte pas et ignore les paramètres de redirection de la page',async()=>{
  const b=browser();await b.flush();b.elements.connexionEmail.value='titulaire@example.invalid';
  await b.elements.connexionForm.listeners.submit({preventDefault(){}});
  assert.ok(b.state('etatConnexion'));assert.equal(b.requests.filter(r=>r.url).length,0);
  assert.equal(b.requests[0].login.options.emailRedirectTo,'https://trajectoiredroit.com/mon-compte.html');
  assert.equal(b.elements.connexionSuccess.style.display,'block');
  assert.equal(b.elements.codeForm.hidden,false);
  assert.equal(b.elements.connexionForm.hidden,true);
});
test('une session locale invalide est refusée avant tout chargement des achats',async()=>{
  const b=browser({session:session(),getUser:async()=>({error:{message:'Session expirée'},data:{user:null}})});
  await b.flush();assert.ok(b.state('etatConnexion'));assert.equal(b.requests.length,0);
  assert.equal(b.elements.compteEmail.textContent,'');
});
test('le compte affiché provient de l’identité vérifiée auprès du serveur',async()=>{
  const b=browser({session:session()});await b.flush();
  assert.ok(b.state('etatConnecte'));assert.equal(b.elements.compteEmail.textContent,verified.email);
});
test('une réponse tardive des achats ne réaffiche rien après la déconnexion',async()=>{
  const d=deferred();const b=browser({session:session(),fetch:()=>d.promise});await b.flush();
  assert.ok(b.state('etatConnecte'));
  await b.elements.deconnexionBtn.listeners.click();
  d.resolve(achats('Ressource privée'));await b.flush();
  assert.ok(b.state('etatConnexion'));assert.equal(b.elements.achatsListe.innerHTML,'');assert.equal(b.elements.compteEmail.textContent,'');
});
test('une vérification de session tardive ne réouvre pas le compte après la déconnexion',async()=>{
  const d=deferred();const b=browser({session:session(),getUser:()=>d.promise});await b.flush();
  await b.elements.deconnexionBtn.listeners.click();d.resolve({data:{user:verified}});await b.flush();
  assert.ok(b.state('etatConnexion'));assert.equal(b.requests.filter(r=>r.url).length,0);
});
test('la réponse du premier compte ne remplace pas les achats du compte suivant',async()=>{
  const d=deferred();let count=0;const b=browser({session:session(),fetch:()=>++count===1?d.promise:achats('Compte B')});
  await b.flush();b.event('SIGNED_IN',session('b@example.invalid','session-b'));await b.flush();
  assert.match(b.elements.achatsListe.innerHTML,/Compte B/);
  d.resolve(achats('Compte A'));await b.flush();
  assert.match(b.elements.achatsListe.innerHTML,/Compte B/);assert.doesNotMatch(b.elements.achatsListe.innerHTML,/Compte A/);
});
test('un refus du serveur masque le compte au lieu de montrer un historique vide',async()=>{
  const b=browser({session:session(),fetch:async()=>({ok:false,status:401,json:async()=>({erreur:'Session invalide'})})});
  await b.flush();assert.ok(b.state('etatConnexion'));assert.equal(b.elements.achatsListe.innerHTML,'');
});

const authKey='sb-ksqkhktcdgwrmzfcfjoe-auth-token';
const rememberKey='tjd-compte-rester-connecte';
async function demanderCode(b,remember=false,email='titulaire@example.invalid') {
  await b.flush();b.elements.connexionEmail.value=email;b.elements.resterConnecte.checked=remember;
  await b.elements.connexionForm.listeners.submit({preventDefault(){}});
}
async function saisirCode(b,code='12345678') {
  b.elements.connexionCode.value=code;
  await b.elements.codeForm.listeners.submit({preventDefault(){}});await b.flush();
}

test('la connexion avant un essai ExoDroit IA accepte un nouveau compte et conserve la formule',async()=>{
  const b=browser({search:'?retour=portalis&formule=classique'});
  await b.flush();
  assert.equal(b.elements.compteIntroduction.textContent,'ExoDroit IA · Expert');
  assert.equal(b.elements.connexionLibelle.textContent,'Adresse email');
  assert.match(b.elements.connexionIntroduction.textContent,/créer ton compte/);
  await demanderCode(b);
  await saisirCode(b);
  assert.ok(b.requests.some(r=>r.destination==='exodroit.html?formule=classique#choix'));
});
test('la case est décochée au départ, même sur un appareil avec une préférence précédente',async()=>{
  const b=browser({localStorage:{[rememberKey]:'1'}});await b.flush();assert.equal(b.elements.resterConnecte.checked,false);
});
test('un ancien accès conservé sans choix explicite exige une nouvelle connexion',async()=>{
  const b=browser({storageSession:true,localStorage:{[authKey]:JSON.stringify(session())}});await b.flush();
  assert.ok(b.state('etatConnexion'));assert.equal(b.local.getItem(authKey),null);assert.equal(b.requests.length,0);
});
test('la saisie d’un code mal formé ne lance aucune vérification de connexion',async()=>{
  const b=browser();await demanderCode(b);await saisirCode(b,'123456');
  assert.ok(b.state('etatConnexion'));assert.equal(b.requests.filter(r=>r.verification).length,0);assert.equal(b.requests.filter(r=>r.url).length,0);
});
test('un code incorrect laisse les achats inaccessibles',async()=>{
  const b=browser({verifyOtp:async()=>({error:{message:'Invalid OTP'},data:{session:null}})});
  await demanderCode(b,true);await saisirCode(b);
  assert.ok(b.state('etatConnexion'));assert.equal(b.requests.filter(r=>r.url).length,0);assert.equal(b.local.getItem(authKey),null);
  assert.equal(b.local.getItem(rememberKey),null);assert.equal(b.elements.connexionError.style.display,'block');
});
test('le code est vérifié pour l’adresse demandée avant l’accès aux achats',async()=>{
  const b=browser();await demanderCode(b);await saisirCode(b);
  assert.deepEqual(JSON.parse(JSON.stringify(b.requests.find(r=>r.verification).verification)),{email:'titulaire@example.invalid',token:'12345678',type:'email'});
  assert.ok(b.state('etatConnecte'));assert.equal(b.elements.compteEmail.textContent,verified.email);
});
test('un code copié avec des espaces ou des tirets conserve les huit chiffres à vérifier',async()=>{
  for(const code of [' 1234 5678 ', '1234-5678', '1234\u00a05678']) {
    const b=browser();await demanderCode(b);b.elements.connexionCode.value=code;
    b.elements.connexionCode.listeners.input();
    assert.equal(b.elements.connexionCode.value,'12345678');
    await saisirCode(b,code);
    assert.equal(b.requests.find(r=>r.verification).verification.token,'12345678');
    assert.ok(b.state('etatConnecte'));
  }
});
test('la saisie tolérante ne transforme pas un code de neuf chiffres ou contenant une lettre en code valide',async()=>{
  for(const code of ['1234 56789', '1234a5678']) {
    const b=browser();await demanderCode(b);await saisirCode(b,code);
    assert.ok(b.state('etatConnexion'));assert.equal(b.requests.filter(r=>r.verification).length,0);
    assert.equal(b.requests.filter(r=>r.url).length,0);
  }
});
test('un code accepté sans adresse confirmée ne suffit pas à afficher des achats',async()=>{
  const b=browser({getUser:async()=>({data:{user:{...verified,email_confirmed_at:null}}})});await demanderCode(b);await saisirCode(b);
  assert.ok(b.state('etatConnexion'));assert.equal(b.requests.filter(r=>r.url).length,0);
});
test('une connexion ordinaire reste dans l’onglet et survit à un rechargement de cet onglet',async()=>{
  const b=browser();await demanderCode(b);await saisirCode(b);
  assert.equal(b.local.getItem(authKey),null);assert.equal(b.local.getItem(rememberKey),null);assert.ok(b.temporary.getItem(authKey));
  const reload=browser({storageSession:true,sessionStorage:b.temporary.values,localStorage:b.local.values});await reload.flush();assert.ok(reload.state('etatConnecte'));
});
test('un nouvel onglet exige le code lorsque la case est restée décochée',async()=>{
  const b=browser();await demanderCode(b);await saisirCode(b);
  const newTab=browser({storageSession:true,localStorage:b.local.values});await newTab.flush();
  assert.ok(newTab.state('etatConnexion'));assert.equal(newTab.requests.length,0);
});
test('le choix explicite conserve la connexion pour une prochaine visite',async()=>{
  const b=browser();await demanderCode(b,true);await saisirCode(b);
  assert.equal(b.local.getItem(rememberKey),'1');assert.ok(b.local.getItem(authKey));assert.equal(b.temporary.getItem(authKey),null);
  const newTab=browser({storageSession:true,localStorage:b.local.values});await newTab.flush();assert.ok(newTab.state('etatConnecte'));
});
test('la déconnexion utilise encore la session puis efface sa conservation',async()=>{
  const b=browser();await demanderCode(b,true);await saisirCode(b);
  await b.elements.deconnexionBtn.listeners.click();await b.flush();
  assert.ok(b.requests.find(r=>r.logout).stored);assert.equal(b.local.getItem(authKey),null);assert.equal(b.temporary.getItem(authKey),null);
  assert.equal(b.local.getItem(rememberKey),null);assert.ok(b.state('etatConnexion'));
  const reload=browser({storageSession:true,localStorage:b.local.values,sessionStorage:b.temporary.values});await reload.flush();assert.ok(reload.state('etatConnexion'));
});
test('changer d’adresse depuis un compte sans achat efface la session sans envoyer de code', async () => {
  const b = browser();
  await demanderCode(b, true);
  await saisirCode(b);
  const { achatsAide, achatsChangerAdresse, connexionEmail, connexionCode, connexionSubmit, codeDestinataire, codeForm } = b.elements;
  assert.equal(achatsAide.hidden, false);
  await achatsChangerAdresse.listeners.click();
  await b.flush();

  const deconnexions = b.requests.filter(request => request.logout);
  assert.equal(deconnexions.length, 1);
  assert.equal(deconnexions[0].logout.scope, 'local');
  assert.ok(deconnexions[0].stored);
  assert.equal(b.local.getItem(authKey), null);
  assert.equal(b.temporary.getItem(authKey), null);
  assert.equal(b.local.getItem(rememberKey), null);
  assert.equal(b.requests.filter(request => request.login).length, 1);
  assert.ok(b.state('etatConnexion'));
  assert.equal(achatsAide.hidden, true);
  assert.equal(codeForm.hidden, true);
  assert.equal(connexionEmail.value, '');
  assert.equal(connexionCode.value, '');
  assert.equal(codeDestinataire.textContent, '');
  assert.equal(connexionSubmit.disabled, false);
  assert.equal(connexionEmail.focused, true);

  const reload = browser({ storageSession: true, localStorage: b.local.values, sessionStorage: b.temporary.values });
  await reload.flush();
  assert.ok(reload.state('etatConnexion'));
});
test('un échec d’envoi laisse le formulaire utilisable sans ouvrir le compte',async()=>{
  const b=browser({signInWithOtp:async()=>({error:{message:'Send failed'}})});await demanderCode(b);
  assert.ok(b.state('etatConnexion'));assert.equal(b.elements.codeForm.hidden,true);assert.equal(b.elements.connexionSubmit.disabled,false);assert.equal(b.requests.filter(r=>r.url).length,0);
});
test('le renvoi affiche la minute restante et redevient possible à l’échéance', async () => {
  const b = browser();
  await demanderCode(b);
  const bouton = b.elements.renvoyerCode;
  assert.equal(bouton.textContent, 'Nouveau code dans 60 s');
  assert.equal(bouton.disabled, true);
  assert.equal(b.elements.codeSubmit.disabled, false);
  await bouton.listeners.click();
  assert.equal(b.requests.filter(r => r.login).length, 1);
  assert.equal(b.elements.connexionError.style.display, 'none');

  await b.avancerTemps(15000);
  assert.equal(bouton.textContent, 'Nouveau code dans 45 s');
  await b.avancerTemps(44999);
  assert.equal(bouton.textContent, 'Nouveau code dans 1 s');
  assert.equal(bouton.disabled, true);
  await b.avancerTemps(1);
  assert.equal(bouton.textContent, 'Recevoir un nouveau code');
  assert.equal(bouton.disabled, false);

  await bouton.listeners.click();
  assert.equal(b.requests.filter(r => r.login).length, 2);
  assert.equal(bouton.textContent, 'Nouveau code dans 60 s');
  assert.equal(bouton.disabled, true);
});

test('le renvoi attend aussi la fin de la vérification du code', async () => {
  const verification = deferred();
  const b = browser({ verifyOtp: () => verification.promise });
  await demanderCode(b);
  b.elements.connexionCode.value = '12345678';
  const connexion = b.elements.codeForm.listeners.submit({ preventDefault() {} });
  await b.avancerTemps(60000);
  assert.equal(b.elements.renvoyerCode.textContent, 'Recevoir un nouveau code');
  assert.equal(b.elements.renvoyerCode.disabled, true);
  verification.resolve({ error: { message: 'Code incorrect' } });
  await connexion;
  assert.equal(b.elements.renvoyerCode.disabled, false);
});
test('un changement d’adresse utilise le nouveau destinataire pour vérifier le code',async()=>{
  const b=browser();await demanderCode(b,false,'premier@example.invalid');
  await b.avancerTemps(15000);
  b.elements.changerEmail.listeners.click();
  assert.equal(b.elements.renvoyerCode.textContent, 'Recevoir un nouveau code');
  await demanderCode(b,false,'second@example.invalid');
  assert.equal(b.elements.renvoyerCode.textContent, 'Nouveau code dans 60 s');
  await b.avancerTemps(45000);
  assert.equal(b.elements.renvoyerCode.textContent, 'Nouveau code dans 15 s');
  assert.equal(b.elements.renvoyerCode.disabled, true);
  await saisirCode(b);
  assert.equal(b.elements.renvoyerCode.textContent, 'Recevoir un nouveau code');
  assert.equal(b.requests.find(r=>r.verification).verification.email,'second@example.invalid');
});
