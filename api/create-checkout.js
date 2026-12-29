const { lireEmailContact } = require("./_contact-relance");
const attributionAtelier = require("./_atelier-attribution");
// Crée une session Stripe Checkout pour un produit TJD, avec order bump optionnel.
// Reçoit { produitId, bumpId?, attemptId? } en POST. Retourne { url } pour rediriger le client.
// Garde le portail Stripe des anciens abonnements (type: "portal"), afin de rester
// sous la limite de 12 fonctions serverless du plan Vercel Hobby.

const crypto = require("crypto");
const PRODUITS = require("./_produits");
const { avecImagesProduits } = require("./_images-produits");
const { selectionner, inserer, insererSiAbsent, utilisateurDepuisJWT } = require("./_supabase");
const { calculerDeduction } = require("./_deduction-pack");
const { creerClientStripe, INTEGRATION_IDS } = require("./_stripe");
const { nombreEcheancesValide, versCheckoutEcheances, montantEcheance } = require("./_echeances");
const { offrePartielsActive, prixOffrePartiels, bornerSessionOffrePartiels, avecPrixOffrePartiels } = require("./_offre-partiels");
const { lireCadeauFormulaire, appliquerCadeauCheckout } = require("./_cadeau");
const { CODE_CADEAU_15, codeCadeauEleve, lireCadeauEleve, avecProduitCadeauEleve } = require("./_cadeau-eleve");

// Textes affichés par Stripe sur la page de paiement des produits livrés par email.
// Sur mobile, Stripe replie le récapitulatif : le message sous le bouton Payer
// reste alors la seule information visible sur la livraison. Le texte suit le
// nombre réel de fichiers envoyés (fiche, plan, cartes mentales, Anki, pack).
const nombreFichiers = (p) => (Array.isArray(p.blobs) ? p.blobs.length : 0);
// Les Packs Ultra et les podcasts et vidéos se retrouvent dans Mon compte, jamais
// en pièces jointes de l'email : le texte de Stripe le dit tel quel.
const estPackUltra = (p) => Array.isArray(p.inclus) && Array.isArray(p.blobsMeta);
const livreDansCompte = (p) => !!p.mediaEnLigne || estPackUltra(p);
const descriptionLivraison = (p) => (p.mediaEnLigne
  ? "Tu retrouves chaque leçon en podcast et en vidéo dans ton espace Mon compte dès que le paiement est validé, et tu y gardes l'accès à vie."
  : estPackUltra(p)
    ? "Tu retrouves toutes les ressources du pack dans ton espace Mon compte dès que le paiement est validé, et tu y gardes l'accès à vie."
    : nombreFichiers(p) > 1
  ? `Tu reçois les ${nombreFichiers(p)} fichiers par email dès que le paiement est validé, et tu les gardes à vie avec leurs mises à jour.`
  : "Le PDF arrive par email dès que le paiement est validé, et tu le gardes à vie avec ses mises à jour.");
const messagePaiement = (produits) => (produits.length && produits.every(livreDansCompte)
  ? "Vérifie ton adresse email, car c'est avec elle que tu te connectes ensuite à ton espace Mon compte."
  : produits.reduce((n, p) => n + nombreFichiers(p), 0) > 1
  ? "Vérifie ton adresse email, car tes fichiers y sont envoyés juste après le paiement."
  : "Vérifie ton adresse email, car ton PDF y est envoyé juste après le paiement.");
function donneesProduit(p, estStage) {
  const name = p.nomPaiement || p.nom;
  if (estStage || nombreFichiers(p) === 0) return { name };
  return { name, description: descriptionLivraison(p) };
}

// La garantie est affichée sous le bouton Payer de Stripe.
// Le stage garde son propre texte.
const URL_GARANTIE = "https://trajectoiredroit.com/faq.html#remboursement";
const TEXTE_GARANTIE = `Satisfait ou remboursé sous 7 jours. [Lire les conditions](${URL_GARANTIE})`;
const avecGarantie = (customText) => ({ ...(customText || {}), after_submit: { message: TEXTE_GARANTIE } });

// Codes promo (chantier conversion du 10/10/2026). Le champ « Ajouter un code
// promotionnel » de Stripe poussait les étudiants à chercher un code sur Google.
// Il reste donc masqué, sauf dans deux cas :
//   - le lien du site porte ?code=XXX (email J+8 avec le code POSTA-xxxx, code
//     ambassadeur) : le code actif est appliqué d'office, et s'il est introuvable
//     le champ revient pour que l'étudiant le saisisse lui-même ;
//   - le visiteur a déjà acheté (clé posée par merci-achat.html), parce qu'il peut
//     avoir reçu son code personnel par email.
// Le lien de récupération d'un panier abandonné garde le champ, comme avant.
const CODE_PROMO_VALIDE = /^[A-Za-z0-9_-]{3,40}$/;
function lireCodePromo(valeur) {
  if (typeof valeur !== "string") return "";
  const code = valeur.trim();
  return CODE_PROMO_VALIDE.test(code) ? code : "";
}

async function lireCodePromoStripe(stripe, code) {
  const options = { code, active: true, limit: 1 };
  if (code.toUpperCase() === "CORRIGE10") options.expand = ["data.promotion.coupon"];
  const liste = await stripe.promotionCodes.list(options, { timeout: 8000, maxNetworkRetries: 0 });
  if (!liste || !Array.isArray(liste.data)) throw new Error("Réponse Stripe incomplète");
  const promo = liste.data[0];
  if (!promo || !promo.id || promo.active === false) return null;
  if (promo.expires_at && promo.expires_at <= Math.floor(Date.now() / 1000)) return null;
  if (promo.max_redemptions && promo.times_redeemed >= promo.max_redemptions) return null;
  return promo;
}

// Vrai seulement si Stripe a répondu que le code ne sert plus. Une panne de Stripe
// renvoie faux, car le cadeau peut encore être valable.
async function cadeauEpuise(stripe, code) {
  try { return !(await lireCodePromoStripe(stripe, code)); } catch { return false; }
}

