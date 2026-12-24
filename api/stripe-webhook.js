// Webhook Stripe : reçoit checkout.session.completed,
// génère des tokens de téléchargement HMAC et envoie l'email Brevo.
// Trace aussi les codes ambassadeurs utilisés dans les logs Vercel.
// Remonte aussi l'achat à l'API Conversions Meta (server-side, ne dépend pas
// des bloqueurs de pub), uniquement si le visiteur a accepté les cookies.
// Gère aussi les events d'abonnement Portalis (customer.subscription.*) et
// alimente l'historique d'achats consultable depuis mon-compte.html.

const crypto = require("crypto");
const PRODUITS = require("./_produits");
const { upsert, insererSiAbsent, supprimer } = require("./_supabase");
const { construireLiensTelechargement } = require("./_liens-telechargement");
const { creerClientStripe } = require("./_stripe");
const parrainage = require("./_parrainage");
// 13/12/2026 : Julien arrête la création des codes PARRAIN (33 émis, aucun utilisé).
// Les codes déjà envoyés restent valables et Mon compte continue de les afficher.
const CREATION_PARRAINAGE = false;
const { diagnostiquerRelance } = require("./_relance-diagnostic");
const { bornerAbonnement } = require("./_echeances");
const { attributsRecommandationsPostAchat, attributsObjetPostAchat } = require("./_suggestions-post-achat");
const {
  cadeauDepuisMetadata,
  formaterNomOffrant,
  construireEmailEtudiant,
  construireEmailParent,
} = require("./_cadeau");

// Traduit le statut Stripe en statut simplifié stocké côté Supabase.
function statutAbonnement(statutStripe) {
  if (statutStripe === "active" || statutStripe === "trialing") return "actif";
  if (statutStripe === "past_due" || statutStripe === "unpaid") return "impaye";
  return "annule";
}

// Accord pour les emails de suivi et d'offres. Stripe ne recueille le sien qu'aux
// États-Unis ; en France, l'acheteur est informé sur la page de paiement et peut
// refuser grâce au champ « emails » prérempli sur « oui » (article L34-5 du CPCE).
function accordEmails(session) {
  if (session.consent && session.consent.promotions === "opt_in") return true;
  const champ = (session.custom_fields || []).find((c) => c.key === "emails");
  return !!(champ && champ.dropdown && champ.dropdown.value === "oui");
}

async function synchroniserAbonnement(subscription) {
  const userId = subscription.metadata && subscription.metadata.supabase_user_id;
  if (!userId) return; // Abonnement créé hors de ce flux (ex: test manuel Stripe) : on ignore.
  const periodeFin = subscription.current_period_end
    ? new Date(subscription.current_period_end * 1000).toISOString()
    : null;
  await upsert("abonnements", {
    user_id: userId,
    stripe_customer_id: subscription.customer,
    stripe_subscription_id: subscription.id,
    statut: statutAbonnement(subscription.status),
    periode_fin: periodeFin,
  }, "user_id");
}

const META_PIXEL_ID = "1736839687358457";

async function envoyerAchatMeta({ email, montantEuros, produitIds, sessionId, fbp, fbc }) {
  const token = process.env.META_CAPI_ACCESS_TOKEN;
  if (!token) return;

  const emHash = crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  const userData = { em: [emHash] };
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  const payload = {
    data: [{
      event_name: "Purchase",
      event_time: Math.floor(Date.now() / 1000),
      event_id: sessionId, // identique au eventID envoyé par le pixel côté client, pour la déduplication Meta
      action_source: "website",
      event_source_url: "https://trajectoiredroit.com/merci-achat.html",
      user_data: userData,
      custom_data: {
        currency: "EUR",
        value: Number(montantEuros),
        content_ids: produitIds,
        content_type: "product",
      },
    }],
  };

  try {
    const resp = await fetch(`https://graph.facebook.com/v19.0/${META_PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      console.error("Meta CAPI erreur:", await resp.text());
    }
  } catch (e) {
    console.error("Meta CAPI fetch erreur:", e.message);
  }
}

// Liste Brevo des acheteurs qui ont accepté les communications promotionnelles.
// La réinscription contrôlée à cette liste ouvre ou redémarre la séquence
// post-achat à chaque nouveau paiement.
const BREVO_LISTE_CLIENTS = 7;
const { creerRemisePostAchat } = require("./_remise-post-achat");

// Le nom d'un produit suit toujours "Famille Matière [Semestre]" (ex: "Fiche complète
// Droit administratif L2 S1") : on retire juste le préfixe de famille pour ne garder
// que la matière, affichée dans Brevo pour cibler une campagne par matière.
function deduireMatiere(nomProduit) {
  return nomProduit
    .replace(/^(Fiche complète|Cours complet|Majeures préparées|Fiches d'arrêt|Fiche de citations|Flashcards(?: \+ QCM)?|Commentaires d'arrêt|Cas pratiques corrigés|Dissertations corrigées|Pack)\s*/i, "")
    .replace(/\s*\(.*$/, "")
    .replace(/\s*complet$/i, "")
    .trim();
}

function prenomDepuisNom(nom) {
  const [premierMot] = (typeof nom === "string" ? nom : "").trim().split(/\s+/, 1);
  const prenom = formaterNomOffrant(premierMot);
  return /^\p{L}[\p{L}\p{M}'’-]*$/u.test(prenom) ? prenom : "";
}

// Crée ou met à jour le contact acheteur dans Brevo, avec ses derniers achats en
// attributs et un ajout à la liste Clients, pour ouvrir la porte à une séquence
// de conseils après achat à J+2, J+5 et J+8.
async function creerContactBrevoAchat(email, produits, montantEuros, brevoKey, accordPromotionnel, remisePostAchat, sessionId, options = {}) {
  const noms = produits.map((p) => p.nom).join(" + ");
  const matiere = produits.length ? deduireMatiere(produits[0].nom) : "";

  const payload = {
    email,
    updateEnabled: true,
    attributes: {
      DERNIER_ACHAT: noms,
      MATIERE_ACHETEE: matiere,
      MONTANT_DERNIER_ACHAT: montantEuros !== "?" ? Number(montantEuros) : undefined,
      DATE_DERNIER_ACHAT: new Date().toISOString().slice(0, 10),
    },
  };
  // Session de la dernière commande, utile au suivi des achats et aux anciens liens d'avis.
  if (sessionId) payload.attributes.DERNIERE_SESSION = sessionId;
  // Identifiants conservés pour les anciens liens de compléments et le suivi de l'achat.
  if (Array.isArray(options.produitIds) && options.produitIds.length) {
    payload.attributes.PRODUITS_ACHETES = options.produitIds.join(",");
  }
  if (options.origineAccord) payload.attributes.ORIGINE_ACCORD_EMAILS = options.origineAccord;

  if (remisePostAchat) {
    payload.attributes.CODE_REMISE_POST_ACHAT = remisePostAchat.code;
    payload.attributes.DATE_FIN_REMISE_POST_ACHAT = remisePostAchat.dateFin;
  }

  // L'adresse sert toujours à la livraison, à l'historique d'achat et au support.
  // Elle rejoint la liste marketing seulement après un accord explicite recueilli
  // par Stripe pendant le paiement.
  if (accordPromotionnel) {
    payload.listIds = [BREVO_LISTE_CLIENTS];
    const prenom = prenomDepuisNom(options.nomAcheteur);
    if (prenom) payload.attributes.PRENOM = prenom;
  }
  const produitsPourRecommandations = accordPromotionnel && options.recommanderSupports !== false
    && Array.isArray(options.produitIds)
    ? options.produitIds
    : [];
  const recommandations = await attributsRecommandationsPostAchat(email, produitsPourRecommandations);
  Object.assign(payload.attributes, recommandations, attributsObjetPostAchat(recommandations.COMPLEMENT_J8_1_ID, remisePostAchat));

  const resp = await fetch("https://api.brevo.com/v3/contacts", {
    method: "POST",
    headers: { "content-type": "application/json", "api-key": brevoKey, accept: "application/json" },
    body: JSON.stringify(payload),
  });
  if (resp.ok || resp.status === 204) return { estNouveau: resp.status === 201 };
  const detail = await resp.json().catch(() => ({}));
  if (detail && detail.code === "duplicate_parameter") return { estNouveau: false };
  throw new Error(`Brevo contacts ${resp.status}: ${JSON.stringify(detail)}`);
}

// Brevo ne déclenche pas une nouvelle entrée lorsqu'un contact déjà présent est
// seulement ajouté de nouveau à une liste. Pour un acheteur existant, on retire
// donc d'abord son inscription à la liste marketing, puis on la recrée : le
// consentement du contact et tous ses attributs restent inchangés.
async function reinscrireAcheteurBrevo(email, brevoKey) {
  const headers = { "content-type": "application/json", "api-key": brevoKey, accept: "application/json" };
  const retirer = await fetch(`https://api.brevo.com/v3/contacts/lists/${BREVO_LISTE_CLIENTS}/contacts/remove`, {
    method: "POST",
    headers,
    body: JSON.stringify({ emails: [email] }),
  });
  if (!retirer.ok) throw new Error(`Brevo retrait liste ${retirer.status}: ${await retirer.text()}`);

  const ajouter = await fetch(`https://api.brevo.com/v3/contacts/lists/${BREVO_LISTE_CLIENTS}/contacts/add`, {
    method: "POST",
    headers: { "content-type": "application/json", "api-key": brevoKey, accept: "application/json" },
    body: JSON.stringify({ emails: [email] }),
  });
  if (!ajouter.ok) throw new Error(`Brevo ajout liste ${ajouter.status}: ${await ajouter.text()}`);
}

