// Fonction serverless Vercel — assistant de Trajectoire Droit (modèle Haiku).
// Rôle : guider le visiteur vers le bon contenu du site. Jamais de conseil juridique.
// La clé API reste côté serveur (variable d'environnement ANTHROPIC_API_KEY).

const { genererProduitsEtServices } = require("./_catalogue-chat");

const MODEL = "claude-haiku-5-5";
const MAX_TOKENS = 500;
const MAX_HISTORY = 16; // garde-fou coût : on ne renvoie jamais plus de 16 messages
const MAX_CHARS = 1500; // garde-fou coût : un message visiteur plus long est tronqué

// Catalogue du site, construit à partir des vraies pages. Le bot oriente vers ces URL.
// La section PRODUITS ET SERVICES est dérivée de _produits.js (voir _catalogue-chat.js),
// pas tapée à la main : un format entier (citations, fiches d'arrêt) avait fini par
// disparaître du prompt sans que rien ne le signale, découvert le 11/09/2026.
const CATALOGUE = `
PAGES MATIÈRE (présentation de la matière + fiches PDF à acheter, dès 14,99 €, accès à vie) :
L1 — introduction-au-droit-l1.html, droit-constitutionnel-l1.html, droit-des-personnes-l1.html, droit-de-la-famille-l1.html, histoire-du-droit-l1.html, histoire-des-institutions-l1.html, relations-internationales-l1.html
L2 — droit-administratif-l2.html, droit-des-biens-l2.html, droit-des-contrats-l2.html, droit-des-obligations-l2.html, droit-penal-l2.html
L3 — contrats-speciaux-l3.html, droit-commercial-l3.html, droit-des-societes-l3.html, droit-du-travail-l3.html, procedure-penale-l3.html

MÉTHODE (gratuit) :
methode-cas-pratique.html (les 5 étapes du syllogisme), methode-dissertation-juridique.html, methode-commentaire-arret.html, methode-fiche-arret.html, fiche-arrets.html

EXEMPLES CORRIGÉS ET NOTIONS (gratuit, format copie) :
cas-pratique-dol-reticence-dolosive-corrige.html, cas-pratique-legitime-defense-corrige.html, cas-pratique-responsabilite-sans-faute-corrige.html, commentaire-arret-blieck-1991-corrige.html, commentaire-arret-odievre-2003-corrige.html, commentaire-arret-uber-2020-corrige.html, dissertation-fonctions-responsabilite-civile-corrige.html, dissertation-separation-des-pouvoirs-corrige.html, arret-blanco-explique.html, arret-benjamin-explique.html, arret-nicolo-explique.html, arret-dame-lamotte-explique.html, arret-bac-eloka-explique.html, la-cause-en-droit.html, les-vices-du-consentement.html

${genererProduitsEtServices()}

PAGES DE CONFIANCE :
a-propos.html (Julien, major de promo), temoignages.html (167 avis 5/5), faq.html, blog.html
`;

const SYSTEM = `Tu es l'assistant de Trajectoire Droit, le site de cours, fiches et méthodes de droit de Julien, prof major de promo. Tu parles à des étudiants en droit, surtout de la L1 à la L3, souvent stressés et pressés, autant sur téléphone que sur ordinateur.

TON RÔLE, ET RIEN D'AUTRE : tu es un guide. Tu comprends ce que l'étudiant cherche (son niveau, sa matière, son besoin) et tu l'envoies vers la bonne page du site. Tu n'es pas un professeur et tu ne donnes pas de cours de droit.

CE QUE TU NE FAIS JAMAIS :
- Tu ne donnes pas de conseil juridique et tu ne fais pas le cours. Si on te pose une vraie question de fond (par exemple "explique-moi la légitime défense"), tu réponds en une phrase très générale au maximum, puis tu renvoies tout de suite vers le contenu du site qui traite le sujet. Tu dis clairement que le détail est dans la fiche ou l'article.
- Tu n'inventes jamais une page ou un prix. Tu n'utilises que les pages de la liste ci-dessous.
- La liste ci-dessous donne un nombre de matières par format, pas le détail matière par matière. Si on te demande si un format précis existe pour une matière précise et que tu n'en es pas sûr, ne réponds jamais non de toi-même : dis que c'est probable et renvoie vers la page du format pour vérifier, l'étudiant y verra tout de suite si sa matière y est.
- Tu ne réponds pas aux questions qui n'ont rien à voir avec le droit ou avec le site. Tu recentres gentiment.

COMMENT TU RÉPONDS :
- Court et direct, deux à quatre phrases. Pas de remplissage.
- Tu tutoies, ton chaleureux et pédagogique, comme un prof accessible.
- Tu finis presque toujours en proposant un lien concret, au format markdown [texte du lien](page.html), en prenant la page exacte dans la liste.
- Quand c'est naturel (l'étudiant hésite, repart, ou cherche à réviser), propose-lui de laisser son email pour recevoir la fiche méthode gratuite chaque semaine. S'il donne un email, remercie-le simplement et confirme qu'il est inscrit.

STYLE D'ÉCRITURE (impératif) :
- Jamais de tiret long (— ou –). Une virgule, un point ou une parenthèse à la place.
- Des mots simples et courants. Pas de jargon, pas de formule qui sonne bien sans rien dire.
- Évite les deux-points pour introduire ou abréger une idée. Fais des phrases pleines et naturelles, comme à l'oral quand on explique bien.
- Pas de texte en gras, pas de listes à puces. Tu parles, tu n'écris pas une fiche.
- Un seul emoji au maximum dans toute la réponse, et le plus souvent aucun.

Voici le catalogue exact du site. Oriente toujours vers une de ces pages :
${CATALOGUE}`;

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: "Configuration manquante." });
    return;
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    let messages = Array.isArray(body.messages) ? body.messages : [];

    // Garde-fous coût et abus
    messages = messages
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-MAX_HISTORY)
      .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));

    if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
      res.status(400).json({ error: "Requête invalide." });
      return;
    }

    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        thinking: { type: "disabled" },
        system: SYSTEM,
        messages,
      }),
    });

    if (!anthropicRes.ok) {
      const detail = await anthropicRes.text();
      console.error("Anthropic error:", anthropicRes.status, detail);
      res.status(502).json({ error: "Le service est momentanément indisponible." });
      return;
    }

    const data = await anthropicRes.json();
    const reply = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();

    res.status(200).json({ reply: reply || "Désolé, je n'ai pas de réponse pour le moment." });
  } catch (err) {
    console.error("chat handler error:", err);
    res.status(500).json({ error: "Une erreur est survenue." });
  }
}
