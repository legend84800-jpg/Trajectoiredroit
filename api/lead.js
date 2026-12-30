// Fonction serverless Vercel : capture d'email vers Brevo (assistant de chat,
// newsletter, extraits de matière, cas pratique corrigé offert).
// La clé Brevo reste côté serveur (variable d'environnement BREVO_API_KEY).
// BREVO_LIST_ID (optionnel) range le contact dans une liste précise.
//
// Sans `matiere`, le comportement est celui d'origine : le contact est inscrit
// avec l'attribut SOURCE et rien d'autre ne se passe.
// Pour une ressource offerte, le site envoie le PDF demandé par email transactionnel
// puis ajoute le contact à la liste de suivi Brevo.

const { poserCookieContact } = require("./_contact-relance");
const PRODUITS = require("./_produits");
const ESSAI = require("./_essai-majeures");
const { attributsExercice, suggestionEmail, emailDepuisAttributs, EXERCICES, COMPTES } = require('./_corriges-exercices');
const { SUJETS, sujetDe } = require('./_offres-matieres');
// Produit de la même matière présenté à la dernière page du PDF offert (C40, 23/11/2026).
const { offreDocument } = require('./_offre-pdf');
// Plan du commentaire offert sur les pages d'arrêts les plus vues (test du 20/10/2026).
// Liste blanche écrite par livrables/automatisation/test-arrets-conversion-2026-10-20/generer_liste_plans.py.
const PLANS = require('./_plans-commentaires.json');
const RECOMMANDATIONS_ARRETS = require('./_recommandations-arrets.json');
const recommandationsParPage = new Map();
for (const [produit, recommandation] of Object.entries(RECOMMANDATIONS_ARRETS)) {
  for (const plan of recommandation.plans) {
    const entree = PLANS[plan];
    if (entree) {
      recommandationsParPage.set(entree.page, {
        produit,
        ...recommandation,
        commentaireDansCompilation: entree.extrait && entree.compilation === produit,
      });
    }
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// La liste 17 lance le suivi au deuxième mail, puis ajoute le contact à la liste 3.
const LISTE_NEWSLETTER = 3;
const LISTE_SUIVI_PDF = 17;
const R2_PUBLIC = "https://pub-45b53167be7548aca62650d34a771b47.r2.dev";
function urlRecueil(matiere) {
  const params = new URLSearchParams({ matiere, utm_source: 'brevo', utm_medium: 'email',
    utm_campaign: 'corrige-offert', utm_content: 'recueil-' + matiere });
  return 'https://trajectoiredroit.com/cas-pratiques-corriges.html?' + params.toString() + '#recueils-cas-pratiques';
}

// Liste blanche des matières, avec le contenu de chaque recueil compté dans le PDF
// vendu le 10/10/2026 (signets « Cas pratique n » et « Partiel n »), droit administratif S1 et S2
// alignés le 23/11/2026 sur les fiches produit du site (9 cas pratiques au S1, 12 au S2 depuis le 29/12/2026).
const CORRIGES_OFFERTS = {
  "cas-pratique-intro-droit-l1": { cas: 11, partiels: 3, titre: "La loi dans le temps" },
  "cas-pratique-personnes-l1": { cas: 10, partiels: 3, titre: "La personnalité juridique" },
  "cas-pratique-famille-l1-s2": { cas: 21, partiels: 3, titre: "Les couples non mariés" },
  "cas-pratique-penal-general-l1": { cas: 11, partiels: 3, titre: "Le principe de légalité criminelle" },
  "cas-pratique-da-l2-s1": { cas: 9, partiels: 3, titre: "La compétence de la juridiction administrative" },
  "cas-pratique-da-l2-s2": { cas: 12, partiels: 3, titre: "Les types de contrats administratifs" },
  "cas-pratique-contrats-l2-s1": { cas: 10, partiels: 3, titre: "La formation du contrat et les avant-contrats" },
  "cas-pratique-obligations-l2-s2": { cas: 11, partiels: 3, titre: "La responsabilité du fait personnel" },
  "cas-pratique-penal-l2-s1": { cas: 14, partiels: 3, titre: "Le cadre légal en droit pénal" },
  "cas-pratique-biens-l2": { cas: 11, partiels: 3, titre: "Notion de bien et classification" },
  "cas-pratique-commercial-l3-s1": { cas: 10, partiels: 3, titre: "La qualité de commerçant et les actes de commerce" },
  "cas-pratique-commercial-l3-s2": { cas: 10, partiels: 3, titre: "La concurrence déloyale et le dénigrement" },
  "cas-pratique-contrats-speciaux-l3": { cas: 15, partiels: 6, titre: "La vente, formation et obligations du vendeur" },
  "cas-pratique-contrats-speciaux-l3-s2": { cas: 15, partiels: 4, titre: "Le bail du Code civil" },
  "cas-pratique-societes-l3": { cas: 12, partiels: 4, titre: "La formation de la société" },
  "cas-pratique-societes-l3-s2": { cas: 13, partiels: 4, titre: "Les sociétés à risque illimité" },
  "cas-pratique-travail-l3-s2": { cas: 12, partiels: 4, titre: "Les syndicats dans l'entreprise" },
  "cas-pratique-travail-l3": { cas: 12, partiels: 3, titre: "La naissance du contrat de travail" },
  "cas-pratique-procedure-penale-l3": { cas: 10, partiels: 3, titre: "La garde à vue" },
};

// Limite simple par instance : un même visiteur ne déclenche pas plus de
// 5 envois de PDF en 10 minutes (protège la réputation d'envoi Brevo).
const FENETRE_MS = 10 * 60 * 1000;
const MAX_ENVOIS = 5;
const envoisRecents = new Map();

function limiteAtteinte(cle) {
  const maintenant = Date.now();
  const liste = (envoisRecents.get(cle) || []).filter(t => maintenant - t < FENETRE_MS);
  if (liste.length >= MAX_ENVOIS) {
    envoisRecents.set(cle, liste);
    return true;
  }
  liste.push(maintenant);
  envoisRecents.set(cle, liste);
  if (envoisRecents.size > 5000) envoisRecents.clear();
  return false;
}

function matiereValide(matiere) {
  return typeof matiere === "string"
    && Object.prototype.hasOwnProperty.call(CORRIGES_OFFERTS, matiere)
    && Boolean(PRODUITS[matiere]);
}

function euros(centimes) {
  return (centimes / 100).toFixed(2).replace(".", ",") + " €";
}

function urlPdf(matiere) {
  return `${R2_PUBLIC}/tjd/corrige-offert/${matiere}.pdf`;
}

// Textes passés par redaction-julien (checklist, passe adversariale, vale,
// verificateur_anti_ia.py, verificateur_style_positif.py) le 10/10/2026.
function construireEmailCorrigeOffert(matiere) {
  return emailDepuisAttributs(attributsCorrige(matiere));
}

// Attributs lus par le premier email de la séquence de bienvenue Brevo.
function attributsCorrige(matiere) {
  const produit = PRODUITS[matiere];
  const compte = CORRIGES_OFFERTS[matiere];
  return {
    SOURCE: "corrige-offert",
    MATIERE: matiere,
    CORRIGE_MATIERE: produit.nom.replace(/^Cas pratiques corrigés /, ""),
    CORRIGE_PDF: urlPdf(matiere),
    CORRIGE_RECUEIL: produit.nom,
    CORRIGE_CAS: String(compte.cas),
    CORRIGE_PARTIELS: String(compte.partiels),
    CORRIGE_PRIX: euros(produit.prix),
  };
}

// Première source d'inscription, gardée pour toujours (décision de Julien du 30/11/2026).
// SOURCE est réécrite à chaque nouveau formulaire, SOURCE_INITIALE ne l'est jamais.
// Un contact ancien sans SOURCE_INITIALE reçoit sa SOURCE précédente, la plus ancienne connue.
async function avecSourceInitiale(email, attributs, apiKey, profil) {
  if (!attributs || typeof attributs.SOURCE !== "string" || attributs.SOURCE_INITIALE) return attributs;
  if (profil === undefined) profil = await lireProfil(email, apiKey);
  // Brevo injoignable : on ne devine pas, la source initiale sera posée à la prochaine inscription.
  if (profil === null) return attributs;
  const existant = profil.attributes || {};
  if (existant.SOURCE_INITIALE) return attributs;
  return { ...attributs, SOURCE_INITIALE: existant.SOURCE || attributs.SOURCE };
}

async function inscrireContact(email, attributs, apiKey, listes, profil) {
  attributs = await avecSourceInitiale(email, attributs, apiKey, profil);
  const payload = { email, updateEnabled: true, attributes: attributs };
  const listId = parseInt(process.env.BREVO_LIST_ID || "", 10);
  if (listes === undefined && !Number.isNaN(listId)) payload.listIds = [listId];
  if (listes?.length) payload.listIds = listes;

  const brevoRes = await fetch("https://api.brevo.com/v3/contacts", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "api-key": apiKey,
      accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  // 201 = créé, 204 = mis à jour. Un contact déjà présent n'est pas une erreur.
  if (brevoRes.ok || brevoRes.status === 204) return { ok: true };
  const detail = await brevoRes.json().catch(() => ({}));
  if (detail && detail.code === "duplicate_parameter") return { ok: true };
  return { ok: false, status: brevoRes.status, detail };
}

async function lireContactBrevo(email, apiKey) {
  const reponse = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(email)}`, {
    headers: { "api-key": apiKey, accept: "application/json" },
    signal: AbortSignal.timeout(2500),
  });
  if (!reponse.ok) throw new Error("Lecture du contact Brevo impossible");
  return reponse.json();
}

// Contact lu une seule fois avant l'inscription. {} = contact inconnu de Brevo (404),
// null = Brevo n'a pas répondu.
async function lireProfil(email, apiKey) {
  try {
    const reponse = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(email)}`, {
      headers: { "api-key": apiKey, accept: "application/json" },
      signal: AbortSignal.timeout(2500),
    });
    if (reponse.status === 404) return {};
    if (!reponse.ok) return null;
    return await reponse.json();
  } catch {
    return null;
  }
}

