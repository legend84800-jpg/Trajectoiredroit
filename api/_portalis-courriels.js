const { FORMULES } = require('./_portalis-config');
const { service } = require('./_portalis-store');
const ORIGIN = 'https://trajectoiredroit.com';
const dateFrance = new Intl.DateTimeFormat('fr-FR', {
  dateStyle:'long',timeStyle:'short',timeZone:'Europe/Paris'
});
const date = valeur => dateFrance.format(new Date(valeur)) + ' (heure de Paris)';
const expediteur = {name:'Trajectoire Droit',email:'contact@trajectoiredroit.com'};
const contact = {name:'Julien',email:'julien.prof1@gmail.com'};

function courriel(ligne) {
  const formule = FORMULES[ligne.formule].nom;
  const prix = `${ligne.prix/100} €`;
  const lien = `${ORIGIN}/exodroit.html`;
  const contrat = `${formule} · Abonnement ${ligne.subscription_id}`;
  const echeance = date(ligne.fin);
  const commun = `Premier paiement automatique de ${prix} prévu le ${echeance}. Puis ${prix} par mois.\n\nPour éviter ce paiement, confirme ta résiliation avant le ${echeance}.\n${lien}#resilier`;
  if (ligne.nature==='inscription') return {
    subject:'Ton essai ExoDroit IA est activé',
    textContent:`${contrat}\n\nTu as 5 réponses gratuites pendant 8 jours. Tu paies 0 € à l’inscription.\n\n${commun}\n\nOuvrir mon espace\n${lien}#espace\n\nTon abonnement\n\nTu as souscrit le ${date(ligne.debut)}. Tu as accepté les conditions de vente et demandé l’accès immédiat. Tu as reconnu que ton droit de rétractation prend fin si le contrat est entièrement exécuté.\n\nAprès la cinquième réponse, tu attends le premier paiement pour continuer. En cas d’échec, tu récupères la réponse réservée.\n\nTon abonnement se renouvelle chaque mois. Tu peux le résilier à tout moment. Tu gardes alors l’accès jusqu’à la fin de l’essai ou du mois payé.\n\nTu peux te rétracter dans les 14 jours qui suivent la souscription. La rétractation met fin à l’accès. Pour exercer ton droit, utilise ce lien ou écris à ${contact.email}.\n${lien}#retractation\n\nConditions de vente\n${ORIGIN}/cgu.html#exodroit\n\nTrajectoire Droit LLC\n1209 Mountain Road Pl NE, Ste N, Albuquerque, NM 87110, États-Unis`
  };
  if (ligne.nature==='rappel') return {
    subject:`ExoDroit IA · Premier paiement de ${prix} prévu le ${new Date(ligne.fin).toLocaleDateString('fr-FR',{day:'numeric',month:'long',timeZone:'Europe/Paris'})}`,
    textContent:`${contrat}\n\n${commun}`
  };
  if (ligne.nature==='resiliation') return {
    subject:'ExoDroit IA · Ta résiliation est confirmée',
    textContent:`${contrat}\n\nNous avons reçu ta résiliation le ${date(ligne.cree_le)}. Ton accès prend fin le ${echeance}. Aucun nouveau prélèvement n’est prévu pour cet abonnement.`
  };
  return {
    subject:'ExoDroit IA · Ta rétractation est enregistrée',
    textContent:`${contrat}\n\n${ligne.nom}, nous avons reçu ta déclaration de rétractation le ${date(ligne.cree_le)}. Ton abonnement prend fin le ${echeance}.\n\nPour toute question sur un paiement, réponds à ce message.`
  };
}

async function envoyer(ligne) {
  const corps = {sender:expediteur,replyTo:contact,to:[{email:ligne.email}],...courriel(ligne),
    headers:{idempotencyKey:ligne.id}};
  if (ligne.nature==='retractation') corps.bcc = [contact];
  const response = await fetch('https://api.brevo.com/v3/smtp/email',{
    method:'POST',headers:{'api-key':process.env.BREVO_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify(corps),signal:AbortSignal.timeout(7000)
  });
  if (!response.ok) {
    const erreur = await response.json().catch(()=>({}));
    if (erreur.code!=='duplicate_parameter' || !/idempotency/i.test(erreur.message||'')) throw new Error('envoi_portalis');
  }
}

async function traiter(ligne, maintenant) {
  const url = `/rest/v1/portalis_courriels?id=eq.${ligne.id}&envoye_le=is.null`;
  const modifier = (filtre,corps) => service(url+filtre,{
    method:'PATCH',headers:{'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(corps)
  });
  const filtre = ligne.tentative_le ? `&tentative_le=eq.${encodeURIComponent(ligne.tentative_le)}` : '&tentative_le=is.null';
  const [pris] = await (await modifier(filtre,{tentative_le:maintenant})).json();
  if (!pris) return;
  if (ligne.nature==='rappel') {
    const [essai] = await (await service(`/rest/v1/portalis_essais?subscription_id=eq.${ligne.subscription_id}&select=resilie_le,retracte_le`)).json();
    if (!essai || essai.resilie_le || essai.retracte_le || Date.parse(ligne.fin)<=Date.now()) {
      await modifier('',{annule_le:maintenant});
      return;
    }
  }
  await envoyer(ligne);
  await modifier('',{envoye_le:new Date().toISOString()});
}

async function notifier(userId) {
  if (!process.env.BREVO_API_KEY) return;
  try {
    const maintenant = new Date().toISOString();
    const avant = new Date(Date.now()-15*60000).toISOString();
    const params = new URLSearchParams({envoye_le:'is.null',annule_le:'is.null',envoyer_le:'lte.'+maintenant,
      or:`(tentative_le.is.null,tentative_le.lt.${avant})`,order:'envoyer_le.asc',limit:'40'});
    if (userId) params.set('user_id','eq.'+userId);
    const lignes = await (await service('/rest/v1/portalis_courriels?'+params)).json();
    for (const ligne of lignes) {
      try { await traiter(ligne,maintenant); }
      catch { console.error('ExoDroit IA · Envoi à reprendre',ligne.nature); }
    }
  } catch { console.error('ExoDroit IA · Courriels en attente'); }
}

module.exports = {courriel,notifier};