async function chercherCodePromo(stripe, code) {
  if (!code) return null;
  try {
    return await lireCodePromoStripe(stripe, code);
  } catch (e) {
    console.error("create-checkout recherche du code promo impossible", {
      stripeCode: e && e.code ? e.code : "inconnu",
    });
    return null;
  }
}

// Renvoie les paramètres Checkout avec soit la remise appliquée (discounts), soit
// le champ code promo affiché ou masqué. Stripe refuse discounts et
// allow_promotion_codes dans la même session.
function appliquerCodePromo(params, { promo, codeDemande, dejaAcheteur }) {
  const suite = { ...params };
  if (promo) {
    delete suite.allow_promotion_codes;
    suite.discounts = [{ promotion_code: promo.id }];
    suite.metadata = { ...suite.metadata, codePromoLien: String(promo.code || codeDemande).slice(0, 40) };
    // Stripe refuse aussi discounts avec le champ code promo du lien de récupération.
    if (suite.after_expiration && suite.after_expiration.recovery) {
      const recovery = { ...suite.after_expiration.recovery };
      delete recovery.allow_promotion_codes;
      suite.after_expiration = { ...suite.after_expiration, recovery };
    }
    return suite;
  }
  delete suite.discounts;
  suite.allow_promotion_codes = Boolean(codeDemande) || dejaAcheteur;
  return suite;
}

const MAJEURES_CONTRATS_CORRIGE10 = "maj-contrats-l2-s1";

function eligibleCorrige10(id) {
  return typeof id === "string" && Boolean(PRODUITS[id])
    && (id === MAJEURES_CONTRATS_CORRIGE10 || /^(cas-pratique-|commentaire-arret-|dissertation-)/.test(id));
}

// Checkout applique un coupon à la session entière. Dans un panier mixte, le
// prix des seuls produits éligibles est donc réduit après lecture du coupon.
// Les autres lignes et les identifiants utilisés pour livrer restent identiques.
function couponCorrigeUtilisable(promo) {
  if (!promo || promo.active !== true || promo.customer || promo.customer_account) return false;
  const coupon = promo.promotion?.coupon || promo.coupon;
  if (!coupon || typeof coupon !== "object" || coupon.valid !== true || coupon.percent_off !== 10
    || coupon.amount_off != null || coupon.applies_to?.products?.length) return false;
  if (coupon.redeem_by && coupon.redeem_by <= Math.floor(Date.now() / 1000)) return false;
  if (coupon.max_redemptions && coupon.times_redeemed >= coupon.max_redemptions) return false;
  const restrictions = promo.restrictions || {};
  return !restrictions.first_time_transaction && restrictions.minimum_amount == null;
}

function appliquerRemiseParProduit(params, { ids, eligibles, code, mode, description, promotion }) {
  let montantRemise = 0;
  const lignes = params.line_items.map((ligne, index) => {
    if (!eligibles[index]) return ligne;
    const prix = ligne.price_data.unit_amount;
    const remise = Math.round(prix * 10 / 100);
    montantRemise += remise * ligne.quantity;
    const donnees = ligne.price_data.product_data;
    return {
      ...ligne,
      price_data: {
        ...ligne.price_data,
        unit_amount: prix - remise,
        product_data: { ...donnees, description: [donnees.description, description(ids[index])].filter(Boolean).join(" ") },
      },
    };
  });
  const metadataRemise = {
    codePromoLien: code,
    codePromoMode: mode,
    codePromoMontantCentimes: String(montantRemise),
    codePromoProduits: ids.filter((_, index) => eligibles[index]).join(",").slice(0, 500),
  };
  if (promotion) metadataRemise.codePromoPromotion = promotion;
  const suite = {
    ...params,
    line_items: lignes,
    allow_promotion_codes: false,
    metadata: { ...params.metadata, ...metadataRemise },
    payment_intent_data: {
      ...params.payment_intent_data,
      metadata: { ...params.payment_intent_data?.metadata, ...metadataRemise },
    },
  };
  delete suite.discounts;
  if (suite.after_expiration?.recovery) {
    suite.after_expiration = {
      ...suite.after_expiration,
      recovery: { ...suite.after_expiration.recovery, allow_promotion_codes: false },
    };
  }
  return suite;
}

async function appliquerCodePromoAuxProduits(params, { stripe, ids, codeDemande, dejaAcheteur, promoCadeauEleve, offre }) {
  const codeCadeau = codeCadeauEleve(codeDemande);
  if (codeCadeau) {
    return appliquerCodePromo(avecProduitCadeauEleve(params, PRODUITS[ids[0]], codeCadeau), {
      promo: promoCadeauEleve, codeDemande, dejaAcheteur,
    });
  }
  const code = codeDemande.toUpperCase();
  if (offre && (code === "MAJEURES10" || code === "CORRIGE10")) return params;
  if (code === "MAJEURES10") {
    const eligibles = ids.map((id) => /^(maj-|pack-majeures-)/.test(id));
    if (!eligibles.some(Boolean)) {
      return appliquerCodePromo(params, { promo: null, codeDemande: "", dejaAcheteur });
    }
    // Code appliqué par les liens de la boutique. Seules les lignes de majeures
    // et les packs de majeures bénéficient de la réduction dans un panier mixte.
    return appliquerRemiseParProduit(params, {
      ids, eligibles, code, mode: "prix-majeures",
      description: () => "Le prix comprend la réduction de 10 % du code MAJEURES10.",
    });
  }
  const codeCorrige = code === "CORRIGE10";
  const eligibles = ids.map(eligibleCorrige10);
  // Un code de corrigé mémorisé n'empêche jamais l'achat d'un autre format.
  if (codeCorrige && !eligibles.some(Boolean)) {
    return appliquerCodePromo(params, { promo: null, codeDemande: "", dejaAcheteur });
  }
  const promo = await chercherCodePromo(stripe, codeDemande);
  if (!codeCorrige || eligibles.every(Boolean)) {
    return appliquerCodePromo(params, { promo, codeDemande, dejaAcheteur });
  }
  if (!couponCorrigeUtilisable(promo)) {
    return appliquerCodePromo(params, { promo: null, codeDemande: "", dejaAcheteur });
  }
  return appliquerRemiseParProduit(params, {
    ids, eligibles, code, mode: "prix-recueils", promotion: promo.id,
    description: (id) => id === MAJEURES_CONTRATS_CORRIGE10
      ? "Le prix de ces majeures préparées comprend la réduction de 10 % du code CORRIGE10."
      : "Le prix inclut les 10 % de réduction du code CORRIGE10.",
  });
}