function prenomDuContact(attributs) {
  return [attributs?.PRENOM, attributs?.FIRSTNAME]
    .find(v => typeof v === "string" && v.trim() && v.trim().length <= 80)
    ?.trim() ?? "";
}

async function livrerPdf(email, attributs, apiKey, envoyer, profilLu) {
  // Le contact est lu avant l'inscription : son prénom, ses listes et sa première source
  // ne changent pas avec l'inscription qui suit.
  const profil = profilLu === undefined ? await lireProfil(email, apiKey) : profilLu;
  // Le scénario de bienvenue lit ce marqueur après l'ajout à sa liste.
  // On prépare le contact avant de déclencher le scénario.
  const contact = await inscrireContact(email, { ...attributs, LIVRAISON_PDF_SITE: true }, apiKey, [], profil);
  if (!contact.ok) return false;

  // Le formulaire peut ne demander que l'email. Le prénom fiable vient du contact.
  await envoyer({ ...attributs, PRENOM: prenomDuContact(profil?.attributes) });

  const listId = parseInt(process.env.BREVO_LIST_ID || "", 10);
  if (!Number.isNaN(listId)) {
    try {
      // Le PDF est déjà accepté par Brevo. Un échec du suivi ne doit pas
      // demander à l'élève de relancer un envoi qui a réussi.
      let listeSuivi = listId;
      if (listId === LISTE_NEWSLETTER) {
        const { listIds } = profil ?? await lireContactBrevo(email, apiKey);
        if (listIds?.includes(listId)) return true;
        listeSuivi = LISTE_SUIVI_PDF;
      }
      const suivi = await inscrireContact(email, undefined, apiKey, [listeSuivi]);
      if (!suivi.ok) console.error("Inscription au suivi PDF impossible", suivi.status);
    } catch {
      console.error("Inscription au suivi PDF indisponible");
    }
  }
  return true;
}

// Un seul corrigé offert par adresse (décision de Julien du 30/11/2026). Le même corrigé
// peut être redemandé, par exemple après la perte de l'email. Un autre corrigé est refusé,
// et l'élève apprend lequel il a déjà reçu. Si Brevo ne répond pas, l'envoi passe.
const ADRESSES_SANS_LIMITE = new Set(["julien.prof1@gmail.com"]);
function corrigeDejaRecu(email, attributs, profil) {
  if (ADRESSES_SANS_LIMITE.has(email)) return null;
  const a = profil?.attributes || {};
  if (!a.CORRIGE_PDF || a.CORRIGE_PDF === attributs.CORRIGE_PDF) return null;
  return a.CORRIGE_MATIERE || "un autre exercice";
}

function messageCorrigeDejaRecu(titre) {
  return `Tu as déjà reçu un corrigé offert avec cette adresse, celui de « ${titre} ». `
    + "Dans ta boîte mail, l’objet commence par « Ton corrigé offert ». "
    + "Pour t’entraîner sur d’autres exercices, tu trouveras les corrigés réunis dans la compilation de chaque matière.";
}

function corrigeInitial(profil) {
  const pdf = profil?.attributes?.CORRIGE_PDF;
  if (!pdf) return null;
  const exercice = Object.keys(EXERCICES).find(id => EXERCICES[id].pdf === pdf);
  const attributs = exercice && attributsExercice(exercice);
  if (attributs) return { attributs, tags: ["corrige-exercice", exercice] };
  const matiere = Object.keys(CORRIGES_OFFERTS).find(id => matiereValide(id) && urlPdf(id) === pdf);
  return matiere ? { attributs: attributsCorrige(matiere), tags: ["corrige-offert", matiere] } : null;
}

function titreCorrige(attributs, tags) {
  return EXERCICES[tags[1]]?.titreCourt || CORRIGES_OFFERTS[tags[1]]?.titre || attributs.CORRIGE_MATIERE;
}

function reponseCorrige(attributs, tags, renvoye = false) {
  const resultat = { ok: true, envoye: true, titreCorrige: titreCorrige(attributs, tags), renvoye };
  if (!attributs.CORRIGE_CAS) return resultat;
  const matiere = attributs.MATIERE;
  const semestre = attributs.CORRIGE_RECUEIL.match(/\bS([12])$/)?.[1];
  const params = new URLSearchParams({ produit: matiere, apercu: "sommaire" });
  resultat.suiteCorrige = {
    url: "/corriges.html?" + params.toString() + "#recueil-selectionne",
    texte: semestre ? "Voir les sujets du semestre " + semestre : "Voir les sujets de la compilation",
  };
  return resultat;
}