async function lireBodyBrut(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", c => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function construireLiensEmail(produitId, produit, secret, origin, sessionId) {
  const liens = construireLiensTelechargement(
    produitId,
    produit,
    secret,
    origin,
    48 * 3600,
    { sessionId }
  );
  if (!produitId.startsWith("pack-kit-partiels-l2--")) return liens;

  const choix = produitId.split("--").slice(1);
  const libelles = [
    ["responsabilite", "Droit des obligations L2 S2", "Responsabilité civile L2 S2"],
    ["penal-unifie-s1", "Droit pénal L2 S1", "Droit pénal général L2 S1"],
    ["penal-unifie-s2", "Droit pénal L2 S2", "Droit pénal général L2 S2"],
  ];
  for (const [code, nomCatalogue, nomChoisi] of libelles) {
    if (choix.includes(code)) {
      for (const lien of liens) lien.nom = lien.nom.replace(nomCatalogue, nomChoisi);
    }
  }
  return liens;
}

function uuidRelance(sessionId, etape) {
  const caracteres = crypto.createHash("sha256").update(`${sessionId}:${etape}`).digest("hex").slice(0, 32).split("");
  caracteres[12] = "4";
  caracteres[16] = ((parseInt(caracteres[16], 16) & 3) | 8).toString(16);
  return `${caracteres.slice(0, 8).join("")}-${caracteres.slice(8, 12).join("")}-${caracteres.slice(12, 16).join("")}-${caracteres.slice(16, 20).join("")}-${caracteres.slice(20).join("")}`;
}

function echapperHtml(texte) {
  return String(texte).replace(/[&<>"']/g, caractere => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[caractere]);
}

async function envoyerRelancePanier(email, produits, checkoutUrl, brevoKey, options) {
  const noms = produits.map(p => p.nom).join(" + ");
  const nomsHtml = echapperHtml(noms);
  const urlHtml = echapperHtml(checkoutUrl);
  const estH24 = options.etape === "h24";
  const titre = estH24 ? "Tu peux encore reprendre ton achat" : "Ton paiement est resté en attente";
  const explication = estH24
    ? `Tu avais commencé à commander <strong>${nomsHtml}</strong> hier, mais le paiement n'a pas été terminé. Le nouveau lien sécurisé reste disponible.`
    : `Tu avais commencé à commander <strong>${nomsHtml}</strong>, mais le paiement n'a pas été terminé. Un nouveau lien sécurisé est prêt.`;
  const bouton = estH24 ? "Reprendre mon achat" : "Reprendre mon paiement";
  // Rappel demandé avant le paiement : le message dit pourquoi il arrive et
  // combien il en reste (décision du 15/10/2026, deux emails au maximum).
  // Adresse retenue d'un formulaire du site (08/12/2026) : le rappel dit qu'il
  // arrive parce que l'étudiant reçoit déjà les emails de Trajectoire Droit.
  const viaFormulaire = options.source === "formulaire";
  const pourquoi = viaFormulaire
    ? (estH24
      ? "Ce rappel t'arrive parce que tu reçois les emails de Trajectoire Droit. C'est le dernier pour cette commande."
      : "Ce rappel t'arrive parce que tu reçois les emails de Trajectoire Droit. Un second et dernier rappel suivra demain.")
    : (estH24
      ? "Tu as demandé ce rappel au moment de commander. C'est le dernier pour cette commande."
      : "Tu as demandé ce rappel au moment de commander. Tu recevras un second et dernier rappel demain.");

  const html = `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;overflow:hidden;">
        <tr><td style="background:#1a237e;padding:24px 32px;">
          <p style="margin:0;color:#fff;font-size:22px;font-weight:700;">TrajectoireDroit</p>
        </td></tr>
        <tr><td style="padding:32px;">
          <p style="font-size:18px;font-weight:700;color:#1a237e;margin:0 0 16px;">${titre}</p>
          <p style="font-size:15px;color:#333;line-height:1.6;margin:0 0 24px;">${explication}</p>
          <a href="${urlHtml}" style="display:inline-block;margin:8px 0;padding:12px 24px;background:#1a237e;color:#fff;text-decoration:none;border-radius:6px;font-family:sans-serif;font-size:14px;">
            ${bouton}
          </a>
          <p style="font-size:13px;color:#777;margin:24px 0 0;">
            Une question avant d'acheter ? Réponds directement à cet email.
          </p>
          <p style="font-size:12px;color:#999;margin:12px 0 0;">${pourquoi}</p>
        </td></tr>
        <tr><td style="background:#f0f0f0;padding:16px 32px;">
          <p style="font-size:12px;color:#999;margin:0;">TrajectoireDroit, la référence francophone en droit</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const texte = `${titre}\n\nTu avais commencé à commander ${noms}, mais le paiement n'a pas été terminé.\n\n${bouton}\n${checkoutUrl}\n\nUne question avant d'acheter ? Réponds directement à cet email.\n\n${pourquoi}`;

  const payload = {
    sender: { name: "TrajectoireDroit", email: "contact@trajectoiredroit.com" },
    to: [{ email }],
    // Le mail invite à répondre directement : sans ce replyTo, Brevo renverrait par
    // défaut vers l'adresse "sender" (contact@trajectoiredroit.com), jamais lue par Julien.
    replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
    subject: estH24 ? "Tu peux encore reprendre ton achat" : `Ton paiement pour ${noms} est resté en attente`,
    htmlContent: html,
    textContent: texte,
    tags: ["relance-panier", `relance-panier-${options.etape}`],
    headers: { idempotencyKey: uuidRelance(options.sessionOrigine, options.etape) },
  };
  if (options.scheduledAt) payload.scheduledAt = options.scheduledAt;
  if (options.batchId) payload.batchId = options.batchId;

  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": brevoKey,
    },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Brevo ${resp.status}: ${err}`);
  }
  const resultat = await resp.json();
  return { messageId: resultat.messageId || "" };
}

