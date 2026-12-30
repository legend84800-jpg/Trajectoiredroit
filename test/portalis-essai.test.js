const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {FORMULES, configurationPublique} = require('../api/_portalis-config');

const user = {id:'10000000-0000-4000-8000-000000000001',email:'etudiant@example.test'};
const customer = 'cus_fixture';
const sessionId = 'cs_test_fixture';
const debut = Math.floor(Date.now()/1000);
const fin = debut+8*86400;
function charger(fichier,stubs) {
  const nom = path.join(__dirname,'../api',fichier+'.js');
  const md = {exports:{}};
  const importer = require('node:module').createRequire(nom);
  vm.runInNewContext(fs.readFileSync(nom,'utf8'),{module:md,require:k=>stubs[k]||importer(k),
    process:{env:{}},URLSearchParams,console,Date,Intl,URL},{filename:nom});
  return md.exports;
}

function montage(formule='classique') {
  const prix = FORMULES[formule].prix;
  const tarif = {id:'price_fixture',active:true,currency:'eur',unit_amount:prix,
    lookup_key:`portalis-${formule}-mensuel-${prix}-v1`,recurring:{interval:'month',interval_count:1}};
  const compte = {stripe_customer_id:customer};
  const etat = {actif:false,essaiPossible:true};
  const trace = {sessions:[],commandes:[],rpc:[],annulations:[],misesAJour:[],courriels:[]};
  let sub, session, facture;
  const stripe = {
    prices:{list:async()=>({data:[tarif]}),retrieve:async()=>tarif},
    checkout:{sessions:{
      list:async()=>({data:[]}),
      create:async(params,opts)=>{
        trace.sessions.push({params,opts});
        session = {...params,id:sessionId,status:'complete',created:debut,customer_details:{email:user.email,individual_name:'Léa Exemple'},
          url:'https://checkout.stripe.com/c/setup/fixture',
          setup_intent:{status:'succeeded',customer,usage:'off_session',payment_method:{id:'pm_fixture',customer,type:'card'}}};
        return session;
      },
      retrieve:async id=>{assert.equal(id,sessionId);return session;}
    }},
    subscriptions:{
      list:async()=>({data:sub?[sub]:[]}),
      create:async(params,opts)=>{
        trace.commandes.push({params,opts});
        facture = {id:'in_trial',status:'paid',amount_paid:0,total:0,subscription:'sub_fixture',currency:'eur',billing_reason:'subscription_create'};
        sub = {id:'sub_fixture',customer,status:'trialing',metadata:params.metadata,trial_start:debut,trial_end:fin,
          created:debut,latest_invoice:facture,items:{data:[{price:tarif,quantity:1,current_period_start:debut,current_period_end:fin}]}};
        return sub;
      },
      retrieve:async id=>{assert.equal(id,sub.id);return sub;},
      cancel:async(id,params)=>{
        trace.annulations.push({id,params});
        sub={...sub,status:'canceled',ended_at:debut+100};return sub;
      },
      update:async(id,params)=>{
        trace.misesAJour.push({id,params});
        sub={...sub,cancel_at_period_end:true};return sub;
      }
    },
    invoices:{retrieve:async()=>facture}
  };
  const store = {...require('../api/_portalis-store'),authentifier:async()=>user,
    service:async path=>({json:async()=>path.includes('courriels')?[]:[compte]}),
    rpc:async(name,args)=>{
      trace.rpc.push({name,args});
      if(name==='portalis_etat')return etat;
      if(name==='portalis_engager_essai')return {subscription:null};
      if(name==='portalis_activer_essai'){
        compte.stripe_subscription_id=sub.id;
        Object.assign(etat,{actif:true,essai:true,essaiPossible:false,formule,restant:5,renouvellement:args.p_fin});
      }
      if(name==='portalis_enregistrer_fin')etat.resilieFin=true;
      return true;
    }};
  const stubs = {'./_portalis-store':store,'./_stripe':{creerClientStripe:()=>stripe},
    './_portalis-courriels':{notifier:async id=>trace.courriels.push(id)}};
  const billing = stubs['./_portalis-billing'] = charger('_portalis-billing',stubs);
  const essai = stubs['./_portalis-essai'] = charger('_portalis-essai',stubs);
  const checkout = charger('_portalis-checkout',stubs);
  const gestion = charger('_portalis-contrat',stubs);
  const ouvrir = async (options={})=>{
    const response = {status(code){this.code=code;return this;},json(data){this.data=data;}};
    await checkout.checkout({headers:{}},response,{mode:'subscription',formule,essai:true,...options});
    return response;
  };
  const confirmer = async (options={})=>{
    const recap = await essai.recapitulatif(stripe,user,sessionId);
    return essai.confirmerEssai(stripe,user,{...recap,sessionId,accordConditions:true,accesImmediat:true,accordRetractation:true,...options},checkout.prixStripe);
  };
  const evenement = async (type,object)=>billing.evenementPortalis(stripe,{type,data:{object}});
  return {ouvrir,confirmer,trace,essai,gestion,stripe,etat,evenement,session:()=>session,sub:()=>sub,
    payer:()=>{
      const montant = FORMULES[formule].prix;
      facture = {id:'in_mois',status:'paid',amount_paid:montant,total:montant,subscription:sub.id,currency:'eur',
        billing_reason:'subscription_cycle',lines:{data:[{amount:montant,period:{start:fin,end:fin+30*86400}}]}};
      sub = {...sub,status:'active',latest_invoice:facture};
      Object.assign(sub.items.data[0],{current_period_start:fin,current_period_end:fin+30*86400});
      return facture;
    }};
}