function precisionCompilation(attributs, tags) {
  if (tags[0] === "corrige-offert" && matiereValide(tags[1])) {
    return "La compilation contient le corrigé complet de ce cas pratique.";
  }
  const exercice = EXERCICES[tags[1]];
  if (!exercice?.dansCompilation || exercice.hors_compilation) return "";
  if (attributs.MATIERE === "dissertation-constit-l1-s1" && attributs.CORRIGE_CAS === "10") {
    return "La compilation du semestre 1 contient le corrigé complet de ce sujet et neuf autres dissertations corrigées.";
  }
  if (attributs.MATIERE.startsWith("dissertation-") && attributs.CORRIGE_CAS === "10") {
    return "La compilation contient le corrigé complet de ce sujet et neuf autres dissertations corrigées.";
  }
  return "La compilation contient le corrigé complet de cet exercice.";
}

async function envoyerCorrigeOffert(email, attributs, tags, apiKey) {
  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": apiKey, accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "Julien", email: "contact@trajectoiredroit.com" },
      to: [{ email }],
      // L'email invite à répondre : sans ce replyTo, la réponse partirait vers
      // contact@trajectoiredroit.com, jamais lue par Julien.
      replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
      templateId: 33,
      params: {
        ...attributs,
        CORRIGE_OBJET_TITRE: titreCorrige(attributs, tags),
        CORRIGE_INCLUSION: precisionCompilation(attributs, tags),
      },
      tags,
    }),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Brevo ${resp.status}: ${err}`);
  }
}

async function traiterCorrige(req, res, body, email, apiKey, attributs, tags) {
  if (typeof body.site === "string" && body.site.trim()) return res.status(200).json({ ok: true });
  if (limiteAtteinte(ipVisiteur(req)) || limiteAtteinte("email:" + email)) {
    return res.status(429).json({ error: "Trop de demandes. Réessaie dans quelques minutes." });
  }
  const profil = await lireProfil(email, apiKey);
  const dejaRecu = corrigeDejaRecu(email, attributs, profil);
  const premier = dejaRecu ? corrigeInitial(profil) : null;
  if (body.renvoyerCorrige === true) {
    if (!premier) {
      return res.status(409).json({ error: "Le premier corrigé est momentanément indisponible. Réessaie dans quelques minutes." });
    }
    await envoyerCorrigeOffert(email, { ...premier.attributs, PRENOM: prenomDuContact(profil.attributes) },
      [...premier.tags, "renvoi-corrige"], apiKey);
    return res.status(200).json(reponseCorrige(premier.attributs, premier.tags, true));
  }
  if (dejaRecu) {
    poserCookieContact(res, email);
    return res.status(403).json({
      error: messageCorrigeDejaRecu(premier ? titreCorrige(premier.attributs, premier.tags) : dejaRecu),
      dejaRecu: true,
      renvoiPossible: Boolean(premier),
    });
  }
  const envoye = await livrerPdf(email, attributs, apiKey, a => envoyerCorrigeOffert(email, a, tags, apiKey), profil);
  if (!envoye) return res.status(502).json({ error: "Inscription impossible pour le moment." });
  poserCookieContact(res, email);
  return res.status(200).json(reponseCorrige(attributs, tags));
}

function planValide(plan) {
  return typeof plan === "string" && Object.prototype.hasOwnProperty.call(PLANS, plan)
    && Boolean(PRODUITS[PLANS[plan].produit]);
}

function recommandationArret(page, source, slug) {
  const recommandation = recommandationsParPage.get(page);
  if (!recommandation) return null;

  const { produit, destination, matiere } = recommandation;
  const url = new URL(destination, "https://trajectoiredroit.com");
  url.search = new URLSearchParams({
    utm_source: "brevo",
    utm_medium: "email",
    utm_campaign: source,
    utm_content: slug,
  });

  if (produit.startsWith("commentaire-arret-")) {
    const question = source === "plan-commentaire"
      ? "Tu veux voir comment passer du plan au commentaire rédigé ?"
      : "Tu veux voir comment rédiger le commentaire de cet arrêt ?";
    return {
      url: url.href,
      format: "compilation",
      texte: question + " Le corrigé de cet arrêt figure dans la compilation de la matière.",
      bouton: "Voir la compilation des commentaires corrigés de " + matiere,
    };
  }
  if (produit.startsWith("maj-")) {
    return {
      url: url.href,
      format: "majeures",
      texte: "Tu veux appliquer la règle de cet arrêt dans un cas pratique ? Les majeures préparées te donnent la règle déjà rédigée. Ensuite, tu peux vérifier chaque condition dans les faits de ton énoncé.",
      bouton: "Voir les majeures préparées de " + matiere,
    };
  }
  return {
    url: url.href,
    format: "fiche",
    texte: "Pour réviser le chapitre dans lequel tu étudies cet arrêt, tu peux reprendre les règles et leurs conditions dans la fiche complète du semestre.",
    bouton: "Voir la fiche complète de " + matiere,
  };
}

function attributsRecommandationArret(recommandation) {
  return {
    OFFRE_ARRET_TEXTE: recommandation?.texte ?? "",
    OFFRE_ARRET_BOUTON: recommandation?.bouton ?? "",
    OFFRE_ARRET_FORMAT: recommandation?.format ?? "",
  };
}

function offrePlan(plan, slug) {
  const compilation = plan.compilation;
  const produit = PRODUITS[compilation];
  const url = new URL(`commentaires-arret-corriges.html#${compilation}`, "https://trajectoiredroit.com");
  url.search = new URLSearchParams({ utm_source: "brevo", utm_medium: "email", utm_campaign: "plan-commentaire", utm_content: slug });
  const autres = COMPTES[compilation] - 1;
  const matiere = SUJETS[sujetDe(compilation)].de.replace(/ L[123](?: S[12])?$/, "");
  const niveau = produit.nom.match(/L[123](?: S[12])?$/)?.[0]?.replace(" S", ", S");
  return {
    url: url.href,
    format: "compilation",
    texte: `Si tu veux obtenir le commentaire rédigé en entier ainsi que ${autres} autres commentaires d’arrêt, clique sur le lien ci-dessous. Ces commentaires portent sur l’ensemble des thèmes qui reviennent souvent en partiel.`,
    bouton: `Voir la compilation des commentaires d’arrêt corrigés ${matiere}${niveau ? " (" + niveau + ")" : ""}`,
  };
}

function fichePourPlan(fiche, slug) {
  const chemin = new URL("formations.html", "https://trajectoiredroit.com");
  chemin.hash = fiche;
  chemin.search = new URLSearchParams({ utm_source: "brevo", utm_medium: "email", utm_campaign: "plan-commentaire", utm_content: slug });
  const matiere = SUJETS[sujetDe(fiche)].de.replace(/ L[123](?: S[12])?$/, "");
  return { PLAN_FICHE_URL: chemin.href, PLAN_FICHE_BOUTON: `Voir la fiche complète ${matiere}` };
}

function blocRecommandationArret(a, url) {
  if (!a.OFFRE_ARRET_FORMAT) return [];
  return [
    a.OFFRE_ARRET_TEXTE,
    { lien: url, texte: a.OFFRE_ARRET_BOUTON, format: a.OFFRE_ARRET_FORMAT },
  ];
}