// Panier abandonné : la session expire à H+1. Stripe fournit son lien de
// récupération natif, puis le webhook envoie H+1 et programme H+24 dans Brevo.
async function gererPanierAbandonne(sessionEvenement, brevoKey, stripe, origin, operations = {}) {
  if (sessionEvenement.mode === "subscription") return { ignore: "abonnement" };
  const recuperer = operations.recuperer || (id => stripe.checkout.sessions.retrieve(id));
  const mettreAJour = operations.mettreAJour || ((id, params) => stripe.checkout.sessions.update(id, params));
  const envoyer = operations.envoyer || ((email, produits, url, options) => envoyerRelancePanier(email, produits, url, brevoKey, options));
  const session = await recuperer(sessionEvenement.id);
  const metadata = session.metadata || {};
  const diagnostic = diagnostiquerRelance(session);
  if (session.recovered_from) diagnostic.raisons.push("session-recuperee");
  const viaFormulaire = metadata.relanceSource === "formulaire";
  if (diagnostic.raisons.length === 0 && viaFormulaire) {
    // Un contact désinscrit des emails ne reçoit aucun rappel.
    const desinscrit = operations.estDesinscrit || (email => contactBrevoDesinscrit(email, brevoKey));
    if (await desinscrit(diagnostic.email)) diagnostic.raisons.push("contact-desinscrit");
  }
  if (diagnostic.raisons.length === 0) {
    // L'étudiant a peut-être payé entre-temps par une autre session.
    const payeDepuis = operations.payeDepuis || (s => sessionPayeeDepuis(s, diagnostic.email, stripe));
    if (await payeDepuis(session)) diagnostic.raisons.push("paye-depuis");
  }
  diagnostic.eligible = diagnostic.raisons.length === 0;
  // Ne modifier aucune session d'une autre marque ou d'un essai interne.
  const tracable = metadata.source === "site" && metadata.internalTest !== "1"
    && metadata.brand !== "trajectoire_philo" && metadata.produitIds;
  const trace = async champs => {
    if (tracable) await mettreAJour(session.id, { metadata: champs });
  };
  const diagnosticMetadata = {
    rappelDiagnostic: diagnostic.eligible ? "eligible" : diagnostic.raisons.join(","),
    rappelDiagnosticAt: new Date().toISOString(),
  };
  if (!diagnostic.eligible) {
    await trace(diagnosticMetadata);
    console.log("[PANIER ABANDONNÉ] ignoré", { raisons: diagnostic.raisons });
    const ignore = diagnostic.raisons.includes("vente-suspendue") ? "vente-suspendue"
      : diagnostic.raisons.includes("produit-inconnu") ? "produit-inconnu" : "non-eligible";
    return { ignore, raisons: diagnostic.raisons };
  }
  const { email, url: checkoutUrl, produits: produitsAbandonnes } = diagnostic;
  const produitIds = metadata.produitIds.split(",").map(s => s.trim()).filter(Boolean);

  if (metadata.rappelH1Status !== "sent") {
    try {
      const resultat = await envoyer(email, produitsAbandonnes, checkoutUrl, { etape: "h1", sessionOrigine: session.id, source: metadata.relanceSource });
      await mettreAJour(session.id, { metadata: { ...diagnosticMetadata, rappelH1Status: "sent",
        rappelH1AcceptedAt: new Date().toISOString(), rappelH1MessageId: resultat?.messageId || "", rappelH1Error: "" } });
    } catch (error) {
      await trace({ ...diagnosticMetadata, rappelH1Error: "send-or-record-failed" });
      throw error;
    }
  }

  const batchId = uuidRelance(session.id, "h24-batch");
  if (metadata.rappelH24Status !== "scheduled") {
    const dateH24 = new Date((session.created + 24 * 3600) * 1000).toISOString();
    try {
      const resultat = await envoyer(email, produitsAbandonnes, checkoutUrl, {
        etape: "h24", sessionOrigine: session.id, scheduledAt: dateH24, batchId, source: metadata.relanceSource,
      });
      await mettreAJour(session.id, { metadata: { ...diagnosticMetadata, rappelH24Status: "scheduled", rappelH24BatchId: batchId,
        rappelH24ScheduledAt: dateH24, rappelH24MessageId: resultat?.messageId || "", rappelH24Error: "" } });
    } catch (error) {
      await trace({ ...diagnosticMetadata, rappelH24Error: "send-or-record-failed" });
      throw error;
    }
  }
  console.log(`[PANIER ABANDONNÉ] rappels préparés pour ${produitIds.join("+")}, session=${session.id}`);
  return { traite: true, batchId };
}

async function annulerRelancePlanifiee(sessionOrigine, brevoKey) {
  const batchId = uuidRelance(sessionOrigine, "h24-batch");
  const resp = await fetch(`https://api.brevo.com/v3/smtp/email/${encodeURIComponent(batchId)}`, {
    method: "DELETE",
    headers: { "api-key": brevoKey, accept: "application/json" },
  });
  if (resp.ok || resp.status === 404) return;
  throw new Error(`Brevo annulation relance ${resp.status}`);
}

function emailDeSession(x) {
  return String((x.customer_details && x.customer_details.email) || x.customer_email
    || (x.metadata || {}).relanceEmail || "").trim().toLowerCase();
}

// Vrai si une session payée, créée après le panier abandonné, porte la même adresse.
async function sessionPayeeDepuis(session, email, stripe) {
  const cible = String(email || "").trim().toLowerCase();
  if (!cible || typeof stripe?.checkout?.sessions?.list !== "function") return false;
  const liste = await stripe.checkout.sessions.list({ limit: 100, created: { gte: session.created } });
  return (liste.data || []).some(x => x.id !== session.id && x.payment_status === "paid"
    && (emailDeSession(x) === cible || String((x.metadata || {}).relanceEmail || "").toLowerCase() === cible));
}

