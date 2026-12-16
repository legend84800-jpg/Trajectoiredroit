const { createHmac, timingSafeEqual } = require("node:crypto");

function temoin(id, cle) {
  const valeur = createHmac("sha256", cle).update("reprise-checkout:" + id).digest("hex");
  return "tjd_reprise_" + id + "=" + valeur;
}

function autoriserReprise(res, session, cle) {
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(session.id)) return;
  res.setHeader("Set-Cookie", temoin(session.id, cle) + "; Path=/api/session-info; Max-Age=86400; Secure; HttpOnly; SameSite=Lax");
}

function adresseReprise(session, paiement, cookies, cle) {
  if (session.status !== "open" || session.payment_status !== "unpaid") return null;
  if (paiement && !["requires_payment_method", "requires_action"].includes(paiement.status)) return null;
  if (paiement?.last_payment_error || !session.url || !cookies) return null;
  const attendu = Buffer.from(temoin(session.id, cle));
  const autorise = cookies.split(";").some((entree) => {
    const candidat = Buffer.from(entree.trim());
    return candidat.length === attendu.length && timingSafeEqual(candidat, attendu);
  });
  if (!autorise) return null;
  try {
    return new URL(session.url).origin === "https://checkout.stripe.com" ? session.url : null;
  } catch {
    return null;
  }
}

module.exports = { autoriserReprise, adresseReprise };