const STYLES_LIENS_ARRET = {
  principal: "padding:12px 17px;background:#0E2A47;color:#FFFFFF;text-decoration:none;font-weight:700",
  lienSouligne: "color:#1A2851;font-weight:700;text-decoration:underline",
  compilation: "padding:8px 11px;background:#EAF5F0;color:#18564A;text-decoration:underline;font-weight:600",
  majeures: "padding:8px 11px;background:#F4EDF7;color:#583A6F;text-decoration:underline;font-weight:600",
  majeuresBleu: "padding:12px 17px;background:#174E86;color:#FFFFFF;text-decoration:none;font-weight:700",
  fiche: "padding:8px 11px;background:#EDF3FA;color:#0E2A47;text-decoration:underline;font-weight:600",
};

function construireEmailArret(sujet, paragraphes, groupesEnGras = [], apercu = "") {
  const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const corps = paragraphes.map(p => {
    if (typeof p === "string" || !Object.hasOwn(p, "lien")) {
      const contenu = typeof p === "string" ? { texte: p, groupesEnGras } : p;
      let texte = esc(contenu.texte);
      for (const groupe of contenu.groupesEnGras ?? groupesEnGras) {
        const { expression, couleur = "#0E2A47" } = typeof groupe === "string"
          ? { expression: groupe }
          : groupe;
        texte = texte.replace(esc(expression), '<strong style="color:' + esc(couleur) + '">' + esc(expression) + '</strong>');
      }
      return '<p>' + texte.replace(/\n/g, '<br>') + '</p>';
    }
    const style = STYLES_LIENS_ARRET[p.format] ?? "color:#1A2851;font-weight:700";
    return '<p><a href="' + esc(p.lien) + '" style="display:inline-block;box-sizing:border-box;max-width:100%;border-radius:6px;overflow-wrap:anywhere;' + style + '">' + esc(p.texte) + '</a></p>';
  }).join("");
  const html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>'
    + '<body style="margin:0;font:16px Arial;line-height:1.6;color:#0F172A">'
    + (apercu ? '<div style="display:none;mso-hide:all;max-height:0;overflow:hidden">' + esc(apercu) + '</div>' : "")
    + '<div style="box-sizing:border-box;max-width:600px;margin:0 auto;padding:12px 18px">'
    + corps + '</div></body></html>';
  const texte = paragraphes.map(p => {
    if (typeof p === "string") return p;
    return Object.hasOwn(p, "lien") ? p.texte + "\n" + p.lien : p.texte;
  }).join("\n\n");
  return { sujet, html, texte };
}

// Attributs lus par le premier email de la séquence de bienvenue Brevo (branche
// SOURCE == "plan-commentaire" du modèle 1) et par l'email transactionnel ci-dessous.
function attributsPlan(plan) {
  const x = PLANS[plan];
  const recommandation = x.extrait && x.compilation
    ? offrePlan(x, plan)
    : recommandationArret(x.page, "plan-commentaire", plan);
  return {
    SOURCE: "plan-commentaire",
    PLAN_SLUG: plan,
    PLAN_ARRET: x.arret,
    PLAN_PDF: x.pdf,
    PLAN_URL: recommandation?.url ?? "",
    ...(x.extrait ? { PLAN_EXTRAIT: true, ...fichePourPlan(x.fiche, plan) } : {}),
    ...attributsRecommandationArret(recommandation),
  };
}

const SALUT_PDF = a => a.PRENOM ? `Salut ${a.PRENOM},` : "Salut,";
const TEXTE_TRAVAIL_FICHES = "Je retravaille ces fiches tous les jours afin de les rendre les plus complètes, agréables à lire et claires possible.";
const QUALITES_FICHES_EN_GRAS = ["complètes", "agréables", "claires"].map(expression => ({ expression, couleur: "#0F172A" }));
const QUESTION_FORMATS = "Si tu as une question sur mes formats, n’hésite pas à répondre à cet email.";
const OBJECTIF_CAS_ET_COMMENTAIRE = "viser plus de 15/20 en cas pratique et en commentaire d’arrêt avant tes partiels";
const PRESENTATION_MAJEURES = {
  texte: "C’est le cours rédigé condition par condition, exception par exception, parfaitement prêt pour rédiger tes cas pratiques. Il te suffira juste de les apprendre par cœur et tu es sûr d’avoir une excellente note.",
  groupesEnGras: [{ expression: "condition par condition", couleur: "#0F172A" }],
};

const PLANS_RELUS = new Map([
  ["bardou-1931", {
    recommandation: `Cet arrêt fait partie du programme de droit du travail en L3 S1. Si tu veux ${OBJECTIF_CAS_ET_COMMENTAIRE}, je te conseille la fiche complète ci-dessous.`,
    bouton: "Voir la fiche complète de droit du travail (L3 S1)",
    formatBouton: "principal",
  }],
  ["bac-eloka", {
    nomArret: "l’arrêt Bac d’Eloka",
    recommandation: `Cet arrêt fait partie du programme de droit administratif (L2 S1). Et si tu veux ${OBJECTIF_CAS_ET_COMMENTAIRE}, je te conseille les majeures préparées de droit administratif.`,
    bouton: "Voir les majeures préparées de droit administratif (L2 S1)",
    formatBouton: "majeuresBleu",
  }],
  ["solidarite-commerciale-1920", {
    nomArret: "l’arrêt du 20 octobre 1920 sur la solidarité commerciale",
    recommandation: `Cet arrêt fait partie du programme de droit commercial (L3 S1). Si tu veux ${OBJECTIF_CAS_ET_COMMENTAIRE}, je te conseille la fiche complète ci-dessous.`,
    bouton: "Voir la fiche complète de droit commercial (L3 S1)",
    formatBouton: "principal",
  }],
]);