// Vrai si le contact Brevo est désinscrit des emails (blocklist).
async function contactBrevoDesinscrit(email, brevoKey) {
  if (!brevoKey) return true;
  const resp = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(email)}`, {
    headers: { "api-key": brevoKey, accept: "application/json" },
  });
  if (resp.status === 404) return false;
  if (!resp.ok) throw new Error(`Brevo contact ${resp.status}`);
  const contact = await resp.json();
  return contact.emailBlacklisted === true;
}

// Un étudiant relancé peut revenir sur le site et payer par une nouvelle session,
// sans passer par le lien de récupération. On annule alors le rappel du lendemain
// de ses paniers expirés depuis moins de 30 heures, retrouvés par son adresse.
async function annulerRelancesParEmail(email, sessionPayeeId, stripe, brevoKey) {
  const cible = String(email || "").trim().toLowerCase();
  if (!cible) return 0;
  const depuis = Math.floor(Date.now() / 1000) - 30 * 3600;
  const liste = await stripe.checkout.sessions.list({ limit: 100, created: { gte: depuis } });
  const aAnnuler = (liste.data || []).filter((x) => x.id !== sessionPayeeId
    && x.status === "expired"
    && (x.metadata || {}).rappelH24Status === "scheduled"
    && emailDeSession(x) === cible);
  for (const x of aAnnuler) await annulerRelancePlanifiee(x.id, brevoKey);
  return aAnnuler.length;
}

// Récupère le code textuel d'un promotion code Stripe (ex: "LYON3JULIE")
async function recupererCodePromo(promotionCodeId, stripe) {
  try {
    const promotion = await stripe.promotionCodes.retrieve(promotionCodeId);
    return promotion.code || null;
  } catch {
    return null;
  }
}

async function envoyerEmail(email, produits, liens, brevoKey, codeAmbassadeur, codeParrainage, nomAcheteur) {
  const prenom = prenomDepuisNom(nomAcheteur);
  const salutation = prenom ? `Salut ${prenom},` : "Salut,";
  const nomsAchetes = produits.map(p => p.nom).join(" + ");
  const nomsHtml = echapperHtml(nomsAchetes);
  const contientPackUltra = produits.some(p => Array.isArray(p.inclus) && Array.isArray(p.blobsMeta));
  const contientMedia = !contientPackUltra && produits.some(p => p.mediaEnLigne);
  const seulementMedia = contientMedia && !liens.length;
  const compte = "https://trajectoiredroit.com/mon-compte.html";
  const youtube = "https://www.youtube.com/@TrajectoireDroit";
  const tiktok = "https://www.tiktok.com/@trajectoiredroit";
  const lien = (url, libelle) => `<a href="${echapperHtml(url)}" style="color:#18564A;text-decoration:underline;">${libelle}</a>`;
  const compteHtml = lien(compte, "Mon Compte");
  const blocs = [];
  const ajouter = (html, texte = html) => blocs.push({ html, texte });

  const finIntro = contientPackUltra
    ? ". Tes ressources sont disponibles dès maintenant."
    : seulementMedia
      ? ". Tes podcasts et tes vidéos sont disponibles dès maintenant dans ton espace Mon Compte."
      : ", et tes PDF sont prêts juste en dessous.";
  ajouter(`Tu viens d’acheter <strong>${nomsHtml}</strong>${finIntro}`, `Tu viens d’acheter ${nomsAchetes}${finIntro}`);
  if (codeAmbassadeur) {
    ajouter(`Réduction appliquée avec le code <strong>${echapperHtml(codeAmbassadeur)}</strong>.`,
      `Réduction appliquée avec le code ${codeAmbassadeur}.`);
  }

  if (contientPackUltra || seulementMedia) {
    const action = contientPackUltra ? "Pour retrouver les ressources de ton Pack Ultra" : "Pour lancer tes podcasts et tes vidéos";
    const suite = contientPackUltra
      ? " Ensuite, ouvre la ressource dont tu as besoin."
      : " Chaque leçon du cours a son podcast et sa vidéo. Tu peux les suivre depuis ton téléphone.";
    const instructions = espace => `${action}, connecte-toi à ton espace ${espace} avec l’adresse email utilisée pour cet achat.${suite}`;
    ajouter(instructions(compteHtml), instructions(`Mon Compte (${compte})`));
  } else {
    const instructions = "Clique sur les liens pour les télécharger.";
    const mediaHtml = contientMedia ? ` Tu peux aussi lancer les podcasts et les vidéos dans ${compteHtml}.` : "";
    const mediaTexte = contientMedia ? ` Tu peux aussi lancer les podcasts et les vidéos dans Mon Compte (${compte}).` : "";
    const retrouverFichiers = espace => `Après 48 heures, ouvre ${espace} avec l’adresse de ta commande pour retrouver tes fichiers.`;
    ajouter(`${instructions} <strong>Ils restent valables 48 heures.</strong> ${retrouverFichiers(lien(compte, "Mon compte"))}${mediaHtml}`,
      `${instructions} Ils restent valables 48 heures. ${retrouverFichiers(`Mon compte (${compte})`)}${mediaTexte}`);
  }

  const boutons = liens.map(l => ({ url: l.url, libelle: `Télécharger ${l.nom}` }));
  if (contientPackUltra) boutons.unshift({ url: compte, libelle: "Accéder à mon Pack Ultra" });
  if (contientMedia) boutons.unshift({ url: compte, libelle: "Écouter mes podcasts et voir mes vidéos" });
  ajouter(
    boutons.map(b => `<a href="${echapperHtml(b.url)}" style="display:inline-block;margin:4px 0;box-sizing:border-box;max-width:100%;padding:12px 17px;background:#0E2A47;color:#fff;font-weight:700;line-height:1.45;overflow-wrap:anywhere;text-decoration:none;border-radius:6px;">${echapperHtml(b.libelle)}</a><br>`).join("\n"),
    boutons.map(b => `${b.libelle} : ${b.url}`).join("\n")
  );

  if (contientPackUltra || seulementMedia) {
    const accès = espace => `Tu peux revenir dans ton espace ${espace} à tout moment pour retrouver tes ressources.`;
    ajouter(`${accès(compteHtml)} <strong>L’accès est à vie.</strong>`,
      `${accès(`Mon Compte (${compte})`)} L’accès est à vie.`);
  } else {
    const suite = "Dans Mon compte, tu peux régénérer un lien de téléchargement à tout moment.";
    ajouter(`${suite} <strong>L’accès est à vie.</strong>`, `${suite} L’accès est à vie.`);
  }
  if (!seulementMedia) {
    const maj = espace => `Les mises à jour des fiches sont automatiques. N’hésite pas à revenir régulièrement sur ton espace ${espace} pour retélécharger le même format que tu as acheté, car je mets à jour les fiches environ toutes les deux semaines.`;
    ajouter(maj(compteHtml), maj(`Mon Compte (${compte})`));
  }
  const contact = adresse => `Au moindre problème, n’hésite pas à me contacter par mail à ${adresse}. Je réponds sous 24 heures.`;
  ajouter(contact(lien("mailto:julien.prof1@gmail.com", "julien.prof1@gmail.com")), contact("julien.prof1@gmail.com"));

  if (codeParrainage) {
    const url = parrainage.lienParrainage(codeParrainage);
    const expliquer = (partage, pourcentage) => `En outre, si tu recommandes mes ressources à ta promo ou à tes amis, envoie-leur ${partage}. En passant par ce lien, ils obtiennent ${pourcentage} sur les supports qu’ils règlent en une seule fois. Je vois le code utilisé sur la commande et je sais ainsi que la vente vient de toi.`;
    ajouter(expliquer(lien(url, `ton lien de parrainage <strong>${echapperHtml(codeParrainage)}</strong>`), "<strong>15 % de réduction</strong>"),
      expliquer(`ton lien de parrainage ${codeParrainage} (${url})`, "15 % de réduction"));
    const recompense = (dix, cent, espace) => `Chaque fois qu’une personne paie une commande avec ton code, tu reçois ${dix}. Avec dix ventes, tu cumules ${cent}. Tu retrouves tes bons dans ton espace ${espace} et tu peux en utiliser un par commande.`;
    ajouter(recompense("<strong>un bon d’achat de 10 €</strong>", "<strong>100 € de bons d’achat</strong>", compteHtml),
      recompense("un bon d’achat de 10 €", "100 € de bons d’achat", `Mon Compte (${compte})`));
  }
  if (liens.length || contientPackUltra) {
    ajouter("J’ai mis un temps long à rédiger ces fiches, alors je te fais confiance. Garde-les pour toi et ne les divulgue pas à autrui.");
  }
  const reseaux = (yt, tt) => `Enfin, si tu veux apprendre le droit de manière plus ludique, tu peux me retrouver sur ${yt} et sur ${tt}.`;
  ajouter(reseaux(lien(youtube, "YouTube"), lien(tiktok, "TikTok")), reseaux(`YouTube (${youtube})`, `TikTok (${tiktok})`));
  ajouter("Julien, TrajectoireDroit");

  const pied = "TrajectoireDroit, les meilleures fiches de droit de France.";
  const estUneFiche = produits.length === 1 && /^Fiche complète /i.test(nomsAchetes);
  const sujet = estUneFiche
    ? `Ta fiche ${nomsAchetes.slice("Fiche complète ".length)} est prête`
    : liens.length ? "Tes téléchargements sont prêts" : "Ton achat est confirmé";
  const apercu = contientPackUltra || seulementMedia
    ? "Tes ressources sont disponibles dans ton espace Mon Compte."
    : liens.length === 1
      ? "Ton lien de téléchargement reste valable 48 heures. L’accès à ton PDF est à vie."
      : "Tes liens de téléchargement restent valables 48 heures. L’accès à tes PDF est à vie.";
  const html = `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:sans-serif;">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;">${echapperHtml(apercu)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;table-layout:fixed;background:#fff;border-radius:8px;overflow:hidden;">
        <tr><td style="background:#0E2A47;padding:24px 18px;">
          <p style="margin:0;color:#fff;font-size:22px;font-weight:700;">TrajectoireDroit</p>
        </td></tr>
        <tr><td style="padding:24px 18px;">
          <p style="font-size:15px;line-height:1.55;color:#333;margin:0 0 20px;">${echapperHtml(salutation)}</p>
          <p style="font-size:18px;font-weight:700;color:#1a237e;margin:0 0 24px;">Ton achat est confirmé !</p>
          ${blocs.map(b => `<p style="font-size:15px;line-height:1.55;color:#333;margin:0 0 20px;">${b.html}</p>`).join("\n")}
        </td></tr>
        <tr><td style="background:#f0f0f0;padding:16px 18px;">
          <p style="font-size:12px;color:#666;margin:0;">${pied}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const texte = [salutation, "Ton achat est confirmé !", ...blocs.map(b => b.texte), pied].join("\n\n");
  const payload = {
    sender: { name: "TrajectoireDroit", email: "contact@trajectoiredroit.com" },
    to: [{ email }],
    replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
    subject: sujet,
    htmlContent: html,
    textContent: texte,
  };
  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": brevoKey },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error(`Brevo ${resp.status}: ${await resp.text()}`);
}