// Crée la session. Si Stripe refuse la remise (code expiré ou épuisé entre la
// recherche et la création), la session repart sans remise, avec le champ affiché.
// Parcours offre → commande (A5, 10/12/2026). Chaque ouverture de paiement est notée
// avec la page, l'emplacement du bouton et un identifiant anonyme de navigateur.
// Le relevé distingue ainsi les ouvertures répétées d'une même personne des abandons.
function lireVisiteur(valeur) {
  return typeof valeur === "string" && /^[a-z0-9]{8,40}$/i.test(valeur) ? valeur : null;
}

async function noterOuverture(session, champs) {
  if (!session || !session.id || champs.test) return;
  const { test, ...ligne } = champs;
  try {
    await Promise.race([
      inserer("ouvertures_paiement", { session_id: session.id, montant_centimes: session.amount_total ?? null, ...ligne }),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch (e) {
    console.error("create-checkout ouverture non notée:", e.message);
  }
}

async function creerSessionAvecRepli(stripe, params, cle, offre) {
  const creerAvecOffre = (parametres = params) => {
    const parametresOffre = avecPrixOffrePartiels(parametres, offre);
    const variante = parametresOffre.discounts ? "" : "-prix-ronds";
    return stripe.checkout.sessions.create(
      avecImagesProduits(parametresOffre),
      { idempotencyKey: `${cle}-${offre.id}${variante}`, timeout: 12000, maxNetworkRetries: 0 }
    );
  };
  if (!params.discounts) {
    if (offre) return creerAvecOffre();
    return stripe.checkout.sessions.create(avecImagesProduits(params), { idempotencyKey: cle, timeout: 12000, maxNetworkRetries: 0 });
  }
  try {
    const session = await stripe.checkout.sessions.create(avecImagesProduits(params), { idempotencyKey: `${cle}-remise`, timeout: 12000, maxNetworkRetries: 0 });
    if (CODE_CADEAU_15.test(params.metadata?.codePromoLien) && session.amount_total !== 0) {
      throw new Error("Une commande cadeau de 15 euros doit avoir un total nul");
    }
    return session;
  } catch (e) {
    if (!e || e.type !== "StripeInvalidRequestError") throw e;
    if (codeCadeauEleve(params.metadata?.codePromoLien)) throw e;
    if (offre) {
      const metadata = { ...params.metadata };
      delete metadata.codePromoLien;
      return creerAvecOffre({ ...params, metadata });
    }
    console.error("create-checkout remise refusée, repli sur le champ code promo", {
      stripeCode: e.code ? e.code : "inconnu",
      stripeMessage: typeof e.message === "string" ? e.message.slice(0, 200) : "",
    });
    const repli = { ...params, allow_promotion_codes: true };
    delete repli.discounts;
    if (repli.metadata) {
      repli.metadata = { ...repli.metadata };
      delete repli.metadata.codePromoLien;
    }
    if (repli.after_expiration && repli.after_expiration.recovery) {
      repli.after_expiration = {
        ...repli.after_expiration,
        recovery: { ...repli.after_expiration.recovery, allow_promotion_codes: true },
      };
    }
    return stripe.checkout.sessions.create(avecImagesProduits(repli), { idempotencyKey: `${cle}-repli`, timeout: 12000, maxNetworkRetries: 0 });
  }
}


function lireAttemptId(valeur) {
  return typeof valeur === "string" && /^[a-zA-Z0-9_-]{16,80}$/.test(valeur.trim()) ? valeur.trim() : null;
}

function normaliserAttemptId(valeur) {
  return lireAttemptId(valeur) || crypto.randomUUID();
}

async function noterTentative(corps, attemptId, { refusCadeau = null, cadeauEcarte = false } = {}) {
  if (!lireAttemptId(corps.attemptId) || typeof corps.pageActuelle !== "string") return;
  const page = corps.pageActuelle.trim().replace(/^\//, "").split("#")[0] || "index.html";
  if (page.length > 200 || !/^[a-z0-9/_-]+\.html$/i.test(page)) return;
  const panier = Array.isArray(corps.produitIds);
  const ids = panier ? corps.produitIds : [corps.produitId, corps.bumpId];
  const produits = [...new Set(ids.filter(id => typeof id === "string").map(id => id.trim()))]
    .filter(id => Object.hasOwn(PRODUITS, id));
  if (!produits.length) return;
  const reprise = lireAttemptId(corps.repriseCadeau?.tentativeInitiale);
  const emplacement = typeof corps.emplacement === "string" && /^[a-z0-9-]{1,30}$/.test(corps.emplacement)
    ? corps.emplacement : null;

  try {
    await insererSiAbsent("tentatives_paiement", {
      attempt_id: attemptId,
      reprise_de: reprise === attemptId ? null : reprise,
      page,
      emplacement: panier ? "panier" : emplacement,
      produit_ids: produits,
      motif_refus_cadeau: refusCadeau,
      cadeau_ecarte: cadeauEcarte,
      test_interne: corps.internalTest === true,
    }, "attempt_id", { signal: AbortSignal.timeout(800) });
  } catch (e) {
    console.error("create-checkout suivi de la tentative indisponible:", e?.name || "Error");
  }
}

function normaliserAttemptTimestamp(valeur) {
  const maintenant = Math.floor(Date.now() / 1000);
  const timestamp = Number(valeur);
  if (Number.isInteger(timestamp) && timestamp >= maintenant - 600 && timestamp <= maintenant + 60) {
    return timestamp;
  }
  return maintenant;
}

// Relance de panier (décision de Julien du 15/10/2026). Les 13 derniers abandons
// réels n'avaient aucune adresse : l'étudiant quittait Stripe avant de la taper.
// Le site demande donc l'adresse juste avant la redirection, avec une case non
// cochée pour accepter le rappel. L'adresse préremplit Stripe ; l'accord est
// gardé en metadata et lu par api/_relance-diagnostic.js.
// Un essai réel reste possible en mode test interne, uniquement vers l'adresse
// de Julien : la session expire alors à 31 minutes, le minimum de Stripe.
const EMAIL_ESSAI_RELANCE = "julien.prof1@gmail.com";
const EMAIL_VALIDE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function lireEmailAchat(valeur) {
  if (typeof valeur !== "string") return "";
  const email = valeur.trim().toLowerCase().slice(0, 200);
  return EMAIL_VALIDE.test(email) ? email : "";
}

function reglerRelance(params, { emailAchat, accordRelance, internalTest, contientStage, emailContact }) {
  const suite = { ...params, metadata: { ...params.metadata } };
  if (emailAchat && !suite.customer_email) suite.customer_email = emailAchat;
  const accord = !!(accordRelance && emailAchat);
  if (accord) suite.metadata.accordRelance = "1";
  // Adresse donnée plus tôt dans un formulaire du site qui annonce les emails de
  // Trajectoire Droit (cookie signé, voir _contact-relance.js). Elle reste dans les
  // métadonnées : la page Stripe ne change pas (décision de Julien du 08/12/2026).
  if (!accord && !internalTest && emailContact && suite.metadata.reminderPlan === "h1-h24-v1") {
    suite.metadata.relanceEmail = emailContact;
    suite.metadata.relanceSource = "formulaire";
    suite.metadata.accordRelance = "1";
  }
  const essai = internalTest && accord && emailAchat === EMAIL_ESSAI_RELANCE && !contientStage;
  if (essai) {
    suite.metadata.relanceTest = "1";
    suite.metadata.reminderPlan = "h1-h24-v1";
    suite.expires_at = Math.floor(Date.now() / 1000) + 31 * 60;
    suite.after_expiration = { recovery: { enabled: true, allow_promotion_codes: true } };
  }
  return suite;
}

async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "https://trajectoiredroit.com");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") { res.status(200).end(); return; }
  if (req.method !== "POST") { res.status(405).json({ erreur: "Méthode non autorisée", code: "methode_non_autorisee" }); return; }

  let corps = req.body;
  if (typeof corps === "string") { try { corps = JSON.parse(corps); } catch { corps = {}; } }
  corps = corps || {};

  const offre = offrePartielsActive();
  const attemptId = normaliserAttemptId(corps.attemptId);
  let cadeauEleve = lireCadeauEleve(corps, PRODUITS, offre);
  // Un cadeau déjà utilisé reste 30 jours dans le navigateur. Il est alors ignoré,
  // sinon il bloquerait tous les achats suivants (23/12/2026).
  if (cadeauEleve && !cadeauEleve.ignorerCode && corps.codeMemorise === true && process.env.STRIPE_SECRET_KEY
    && await cadeauEpuise(creerClientStripe(process.env.STRIPE_SECRET_KEY), codeCadeauEleve(corps.code))) {
    cadeauEleve = { ignorerCode: true };
  }
  if (cadeauEleve?.erreur) {
    await noterTentative(corps, attemptId, { refusCadeau: cadeauEleve.code });
    res.status(400).json(cadeauEleve);
    return;
  }

  if (corps.mode === "subscription" || corps.type === "portalis_recharge" || corps.type === "portal") {
    res.setHeader("Cache-Control", "no-store");
    await require("./_portalis-checkout").checkout(req, res, corps);
    return;
  }

  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    await noterTentative(corps, attemptId);
    res.status(500).json({ erreur: "Configuration Stripe manquante", code: "configuration" });
    return;
  }
  const stripe = creerClientStripe(stripeKey);
  const cadeauEcarte = cadeauEleve?.ignorerCode === true;
  const promoCadeauEleve = cadeauEleve && !cadeauEcarte ? await chercherCodePromo(stripe, cadeauEleve.code) : null;
  if (cadeauEleve && !cadeauEcarte && !promoCadeauEleve) {
    await noterTentative(corps, attemptId, { refusCadeau: "cadeau_indisponible" });
    res.status(400).json({ erreur: `Le code ${cadeauEleve.code} est épuisé ou indisponible.`, code: "cadeau_indisponible" });
    return;
  }
  const suivi = noterTentative(corps, attemptId, { cadeauEcarte });
  const achat = cadeauEcarte ? { ...corps, code: "" } : corps;
  try {
    await creerPaiement(req, res, achat, { stripe, stripeKey, offre, attemptId, promoCadeauEleve });
  } finally {
    await suivi;
  }
}

function adresseAnnulation(origin, page, retour) {
  const [chemin, ancre] = (page || "formations.html").split("#");
  const repere = retour ? "?retour_tjd=" + encodeURIComponent(retour) : "";
  return origin + "/" + chemin + repere + (ancre ? "#" + ancre : "");
}

async function creerPaiement(req, res, corps, { stripe, stripeKey, offre, attemptId, promoCadeauEleve }) {
  const attemptTimestamp = normaliserAttemptTimestamp(corps.attemptCreatedAt);

  const origin = "https://trajectoiredroit.com";

  // Panier multi-produits (chantier 5.12, ajouté le 21/09/2026). Reçoit { produitIds: [...] }
  // au lieu de { produitId, bumpId? }. Reste une branche séparée, retournée avant la validation
  // du produit unique ci-dessous, pour ne rien changer au flux existant à 1 (ou 2 avec bump)
  // produit qui gère l'essentiel des ventes aujourd'hui.
  if (Array.isArray(corps.produitIds)) {
    const idsBrut = corps.produitIds
      .filter((v) => typeof v === "string" && v.trim())
      .map((v) => v.trim());
    const idsUniques = [...new Set(idsBrut)];
    const produitIdsIndisponibles = idsUniques.filter((id) => PRODUITS[id]?.venteSuspendue);
    if (produitIdsIndisponibles.length) {
      res.status(400).json({ erreur: "Produit indisponible", code: "produit_indisponible", produitIdsIndisponibles });
      return;
    }
    // Le stage de méthode reste hors panier : places limitées et datées, formulaire
    // d'inscription dédié (nom, WhatsApp, niveau) qui n'a pas sa place dans un achat groupé.
    const produitsPanier = idsUniques
      .map((id) => ({ id, produit: PRODUITS[id] }))
      .filter((p) => p.produit && p.id !== "stage-methode");

    if (!produitsPanier.length) {
      res.status(400).json({ erreur: "Panier vide ou produits inconnus", code: "panier_invalide" });
      return;
    }

    const fbpPanier = typeof corps.fbp === "string" ? corps.fbp.trim() : "";
    const fbcPanier = typeof corps.fbc === "string" ? corps.fbc.trim() : "";
    const consentMarketingPanier = corps.consentMarketing === true;
    const tronquerPanier = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const landingPagePanier = tronquerPanier(corps.landingPage, 200);
    const referrerPanier = tronquerPanier(corps.referrer, 200);
    const pageActuelleBrutePanier = tronquerPanier(corps.pageActuelle, 200);
    const pageActuellePanier = /^[a-z0-9/_-]+\.html(#[a-z0-9_-]+)?$/i.test(pageActuelleBrutePanier)
      ? pageActuelleBrutePanier
      : "";
    const utmSourcePanier = tronquerPanier(corps.utm_source, 100);
    const utmMediumPanier = tronquerPanier(corps.utm_medium, 100);
    const utmCampaignPanier = tronquerPanier(corps.utm_campaign, 100);
    const utmContentPanier = tronquerPanier(corps.utm_content, 100);
    const deviceTypePanier = ["mobile", "tablette", "ordinateur"].includes(corps.deviceType)
      ? corps.deviceType
      : "inconnu";
    const viewportPanier = /^\d{2,5}x\d{2,5}$/.test(tronquerPanier(corps.viewport, 20))
      ? tronquerPanier(corps.viewport, 20)
      : "inconnu";
    const internalTestPanier = corps.internalTest === true;
    // Un appel sans page ni appareil ne vient pas d'un bouton du site (script, test curl).
    // Il ne doit ni compter comme un panier abandonné ni recevoir de relance (13/12/2026).
    const appelDirectPanier = !internalTestPanier && !pageActuellePanier && deviceTypePanier === "inconnu";
    const idsAchetesPanier = produitsPanier.map((p) => p.id);

    const paramsPanier = {
      line_items: produitsPanier.map(({ produit }) => ({
        price_data: {
          currency: "eur",
          unit_amount: produit.prix,
          product_data: donneesProduit(produit, false),
        },
        quantity: 1,
      })),
      custom_text: avecGarantie({ submit: { message: messagePaiement(produitsPanier.map(({ produit }) => produit)) } }),
      mode: "payment",
      locale: "fr",
      wallet_options: { link: { display: "never" } },
      allow_promotion_codes: false,
      success_url: `${origin}/merci-achat.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: adresseAnnulation(origin, pageActuellePanier, corps.retourPanier === true ? "panier" : null),
      expires_at: attemptTimestamp + 3600,
      metadata: {
        ...attributionAtelier(corps),
        produitIds: idsAchetesPanier.join(","),
        attemptId,
        source: internalTestPanier ? "test_interne" : appelDirectPanier ? "appel_direct" : "site",
        currentPage: pageActuellePanier || "formations.html",
        deviceType: deviceTypePanier,
        viewport: viewportPanier,
        internalTest: internalTestPanier ? "1" : "0",
        ...(!internalTestPanier && ["fiche", "majeures"].includes(corps.essaiDol) ? { essaiDol: corps.essaiDol } : {}),
        reminderPlan: internalTestPanier || appelDirectPanier ? "none" : "h1-h24-v1",
        panier: "1",
      },
      payment_intent_data: {
        metadata: { produitIds: idsAchetesPanier.join(","), ...(internalTestPanier ? { internalTest: "1" } : {}) },
      },
      branding_settings: {
        display_name: "Trajectoire Droit",
        icon: { type: "url", url: `${origin}/assets/logo-tjd-mark.png` },
        background_color: "#ffffff",
        button_color: "#1A2851",
        border_style: "rounded",
        font_family: "pt_serif",
      },
      integration_identifier: INTEGRATION_IDS.checkout,
    };
    if (!internalTestPanier) {
      paramsPanier.after_expiration = { recovery: { enabled: true, allow_promotion_codes: true } };
    }
    if (consentMarketingPanier) {
      paramsPanier.metadata.consentMarketing = "1";
      if (fbpPanier) paramsPanier.metadata.fbp = fbpPanier;
      if (fbcPanier) paramsPanier.metadata.fbc = fbcPanier;
    }
    if (landingPagePanier) paramsPanier.metadata.landingPage = landingPagePanier;
    if (referrerPanier) paramsPanier.metadata.referrer = referrerPanier;
    if (utmSourcePanier) paramsPanier.metadata.utmSource = utmSourcePanier;
    if (utmMediumPanier) paramsPanier.metadata.utmMedium = utmMediumPanier;
    if (utmCampaignPanier) paramsPanier.metadata.utmCampaign = utmCampaignPanier;
    if (utmContentPanier) paramsPanier.metadata.utmContent = utmContentPanier;

    const paramsPanierRelance = reglerRelance(paramsPanier, {
      emailAchat: lireEmailAchat(corps.emailAchat),
      accordRelance: corps.accordRelance === true,
      internalTest: internalTestPanier,
      contientStage: false,
      emailContact: lireEmailContact(req),
    });
    const codeDemandePanier = lireCodePromo(corps.code);
    const paramsPanierFinaux = await appliquerCodePromoAuxProduits(paramsPanierRelance, {
      stripe,
      ids: idsAchetesPanier,
      codeDemande: codeDemandePanier,
      dejaAcheteur: corps.dejaAcheteur === true,
      promoCadeauEleve,
      offre,
    });

    try {
      const sessionPanier = await creerSessionAvecRepli(stripe, paramsPanierFinaux, `checkout-panier-${attemptId}`, offre);
      await noterOuverture(sessionPanier, {
        test: internalTestPanier,
        attempt_id: attemptId,
        visiteur: lireVisiteur(corps.visiteur),
        produit_ids: idsAchetesPanier,
        page: pageActuellePanier || null,
        emplacement: "panier",
        appareil: deviceTypePanier || null,
        code_demande: !!corps.code,
        panier: true,
      });
      require("./_reprise-paiement").autoriserReprise(res, sessionPanier, stripeKey);
      res.status(200).json({
        url: sessionPanier.url,
        sessionId: sessionPanier.id,
        attemptId,
        attemptCreatedAt: attemptTimestamp,
      });
    } catch (e) {
      console.error("create-checkout (panier) erreur Stripe", {
        attemptId,
        produits: idsAchetesPanier.join(","),
        stripeCode: e && e.code ? e.code : "inconnu",
        stripeType: e && e.type ? e.type : "inconnu",
      });
      res.status(502).json({ erreur: "Erreur Stripe", code: "stripe" });
    }
    return;
  }

  const produitId = typeof corps.produitId === "string" ? corps.produitId.trim() : "";
  const bumpId = typeof corps.bumpId === "string" ? corps.bumpId.trim() : "";
  const fbp = typeof corps.fbp === "string" ? corps.fbp.trim() : "";
  const fbc = typeof corps.fbc === "string" ? corps.fbc.trim() : "";
  const consentMarketing = corps.consentMarketing === true;

  // Attribution (page d'origine, referrer, UTM) : simple texte affiché nulle part,
  // uniquement écrit en metadata Stripe puis dans Supabase par le webhook, tronqué
  // par sécurité même si aucun de ces champs n'est jamais interprété comme du code.
  const tronquer = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const landingPage = tronquer(corps.landingPage, 200);
  const referrer = tronquer(corps.referrer, 200);
  // Chemin relatif uniquement (lettres/chiffres/tirets/slash/point/ancre) : jamais une URL
  // absolue, pour ne pas transformer cancel_url en redirection ouverte vers un autre domaine.
  const pageActuelleBrute = tronquer(corps.pageActuelle, 200);
  const pageAccueilPack = /^#pack-ultra(?:-l[123]-s[12]|-detail-l[123]-s[12])?$/.test(pageActuelleBrute);
  const pageActuelle = pageAccueilPack || /^[a-z0-9/_-]+\.html(#[a-z0-9_-]+)?$/i.test(pageActuelleBrute)
    ? pageActuelleBrute : "";
  const utmSource = tronquer(corps.utm_source, 100);
  const utmMedium = tronquer(corps.utm_medium, 100);
  const utmCampaign = tronquer(corps.utm_campaign, 100);
  const utmContent = tronquer(corps.utm_content, 100);
  const deviceType = ["mobile", "tablette", "ordinateur"].includes(corps.deviceType)
    ? corps.deviceType
    : "inconnu";
  const emplacement = /^[a-z0-9-]{1,30}$/.test(tronquer(corps.emplacement, 30))
    ? tronquer(corps.emplacement, 30)
    : "inconnu";
  const viewport = /^\d{2,5}x\d{2,5}$/.test(tronquer(corps.viewport, 20))
    ? tronquer(corps.viewport, 20)
    : "inconnu";
  const internalTest = corps.internalTest === true;
  // Même repérage des appels directs que pour le panier (13/12/2026).
  const appelDirect = !internalTest && !pageActuelle && deviceType === "inconnu";

  const produit = PRODUITS[produitId];
  if (!produit) {
    res.status(400).json({ erreur: "Produit inconnu", code: "produit_inconnu" });
    return;
  }
  if (produit.venteSuspendue) {
    res.status(400).json({ erreur: "Produit indisponible", code: "produit_indisponible" });
    return;
  }

  // Le stage de méthode est une session datée à 18 places, pas un PDF en stock illimité :
  // on compte les achats déjà enregistrés pour ne jamais vendre une place qui n'existe pas.
  const LIMITE_PLACES_STAGE = 18;
  if (produitId === "stage-methode") {
    try {
      const dejaInscrits = await selectionner("achats", `produit_ids=cs.${encodeURIComponent("{stage-methode}")}&select=id`);
      if (dejaInscrits.length >= LIMITE_PLACES_STAGE) {
        res.status(409).json({ erreur: "Stage complet", code: "stage_complet", complet: true });
        return;
      }
    } catch (e) {
      console.error("create-checkout (stage) erreur vérification places:", e.message);
      // Non bloquant : une panne de lecture Supabase ne doit pas empêcher une vente légitime.
    }
  }

  const bump = bumpId && bumpId !== produitId ? PRODUITS[bumpId] : null;
  if (bump?.venteSuspendue) {
    res.status(400).json({ erreur: "Produit indisponible", code: "produit_indisponible" });
    return;
  }

  // Pack Ultra offert par un parent (parents.html) : l'étudiant reçoit le pack,
  // le parent la confirmation. Réservé aux Packs Ultra achetés seuls.
  const cadeau = lireCadeauFormulaire(corps);
  if (cadeau && cadeau.erreur) {
    res.status(400).json({ erreur: "Adresse email de l'étudiant invalide", code: cadeau.erreur });
    return;
  }
  if (cadeau && (!produitId.startsWith("pack-ultra-") || bump)) {
    res.status(400).json({ erreur: "Cadeau réservé aux Packs Ultra", code: "cadeau_indisponible" });
    return;
  }
  const idsAchetes = bump ? [produitId, bumpId] : [produitId];

  // Déduction du premier achat sur le pack de la matière (test A4, 10/12/2026).
  // Réservée à l'acheteur connecté dans Mon compte, sans code promo ni échéances.
  let deductionPack = null;
  let emailDeduction = "";
  if (corps.deductionPack === true) {
    if (bump || cadeau || corps.echeances != null) {
      res.status(400).json({ erreur: "Déduction indisponible", code: "deduction_indisponible" });
      return;
    }
    const jeton = typeof corps.accessToken === "string" ? corps.accessToken.trim() : "";
    let utilisateur = null;
    try {
      utilisateur = jeton ? await utilisateurDepuisJWT(jeton) : null;
    } catch (e) {
      console.error("create-checkout (déduction) erreur JWT:", e.message);
    }
    if (!utilisateur || !utilisateur.email) {
      res.status(401).json({ erreur: "Session invalide", code: "session_invalide" });
      return;
    }
    try {
      const lignes = await selectionner(
        "achats",
        `email=eq.${encodeURIComponent(utilisateur.email)}&select=produit_ids,montant,session_id`
      );
      deductionPack = calculerDeduction(produitId, lignes);
    } catch (e) {
      console.error("create-checkout (déduction) erreur Supabase:", e.message);
      res.status(500).json({ erreur: "Erreur interne", code: "interne" });
      return;
    }
    if (!deductionPack) {
      res.status(400).json({ erreur: "Déduction indisponible", code: "deduction_indisponible" });
      return;
    }
    emailDeduction = utilisateur.email;
  }
  const contientStage = idsAchetes.includes("stage-methode");
  const autoriserRelance = !internalTest && !appelDirect && !contientStage;
  const pageSucces = produitId === "stage-methode" ? "merci-stage.html" : "merci-achat.html";

  const params = {
    // Pas de payment_method_types forcé : Stripe active les moyens de paiement
    // dynamiques du dashboard (carte, Link, Apple Pay, Google Pay, PayPal si activé),
    // essentiels pour des étudiants qui n'ont pas toujours de CB à leur nom.
    line_items: [{
      price_data: {
        currency: "eur",
        unit_amount: produit.prix,
        product_data: donneesProduit(produit, produitId === "stage-methode"),
      },
      quantity: 1,
    }],
    mode: "payment",
    locale: "fr",
    wallet_options: { link: { display: "never" } },
    // Champ code promo masqué par défaut, ouvert plus bas selon le lien et l'historique
    // d'achat. Le stage reste exclu, car il correspond à une place limitée dans une
    // session datée.
    allow_promotion_codes: false,
    success_url: `${origin}/${pageSucces}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: adresseAnnulation(origin, pageActuelle, pageActuelle && Number.isInteger(corps.rangOffre)
      && corps.rangOffre >= 0 && corps.rangOffre < 10000 ? corps.rangOffre + "-" + produitId : null),
    // L'expiration à H+1 déclenche le webhook de panier abandonné. Stripe fournit
    // alors son lien de récupération natif et le webhook programme les deux rappels.
    expires_at: attemptTimestamp + 3600,
    ...(contientStage ? {} : {
      custom_text: { submit: { message: messagePaiement(bump ? [produit, bump] : [produit]) } },
    }),
    metadata: {
      ...attributionAtelier(corps),
      produitIds: idsAchetes.join(","),
      attemptId,
      source: internalTest ? "test_interne" : appelDirect ? "appel_direct" : "site",
      currentPage: pageActuelle || "formations.html",
      deviceType,
      viewport,
      emplacement,
      internalTest: internalTest ? "1" : "0",
      ...(!internalTest && ["fiche", "majeures"].includes(corps.essaiDol) ? { essaiDol: corps.essaiDol } : {}),
      reminderPlan: autoriserRelance ? "h1-h24-v1" : "none",
    },
    payment_intent_data: {
      metadata: { produitIds: idsAchetes.join(","), ...(internalTest ? { internalTest: "1" } : {}) },
    },
    branding_settings: {
      display_name: "Trajectoire Droit",
      icon: { type: "url", url: `${origin}/assets/logo-tjd-mark.png` },
      background_color: "#ffffff",
      button_color: "#1A2851",
      border_style: "rounded",
      font_family: "pt_serif",
    },
    integration_identifier: INTEGRATION_IDS.checkout,
  };

  if (deductionPack) {
    const euros = (c) => (c / 100).toFixed(2).replace(".", ",") + " €";
    params.line_items[0].price_data.unit_amount = deductionPack.prixFinal;
    params.line_items[0].price_data.product_data = {
      ...params.line_items[0].price_data.product_data,
      description: [
        params.line_items[0].price_data.product_data.description,
        `Le pack coûte ${euros(deductionPack.prixPack)}. Les ${euros(deductionPack.deduction)} déjà payés pour ${deductionPack.produitsDeduits.map((p) => p.nom).join(" et ")} sont déduits.`,
      ].filter(Boolean).join(" "),
    };
    params.customer_email = emailDeduction;
    params.metadata.deductionPack = produitId;
    params.metadata.deductionCentimes = String(deductionPack.deduction);
    params.metadata.emplacement = "mon-compte-deduction";
    // Copié sur le paiement pour que le suivi des rachats à 30 jours du pilotage le retrouve (13/12/2026).
    params.payment_intent_data.metadata.deductionPack = produitId;
  }

  // Stripe génère à l'expiration un lien de récupération sécurisé, valable
  // 30 jours. Les stages datés et les tests internes restent exclus. Le lien de
  // récupération garde le champ code promo, comme avant le 10/10/2026.
  if (autoriserRelance) {
    params.after_expiration = {
      recovery: {
        enabled: true,
        allow_promotion_codes: true,
      },
    };
  }

  if (consentMarketing) {
    params.metadata.consentMarketing = "1";
    if (fbp) params.metadata.fbp = fbp;
    if (fbc) params.metadata.fbc = fbc;
  }

  if (landingPage) params.metadata.landingPage = landingPage;
  if (referrer) params.metadata.referrer = referrer;
  if (utmSource) params.metadata.utmSource = utmSource;
  if (utmMedium) params.metadata.utmMedium = utmMedium;
  if (utmCampaign) params.metadata.utmCampaign = utmCampaign;
  if (utmContent) params.metadata.utmContent = utmContent;

  // Champs du formulaire d'inscription au stage (remplace l'ancien flux /api/contact,
  // qui envoyait ces infos par email sans jamais déclencher de paiement) : transmis en
  // metadata Stripe pour que stripe-webhook.js confirme l'inscription et prévienne Julien.
  if (produitId === "stage-methode") {
    const nomInscrit = tronquer(corps.nom, 120);
    const emailInscrit = tronquer(corps.email, 200);
    const whatsapp = tronquer(corps.whatsapp, 40);
    const niveau = tronquer(corps.niveau, 40);
    const messageInscrit = tronquer(corps.message, 500);
    if (nomInscrit) params.metadata.nom = nomInscrit;
    if (whatsapp) params.metadata.whatsapp = whatsapp;
    if (niveau) params.metadata.niveau = niveau;
    if (messageInscrit) params.metadata.message = messageInscrit;
    // Pré-remplit l'email sur la page Stripe Checkout, déjà saisi dans le formulaire :
    // évite de le faire retaper, sans jamais faire confiance à une entrée non validée.
    if (emailInscrit && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInscrit)) {
      params.customer_email = emailInscrit;
    }
  }

  if (bump) {
    params.line_items.push({
      price_data: {
        currency: "eur",
        unit_amount: bump.prix,
        product_data: donneesProduit(bump, bumpId === "stage-methode"),
      },
      quantity: 1,
    });
  }

  // Les produits du catalogue fixent les échéances possibles en achat direct.
  const nombreEcheances = bump ? null : nombreEcheancesValide(produitId, produit, corps.echeances);
  if (produit.echeancesAutorisees && corps.echeances != null && !nombreEcheances) {
    res.status(400).json({ erreur: "Mode de paiement indisponible", code: "echeances_indisponibles" });
    return;
  }
  const offreAchat = contientStage || deductionPack ? null : offre;
  const offreEcheances = nombreEcheances ? offreAchat : null;
  const produitEcheances = offreEcheances ? { ...produit, prix: prixOffrePartiels(produit.prix, offreEcheances) } : produit;
  const paramsEcheances = nombreEcheances ? versCheckoutEcheances(params, produitEcheances, nombreEcheances) : params;
  const paramsFinaux = cadeau
    ? appliquerCadeauCheckout(
      paramsEcheances,
      produitEcheances,
      cadeau,
      nombreEcheances,
      nombreEcheances ? montantEcheance(produitEcheances.prix, nombreEcheances) : 0
    )
    : paramsEcheances;
  const cleBase = nombreEcheances ? `checkout-${attemptId}-x${nombreEcheances}` : `checkout-${attemptId}`;
  const cleDestinataire = cadeau ? `${cleBase}-cadeau` : cleBase;
  const varianteOffre = offreEcheances?.prix_ronds_centimes?.[produit.prix] != null ? "-prix-ronds" : "";
  const cleIdempotence = offreEcheances ? `${cleDestinataire}-${offreEcheances.id}${varianteOffre}` : cleDestinataire;

  // Le paiement en plusieurs fois garde son champ fermé (un code ne réduirait que la
  // première échéance) et le stage n'accepte aucun code. Le cadeau d'un parent
  // garde son propre message, sans la garantie rédigée pour l'étudiant.
  let paramsSession = paramsFinaux;
  if (!contientStage && !cadeau) {
    paramsSession = reglerRelance(paramsSession, {
      emailAchat: lireEmailAchat(corps.emailAchat),
      accordRelance: corps.accordRelance === true,
      internalTest,
      contientStage: contientStage || !!nombreEcheances,
      emailContact: lireEmailContact(req),
    });
  }
  if (!contientStage && !nombreEcheances && !deductionPack) {
    const codeDemande = lireCodePromo(corps.code);
    paramsSession = await appliquerCodePromoAuxProduits(paramsSession, {
      stripe,
      ids: idsAchetes,
      codeDemande,
      dejaAcheteur: corps.dejaAcheteur === true,
      promoCadeauEleve,
      offre: offreAchat,
    });
  }
  if (offreEcheances) paramsSession = bornerSessionOffrePartiels(paramsSession, offreEcheances);
  if (!contientStage && !cadeau) {
    paramsSession = { ...paramsSession, custom_text: avecGarantie(paramsSession.custom_text) };
  }

  try {
    const sessionCheckout = await creerSessionAvecRepli(stripe, paramsSession, cleIdempotence, nombreEcheances ? null : offreAchat);
    await noterOuverture(sessionCheckout, {
      test: internalTest,
      attempt_id: attemptId,
      visiteur: lireVisiteur(corps.visiteur),
      produit_ids: idsAchetes,
      page: pageActuelle || null,
      emplacement: (paramsSession.metadata && paramsSession.metadata.emplacement) || emplacement || null,
      appareil: deviceType || null,
      code_demande: !!corps.code,
      panier: false,
    });
    require("./_reprise-paiement").autoriserReprise(res, sessionCheckout, stripeKey);
    res.status(200).json({
      url: sessionCheckout.url,
      sessionId: sessionCheckout.id,
      attemptId,
      attemptCreatedAt: attemptTimestamp,
    });
  } catch (e) {
    console.error("create-checkout erreur Stripe", {
      attemptId,
      produitId,
      stripeCode: e && e.code ? e.code : "inconnu",
      stripeType: e && e.type ? e.type : "inconnu",
    });
    res.status(502).json({ erreur: "Erreur Stripe", code: "stripe" });
  }
}

module.exports = handler;
module.exports._test = {
  normaliserAttemptId,
  normaliserAttemptTimestamp,
  lireCodePromo,
  appliquerCodePromo,
  TEXTE_GARANTIE,
  lireEmailAchat,
  reglerRelance,
  EMAIL_ESSAI_RELANCE,
};
