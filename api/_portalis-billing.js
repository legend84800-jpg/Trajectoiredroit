const {ESSAI,FORMULES,formuleValide,UUID}=require('./_portalis-config');
const {rpc,service,ErreurPortalis}=require('./_portalis-store');
const id=value=>typeof value==='string'?value:value?.id;
const iso=value=>Number.isFinite(value)?new Date(value*1000).toISOString():null;
const proprietaire=metadata=>metadata?.portalis==='abonnement'&&UUID.test(metadata.supabase_user_id||'')&&formuleValide(metadata.formule);
const abonnementAGerer=subscription=>['active','past_due','unpaid','trialing','paused','incomplete'].includes(subscription?.status);
const invite=metadata=>metadata?.portalis==='abonnement'&&metadata.invite==='1'&&formuleValide(metadata.formule);

function adressePaiement(value) {
  const email=typeof value==='string'?value.trim().toLowerCase():'';
  return email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:'';
}

async function sessionsPortalis(stripe,email) {
  const sessions=await stripe.checkout.sessions.list({customer_details:{email},status:'complete',limit:100,expand:['data.subscription']});
  return sessions.data.filter(session=>session.metadata?.portalis==='abonnement'&&session.mode==='subscription'
    &&adressePaiement(session.customer_details?.email)===email);
}

