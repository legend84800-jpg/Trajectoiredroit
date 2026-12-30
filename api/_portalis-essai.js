const { ABONNEMENTS_OUVERTS, ESSAI, FORMULES, formuleValide } = require('./_portalis-config');
const { ErreurPortalis, rpc, service } = require('./_portalis-store');
const { adressePaiement, id, synchroniser, crediterFacture, formuleStripe, abonnementAGerer } = require('./_portalis-billing');
const { notifier } = require('./_portalis-courriels');

const ORIGIN = 'https://trajectoiredroit.com';
const HUIT_JOURS = ESSAI.jours * 86400000;
const dateParis = new Intl.DateTimeFormat('fr-FR', { day:'numeric', month:'long', year:'numeric', timeZone:'Europe/Paris' });

async function preparerCarte(stripe, user, customer, formule, cle, debut) {
  const plan = FORMULES[formule];
  const metadata = { portalis:'essai', supabase_user_id:user.id, formule, prix:String(plan.prix) };
  const description = `${plan.nom} · 0 € aujourd’hui. 5 réponses gratuites pendant 8 jours. Puis ${plan.prix/100} € par mois.`;
  const session = await stripe.checkout.sessions.create({
    mode:'setup', customer, currency:'eur', payment_method_types:['card'], locale:'fr',
    wallet_options:{ link:{display:'never'} },
    name_collection:{ individual:{enabled:true,optional:false} },customer_update:{name:'auto'},
    setup_intent_data:{description,metadata}, metadata,
    custom_text:{ submit:{message:`${description} Tu confirmes ton abonnement sur ExoDroit IA après avoir enregistré ta carte. Le premier paiement est prévu 8 jours après ta confirmation. [Conditions de vente](${ORIGIN}/cgu.html#exodroit)`} },
    success_url:`${ORIGIN}/exodroit.html?carte={CHECKOUT_SESSION_ID}#choix`,
    cancel_url:`${ORIGIN}/exodroit.html#formules`, expires_at:Math.floor(debut/1000)+3600
  },{idempotencyKey:`portalis-carte-${cle}`});
  return {url:session.url};
}

async function lireCarte(stripe, user, sessionId) {
  const invalide = () => new ErreurPortalis('carte','Vérifie ta carte depuis la formule choisie.',409);
  if (typeof sessionId!=='string'||!/^cs_(live|test)_[a-zA-Z0-9]+$/.test(sessionId)
      || (process.env.VERCEL_ENV==='production' && !sessionId.startsWith('cs_live_'))) throw invalide();
  const session = await stripe.checkout.sessions.retrieve(sessionId,{expand:['setup_intent.payment_method']});
  const m = session.metadata;
  const intent = session.setup_intent;
  const carte = intent?.payment_method;
  if (m?.supabase_user_id!==user.id || !adressePaiement(user.email) || adressePaiement(session.customer_details?.email)!==adressePaiement(user.email))
    throw new ErreurPortalis('carte_compte','Connecte-toi avec l’adresse utilisée pour enregistrer ta carte.',403);
  if (session.id!==sessionId || session.mode!=='setup' || session.status!=='complete' || session.currency!=='eur'
      || m.portalis!=='essai' || !formuleValide(m.formule) || m.prix!==String(FORMULES[m.formule].prix)
      || !session.customer || intent?.status!=='succeeded' || intent.usage!=='off_session'
      || carte?.type!=='card' || !carte.id || id(intent.customer)!==id(session.customer) || id(carte.customer)!==id(session.customer)
      || (process.env.VERCEL_ENV==='production' && session.livemode!==true)) throw invalide();
  const [compte] = await (await service(`/rest/v1/abonnements?user_id=eq.${user.id}&select=stripe_customer_id,stripe_subscription_id&limit=1`)).json();
  if (compte?.stripe_customer_id!==id(session.customer)) throw invalide();
  if (compte.stripe_subscription_id) {
    const sub = await stripe.subscriptions.retrieve(compte.stripe_subscription_id);
    if (sub.metadata?.supabase_user_id===user.id && sub.metadata?.session_carte===sessionId)
      return {dejaActif:true};
    throw new ErreurPortalis('abonnement_existant','Ouvre ton espace pour retrouver ton abonnement.',409);
  }
  if (Date.now() > session.created*1000 + 3600000) throw new ErreurPortalis('carte_expiree','Choisis à nouveau ta formule pour confirmer ton abonnement.',409);
  const nom = session.customer_details.individual_name || session.customer_details.name || carte.billing_details?.name;
  if (!nom?.trim() || nom.length>160 || /[\r\n]/.test(nom)) throw invalide();
  return {formule:m.formule, prix:FORMULES[m.formule].prix, client:id(session.customer), carte:carte.id,
    nom:nom.trim(), email:adressePaiement(user.email), date:dateParis.format(Date.now()+HUIT_JOURS)};
}