function construireEmailPlan(a, salutation = SALUT_PDF(a)) {
  const sujet = `Ton plan offert pour commenter ${a.PLAN_ARRET}`;
  const planRelu = PLANS_RELUS.get(a.PLAN_SLUG);
  if (planRelu) {
    const descriptionPdf = "Le PDF contient l’introduction ainsi que le I.A. rédigé entièrement.";
    const offreMajeures = planRelu.formatBouton === "majeuresBleu";
    const motsEnGras = offreMajeures ? ["15/20", "cas pratique", "majeures préparées"] : ["15/20"];
    return construireEmailArret(sujet, [
      salutation,
      {
        texte: `Tu as demandé le plan du commentaire de ${planRelu.nomArret ?? a.PLAN_ARRET}. ${descriptionPdf}`,
        groupesEnGras: ["l’introduction", "le I.A."],
      },
      { lien: a.PLAN_PDF, texte: "Télécharger le plan offert", format: "fiche" },
      "Si tu veux t’entraîner, je te conseille de faire le sujet sans le corrigé. Puis, une fois que tu as fini, compare le corrigé à ta copie afin de voir ce qu’il y a à améliorer.",
      {
        texte: planRelu.recommandation,
        groupesEnGras: motsEnGras.map(expression => ({ expression, couleur: "#0F172A" })),
      },
      ...(offreMajeures ? [PRESENTATION_MAJEURES] : []),
      { lien: a.PLAN_URL, texte: planRelu.bouton, format: planRelu.formatBouton },
      ...(offreMajeures ? [] : [{ texte: TEXTE_TRAVAIL_FICHES, groupesEnGras: QUALITES_FICHES_EN_GRAS }]),
      QUESTION_FORMATS,
      "Respectueusement,\nJulien\nTrajectoire Droit",
    ], [], descriptionPdf);
  }
  if (a.PLAN_EXTRAIT && a.OFFRE_ARRET_FORMAT !== "compilation") {
    return construireEmailArret(sujet, [
      salutation,
      `Tu as demandé le plan du commentaire de ${a.PLAN_ARRET}. Le PDF s’ouvre sur l’introduction rédigée, avec la problématique et la solution du juge. Il donne ensuite l’annonce du plan et la première sous-partie (I.A.) rédigée.`,
      { lien: a.PLAN_PDF, texte: "Télécharger le plan offert", format: "principal" },
      "Pour t’entraîner, il faut lire l’annonce du plan puis rédiger la première sous-partie à partir de l’arrêt, avant de regarder le modèle. La comparaison avec le modèle permet ensuite de vérifier que ta sous-partie explique ce que le juge a décidé et pourquoi.",
      ...blocRecommandationArret(a, a.PLAN_URL),
      "Si tu as une question sur le commentaire, tu peux m’envoyer un message en répondant à cet email.",
      "Respectueusement,\nJulien\nTrajectoire Droit",
    ], ["l’introduction", "la problématique", "la solution du juge", "la première sous-partie (I.A.) rédigée"], "L’introduction, l’annonce du plan et le I.A. rédigé.");
  }
  if (a.PLAN_EXTRAIT) {
    return construireEmailArret(sujet, [
      salutation,
      `Tu as demandé le plan du commentaire de ${a.PLAN_ARRET}, le voici.`,
      "Dans le PDF, j’ai repris l’introduction avec la problématique et la solution du juge. Tu trouveras ensuite l’annonce du plan et le I.A. rédigé, tel qu’il figure dans le commentaire complet.",
      { lien: a.PLAN_PDF, texte: "Télécharger le plan offert", format: "principal" },
      "Si tu veux t’améliorer en commentaire d’arrêt, fais le commentaire d’arrêt de ton côté à partir de l’arrêt. Ensuite, une fois que tu as fini, compare ce que tu as fait avec mon commentaire corrigé. En plus, ça te fera un petit rappel de cours sur le thème de l’arrêt.",
      "Cependant, avoir seulement le I.A. rédigé ne suffit pas pour bien t’entraîner. Il te faut des corrections complètes.",
      ...blocRecommandationArret(a, a.PLAN_URL),
      "Je travaille tous les jours depuis deux ans sur mes fiches afin de créer les meilleures fiches de droit en France. Donc si tu veux réviser avec mes fiches, n’hésite pas à prendre aussi celles de ta matière.",
      { lien: a.PLAN_FICHE_URL, texte: a.PLAN_FICHE_BOUTON, format: "fiche" },
      "Si tu as une question sur le commentaire, tu peux m’envoyer un message en répondant à cet email.",
      "Respectueusement,\nJulien\nTrajectoire Droit",
    ], [
      "l’introduction", "la problématique", "la solution du juge", "le I.A. rédigé",
      "compare ce que tu as fait", "corrections complètes", "tous les jours depuis deux ans",
    ], "L’introduction, l’annonce du plan et le I.A. rédigé.");
  }
  const paragraphes = [
    salutation,
    `Tu as demandé le plan du commentaire de ${a.PLAN_ARRET}. Le PDF commence par la problématique, c’est-à-dire la question juridique à laquelle le commentaire répond. Il rappelle aussi la solution du juge et annonce les deux parties du commentaire. Pour chaque partie, un paragraphe explique ce que tu peux y développer.`,
    { lien: a.PLAN_PDF, texte: "Télécharger le plan", format: "principal" },
    "Pour préparer ta séance de travaux dirigés, tu peux prendre une sous-partie du plan et essayer de la rédiger. Tu expliques ce que le juge a décidé et pourquoi, en utilisant les articles et les décisions de justice qui concernent cette question. Tu verras ainsi quels points tu arrives à expliquer seul et lesquels demandent de reprendre ton cours.",
    ...blocRecommandationArret(a, a.PLAN_URL),
    "Si tu as une question sur le plan, tu peux répondre à cet email. Je lis moi-même les réponses.",
    "Julien",
  ];
  return construireEmailArret(sujet, paragraphes, ["la problématique", "la solution du juge"]);
}

function construireModeleBrevoPlan() {
  const champs = [
    "PLAN_ARRET", "PLAN_PDF", "PLAN_URL", "OFFRE_ARRET_TEXTE", "OFFRE_ARRET_BOUTON",
    "PLAN_FICHE_URL", "PLAN_FICHE_BOUTON",
  ];
  const attributs = Object.fromEntries(champs.map(champ => [champ, `{{ params.${champ} }}`]));
  const salutation = "Salut{% if params.PRENOM %} {{ params.PRENOM }}{% endif %},";
  return construireEmailPlan({ ...attributs, PLAN_EXTRAIT: true, OFFRE_ARRET_FORMAT: "compilation" }, salutation);
}

const MODELE_PLAN_OFFERT_BREVO = 70;

async function envoyerPlan(email, attributs, apiKey) {
  const message = { to: [{ email }], tags: ["plan-commentaire", attributs.PLAN_SLUG] };
  if (attributs.PLAN_EXTRAIT && attributs.OFFRE_ARRET_FORMAT === "compilation") {
    message.templateId = MODELE_PLAN_OFFERT_BREVO;
    message.params = attributs;
  } else {
    const contenu = construireEmailPlan(attributs);
    Object.assign(message, {
      sender: { name: "Julien", email: "contact@trajectoiredroit.com" },
      replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
      subject: contenu.sujet,
      htmlContent: contenu.html,
      textContent: contenu.texte,
    });
  }
  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": apiKey, accept: "application/json" },
    body: JSON.stringify(message),
  });
  if (!resp.ok) throw new Error(`Brevo ${resp.status}: ${await resp.text()}`);
}

// Fiche d'arrêt offerte en PDF sur les pages « arrêt expliqué » (composant
// assets/js/pdf-offert.js, 03/11/2026). Liste blanche écrite par
// livrables/automatisation/pdf-offert-premier-ecran/generer_fiches_arrets.py.
const FICHES = require('./_fiches-arrets.json');