async function reserverRattachement(stripe,user,subscription) {
  const donnees={user_id:user,stripe_subscription_id:subscription.id,stripe_customer_id:id(subscription.customer),
    formule:formuleStripe(subscription),statut:'annule',stripe_creation:subscription.created};
  const headers={'Content-Type':'application/json',Prefer:'return=representation'};
  const crees=await (await service('/rest/v1/abonnements?on_conflict=user_id',{
    method:'POST',headers:{...headers,Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(donnees)
  })).json();
  if(crees.length) return;

  const chemin=`/rest/v1/abonnements?user_id=eq.${user}`;
  const [actuel]=await (await service(`${chemin}&select=stripe_subscription_id,statut&limit=1`)).json();
  if(actuel?.stripe_subscription_id===subscription.id) return;
  const ancien=actuel?.stripe_subscription_id;
  if(!actuel||actuel.statut!=='annule'||(ancien&&abonnementAGerer(await stripe.subscriptions.retrieve(ancien))))
    throw new ErreurPortalis('abonnement_existant','Un abonnement est déjà lié à ton compte. Ouvre ton espace. Si tu viens de payer une deuxième fois, contacte Julien.',409);
  const filtre=ancien?`eq.${encodeURIComponent(ancien)}`:'is.null';
  const data=await (await service(`${chemin}&statut=eq.annule&stripe_subscription_id=${filtre}`,{
    method:'PATCH',headers,body:JSON.stringify(donnees)
  })).json();
  if(!data.length) {
    const [reprise]=await (await service(`${chemin}&select=stripe_subscription_id&limit=1`)).json();
    if(reprise?.stripe_subscription_id!==subscription.id) throw new ErreurPortalis('abonnement_existant','Actualise ton espace pour retrouver ton abonnement.',409);
  }
}

async function rattacherInvite(stripe,session,user) {
  const email=adressePaiement(user?.email);
  if(!UUID.test(user?.id||'')||!email||email!==adressePaiement(session.customer_details?.email))
    throw new ErreurPortalis('paiement','Connecte-toi avec l’adresse email utilisée pour ce paiement.',403);
  if(session.mode!=='subscription'||session.status!=='complete'||session.currency!=='eur'||!id(session.subscription)||!id(session.customer))
    throw new ErreurPortalis('paiement','Ce paiement ne correspond pas à un abonnement ExoDroit IA.',400);
  const subscription=await stripe.subscriptions.retrieve(id(session.subscription));
  const formule=formuleStripe(subscription);
  if(!invite(subscription.metadata)||id(subscription.customer)!==id(session.customer)
    ||!subscription.items?.data?.[0]?.price||!formuleValide(formule))
    throw new ErreurPortalis('paiement','Ce paiement ne correspond pas à un abonnement ExoDroit IA.',400);
  const titulaire=subscription.metadata.supabase_user_id;
  if(titulaire&&titulaire!==user.id) throw new ErreurPortalis('paiement','Ce paiement appartient à un autre compte.',403);
  if(!titulaire) {
    if(formule!==session.metadata.formule) throw new ErreurPortalis('paiement','Ce paiement ne correspond pas à un abonnement ExoDroit IA.',400);
    if(subscription.status!=='active') throw new ErreurPortalis('abonnement_inactif','Cet abonnement n’est plus actif.',409);
    await reserverRattachement(stripe,user.id,subscription);
    await stripe.subscriptions.update(subscription.id,{metadata:{supabase_user_id:user.id}},
      {idempotencyKey:`portalis-rattachement-${subscription.id}`});
  }
  return user.id;
}

async function retrouverAbonnementInvite(stripe,user) {
  const email=adressePaiement(user?.email);
  if(!email) return false;
  const sessions=await sessionsPortalis(stripe,email);
  const session=sessions.find(session=>invite(session.metadata)&&session.payment_status==='paid'&&session.subscription?.status==='active'
    &&(process.env.VERCEL_ENV!=='production'||session.livemode===true)
    &&(!session.subscription.metadata?.supabase_user_id||session.subscription.metadata.supabase_user_id===user.id));
  return session?await synchroniserSession(stripe,session.id,user):false;
}

function formuleStripe(subscription) {
  const item=subscription.items?.data?.[0],price=item?.price;
  if(!price) return subscription.metadata?.formule;
  if(subscription.items.data.length!==1||item.quantity!==1||price.currency!=='eur'||price.recurring?.interval!=='month'||price.recurring.interval_count!==1) return null;
  return Object.keys(FORMULES).find(code=>price.unit_amount===FORMULES[code].prix&&price.lookup_key===`portalis-${code}-mensuel-${FORMULES[code].prix}-v1`)||null;
}
async function synchroniser(stripe,subscription) {
  const current=await stripe.subscriptions.retrieve(id(subscription),{expand:['latest_invoice']});
  if (!proprietaire(current.metadata)) return null;
  const item=current.items.data[0];
  // Le prix reste celui de l'ancienne formule tant que le changement attend son paiement.
  const formule=formuleStripe(current);
  if(!formuleValide(formule)) return null;
  current.metadata={...current.metadata,formule};
  if (current.metadata.essai===ESSAI.version) {
    const {supabase_user_id,session_carte}=current.metadata;
    if (!session_carte || !item.price || !current.trial_start || current.trial_end-current.trial_start!==ESSAI.jours*86400)
      throw new Error('essai_portalis_invalide');
    const finEssai=current.status==='canceled' && Number.isInteger(current.ended_at) && current.ended_at<=current.trial_end;
    const essai=await rpc('portalis_activer_essai',{
      p_user:supabase_user_id,p_customer:id(current.customer),p_session:session_carte,
      p_subscription:current.id,p_formule:formule,p_debut:iso(current.trial_start),p_fin:iso(current.trial_end),
      p_creation:current.created,p_resilie:finEssai || (current.status==='trialing' && !!current.cancel_at_period_end)
    });
    if (!essai) throw new Error('essai_portalis_proprietaire');
    if (current.status==='trialing'||(finEssai&&current.trial_end*1000>Date.now())) return current;
  } else if (current.status==='trialing') {
    return null;
  }
  const debut=iso(item?.current_period_start||current.current_period_start);
  const fin=iso(item?.current_period_end||current.current_period_end);
  const statut=current.status==='active'?'actif':['past_due','unpaid'].includes(current.status)?'impaye':'annule';
  await rpc('portalis_synchroniser',{p_user:current.metadata.supabase_user_id,p_customer:id(current.customer),
    p_subscription:current.id,p_formule:current.metadata.formule,p_statut:statut,p_debut:debut,p_fin:fin,
    p_resilie:!!current.cancel_at_period_end,p_creation:current.created});
  return current;
}
async function crediterFacture(stripe,invoice,subscription) {
  const facture=await stripe.invoices.retrieve(id(invoice));
  const subscriptionId=id(facture.parent?.subscription_details?.subscription||facture.subscription);
  if (!subscriptionId) return false;
  const current=subscription||await synchroniser(stripe,subscriptionId);
  if (!current || facture.status!=='paid'||facture.currency!=='eur') return false;
  if (subscriptionId!==current.id) return false;
  const plan=FORMULES[current.metadata.formule];
  // Une facture de prorata ou de régularisation n'ouvre pas une seconde période.
  if (!['subscription_create','subscription_cycle'].includes(facture.billing_reason)) return true;
  if (current.metadata.essai===ESSAI.version && facture.billing_reason==='subscription_create'
      && facture.amount_paid===0 && facture.total===0) return true;
  if (current.metadata.essai===ESSAI.version && (current.status!=='active'||facture.amount_paid<=0)) return true;
  const remise=(facture.total_discount_amounts||[]).reduce((total,discount)=>total+(discount.amount||0),0);
  if (!plan.prix || facture.amount_paid+remise<plan.prix) throw new Error('facture_portalis_montant');
  const line=facture.lines.data.find(l=>l.period && l.amount>=plan.prix);
  if (!line) throw new Error('facture_portalis_periode');
  if (current.metadata.essai===ESSAI.version && line.period.start<current.trial_end) return true;
  await rpc('portalis_crediter_periode',{p_user:current.metadata.supabase_user_id,p_subscription:current.id,
    p_facture:facture.id,p_formule:current.metadata.formule,p_debut:iso(line.period.start),p_fin:iso(line.period.end)});
  return true;
}
async function synchroniserSession(stripe,sessionId,user) {
  const session=await stripe.checkout.sessions.retrieve(sessionId);
  if (!['abonnement','recharge'].includes(session.metadata?.portalis)) return false;
  const m=session.metadata;
  const userId=typeof user==='string'?user:user?.id;
  if(!invite(m)&&userId&&m.supabase_user_id!==userId) throw new ErreurPortalis('paiement','Ce paiement appartient à un autre compte.',403);
  if (session.payment_status!=='paid') return true;
  if(m.accord_vente==='checkout'&&!session.custom_fields?.some(champ=>champ.key==='conditionsvente'&&champ.dropdown?.value==='acceptees'))
    throw new ErreurPortalis('conditions','Le paiement a été reçu. Contacte Julien pour activer ton abonnement.',409);
  if(invite(m)&&!userId) return true;
  const titulaire=invite(m)?await rattacherInvite(stripe,session,user):m.supabase_user_id;
  if (!UUID.test(titulaire||'')||!formuleValide(m.formule)) throw new Error('metadata_portalis');
  if (m.portalis==='abonnement') {
    const subscription=await synchroniser(stripe,session.subscription);
    if (!subscription||subscription.metadata.supabase_user_id!==titulaire||id(subscription.customer)!==id(session.customer))
      throw new Error('abonnement_portalis_proprietaire');
    if (subscription.latest_invoice) await crediterFacture(stripe,subscription.latest_invoice,subscription);
  } else {
    const nombre=Number(m.nombre);
    const expected=FORMULES[m.formule].recharges[nombre];
    if (!expected||session.amount_total!==expected||session.currency!=='eur') throw new Error('recharge_portalis_montant');
    await rpc('portalis_crediter_recharge',{p_user:m.supabase_user_id,p_session:session.id,p_formule:m.formule,p_nombre:nombre});
  }
  return true;
}
async function evenementPortalis(stripe,event) {
  const object=event.data.object;
  // Les événements de test ne doivent pas ouvrir un accès sur le site public.
  if (event.livemode===false && process.env.VERCEL_ENV==='production') return !!object.metadata?.portalis;
  if (event.type.startsWith('customer.subscription.')&&proprietaire(object.metadata)) {
    const sub=await synchroniser(stripe,object);
    // Récupération du paiement permet de résister aux événements livrés dans le désordre.
    if(sub?.latest_invoice) await crediterFacture(stripe,sub.latest_invoice,sub);
    return true;
  }
  if (event.type.startsWith('checkout.session.')&&object.metadata?.portalis) {
    // Une carte enregistrée ne vaut pas commande. Seul le titulaire peut la confirmer.
    if (object.metadata.portalis==='essai') return true;
    if (['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))
      await synchroniserSession(stripe,object.id);
    return true;
  }
  if (['invoice.paid','invoice.payment_failed'].includes(event.type)) {
    const subId=id(object.parent?.subscription_details?.subscription||object.subscription);
    if (!subId) return false;
    const sub=await synchroniser(stripe,subId);
    if (!sub) return false;
    if(event.type==='invoice.paid') await crediterFacture(stripe,object,sub);
    return true;
  }
  return false;
}
module.exports={evenementPortalis,synchroniserSession,crediterFacture,synchroniser,formuleStripe,adressePaiement,sessionsPortalis,abonnementAGerer,retrouverAbonnementInvite,id,iso};