// Confirmation envoyée au client qui vient de payer le stage de méthode : reprend le
// mail que Julien envoyait déjà lui-même aux inscrits (routine-stage/routine_stage.py,
// GABARIT_MAIL, validé au filtre redaction-julien), avec le bloc paiement retiré
// puisque le paiement est désormais fait avant l'envoi, plus après coup sur un délai.
// Le formulaire ne demande que l'email et le niveau : le client répond à ce mail
// avec son numéro WhatsApp pour que Julien l'ajoute au groupe du stage.
async function envoyerConfirmationStage(email, metadata, brevoKey) {
  const nomComplet = ((metadata && metadata.nom) || "").trim();
  const prenom = nomComplet ? nomComplet.split(/\s+/)[0] : "";
  const salutation = prenom ? `Bonjour ${prenom},` : "Bonjour,";

  const paragraphes = [
    salutation,
    "Ton inscription au stage est bien enregistrée. Ton paiement de 176 € a bien été reçu.",
    "Réponds à cet email avec ton numéro WhatsApp, pour que je t'ajoute dans le groupe du stage avec les autres élèves et toutes les informations pratiques.",
    "Pour rappel, voici le contenu du stage :",
    "Le stage comprend trois séances en direct, pour un total de huit heures, consacrées aux quatre principaux exercices juridiques : la fiche d'arrêt, le commentaire d'arrêt, le cas pratique et la dissertation.",
    "Tous les horaires indiqués ci-dessous sont en heure de Paris.",
    "La première séance aura lieu le mardi 27 octobre, de 18 h à 21 h. Nous travaillerons la structure complète de la fiche d'arrêt, notamment la différence entre un arrêt de rejet et un arrêt de cassation, puis la méthode du commentaire d'arrêt : introduction, construction du plan et rédaction des sous-parties.",
    "La deuxième séance se déroulera le mercredi 28 octobre, de 18 h à 21 h. Nous corrigerons un commentaire d'arrêt de A à Z, puis nous travaillerons la méthode du cas pratique : construction précise de la majeure, application de chaque condition aux faits et rédaction de la solution.",
    "Enfin, la troisième séance aura lieu le jeudi 29 octobre, de 18 h 30 à 20 h 30. Nous commencerons par la correction complète d'un cas pratique, puis nous étudierons la méthode de la dissertation juridique : construction de la problématique, recherche du plan qui y répond et rédaction de l'introduction.",
    "Plusieurs supports seront également offerts pendant le stage, notamment des fiches de citations, des formulations types, un corrigé intégralement rédigé et une majeure préparée.",
    "Tu recevras les replays des trois séances dans les deux jours suivant la fin du stage.",
    "Le stage se déroulera entièrement en ligne, sur Google Meet. Le lien de connexion ainsi que toutes les informations pratiques te seront envoyés avant le début du stage.",
    "Si tu as la moindre question concernant le contenu ou l'organisation du stage, tu peux me contacter :",
    "📧 julien.prof1@gmail.com<br>📱 WhatsApp : +33 6 05 41 85 21",
    "À bientôt,",
  ];

  const corpsHtml = paragraphes
    .map((p) => `<p style="font-size:15px;color:#333;margin:0 0 16px;">${p}</p>`)
    .join("\n          ");

  const html = `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:8px;overflow:hidden;">
        <tr><td style="background:#1a237e;padding:24px 32px;">
          <p style="margin:0;color:#fff;font-size:22px;font-weight:700;">TrajectoireDroit</p>
        </td></tr>
        <tr><td style="padding:32px;">
          ${corpsHtml}
          <p style="font-size:15px;color:#1a237e;font-weight:700;margin:0;">Julien<br>Trajectoire Droit</p>
        </td></tr>
        <tr><td style="background:#f0f0f0;padding:16px 32px;">
          <p style="font-size:12px;color:#999;margin:0;">TrajectoireDroit, la référence francophone en droit</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const texte = `${paragraphes.join("\n\n").replace(/<br>/g, "\n")}\n\nJulien\nTrajectoire Droit`;

  const payload = {
    sender: { name: "TrajectoireDroit", email: "contact@trajectoiredroit.com" },
    to: [{ email }],
    // Le client répond directement à ce mail avec son WhatsApp : sans ce replyTo,
    // Brevo renvoie par défaut vers l'adresse "sender" (contact@trajectoiredroit.com),
    // jamais lue par Julien, la réponse se perdrait.
    replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
    subject: "Stage TrajectoireDroit, confirmation",
    htmlContent: html,
    textContent: texte,
  };

  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": brevoKey },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Brevo ${resp.status}: ${err}`);
  }
}