function ficheValide(fiche) {
  return typeof fiche === "string" && Object.prototype.hasOwnProperty.call(FICHES, fiche)
    && Boolean(PRODUITS[FICHES[fiche].produit]);
}
function minusculeInitiale(t) {
  return t.charAt(0).toLowerCase() + t.slice(1);
}
// « l'arrêt Dauvin » donne « de l'arrêt Dauvin », « le jugement Ménard » donne « du jugement Ménard ».
function deNom(nom) {
  if (/^le /i.test(nom)) return "du " + nom.slice(3);
  if (/^les /i.test(nom)) return "des " + nom.slice(4);
  return "de " + nom;
}
// « Fiche complète Droit des biens L2 » donne « la fiche complète de droit des biens L2 ».
function produitDansPhrase(nom) {
  let m = nom.match(/^Fiche complète (.+)$/);
  if (m) return { phrase: "la fiche complète de " + minusculeInitiale(m[1]), bouton: "Voir la fiche complète" };
  m = nom.match(/^Majeures préparées (.+)$/);
  if (m) return { phrase: "les majeures préparées de " + minusculeInitiale(m[1]), bouton: "Voir les majeures préparées" };
  const titre = nom.split(" · ")[0];
  return { phrase: "le cours « " + titre + " »", bouton: "Voir le cours" };
}
// « Procédure civile · L3 » donne « procédure civile en L3 ».
function matiereDansPhrase(m) {
  const [matiere, niveau] = m.split(" · ");
  return minusculeInitiale(matiere) + (niveau ? " en " + niveau : "");
}
// Même produit et même page que la dernière page du PDF de la fiche (C40, 23/11/2026).
function urlOffreFiche(fiche) {
  return offreDocument('fiche-arret', fiche, 'email').url;
}
// Attributs lus par le premier email de la séquence de bienvenue Brevo (branche
// SOURCE == "fiche-arret" du modèle 1) et par l'email transactionnel ci-dessous.
function attributsFiche(fiche) {
  const f = FICHES[fiche];
  const produit = PRODUITS[f.produit];
  const p = produitDansPhrase(produit.nom);
  const recommandation = recommandationArret(f.page, "fiche-arret", fiche);
  return {
    SOURCE: "fiche-arret",
    MATIERE: f.produit,
    FICHE_SLUG: fiche,
    FICHE_DE: deNom(f.arret),
    FICHE_TITRE: f.titre,
    FICHE_PDF: f.pdf,
    FICHE_MATIERE: matiereDansPhrase(f.matiere),
    FICHE_PRODUIT: p.phrase,
    FICHE_BOUTON: p.bouton,
    FICHE_PRIX: euros(produit.prix),
    FICHE_URL: urlOffreFiche(fiche),
    FICHE_OFFRE_PRIX: euros(offreDocument('fiche-arret', fiche, 'email').prix),
    ...attributsRecommandationArret(recommandation),
  };
}
const NOMBRES_COMMENTAIRES = { 9: "neuf", 10: "dix", 16: "seize" };
const PHRASES_PRIX_FICHE = {
  compilation: "La compilation coûte",
  majeures: "Les majeures préparées coûtent",
  fiche: "La fiche complète coûte",
};


const MATIERES_EQUIVALENTES_FICHE = {
  "droit pénal": "droit pénal général",
  "droit des contrats / des obligations": "droit des contrats",
  "droit de la responsabilité civile / des obligations": "droit des obligations",
};

const REVISIONS_FICHES_TRANSVERSALES = {
  "arret-morsang-sur-orge-1995-explique": "la police administrative",
  "arret-rubin-de-servens-1962-explique": "le rôle du juge administratif",
};

function offreFicheAdaptee(a) {
  const produit = offreDocument("fiche-arret", a.FICHE_SLUG, "email");
  const inscription = a.FICHE_MATIERE?.match(/^(.+?) en (L[123])$/);
  if (!produit || !inscription) return null;

  const coursEnImages = produit.produit === "cours-images-contrats-l2-s1";
  const libelle = produit.nom.match(/^(Fiche complète|Majeures préparées) (.+?) (L[123](?: S[12])?)$/);
  if (!libelle && !coursEnImages) return null;

  const [, matiereArret, annee] = inscription;
  const matiereProgramme = matiereArret === "contrats spéciaux" ? "droit des contrats spéciaux" : matiereArret;
  const intitule = coursEnImages ? "droit des contrats" : minusculeInitiale(libelle[2]);
  const matiereOffre = intitule === "contrats spéciaux" ? "droit des contrats spéciaux" : intitule;
  const niveauOffre = coursEnImages ? "L2 S1" : libelle[3];
  const matieresIdentiques = (MATIERES_EQUIVALENTES_FICHE[matiereProgramme] ?? matiereProgramme)
    === (MATIERES_EQUIVALENTES_FICHE[matiereOffre] ?? matiereOffre);
  const niveauArret = matieresIdentiques && niveauOffre.startsWith(annee) ? niveauOffre : annee;
  const sujetProgramme = a.FICHE_DE.startsWith("du jugement ") ? "Ce jugement"
    : a.FICHE_DE.startsWith("de la décision ") ? "Cette décision"
      : "Cet arrêt";
  const programme = `${sujetProgramme} fait partie du programme de ${matiereProgramme} (${niveauArret}).`;
  const revision = matieresIdentiques ? "toute la matière"
    : REVISIONS_FICHES_TRANSVERSALES[a.FICHE_SLUG] ?? `le cours de ${matiereOffre}`;
  if (coursEnImages) {
    return {
      formatTelechargement: "fiche",
      formatBouton: "principal",
      bouton: `Voir le cours « ${produit.nom.split(" · ")[0]} » (${niveauOffre})`,
      avantBouton: [
        `${programme} Si tu veux réviser ${revision} avant tes partiels, je te conseille le cours ci-dessous.`,
        `Le cours coûte ${a.FICHE_OFFRE_PRIX}.`,
      ],
    };
  }
  if (libelle[1] === "Majeures préparées") {
    return {
      formatTelechargement: "fiche",
      formatBouton: "majeuresBleu",
      bouton: `Voir les majeures préparées de ${matiereOffre} (${niveauOffre})`,
      avantBouton: [
        {
          texte: `Si tu veux ${OBJECTIF_CAS_ET_COMMENTAIRE}, je te conseille les majeures préparées de ${matiereOffre}.`,
          groupesEnGras: ["15/20", "cas pratique", "majeures préparées"].map(expression => ({ expression, couleur: "#0F172A" })),
        },
        PRESENTATION_MAJEURES,
        `${PHRASES_PRIX_FICHE.majeures} ${a.FICHE_OFFRE_PRIX}.`,
      ],
    };
  }
  return {
    formatTelechargement: "fiche",
    formatBouton: "principal",
    bouton: `Voir la fiche complète de ${matiereOffre} (${niveauOffre})`,
    avantBouton: [
      `${programme} Si tu veux réviser ${revision} avant tes partiels, je te conseille la fiche complète ci-dessous.`,
      `${PHRASES_PRIX_FICHE.fiche} ${a.FICHE_OFFRE_PRIX}.`,
    ],
    apresBouton: [{ texte: TEXTE_TRAVAIL_FICHES, groupesEnGras: QUALITES_FICHES_EN_GRAS }],
  };
}

