// Adresse retenue pour la relance de panier, sans rien demander de plus avant
// Stripe (décision de Julien du 08/12/2026, le passage au paiement reste intact).
// Quand un visiteur remplit un formulaire du site qui annonce « les emails de
// Trajectoire Droit » (/api/lead), le serveur pose un cookie signé qui contient
// son adresse. /api/create-checkout le relit et range l'adresse dans les
// métadonnées de la session, sans pré-remplir la page Stripe. Si le paiement
// expire, le webhook peut alors envoyer les deux rappels prévus (H+1, H+24).
const crypto = require("node:crypto");

const NOM = "tjd_rc";
const DUREE_S = 180 * 24 * 60 * 60;
const EMAIL_VALIDE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function secret() {
  return process.env.DOWNLOAD_SECRET || "";
}

function signer(valeur) {
  return crypto.createHmac("sha256", secret()).update(`tjd-relance-contact:${valeur}`).digest("base64url");
}

function cookieContact(email) {
  const propre = String(email || "").trim().toLowerCase().slice(0, 200);
  if (!secret() || !EMAIL_VALIDE.test(propre)) return "";
  const valeur = Buffer.from(propre, "utf8").toString("base64url");
  return `${NOM}=${valeur}.${signer(valeur)}; Path=/; Max-Age=${DUREE_S}; HttpOnly; Secure; SameSite=Lax`;
}

function poserCookieContact(res, email) {
  const cookie = cookieContact(email);
  if (!cookie || !res || typeof res.setHeader !== "function") return;
  try { res.setHeader("Set-Cookie", cookie); } catch (_) {}
}

function lireEmailContact(req) {
  if (!secret()) return "";
  const brut = String(req?.headers?.cookie || "");
  const trouve = brut.split(";").map(s => s.trim()).find(s => s.startsWith(`${NOM}=`));
  if (!trouve) return "";
  const [valeur, signature] = trouve.slice(NOM.length + 1).split(".");
  if (!valeur || !signature) return "";
  const attendu = signer(valeur);
  const a = Buffer.from(signature);
  const b = Buffer.from(attendu);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return "";
  let email = "";
  try { email = Buffer.from(valeur, "base64url").toString("utf8"); } catch (_) { return ""; }
  return EMAIL_VALIDE.test(email) ? email : "";
}

module.exports = { cookieContact, poserCookieContact, lireEmailContact, NOM };