// Notifie Julien d'une inscription payée au stage. Le formulaire avant paiement ne
// demande que l'email et le niveau. Le client peut répondre au mail de confirmation
// pour transmettre ensuite son prénom, son WhatsApp et sa difficulté principale.
async function notifierJulienStage(metadata, email, montantEuros, sessionId, brevoKey) {
  const m = metadata || {};
  const rows = [
    ["Nom", m.nom || "(non renseigné)"],
    ["Email", `<a href="mailto:${email}">${email}</a>`],
    ["WhatsApp", m.whatsapp || "(non renseigné)"],
    ["Niveau", m.niveau || "(non renseigné)"],
    ["Montant payé", `${montantEuros} €`],
    ["Message", (m.message || "(aucun message)").replace(/\n/g, "<br>")],
  ];

  const payload = {
    sender: { name: "TrajectoireDroit", email: "julien.prof1@gmail.com" },
    to: [{ email: "julien.prof1@gmail.com", name: "Julien" }],
    replyTo: { email, name: m.nom || email },
    subject: `Nouvelle inscription payée, stage de méthode (${m.nom || email})`,
    htmlContent: `
      <h2>Nouvelle inscription payée au stage de méthode</h2>
      <table style="border-collapse:collapse; width:100%; max-width:600px">
        ${rows.map(([label, value], i) => `<tr><td style="padding:8px 12px; font-weight:bold; background:#f4f4f4${i === rows.length - 1 ? "; vertical-align:top" : ""}">${label}</td><td style="padding:8px 12px">${value}</td></tr>`).join("\n        ")}
      </table>
      <p style="font-size:12px; color:#999; margin-top:16px">Session Stripe : ${sessionId}</p>
    `,
  };

  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "content-type": "application/json", "api-key": brevoKey, accept: "application/json" },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Brevo ${resp.status}: ${err}`);
  }
}

async function envoyerTransactionnel(destinataire, contenu, brevoKey, tags) {
  const payload = {
    sender: { name: "TrajectoireDroit", email: "contact@trajectoiredroit.com" },
    to: [{ email: destinataire }],
    // Les deux emails du cadeau invitent à répondre : sans ce replyTo, la réponse
    // partirait vers contact@trajectoiredroit.com, jamais lue par Julien.
    replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
    subject: contenu.sujet,
    htmlContent: contenu.html,
    textContent: contenu.texte,
    tags,
  };
  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": brevoKey },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Brevo ${resp.status}: ${err}`);
  }
}

// Pack offert : l'étudiant reçoit l'accès au pack et le message du parent.
async function envoyerEmailCadeau(cadeau, nomOffrant, produits, liens, brevoKey) {
  await envoyerTransactionnel(
    cadeau.email,
    construireEmailEtudiant({ cadeau, nomOffrant, produits, liens }),
    brevoKey,
    ["cadeau-pack", "cadeau-etudiant"]
  );
}

// Pack offert : le parent reçoit une confirmation d'achat, sans les fichiers.
async function envoyerConfirmationCadeau(emailParent, cadeau, produits, session, codePromo, brevoKey) {
  await envoyerTransactionnel(
    emailParent,
    construireEmailParent({
      cadeau,
      produits,
      metadata: session.metadata,
      montantCentimes: session.amount_total,
      codePromo,
    }),
    brevoKey,
    ["cadeau-pack", "cadeau-parent"]
  );
}

function donneesAchat(session, email, produitIds, montantEuros, estRelance) {
  return {
    email,
    produit_ids: produitIds,
    session_id: session.id,
    montant: montantEuros !== "?" ? Number(montantEuros) : null,
    landing_page: (session.metadata && session.metadata.landingPage) || null,
    referrer: (session.metadata && session.metadata.referrer) || null,
    utm_source: (session.metadata && session.metadata.utmSource) || null,
    utm_medium: (session.metadata && session.metadata.utmMedium) || null,
    utm_campaign: (session.metadata && session.metadata.utmCampaign) || null,
    utm_content: (session.metadata && session.metadata.utmContent) || null,
    relance: !!estRelance,
    // Parcours offre → commande (A5, 10/12/2026).
    page_achat: (session.metadata && session.metadata.currentPage) || null,
    emplacement: (session.metadata && session.metadata.emplacement) || null,
    remise_centimes: session.total_details && session.total_details.amount_discount != null
      ? session.total_details.amount_discount : null,
    code_promo_id: (() => {
      const d = (session.discounts || [])[0];
      const id = d && (typeof d.promotion_code === "string" ? d.promotion_code : d.promotion_code && d.promotion_code.id);
      return id || null;
    })(),
    attempt_id: (session.metadata && session.metadata.attemptId) || null,
  };
}

