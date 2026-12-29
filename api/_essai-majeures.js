const crypto = require("node:crypto");

const SITE = "https://trajectoiredroit.com";
const KIT = "/assets/downloads/deux-majeures-offertes.pdf";
const KIT_URL = SITE + "/api/kit-essai";
const TITRES = Object.freeze([
  "Le dol",
  "La création d’un service public par une personne publique et son intervention dans l’économie",
]);

const LISTE_BREVO = 9;
const RECUEIL_PROPOSE = "maj-contrats-l2-s1";
const MAJEURES_DROIT_ADMINISTRATIF = "maj-da-l2-s1";
const COUPON = "remise-post-achat-15";
const DUREE_SECONDES = 48 * 60 * 60;
const OBJET_ESSAI = "Tes deux majeures offertes";
const MODELE_ESSAI_BREVO = 71;

// Kits propres à une matière (A3 de l'audit commercial, 10/12/2026). La page qui porte
// le formulaire choisit la variante. Sans variante, le kit commun reste envoyé.
const VARIANTES = Object.freeze({
  personnes: Object.freeze({
    kit: "/assets/downloads/deux-majeures-personnes.pdf",
    titres: ["Le prénom", TITRES[1]],
    recueil: "maj-personnes-l1",
    matiere: "Droit des personnes L1",
    nomMatiere: "droit des personnes",
    semestre: "de L1",
  }),
  penal: Object.freeze({
    kit: "/assets/downloads/deux-majeures-penal.pdf",
    titres: ["L’application de la loi pénale dans l’espace", TITRES[1]],
    recueil: "maj-penal-l2-s1",
    matiere: "Droit pénal général L2 S1",
    nomMatiere: "droit pénal général",
    semestre: "du semestre 1 de L2",
  }),
  intro: Object.freeze({
    kit: "/assets/downloads/deux-majeures-intro.pdf",
    titres: ["L’entrée en vigueur et l’abrogation de la loi", TITRES[1]],
    recueil: "maj-intro-droit-l1",
    matiere: "Introduction au droit L1",
    nomMatiere: "introduction au droit",
    semestre: "de L1",
  }),
  societes: Object.freeze({
    kit: "/assets/downloads/deux-majeures-societes.pdf",
    titres: ["L’abus de majorité", "L’abus de minorité"],
    recueil: "maj-societes-l3-s1",
    matiere: "Droit des sociétés L3 S1",
    nomMatiere: "droit des sociétés",
    semestre: "du semestre 1 de L3",
  }),
});

function lireVariante(valeur) {
  return typeof valeur === "string" && Object.prototype.hasOwnProperty.call(VARIANTES, valeur) ? valeur : "";
}

function kitUrl(variante) {
  return variante ? KIT_URL + "?matiere=" + variante : KIT_URL;
}

function cheminKit(variante) {
  const v = lireVariante(variante);
  return v ? VARIANTES[v].kit : KIT;
}

function dateFin(timestamp) {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric", month: "long",
    timeZone: "Europe/Paris",
  }).format(new Date(timestamp * 1000));
}

async function creerCode(stripeCle, variante = "") {
  const recueil = VARIANTES[lireVariante(variante)]?.recueil || RECUEIL_PROPOSE;
  if (!stripeCle) return null;
  const stripe = require("stripe")(stripeCle, { timeout: 8000, maxNetworkRetries: 1 });
  const code = "ESSAI-" + crypto.randomBytes(4).toString("hex").toUpperCase();
  const expire = Math.floor(Date.now() / 1000) + DUREE_SECONDES;
  const promo = await stripe.promotionCodes.create({
    code,
    active: true,
    expires_at: expire,
    max_redemptions: 1,
    promotion: { type: "coupon", coupon: COUPON },
    metadata: { campaign: "essai-majeures", produit: recueil, variante: lireVariante(variante) || "commun" },
  });
  return { code: promo.code, expire };
}

function lienMajeures(produit, code) {
  const url = new URL("/majeures-preparees.html", SITE);
  url.search = new URLSearchParams({
    ...(produit ? { produit } : {}),
    utm_source: "brevo",
    utm_medium: "email",
    utm_campaign: "essai-majeures",
    utm_content: produit || "toutes-matieres",
  });
  if (code) url.searchParams.set("code", code);
  return url.href;
}