function construireEmailFiche(a) {
  const fiche = FICHES[a.FICHE_SLUG];
  const offre = recommandationsParPage.get(fiche?.page);
  const autres = offre?.commentaireDansCompilation ? COMPTES[offre.produit] - 1 : 0;
  let offreRelue;
  let paragraphesOffre;
  if (a.FICHE_SLUG === "arret-action-directe-fabricant-1986-explique") {
    offreRelue = {
      formatTelechargement: "lienSouligne",
      formatBouton: "principal",
      bouton: "Voir la fiche complète de droit des contrats spéciaux (L3 S1)",
    };
    paragraphesOffre = [{
      texte: `Cet arrêt fait partie du programme du droit des contrats spéciaux (L3 S1). Si tu veux réviser toute la matière avant tes partiels afin de viser 17/20, je te conseille la fiche complète ci-dessous. ${TEXTE_TRAVAIL_FICHES}`,
      groupesEnGras: [{ expression: "17/20", couleur: "#0F172A" }, ...QUALITES_FICHES_EN_GRAS],
    }];
  } else if (a.FICHE_SLUG === "arret-iron-mountain-2020-explique") {
    offreRelue = {
      formatTelechargement: "fiche",
      formatBouton: "principal",
      bouton: "Voir la fiche complète de droit des sociétés (L3 S1)",
      apresBouton: [{ texte: TEXTE_TRAVAIL_FICHES, groupesEnGras: QUALITES_FICHES_EN_GRAS }],
    };
    paragraphesOffre = [
      "Cet arrêt fait partie du programme de droit des sociétés en L3 S1. Si tu veux réviser toute la matière avant tes partiels, je te conseille la fiche complète ci-dessous.",
      `${PHRASES_PRIX_FICHE.fiche} ${a.FICHE_OFFRE_PRIX}.`,
    ];
  } else if (a.FICHE_SLUG === "arret-baldus-explique" || a.FICHE_SLUG === "arret-poussin-1978-explique") {
    offreRelue = {
      formatTelechargement: "fiche",
      formatBouton: "majeuresBleu",
      bouton: "Voir les majeures préparées de droit des contrats (L2 S1)",
    };
    paragraphesOffre = [
      {
        texte: `Si tu veux ${OBJECTIF_CAS_ET_COMMENTAIRE}, je te conseille les majeures préparées de droit des contrats.`,
        groupesEnGras: ["15/20", "cas pratique"].map(expression => ({ expression, couleur: "#0F172A" })),
      },
      PRESENTATION_MAJEURES,
      `${PHRASES_PRIX_FICHE.majeures} ${a.FICHE_OFFRE_PRIX}.`,
    ];
  } else if (autres > 1 && a.OFFRE_ARRET_FORMAT === "compilation") {
    const nombre = NOMBRES_COMMENTAIRES[autres] ?? String(autres);
    paragraphesOffre = [{
      texte: `Si tu veux obtenir la correction du commentaire de cet arrêt en intégralité (copie type 20/20), tu peux la retrouver avec ${nombre} autres commentaires corrigés, rédigés intégralement. Ces corrigés se trouvent dans la compilation de la matière ci-dessous. La compilation coûte ${a.FICHE_OFFRE_PRIX}.`,
      groupesEnGras: ["en intégralité", { expression: "copie type 20/20", couleur: "#000000" }, nombre],
    }];
  } else if (a.OFFRE_ARRET_FORMAT) {
    const prix = PHRASES_PRIX_FICHE[a.OFFRE_ARRET_FORMAT] ?? "Le support coûte";
    paragraphesOffre = [a.OFFRE_ARRET_TEXTE, `${prix} ${a.FICHE_OFFRE_PRIX}.`];
  } else {
    offreRelue = offreFicheAdaptee(a);
    paragraphesOffre = offreRelue?.avantBouton ?? [`${a.FICHE_TITRE} fait partie du programme de ${a.FICHE_MATIERE}. Pour réviser toute la matière avant tes partiels, je te conseille donc ${a.FICHE_PRODUIT}, à ${a.FICHE_PRIX}.`];
  }
  const ficheDemandee = a.FICHE_SLUG === "arret-mandat-apparent-1962-explique"
    ? "de l’arrêt sur le mandat apparent"
    : a.FICHE_DE;
  const nomFiche = offreRelue ? "fiche d’arrêt" : "fiche";
  const paragraphes = [
    SALUT_PDF(a),
    {
      texte: `Tu as demandé la fiche ${ficheDemandee}. Voici ci-dessous la fiche d’arrêt rédigée intégralement.`,
      groupesEnGras: offreRelue ? [{ expression: "rédigée intégralement", couleur: "#0F172A" }] : [],
    },
    {
      lien: a.FICHE_PDF,
      texte: "Télécharger la fiche d’arrêt offerte",
      format: offreRelue?.formatTelechargement ?? "principal",
    },
    `Pour apprendre cette ${nomFiche} par cœur, je te conseille de la lire une fois en entier. Ensuite, sans regarder la fiche, essaye de te rappeler chaque étape. C’est ce qui distingue la lecture passive de la révision active.`,
    offreRelue
      ? "C’est la meilleure façon de réviser par cœur cette fiche, mais aussi tes cours en général."
      : "La révision active, c’est quand tu fais un effort de mémoire pour te rappeler et c’est la seule façon de réviser. C’est la meilleure façon pour réviser par cœur cette fiche, mais aussi tes cours.",
    ...paragraphesOffre,
    {
      lien: a.FICHE_URL,
      texte: offreRelue?.bouton ?? (a.OFFRE_ARRET_BOUTON || a.FICHE_BOUTON),
      format: offreRelue?.formatBouton ?? a.OFFRE_ARRET_FORMAT,
    },
    ...(offreRelue?.apresBouton ?? []),
    offreRelue
      ? QUESTION_FORMATS
      : "Si tu as une question sur l’arrêt, tu peux répondre à cet email. Je lis moi-même les réponses.",
    "Julien\nTrajectoire Droit",
  ];
  return construireEmailArret(`Ta fiche ${a.FICHE_DE}`, paragraphes, [
    "la lire une fois en entier",
    "essaye de te rappeler chaque étape",
  ]);
}
async function envoyerFiche(email, attributs, apiKey) {
  const contenu = construireEmailFiche(attributs);
  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": apiKey, accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "Julien", email: "contact@trajectoiredroit.com" },
      to: [{ email }],
      replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
      subject: contenu.sujet,
      htmlContent: contenu.html,
      textContent: contenu.texte,
      tags: ["fiche-arret", attributs.FICHE_SLUG],
    }),
  });
  if (!resp.ok) throw new Error(`Brevo ${resp.status}: ${await resp.text()}`);
}
// Sujet blanc du DCG offert sur sujet-dcg-ue2-droit-des-affaires-corrige.html (24/12/2026).
// Liste Brevo séparée, sans la newsletter ni la séquence des étudiants en licence.
const SUJET_DCG = {
  pdf: `${R2_PUBLIC}/tjd/dcg/sujet-blanc-dcg-ue2-2027-corrige.pdf`,
  liste: 22,
  pagesSujet: 6,
};

function construireEmailDcg(a = {}) {
  return construireEmailArret("Ton sujet blanc du DCG en droit des affaires, avec son corrigé", [
    SALUT_PDF(a),
    "Voici le sujet blanc de l’UE2 et son corrigé, réunis dans le même PDF.",
    { lien: SUJET_DCG.pdf, texte: "Ouvrir le sujet et son corrigé", format: "principal" },
    `Le sujet occupe les ${SUJET_DCG.pagesSujet} premières pages, et le corrigé commence juste après. Garde donc trois heures devant toi et rédige ta copie sans code ni calculatrice, comme le jour de l’épreuve. Ensuite, compare ta copie avec le barème de chaque question.`,
    "Si une question t’a bloqué, réponds à cet email et dis-moi laquelle. Je m’en servirai pour préparer le prochain sujet.",
    "Julien",
  ], ["trois heures", "barème de chaque question"]);
}

async function envoyerDcg(email, attributs, apiKey) {
  const contenu = construireEmailDcg(attributs);
  const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": apiKey, accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "Julien", email: "contact@trajectoiredroit.com" },
      to: [{ email }],
      replyTo: { email: "julien.prof1@gmail.com", name: "Julien" },
      subject: contenu.sujet,
      htmlContent: contenu.html,
      textContent: contenu.texte,
      tags: ["sujet-dcg-ue2"],
    }),
  });
  if (!resp.ok) throw new Error(`Brevo ${resp.status}: ${await resp.text()}`);
}