async function traiterAchatPaye(session, contexte) {
  // Un abonnement Checkout n'est livré ici que s'il porte un paiement en plusieurs
  // fois d'un Pack Ultra. Portalis reste géré par les events customer.subscription.*.
  const nombreEcheances = Number(session.metadata && session.metadata.echeances) || 0;
  if (session.mode === "subscription" && !nombreEcheances) return { ignore: "abonnement" };

  const produitIdsRaw = session.metadata && session.metadata.produitIds;
  const email = session.customer_details && session.customer_details.email;
  if (!produitIdsRaw || !email) {
    console.error(`produitIds ou email manquant, session=${session.id}`);
    return { ignore: "donnees-manquantes" };
  }

  const produitIds = produitIdsRaw.split(",").map(s => s.trim()).filter(Boolean);
  const produitsAchetes = produitIds
    .map(id => ({ id, produit: PRODUITS[id] }))
    .filter(p => p.produit);
  if (!produitsAchetes.length) {
    console.error("Aucun produitId connu dans la session:", produitIdsRaw);
    return { ignore: "produit-inconnu" };
  }

  const montantEuros = session.amount_total != null ? (session.amount_total / 100).toFixed(2) : "?";
  const sessionOrigineRelance = session.recovered_from
    || (session.metadata && session.metadata.sessionOrigine)
    || null;
  const estRelance = !!sessionOrigineRelance || (session.metadata && session.metadata.relance === "1");
  const accordPromotionnel = accordEmails(session);
  const estStage = produitIds.includes("stage-methode");
  const libelleProduits = produitIds.join("+");
  // Pack offert : l'achat, la licence des PDF et l'accès Mon compte vont à
  // l'étudiant. Le parent, qui a payé et fait son choix « emails » sur la page
  // de paiement, reste le seul concerné par Brevo, la remise et Meta.
  const cadeau = estStage ? null : cadeauDepuisMetadata(session.metadata);
  const emailBeneficiaire = cadeau ? cadeau.email : email;
  const nomAcheteur = session.customer_details?.individual_name || session.customer_details?.name;

  const operations = contexte.operations || {
    insererSiAbsent,
    supprimer,
    envoyerEmail,
    assurerCodeParrainage: parrainage.assurerCodeParrainage,
    envoyerEmailCadeau,
    envoyerConfirmationCadeau,
    envoyerConfirmationStage,
    notifierJulienStage,
    envoyerAchatMeta,
    creerRemisePostAchat,
    creerContactBrevoAchat,
    reinscrireAcheteurBrevo,
    recupererCodePromo,
    annulerRelancePlanifiee,
    annulerRelancesParEmail,
    bornerAbonnement,
  };

  // Le plafond du nombre de prélèvements est posé avant toute livraison. En cas
  // d'échec, Stripe reçoit un code 500 et rejoue le webhook : jamais un pack
  // livré avec un abonnement qui continuerait à prélever sans fin.
  if (session.mode === "subscription") {
    const subscriptionId = typeof session.subscription === "string"
      ? session.subscription
      : session.subscription && session.subscription.id;
    if (!subscriptionId) throw new Error(`Abonnement absent pour un paiement en ${nombreEcheances} fois, session=${session.id}`);
    await operations.bornerAbonnement(contexte.stripe, subscriptionId, nombreEcheances);
  }

  // La contrainte unique achats.session_id devient le verrou d'idempotence.
  // On réserve la session avant tout email. Un webhook rejoué s'arrête ici.
  const lignesCreees = await operations.insererSiAbsent(
    "achats",
    donneesAchat(session, emailBeneficiaire, produitIds, montantEuros, estRelance),
    "session_id"
  );
  if (!Array.isArray(lignesCreees) || lignesCreees.length === 0) {
    console.log(`[WEBHOOK DÉJÀ TRAITÉ] session=${session.id}`);
    return { dejaTraite: true };
  }

  if (estRelance && sessionOrigineRelance) {
    try {
      await operations.annulerRelancePlanifiee(sessionOrigineRelance, contexte.brevoKey);
    } catch (e) {
      console.error("Erreur annulation rappel H+24:", e.message);
    }
  }

  let codeAmbassadeur = null;
  const discounts = session.discounts || [];
  if (discounts.length > 0) {
    const promotionCodeId = typeof discounts[0].promotion_code === "string"
      ? discounts[0].promotion_code
      : discounts[0].promotion_code && discounts[0].promotion_code.id;
    if (promotionCodeId) {
      codeAmbassadeur = await operations.recupererCodePromo(promotionCodeId, contexte.stripe);
    }
  }

  // La livraison au client est la seule action critique après la réservation.
  // En cas d'échec, la réservation est supprimée et Stripe reçoit un code 500,
  // ce qui lui permet de rejouer le webhook sans créer de double livraison.
  try {
    if (estStage) {
      await operations.envoyerConfirmationStage(email, session.metadata, contexte.brevoKey);
    } else {
      let liens = [];
      produitsAchetes.forEach(({ id, produit }) => {
        if ((Array.isArray(produit.inclus) && Array.isArray(produit.blobsMeta)) || produit.mediaEnLigne) return;
        liens = liens.concat(
          construireLiensEmail(
            id,
            produit,
            contexte.downloadSecret,
            contexte.origin,
            session.id
          )
        );
      });
      if (cadeau) {
        await operations.envoyerEmailCadeau(
          cadeau,
          formaterNomOffrant(session.customer_details && session.customer_details.name),
          produitsAchetes.map(p => p.produit),
          liens,
          contexte.brevoKey
        );
      } else {
        let codeParrainage = null;
        if (CREATION_PARRAINAGE && parrainage.achatBoutique(session) && operations.assurerCodeParrainage) {
          try {
            const { individual_name, name } = session.customer_details;
            codeParrainage = await operations.assurerCodeParrainage(contexte.stripe, email, individual_name || name);
          } catch (e) {
            console.error("Création du code de parrainage indisponible", e.code || e.name);
          }
        }
        await operations.envoyerEmail(
          email,
          produitsAchetes.map(p => p.produit),
          liens,
          contexte.brevoKey,
          codeAmbassadeur,
          codeParrainage,
          nomAcheteur
        );
      }
    }
  } catch (erreurLivraison) {
    try {
      await operations.supprimer("achats", `session_id=eq.${encodeURIComponent(session.id)}`);
    } catch (erreurAnnulation) {
      console.error("ÉCHEC CRITIQUE annulation verrou webhook:", erreurAnnulation.message);
    }
    throw erreurLivraison;
  }

  if (codeAmbassadeur) {
    console.log(`[AMBASSADEUR] code=${codeAmbassadeur} produits=${libelleProduits} montant=${montantEuros}€ session=${session.id}`);
  } else if (estRelance) {
    console.log(`[VENTE-RELANCE] produits=${libelleProduits} montant=${montantEuros}€ session=${session.id}`);
  } else {
    console.log(`[VENTE] produits=${libelleProduits} montant=${montantEuros}€ session=${session.id}`);
  }
  console.log(`Livraison confirmée pour ${libelleProduits}${cadeau ? " (cadeau)" : ""}, session=${session.id}`);

  // Le pack est déjà chez l'étudiant : un échec de la confirmation au parent se
  // journalise sans faire rejouer le webhook, qui renverrait le pack en double.
  if (cadeau) {
    try {
      await operations.envoyerConfirmationCadeau(
        email,
        cadeau,
        produitsAchetes.map(p => p.produit),
        session,
        codeAmbassadeur,
        contexte.brevoKey
      );
    } catch (e) {
      console.error(`Erreur confirmation cadeau au parent, session=${session.id}:`, e.message);
    }
  }

  // Les actions suivantes enrichissent le suivi mais ne doivent jamais faire
  // rejouer une livraison réussie au client.
  if (estStage) {
    try {
      await operations.notifierJulienStage(session.metadata, email, montantEuros, session.id, contexte.brevoKey);
    } catch (e) {
      console.error("Erreur notification stage à Julien:", e.message);
    }
  }

  // Depuis le 14/10/2026, chaque acheteur reçoit son code de 15 % (affiché sur la
  // page de remerciement et dans Mon compte). Seuls les tests internes en sont exclus.
  const estTestInterne = session.livemode === false || !!(session.metadata
    && (session.metadata.internalTest === "1" || session.metadata.source === "test_interne"));
  let remisePostAchat = null;
  if (!estStage && !estTestInterne && Number(montantEuros) > 0) {
    try {
      remisePostAchat = await operations.creerRemisePostAchat(session.id, contexte.stripe);
    } catch (e) {
      console.error("Erreur création remise post-achat:", e.message);
    }
  }

  if (session.livemode !== false && session.metadata
    && session.metadata.internalTest !== "1" && session.metadata.source !== "test_interne"
    && session.metadata.consentMarketing === "1" && Number(montantEuros) > 0) {
    try {
      await operations.envoyerAchatMeta({
        email,
        montantEuros,
        produitIds,
        sessionId: session.id,
        fbp: session.metadata.fbp,
        fbc: session.metadata.fbc,
      });
    } catch (e) {
      console.error("envoyerAchatMeta erreur:", e.message);
    }
  }

  let contactBrevo;
  try {
    contactBrevo = await operations.creerContactBrevoAchat(
      email,
      produitsAchetes.map(p => p.produit),
      montantEuros,
      contexte.brevoKey,
      accordPromotionnel,
      remisePostAchat,
      session.id,
      {
        produitIds: produitsAchetes.map(p => p.id),
        origineAccord: accordPromotionnel ? "paiement-stripe" : undefined,
        nomAcheteur,
        recommanderSupports: !cadeau && !estStage && !estTestInterne,
      }
    );
  } catch (e) {
    console.error("Erreur création contact Brevo:", e.message);
  }

  if (accordPromotionnel && !estStage && remisePostAchat && contactBrevo && !contactBrevo.estNouveau) {
    try {
      await operations.reinscrireAcheteurBrevo(email, contexte.brevoKey);
    } catch (e) {
      console.error("Erreur réinscription Brevo post-achat:", e.message);
    }
  }

  if (typeof operations.annulerRelancesParEmail === "function" && contexte.stripe) {
    try {
      let annulees = await operations.annulerRelancesParEmail(email, session.id, contexte.stripe, contexte.brevoKey);
      const emailRetenu = String((session.metadata || {}).relanceEmail || "").toLowerCase();
      if (emailRetenu && emailRetenu !== String(email || "").toLowerCase()) {
        annulees += await operations.annulerRelancesParEmail(emailRetenu, session.id, contexte.stripe, contexte.brevoKey);
      }
      if (annulees) console.log(`[PANIER ABANDONNÉ] ${annulees} rappel(s) du lendemain annulé(s) après paiement, session=${session.id}`);
    } catch (e) {
      console.error("Erreur annulation des rappels par adresse:", e.message);
    }
  }

  return { traite: true };
}