function attributsEssai(remise, variante = "") {
  const code = remise?.code || "";
  const v = lireVariante(variante);
  if (v) {
    const conf = VARIANTES[v];
    return {
      SOURCE: "essai-majeures",
      MATIERE: conf.recueil,
      ESSAI_VARIANTE: v,
      ESSAI_MATIERE: conf.matiere,
      ESSAI_MAJ_A: conf.titres[0],
      ESSAI_MAJ_B: conf.titres[1],
      ESSAI_KIT: kitUrl(v),
      ESSAI_CP: "",
      ESSAI_NB: "",
      ESSAI_PRIX: "",
      ESSAI_PRIX_REMISE: "",
      ESSAI_CODE: code,
      ESSAI_FIN: remise ? dateFin(remise.expire) : "",
      ESSAI_URL: lienMajeures(conf.recueil, code),
      ESSAI_URL_DA: conf.titres[1] === TITRES[1] ? lienMajeures(MAJEURES_DROIT_ADMINISTRATIF, code) : "",
      ESSAI_URL_TOUTES: lienMajeures("", code),
    };
  }
  return {
    ESSAI_VARIANTE: "",
    SOURCE: "essai-majeures",
    MATIERE: RECUEIL_PROPOSE,
    ESSAI_MATIERE: "Droit des contrats et droit administratif",
    ESSAI_MAJ_A: TITRES[0],
    ESSAI_MAJ_B: TITRES[1],
    ESSAI_KIT: KIT_URL,
    ESSAI_CP: "",
    ESSAI_NB: "",
    ESSAI_PRIX: "",
    ESSAI_PRIX_REMISE: "",
    ESSAI_CODE: code,
    ESSAI_FIN: remise ? dateFin(remise.expire) : "",
    ESSAI_URL: lienMajeures(RECUEIL_PROPOSE, code),
    ESSAI_URL_DA: lienMajeures(MAJEURES_DROIT_ADMINISTRATIF, code),
    ESSAI_URL_TOUTES: lienMajeures("", code),
  };
}

function paragraphesEssaiVariante(a, salutation) {
  const conf = VARIANTES[a.ESSAI_VARIANTE];
  const communs = paragraphesEssai(a, salutation);
  const matiere = conf.nomMatiere === "introduction au droit" ? "d’introduction au droit" : "de " + conf.nomMatiere;
  return {
    debut: [
      salutation,
      "Tu as demandé les deux majeures offertes, les voici.",
      a.ESSAI_URL_DA
        ? `Dans le PDF, tu trouveras **« ${a.ESSAI_MAJ_A} »** en ${conf.nomMatiere} et **« ${a.ESSAI_MAJ_B} »** en droit administratif.`
        : `Dans le PDF, tu trouveras **« ${a.ESSAI_MAJ_A} »** et **« ${a.ESSAI_MAJ_B} »** en ${conf.nomMatiere}. Les conditions et les exceptions sont présentées une par une.`,
      ...communs.debut.slice(3),
    ],
    offres: [
      `Si tu veux obtenir les **majeures préparées complètes ${matiere} ${conf.semestre}**, ton code **${a.ESSAI_CODE}** te donne **15 % de réduction** jusqu’au ${a.ESSAI_FIN}.`,
      { lien: a.ESSAI_URL, texte: `Voir les majeures préparées ${matiere} avec mes 15 % de réduction`, offre: true },
      ...communs.offres.slice(a.ESSAI_URL_DA ? 2 : 4),
    ],
    fin: communs.fin,
  };
}

function paragraphesEssai(a, salutation) {
  return {
    debut: [
      salutation,
      "Tu as demandé les deux majeures offertes, les voici.",
      `Dans le PDF, tu trouveras **« ${a.ESSAI_MAJ_A} »** en droit des contrats et **« ${a.ESSAI_MAJ_B} »** en droit administratif. Les conditions et les exceptions sont présentées une par une.`,
      { lien: a.ESSAI_KIT, texte: "Télécharger les deux majeures offertes" },
      "Tu veux t’améliorer en cas pratique ? **Apprends par cœur ces majeures préparées.**",
      "Une majeure préparée, c’est simplement le cours sous forme de conditions et d’exceptions numérotées une par une.",
      "Donc si tu apprends par cœur ces majeures préparées, au partiel, il te suffira d’identifier **la bonne majeure par rapport aux faits**. Et ensuite, dans la mineure, il suffira de vérifier **chaque condition une par une** par rapport aux faits.",
      "Tu es donc sûr de viser **minimum 15 sur 20 en cas pratique** si tu les apprends par cœur.",
    ],
    offres: [
      `Si tu veux obtenir les **majeures préparées complètes de droit des contrats du semestre 1 de L2**, ton code **${a.ESSAI_CODE}** te donne **15 % de réduction** jusqu’au ${a.ESSAI_FIN}.`,
      { lien: a.ESSAI_URL, texte: "Voir les majeures préparées de droit des contrats avec mes 15 % de réduction", offre: true },
      "Et si tu veux obtenir celles de droit administratif (L2, S1), tu as aussi **15 % de réduction** avec le même code.",
      { lien: a.ESSAI_URL_DA, texte: "Voir les majeures préparées de droit administratif avec mes 15 % de réduction", offre: true },
      "Si tu es dans une autre matière, le même code te donne aussi **15 % de réduction** sur ses majeures préparées, de la L1 à la L3.",
      { lien: a.ESSAI_URL_TOUTES, texte: "Voir les majeures de toutes les matières avec mes 15 % de réduction", offre: true },
    ],
    fin: [
      "Si tu as une question sur une majeure, tu peux m’envoyer un message en répondant à cet email.",
      "Respectueusement,\nJulien\nTrajectoire Droit",
    ],
  };
}