function ipVisiteur(req) {
  const brut = (req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "";
  return String(brut).split(",")[0].trim() || "inconnue";
}

async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: "Configuration manquante." });
    return;
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const email = (body.email || "").trim().toLowerCase();
    const source = typeof body.source === "string" && body.source.trim() ? body.source.trim() : "assistant-chat";
    const avecMatiere = body.matiere !== undefined && body.matiere !== null && body.matiere !== "";

    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ error: "Email invalide." });
      return;
    }

    const proposition = suggestionEmail(email);
    if (body.essai !== undefined && body.essai !== null && body.essai !== "") {
      // Les anciens formulaires envoient un produit et des numéros de majeures.
      // Le contenu livré est le même pour chaque demande.
      if (proposition && body.confirmerDomaine !== true) {
        return res.status(409).json({ error: 'Vérifie le domaine de ton adresse email.', suggestion: proposition });
      }
      const varianteEssai = ESSAI.lireVariante(body.variante);
      if (typeof body.site === "string" && body.site.trim()) return res.status(200).json({ ok: true, kit: ESSAI.KIT_URL });
      if (limiteAtteinte(ipVisiteur(req)) || limiteAtteinte("email:" + email)) {
        return res.status(429).json({ error: "Trop de demandes. Réessaie dans quelques minutes." });
      }
      let remise = null;
      try {
        remise = await ESSAI.creerCode(process.env.STRIPE_SECRET_KEY, varianteEssai);
      } catch (e) {
        console.error("essai-majeures code Stripe impossible", e && e.code ? e.code : e && e.message);
      }
      const { ESSAI_URL_DA, ESSAI_URL_TOUTES, ESSAI_VARIANTE, ...attributs } = ESSAI.attributsEssai(remise, varianteEssai);
      // Liste 9 « Essai majeures préparées ». Elle déclenche sa propre séquence de
      // bienvenue dans Brevo, sans le premier email générique de la liste 3 (08/11/2026).
      const profil = await lireProfil(email, apiKey);
      const inscription = await inscrireContact(email, attributs, apiKey, [ESSAI.LISTE_BREVO], profil);
      if (!inscription.ok) {
        console.error("Brevo error:", inscription.status, inscription.detail);
        return res.status(502).json({ error: "Inscription impossible pour le moment." });
      }
      await ESSAI.envoyerEssai(email, {
        ...attributs,
        ESSAI_URL_DA,
        ESSAI_URL_TOUTES,
        ESSAI_VARIANTE,
        PRENOM: prenomDuContact(profil?.attributes),
      }, apiKey);
      poserCookieContact(res, email);
      return res.status(200).json({ ok: true, envoye: true, kit: attributs.ESSAI_KIT });
    }
    if ((avecMatiere || body.exercice) && proposition && body.confirmerDomaine !== true) {
      return res.status(409).json({ error: 'Vérifie le domaine de ton adresse email.', suggestion: proposition });
    }
    if (body.exercice) {
      const exercice = String(body.exercice);
      const attributs = attributsExercice(exercice);
      if (!attributs) return res.status(400).json({ error: 'Exercice inconnu.' });
      return await traiterCorrige(req, res, body, email, apiKey, attributs, ["corrige-exercice", exercice]);
    }
    if (body.fiche !== undefined && body.fiche !== null && body.fiche !== "") {
      const fiche = String(body.fiche).trim();
      if (!ficheValide(fiche)) return res.status(400).json({ error: "Fiche inconnue." });
      if (proposition && body.confirmerDomaine !== true) {
        return res.status(409).json({ error: 'Vérifie le domaine de ton adresse email.', suggestion: proposition });
      }
      if (typeof body.site === "string" && body.site.trim()) return res.status(200).json({ ok: true });
      if (limiteAtteinte(ipVisiteur(req)) || limiteAtteinte("email:" + email)) {
        return res.status(429).json({ error: "Trop de demandes. Réessaie dans quelques minutes." });
      }
      const envoye = await livrerPdf(email, attributsFiche(fiche), apiKey, a => envoyerFiche(email, a, apiKey));
      if (!envoye) return res.status(502).json({ error: "Inscription impossible pour le moment." });
      poserCookieContact(res, email);
      return res.status(200).json({ ok: true, envoye: true });
    }
    if (body.dcg) {
      if (String(body.dcg) !== "ue2-2027") return res.status(400).json({ error: "Sujet inconnu." });
      if (proposition && body.confirmerDomaine !== true) {
        return res.status(409).json({ error: 'Vérifie le domaine de ton adresse email.', suggestion: proposition });
      }
      if (typeof body.site === "string" && body.site.trim()) return res.status(200).json({ ok: true });
      if (limiteAtteinte(ipVisiteur(req)) || limiteAtteinte("email:" + email)) {
        return res.status(429).json({ error: "Trop de demandes. Réessaie dans quelques minutes." });
      }
      const profil = await lireProfil(email, apiKey);
      const inscription = await inscrireContact(email, { SOURCE: "sujet-dcg-ue2" }, apiKey, [SUJET_DCG.liste], profil);
      if (!inscription.ok) {
        console.error("Brevo error:", inscription.status, inscription.detail);
        return res.status(502).json({ error: "Inscription impossible pour le moment." });
      }
      await envoyerDcg(email, { PRENOM: prenomDuContact(profil?.attributes) }, apiKey);
      return res.status(200).json({ ok: true, envoye: true });
    }
    if (body.plan !== undefined && body.plan !== null && body.plan !== "") {
      const plan = String(body.plan).trim();
      if (!planValide(plan)) return res.status(400).json({ error: "Plan inconnu." });
      if (proposition && body.confirmerDomaine !== true) {
        return res.status(409).json({ error: 'Vérifie le domaine de ton adresse email.', suggestion: proposition });
      }
      if (typeof body.site === "string" && body.site.trim()) return res.status(200).json({ ok: true });
      if (limiteAtteinte(ipVisiteur(req)) || limiteAtteinte("email:" + email)) {
        return res.status(429).json({ error: "Trop de demandes. Réessaie dans quelques minutes." });
      }
      const envoye = await livrerPdf(email, attributsPlan(plan), apiKey, a => envoyerPlan(email, a, apiKey));
      if (!envoye) return res.status(502).json({ error: "Inscription impossible pour le moment." });
      poserCookieContact(res, email);
      return res.status(200).json({ ok: true, envoye: true });
    }
    if (!avecMatiere) {
      const inscription = await inscrireContact(email, { SOURCE: source, LIVRAISON_PDF_SITE: false }, apiKey);
      if (inscription.ok) {
        poserCookieContact(res, email);
        res.status(200).json({ ok: true });
        return;
      }
      console.error("Brevo error:", inscription.status, inscription.detail);
      res.status(502).json({ error: "Inscription impossible pour le moment." });
      return;
    }

    const matiere = String(body.matiere).trim();
    if (!matiereValide(matiere)) {
      res.status(400).json({ error: "Matière inconnue." });
      return;
    }

    return await traiterCorrige(req, res, body, email, apiKey, attributsCorrige(matiere), ["corrige-offert", matiere]);
  } catch (err) {
    console.error("lead handler error:", err);
    res.status(500).json({ error: "Une erreur est survenue." });
  }
}

module.exports = handler;
module.exports.CORRIGES_OFFERTS = CORRIGES_OFFERTS;
module.exports.construireEmailCorrigeOffert = construireEmailCorrigeOffert;
module.exports.urlPdf = urlPdf;
module.exports.attributsCorrige = attributsCorrige;
module.exports.attributsPlan = attributsPlan;
module.exports.construireEmailPlan = construireEmailPlan;
module.exports.construireModeleBrevoPlan = construireModeleBrevoPlan;
module.exports.attributsFiche = attributsFiche;
module.exports.construireEmailFiche = construireEmailFiche;
module.exports.construireEmailDcg = construireEmailDcg;
module.exports.SUJET_DCG = SUJET_DCG;
