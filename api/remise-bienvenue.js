// Brevo appelle cette route juste avant le dernier mail de bienvenue.
const { createHash, createHmac, timingSafeEqual } = require("node:crypto");
const { creerClientStripe } = require("./_stripe");
const { COUPON_REMISE_POST_ACHAT } = require("./_remise-post-achat");

const LISTE_BIENVENUE = 3;
// 13/12/2026 : Julien arrête les codes BIENVENUE (165 émis, aucun utilisé). Plus aucun
// code n'est créé. Les codes déjà envoyés restent valables, pour qu'aucun étudiant qui
// a reçu le mail ne tombe sur un code refusé.
const EMISSION_BIENVENUE = false;
const SOURCES_SANS_CODE = new Set(["corrige-offert", "corrige-exercice", "fiche-arret"]);
const FORMAT_FIN = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

function authentifier(req) {
  const attendu = process.env.BREVO_BIENVENUE_EMPREINTE;
  const token = /^Bearer ([a-f0-9]{64})$/i.exec(req.headers.authorization || "")?.[1];
  if (!token || !/^[a-f0-9]{64}$/i.test(attendu || "")) return null;
  const empreinte = createHash("sha256").update(token).digest();
  return timingSafeEqual(empreinte, Buffer.from(attendu, "hex")) ? token : null;
}

async function brevo(identifiant, options = {}) {
  const resultat = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(identifiant)}`, {
    ...options,
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!resultat.ok) throw new Error(`Brevo contacts HTTP ${resultat.status}`);
  return resultat.status === 204 ? null : resultat.json();
}

async function retrouverOuCreerCode(stripe, id, token) {
  const suffixe = createHmac("sha256", token).update(`bienvenue:${id}`).digest("hex").slice(0, 20);
  const code = `BIENVENUE-${suffixe.toUpperCase()}`;
  const chercher = async () => (await stripe.promotionCodes.list({ code, limit: 1 })).data[0];
  const existant = await chercher();
  if (existant) return existant;

  const coupon = await stripe.coupons.retrieve(COUPON_REMISE_POST_ACHAT);
  if (!coupon.valid || coupon.percent_off !== 15 || coupon.redeem_by || coupon.applies_to?.products?.length) {
    throw new Error("Coupon de bienvenue indisponible");
  }
  try {
    return await stripe.promotionCodes.create({
      code,
      promotion: { type: "coupon", coupon: coupon.id },
      metadata: { campaign: "brevo-bienvenue" },
    }, { idempotencyKey: `brevo-${code}` });
  } catch (erreur) {
    // Une seconde livraison du même appel réutilise le code et sa date limite.
    const creeEntreTemps = await chercher();
    if (creeEntreTemps) return creeEntreTemps;
    throw erreur;
  }
}

module.exports = async function remiseBienvenue(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const token = authentifier(req);
  if (!token) return res.status(401).end();

  let donnees;
  try {
    donnees = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  } catch {
    return res.status(400).end();
  }
  const identifiant = donnees?.contact?.id ?? donnees?.contact_id ?? donnees?.contactId
    ?? donnees?.contact?.email ?? donnees?.email ?? donnees?.id;
  if (!/^(?:[1-9][0-9]{0,14}|[^\s@/]+@[^\s@/]+\.[^\s@/]+)$/.test(String(identifiant || ""))) {
    return res.status(400).end();
  }
  try {
    const contact = await brevo(identifiant);
    if (!contact?.id || contact.emailBlacklisted || !contact.listIds?.includes(LISTE_BIENVENUE)) {
      return res.status(204).end();
    }
    // Contacts arrivés par un document offert : pas de code BIENVENUE (C40, 23/11/2026).
    // Leurs 112 codes envoyés n'ont jamais servi. Le PDF, le mail J+0 et la relance J+3
    // leur donnent à la place le lien direct vers le produit de la même matière.
    if (!EMISSION_BIENVENUE || SOURCES_SANS_CODE.has(contact.attributes?.SOURCE)) {
      if (contact.attributes?.BIENVENUE_CODE) {
        await brevo(contact.id, { method: "PUT", body: JSON.stringify({ attributes: { BIENVENUE_CODE: "", BIENVENUE_FIN: "" } }) });
      }
      return res.status(204).end();
    }
    const stripe = creerClientStripe(process.env.STRIPE_SECRET_KEY);
    const promo = await retrouverOuCreerCode(stripe, contact.id, token);
    const utilisable = promo.active && (!promo.expires_at || promo.expires_at > Math.floor(Date.now() / 1000));
    await brevo(contact.id, {
      method: "PUT",
      body: JSON.stringify({ attributes: {
        BIENVENUE_CODE: utilisable ? promo.code : "",
        BIENVENUE_FIN: utilisable && promo.expires_at ? FORMAT_FIN.format(promo.expires_at * 1000) : "",
      } }),
    });
    return res.status(204).end();
  } catch (erreur) {
    console.error("remise-bienvenue", { code: erreur.code || erreur.name });
    return res.status(502).end();
  }
};