test('les trois formules exigent une carte et un accord distinct pour lancer un essai de huit jours',async t=>{
  assert.deepEqual(configurationPublique().essai,{jours:8,reponses:5});
  for(const [formule,prix] of [['portalis',800],['classique',1200],['pro',1800]])await t.test(formule,async()=>{
    const m = montage(formule);
    const response = await m.ouvrir({prix:1});
    assert.equal(response.code,200);
    const {params} = m.trace.sessions[0];
    assert.equal(params.mode,'setup');
    assert.equal(params.payment_method_types.join(','),'card');
    assert.equal(params.customer,customer);
    assert.equal(params.metadata.prix,String(prix));
    assert.equal(params.metadata.supabase_user_id,user.id);
    assert.match(params.success_url,/carte=\{CHECKOUT_SESSION_ID\}/);
    await m.evenement('checkout.session.completed',m.session());
    assert.equal(m.trace.commandes.length,0);
    await assert.rejects(m.confirmer({accordConditions:false}),{code:'accord'});
    await assert.rejects(m.confirmer({accesImmediat:false}),{code:'accord'});
    await assert.rejects(m.confirmer({accordRetractation:false}),{code:'accord'});
    await assert.rejects(m.confirmer({prix:1}),{code:'prix_a_actualiser'});
    await assert.rejects(m.confirmer({date:'une autre date'}),{code:'prix_a_actualiser'});
    assert.equal(m.trace.commandes.length,0);
    const resultat = await m.confirmer();
    assert.equal(resultat.etat.restant,5);
    const commande = m.trace.commandes[0];
    assert.equal(commande.params.trial_period_days,8);
    assert.equal(commande.params.trial_settings.end_behavior.missing_payment_method,'cancel');
    assert.equal(commande.params.default_payment_method,'pm_fixture');
    assert.equal(commande.params.collection_method,'charge_automatically');
    assert.equal(commande.params.items[0].price,'price_fixture');
    assert.equal(commande.opts.idempotencyKey,'portalis-essai-'+sessionId);
    assert.equal(m.trace.rpc.filter(x=>x.name==='portalis_crediter_periode').length,0);
    await m.confirmer();
    assert.equal(m.trace.commandes.length,1);
    assert.equal((await m.ouvrir({formule:'pro'})).data.code,'essai_en_cours');
    assert.equal((await m.ouvrir({type:'portalis_recharge',nombre:20})).data.code,'essai_en_cours');
    assert.equal(m.trace.sessions.length,1);
  });
});