async function recapitulatif(stripe, user, sessionId) {
  const carte = await lireCarte(stripe,user,sessionId);
  if (carte.dejaActif) return {etat:await rpc('portalis_etat',{p_user:user.id})};
  return {formule:carte.formule, prix:carte.prix, date:carte.date};
}

async function retrouverCommande(stripe,user,etat) {
  const [commande] = await (await service(`/rest/v1/portalis_essais?user_id=eq.${user.id}&subscription_id=is.null&select=session_id&limit=1`)).json();
  if (!commande) return rpc('portalis_etat',{p_user:user.id});
  const [compte] = await (await service(`/rest/v1/abonnements?user_id=eq.${user.id}&select=stripe_customer_id&limit=1`)).json();
  if (!compte?.stripe_customer_id) return etat;
  const liste = await stripe.subscriptions.list({customer:compte.stripe_customer_id,status:'all',limit:100});
  const sub = liste.data.find(s=>s.metadata?.supabase_user_id===user.id && s.metadata.session_carte===commande.session_id);
  if (!sub) return etat;
  await synchroniser(stripe,sub);
  await notifier(user.id);
  return rpc('portalis_etat',{p_user:user.id});
}

async function confirmerEssai(stripe, user, body, prixStripe) {
  if (!ABONNEMENTS_OUVERTS) throw new ErreurPortalis('offre_en_preparation','Les nouvelles inscriptions sont momentanément suspendues.',503);
  const consentements = ['accordConditions','accesImmediat','accordRetractation'];
  if (!consentements.every(cle=>body[cle]===true))
    throw new ErreurPortalis('accord','Vérifie les trois accords avant de confirmer ton abonnement.',409);
  const carte = await lireCarte(stripe,user,body.sessionId);
  if (carte.dejaActif) return {etat:await rpc('portalis_etat',{p_user:user.id})};
  if (body.formule!==carte.formule || body.prix!==carte.prix || body.date!==carte.date)
    throw new ErreurPortalis('prix_a_actualiser','Actualise la page pour vérifier la date et le montant du premier paiement.',409);
  const abonnements = await stripe.subscriptions.list({customer:carte.client,status:'all',limit:100});
  const existant = abonnements.data.find(s=>s.metadata?.portalis==='abonnement' && abonnementAGerer(s));
  if (existant && existant.metadata.session_carte!==body.sessionId)
    throw new ErreurPortalis('abonnement_existant','Ouvre ton espace pour retrouver ton abonnement.',409);
  const price = await prixStripe(stripe,carte.formule);
  const tarif = await stripe.prices.retrieve(price);
  if (!tarif.active || formuleStripe({items:{data:[{price:tarif,quantity:1}]}})!==carte.formule)
    throw new ErreurPortalis('tarif','Le tarif a changé. Vérifie la formule avant de continuer.',409);
  const commande = await rpc('portalis_engager_essai',{
    p_user:user.id,p_customer:carte.client,p_session:body.sessionId,p_formule:carte.formule,
    p_prix:carte.prix,p_nom:carte.nom,p_email:carte.email
  });
  if (!commande) throw new ErreurPortalis('essai_indisponible','Ton compte a déjà bénéficié d’un essai.',409);
  let subscription = commande.subscription || existant?.id;
  if (!subscription) {
    const cree = await stripe.subscriptions.create({
      customer:carte.client, items:[{price,quantity:1}], collection_method:'charge_automatically',
      default_payment_method:carte.carte, payment_settings:{payment_method_types:['card']},
      trial_period_days:ESSAI.jours, trial_settings:{end_behavior:{missing_payment_method:'cancel'}},
      metadata:{portalis:'abonnement',supabase_user_id:user.id,formule:carte.formule,essai:ESSAI.version,
        session_carte:body.sessionId,accord_vente:'exodroit',acces_immediat:'oui',accord_retractation:'oui'}
    },{idempotencyKey:`portalis-essai-${body.sessionId}`});
    subscription = cree.id;
  }
  const sub = await synchroniser(stripe,subscription);
  if (!sub || sub.metadata.supabase_user_id!==user.id || sub.metadata.session_carte!==body.sessionId)
    throw new Error('essai_portalis_proprietaire');
  if (sub.latest_invoice) await crediterFacture(stripe,sub.latest_invoice,sub);
  const etat = await rpc('portalis_etat',{p_user:user.id});
  if (!etat.actif) throw new ErreurPortalis('attente','Actualise ton espace pour vérifier ton abonnement.',409);
  await notifier(user.id);
  return {etat};
}

module.exports = { preparerCarte, recapitulatif, confirmerEssai, retrouverCommande };