async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).end(); return; }

  const body = await lireBodyBrut(req);
  const sig = req.headers["stripe-signature"] || "";
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const brevoKey = process.env.BREVO_API_KEY;
  const downloadSecret = process.env.DOWNLOAD_SECRET;
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const origin = "https://trajectoiredroit.com";

  if (!webhookSecret || !brevoKey || !downloadSecret || !stripeKey) {
    console.error("Variables d'environnement manquantes");
    res.status(500).end();
    return;
  }

  const stripe = creerClientStripe(stripeKey);
  let evt;
  try {
    evt = stripe.webhooks.constructEvent(body, sig, webhookSecret);
  } catch (e) {
    console.error("Signature Stripe invalide");
    res.status(400).json({ erreur: "Signature invalide" });
    return;
  }

  try {
    if (await require("./_portalis-billing").evenementPortalis(stripe, evt)) {
      res.status(200).json({ recu: true });
      return;
    }
  } catch (e) {
    console.error("Portalis synchronisation", { code: e.message });
    res.status(500).json({ erreur: "Synchronisation temporairement impossible" });
    return;
  }

  if (evt.type === "customer.subscription.created" || evt.type === "customer.subscription.updated" || evt.type === "customer.subscription.deleted") {
    try {
      await synchroniserAbonnement(evt.data.object);
    } catch (e) {
      console.error("Erreur synchronisation abonnement Supabase:", e.message);
      res.status(500).json({ erreur: "Synchronisation impossible" });
      return;
    }
    res.status(200).json({ recu: true });
    return;
  }

  if (evt.type === "checkout.session.expired") {
    try {
      await gererPanierAbandonne(evt.data.object, brevoKey, stripe, origin);
    } catch (e) {
      console.error("Erreur relance panier abandonné:", e.message);
      res.status(500).json({ erreur: "Relance temporairement impossible" });
      return;
    }
    res.status(200).json({ recu: true });
    return;
  }

  if (evt.type === "checkout.session.async_payment_failed") {
    console.warn(`[PAIEMENT ASYNCHRONE ÉCHOUÉ] session=${evt.data.object.id}`);
    res.status(200).json({ recu: true });
    return;
  }

  if (evt.type === "charge.refunded") {
    try {
      const charge = evt.data.object;
      const paiement = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      if (charge.refunded) await parrainage.annulerBonParrainage(paiement, stripe);
      res.status(200).json({ recu: true });
    } catch (e) {
      console.error("Annulation du bon de parrainage indisponible", e.code || e.name);
      res.status(500).json({ erreur: "Annulation temporairement impossible" });
    }
    return;
  }

  const estEvenementPaiement = evt.type === "checkout.session.completed"
    || evt.type === "checkout.session.async_payment_succeeded";
  if (!estEvenementPaiement) {
    res.status(200).json({ recu: true });
    return;
  }

  const session = evt.data.object;
  if (evt.type === "checkout.session.completed" && session.payment_status !== "paid"
    && !require("./_commande-confirmee").commandeGratuiteConfirmee(session)) {
    console.log(`[PAIEMENT EN ATTENTE] session=${session.id}`);
    res.status(200).json({ recu: true });
    return;
  }

  try {
    const resultat = await traiterAchatPaye(session, {
      brevoKey,
      downloadSecret,
      stripe,
      origin,
    });
    // Les rejeux de Stripe créditent aussi les achats déjà livrés. Le bon est
    // unique par paiement, et la livraison conserve son propre verrou.
    if (!resultat?.ignore) await parrainage.crediterVenteParrainee(session, stripe);
  } catch (e) {
    console.error("Erreur critique livraison achat:", e.message);
    res.status(500).json({ erreur: "Livraison temporairement impossible" });
    return;
  }

  res.status(200).json({ recu: true });
}

handler.config = { api: { bodyParser: false } };
module.exports = handler;
// Réutilisé par api/session-info.js quand un acheteur accepte les emails depuis
// la page de remerciement.
module.exports.partage = {
  accordEmails,
  creerContactBrevoAchat,
  reinscrireAcheteurBrevo,
};
module.exports._test = {
  construireLiensEmail,
  annulerRelancesParEmail,
  accordEmails,
  traiterAchatPaye,
  donneesAchat,
  gererPanierAbandonne,
  uuidRelance,
  creerRemisePostAchat,
  envoyerEmail,
};