function paragraphesHtml(paragraphes) {
  const esc = x => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  return paragraphes.map(p => {
    if (typeof p === "string") {
      const texte = esc(p).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\n/g, "<br>");
      return "<p>" + texte + "</p>";
    }
    const couleur = p.offre ? "background:#F4EDF7;color:#583A6F" : "background:#1A2851;color:#fff";
    const style = "display:inline-block;box-sizing:border-box;max-width:100%;overflow-wrap:anywhere;"
      + "padding:11px 18px;border-radius:8px;font-weight:bold;text-decoration:none;" + couleur;
    return '<p><a href="' + esc(p.lien) + '" style="' + style + '">' + esc(p.texte) + "</a></p>";
  }).join("");
}

function documentHtml(corps) {
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>'
    + '<body style="margin:0;font:16px Arial;line-height:1.6;color:#0F172A">'
    + '<div style="box-sizing:border-box;max-width:600px;margin:0 auto;padding:12px 18px">'
    + corps + "</div></body></html>";
}

function construireEmailEssai(a) {
  const salutation = a.PRENOM ? `Salut ${a.PRENOM},` : "Salut,";
  const { debut, offres, fin } = (a.ESSAI_VARIANTE && VARIANTES[a.ESSAI_VARIANTE] ? paragraphesEssaiVariante : paragraphesEssai)(a, salutation);
  const paragraphes = [...debut, ...(a.ESSAI_CODE ? offres : []), ...fin];
  const texte = paragraphes.map(p => typeof p === "string" ? p.replace(/\*\*/g, "") : p.texte + "\n" + p.lien).join("\n\n");
  return { sujet: OBJET_ESSAI, html: documentHtml(paragraphesHtml(paragraphes)), texte };
}

function construireModeleBrevoEssai() {
  const champs = ["ESSAI_MAJ_A", "ESSAI_MAJ_B", "ESSAI_KIT", "ESSAI_CODE", "ESSAI_FIN", "ESSAI_URL", "ESSAI_URL_DA", "ESSAI_URL_TOUTES"];
  const attributs = Object.fromEntries(champs.map(champ => [champ, `{{ params.${champ} }}`]));
  const salutation = "Salut{% if params.PRENOM %} {{ params.PRENOM }}{% endif %},";
  const { debut, offres, fin } = paragraphesEssai(attributs, salutation);
  const corps = paragraphesHtml(debut)
    + "{% if params.ESSAI_CODE %}" + paragraphesHtml(offres) + "{% endif %}"
    + paragraphesHtml(fin);
  return { sujet: OBJET_ESSAI, html: documentHtml(corps) };
}

async function envoyerEssai(email, attributs, apiKey) {
  // Une variante de matière a son propre texte : le mail est construit ici,
  // avec l'expéditeur et l'adresse de réponse du modèle 71.
  const variante = lireVariante(attributs.ESSAI_VARIANTE);
  if (variante) {
    const mail = construireEmailEssai(attributs);
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": apiKey, accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "Julien", email: "julien@trajectoiredroit.com" },
        replyTo: { email: "julien.prof1@gmail.com" },
        to: [{ email }],
        subject: mail.sujet,
        htmlContent: mail.html,
        textContent: mail.texte,
        tags: ["essai-majeures", VARIANTES[variante].recueil],
      }),
    });
    if (!r.ok) throw new Error(`Brevo ${r.status}: ${await r.text()}`);
    return;
  }
  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": apiKey, accept: "application/json" },
    body: JSON.stringify({
      to: [{ email }],
      templateId: MODELE_ESSAI_BREVO,
      params: attributs,
      tags: ["essai-majeures", RECUEIL_PROPOSE],
    }),
  });
  if (!resp.ok) throw new Error(`Brevo ${resp.status}: ${await resp.text()}`);
}

module.exports = { KIT, KIT_URL, VARIANTES, lireVariante, cheminKit, LISTE_BREVO, creerCode, attributsEssai, construireEmailEssai, construireModeleBrevoEssai, envoyerEssai };
