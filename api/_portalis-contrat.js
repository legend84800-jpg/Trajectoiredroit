const { FORMULES } = require('./_portalis-config');
const { ErreurPortalis, service, rpc } = require('./_portalis-store');
const { id, iso, synchroniser, crediterFacture, formuleStripe, abonnementAGerer } = require('./_portalis-billing');
const { notifier } = require('./_portalis-courriels');

const jourParis = new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
const JOUR = 86400000;

function joursFeries(annee) {
  // Pâques dans le calendrier grégorien, puis les trois jours fériés mobiles en métropole.
  const a=annee%19, b=Math.floor(annee/100), c=annee%100;
  const d=Math.floor(b/4), e=b%4, f=Math.floor((b+8)/25), g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30, i=Math.floor(c/4), k=c%4;
  const l=(32+2*e+2*i-h-k)%7, m=Math.floor((a+11*h+22*l)/451);
  const n=h+l-7*m+114;
  const paques=Date.UTC(annee,Math.floor(n/31)-1,n%31+1);
  return new Set([Date.UTC(annee,0,1),Date.UTC(annee,4,1),Date.UTC(annee,4,8),
    Date.UTC(annee,6,14),Date.UTC(annee,7,15),Date.UTC(annee,10,1),Date.UTC(annee,10,11),Date.UTC(annee,11,25),
    paques+JOUR,paques+39*JOUR,paques+50*JOUR]);
}

function dansDelai(debut,maintenant=Date.now()) {
  const jour = instant=>Date.parse(jourParis.format(instant)+'T00:00:00Z');
  let limite = jour(debut)+14*JOUR;
  const feries = joursFeries(new Date(limite).getUTCFullYear());
  while ([0,6].includes(new Date(limite).getUTCDay()) || feries.has(limite)) limite+=JOUR;
  return jour(maintenant)<=limite;
}

async function abonnement(stripe,user) {
  const [compte] = await (await service(`/rest/v1/abonnements?user_id=eq.${user.id}&select=stripe_customer_id,stripe_subscription_id&limit=1`)).json();
  if (!compte?.stripe_subscription_id) throw new ErreurPortalis('abonnement_absent','Aucun abonnement à ce nom. Vérifie ton adresse de connexion.',404);
  const sub = await stripe.subscriptions.retrieve(compte.stripe_subscription_id,{expand:['customer']});
  const formule = formuleStripe(sub);
  if (!formule || id(sub.customer)!==compte.stripe_customer_id || sub.metadata?.portalis!=='abonnement'
      || sub.metadata.supabase_user_id!==user.id || (process.env.VERCEL_ENV==='production' && !sub.livemode))
    throw new ErreurPortalis('abonnement_proprietaire','Connecte-toi avec l’adresse de ton abonnement.',403);
  const item = sub.items.data[0];
  const essai = sub.status==='trialing' || (sub.status==='canceled' && Number.isInteger(sub.ended_at) && sub.ended_at<=sub.trial_end && sub.trial_end*1000>Date.now());
  const fin = essai ? sub.trial_end : item.current_period_end || sub.current_period_end;
  const [declaration] = await (await service(`/rest/v1/portalis_courriels?user_id=eq.${user.id}&subscription_id=eq.${sub.id}&nature=eq.retractation&select=fin&limit=1`)).json();
  return {sub,contrat:{
    reference:sub.id,nom:sub.customer?.individual_name||sub.customer?.name||'',email:user.email,
    formule,prix:FORMULES[formule].prix,debut:iso(sub.created),fin:declaration?.fin||iso(fin),essai,
    resilie:sub.status==='canceled'||!!sub.cancel_at_period_end,retire:!!declaration,
    retractable:dansDelai(sub.created*1000)
  }};
}

async function resynchroniser(stripe,user,etat) {
  if (etat.actif || !['essai','actif','impaye'].includes(etat.statut)) return etat;
  const {sub} = await abonnement(stripe,user);
  const actuel = await synchroniser(stripe,sub);
  if (actuel?.latest_invoice) await crediterFacture(stripe,actuel.latest_invoice,actuel);
  return rpc('portalis_etat',{p_user:user.id});
}

async function terminer(stripe,user,body) {
  const {sub,contrat} = await abonnement(stripe,user);
  const retrait = body.action==='retracter';
  if (body.reference!==contrat.reference || body.confirmer!==true || (!retrait && body.fin!==contrat.fin))
    throw new ErreurPortalis('contrat','Vérifie les informations de ton abonnement avant de confirmer.',409);
  const nom = typeof body.nom==='string'?body.nom.trim():'';
  if (!nom || nom.length>160 || /[\r\n]/.test(nom) || body.email!==user.email)
    throw new ErreurPortalis('identite','Vérifie ton nom, ton prénom et ton adresse email.',400);
  if (contrat.retire) return {contrat,etat:await rpc('portalis_etat',{p_user:user.id})};
  if (retrait&&!contrat.retractable)
    throw new ErreurPortalis('delai_retractation','Pour une demande après les 14 jours, écris à Julien à l’adresse julien.prof1@gmail.com.',409);
  if (!retrait && !abonnementAGerer(sub) && !contrat.essai)
    throw new ErreurPortalis('abonnement_inactif','Ton abonnement a déjà pris fin.',409);
  let resultat = sub;
  if (sub.status!=='canceled' && (retrait || contrat.essai || ['past_due','unpaid','incomplete','paused'].includes(sub.status))) {
    // Pendant l'essai, arrêter tout de suite la facturation. La date d'accès reste celle de l'essai.
    resultat = await stripe.subscriptions.cancel(sub.id,{invoice_now:false,prorate:false});
    if (resultat.status!=='canceled') throw new Error('resiliation_portalis');
  } else if (!sub.cancel_at_period_end && sub.status==='active') {
    resultat = await stripe.subscriptions.update(sub.id,{cancel_at_period_end:true,proration_behavior:'none'},
      {idempotencyKey:`portalis-resiliation-${sub.id}-${sub.items.data[0].current_period_end}`});
    if (!resultat.cancel_at_period_end) throw new Error('resiliation_portalis');
  }
  const fin = retrait ? new Date().toISOString() : (!contrat.essai&&resultat.status==='canceled') ? iso(resultat.ended_at) : contrat.fin;
  if (!fin) throw new Error('resiliation_date');
  await synchroniser(stripe,resultat);
  const ok = await rpc('portalis_enregistrer_fin',{
    p_user:user.id,p_subscription:sub.id,p_nom:nom,p_email:user.email,p_prix:contrat.prix,
    p_debut:contrat.debut,p_fin:fin,p_nature:retrait?'retractation':'resiliation'
  });
  if (!ok) throw new Error('resiliation_compte');
  await notifier(user.id);
  return {contrat:{...contrat,nom,fin,resilie:true,retire:retrait},etat:await rpc('portalis_etat',{p_user:user.id})};
}

module.exports = {abonnement,resynchroniser,terminer,dansDelai};