test('une carte incomplète ou celle d’un autre titulaire ne crée aucun abonnement',async()=>{
  const m = montage();await m.ouvrir();
  await assert.rejects(m.essai.recapitulatif(m.stripe,{...user,id:'10000000-0000-4000-8000-000000000002'},sessionId),{code:'carte_compte'});
  const intent = m.session().setup_intent;
  intent.status='requires_action';
  await assert.rejects(m.confirmer(),{code:'carte'});
  intent.status='succeeded';intent.payment_method.customer='cus_autre';
  await assert.rejects(m.confirmer(),{code:'carte'});
  assert.equal(m.trace.commandes.length,0);
});

test('la rétractation arrête immédiatement l’accès et laisse un reçu distinct de la résiliation',async()=>{
  const m = montage();await m.ouvrir();await m.confirmer();
  const {contrat} = await m.gestion.abonnement(m.stripe,user);
  const body = {...contrat,nom:'Léa Exemple',action:'retracter',confirmer:true};
  const avant = Date.now();
  const resultat = await m.gestion.terminer(m.stripe,user,body);
  assert.equal(resultat.contrat.retire,true);
  assert.ok(Date.parse(resultat.contrat.fin)>=avant && Date.parse(resultat.contrat.fin)<=Date.now());
  assert.equal(m.trace.rpc.at(-2).args.p_nature,'retractation');
  assert.equal(m.trace.annulations.length,1);
});

test('le délai de rétractation court en jours civils et se prolonge après le dimanche et le lundi de Pâques',()=>{
  const {dansDelai}=require('../api/_portalis-contrat');
  const debut=Date.parse('2027-03-14T21:00:00Z');
  assert.equal(dansDelai(debut,Date.parse('2027-03-29T21:59:59Z')),true);
  assert.equal(dansDelai(debut,Date.parse('2027-03-30T21:59:59Z')),true);
  assert.equal(dansDelai(debut,Date.parse('2027-03-30T22:00:00Z')),false);
  assert.equal(dansDelai(Date.parse('2026-12-30T23:30:00Z'),Date.parse('2027-01-14T22:59:59Z')),true);
});

test('les événements Stripe répétés et la facture initiale ne créditent aucun mois gratuit',async()=>{
  const m = montage();await m.ouvrir();await m.confirmer();
  const factureZero = m.sub().latest_invoice;
  await m.evenement('invoice.paid',factureZero);
  await m.evenement('customer.subscription.created',m.sub());
  assert.equal(m.trace.rpc.filter(x=>x.name==='portalis_crediter_periode').length,0);
  const facture = m.payer();
  await m.evenement('invoice.paid',facture);
  await m.evenement('customer.subscription.updated',m.sub());
  const credits = m.trace.rpc.filter(x=>x.name==='portalis_crediter_periode');
  assert.equal(credits.length,2);
  assert.ok(credits.every(x=>x.args.p_facture==='in_mois'&&x.args.p_debut===new Date(fin*1000).toISOString()));
});

test('la résiliation coupe la facturation pendant l’essai et le renouvellement pendant un mois payé',async()=>{
  for(const paye of [false,true]){
    const m = montage();await m.ouvrir();await m.confirmer();
    if(paye)m.payer();
    const {contrat} = await m.gestion.abonnement(m.stripe,user);
    const body = {...contrat,nom:'Léa Exemple',action:'resilier',confirmer:true};
    await assert.rejects(m.gestion.terminer(m.stripe,user,{...body,reference:'sub_autre'}),{code:'contrat'});
    await assert.rejects(m.gestion.terminer(m.stripe,user,{...body,fin:'autre'}),{code:'contrat'});
    const resultat = await m.gestion.terminer(m.stripe,user,body);
    assert.equal(resultat.contrat.fin,contrat.fin);
    assert.equal(resultat.contrat.resilie,true);
    assert.equal(m.trace.annulations.length,paye?0:1);
    assert.equal(m.trace.misesAJour.length,paye?1:0);
    if(paye) assert.equal(m.trace.misesAJour[0].params.cancel_at_period_end,true);
    else assert.equal(m.trace.annulations[0].params.invoice_now,false);
    assert.equal(m.trace.rpc.at(-2).args.p_nature,'resiliation');
  }
});
