// Année et semestre de chaque produit, affichés en pastilles de couleur sous le titre et entre parenthèses dans le titre.
// Une année ou un semestre absent des données du site reste absent de la carte.
const PRODUITS = require('../api/_produits');

const CATALOGUES = ['formations.html', 'majeures-preparees.html', 'corriges.html', 'commentaires-arret-corriges.html', 'flashcards-qcm.html', 'revisions.html', 'fiche-arrets.html'];
const CARTE = /<article\b[^>]*\bclass="[^"]*\bcard--product\b[^"]*"[^>]*>[\s\S]*?<\/article>/g;
const META = /(<div class="product__meta">)([\s\S]*?)(<\/div>)/;
const DEBUT_META = /^(\s*)<span>(L[123])(?:(?:<\/span>\s*<span>·<\/span>\s*<span>|\s*·\s*|\s+)(Semestre\s+[12]|S[12](?:\s+(?:ou|\/)\s+S[12])?|Année))?<\/span>/i;
const TITRE = /(<(h[1-6]|p)\b[^>]*\bclass="(?:product__title|article-produit-inline__title|conversion-offer__title)"[^>]*>)([\s\S]*?)(<\/\2>)/;
const ENCART = /<div class="article-produit-inline(?: [^"]*)?"[^>]*>(?:(?!<div class="article-produit-inline[ "])[\s\S])*?<div class="article-produit-inline__actions">[\s\S]*?<\/div>/g;
const OFFRE = /<(section|aside|div)\b[^>]*\bclass="conversion-offer(?: [^"]*)?"[^>]*>[\s\S]*?<\/\1>/g;
// Encart dont la structure diffère : seul le titre renseigne l'année et le semestre.
const TITRE_SEUL = /<(h[1-6]|p)\b[^>]*\bclass="(?:article-produit-inline__title|conversion-offer__title)"[^>]*>(?:(?!<\/\1>)[\s\S])*<\/\1>(?!\s*<p class="reperes">)/g;

// Matières que le catalogue des fiches complètes annonce sur l'année entière.
const ANNEE = /-(?:personnes(?:-l1)?|relations-internationales(?:-l1)?|biens(?:-l2)?|contrats-speciaux-l3|procedure-penale(?:-l3)?)$/;
// Anciens identifiants sans semestre, dont la matière ne s'enseigne que sur un semestre au catalogue.
const PERIODES = {
  'fiche-arret-administratif': 'Année', 'fiche-arret-contrats': 'S1', 'fiche-arret-obligations': 'S2',
  'fiche-arret-famille': 'S2', 'fiche-arret-intro-droit-l1': 'S1', 'citations-intro-droit-l1': 'S1',
  'maj-intro-droit-l1': 'S1', 'cas-pratique-intro-droit-l1': 'S1', 'dissertation-intro-droit-l1': 'S1',
  'maj-contrats-speciaux-l3': 'S1', 'maj-procedure-penale-l3': 'S1',
  // Leur sommaire suit le programme du semestre 1 ; celui du travail ajoute les relations collectives du semestre 2.
  'fiche-arret-societes': 'S1', 'citations-societes-l3': 'S1', 'citations-travail-l3': 'Année',
  // Semestre le plus fréquent dans les maquettes des facultés, relevé du 25/12/2026.
  'citations-rgo-l3': 'S2', 'citations-ue': 'S2', 'citations-libertes-fondamentales': 'S1 / S2',
};
const NIVEAUX = { 'citations-ue': 'L2', 'citations-libertes-fondamentales': 'L3' };

const texte = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function lirePeriode(source) {
  if (!source) return null;
  if (/\bS1\s*(?:ou|\/)\s*S2\b/i.test(source)) return 'S1 / S2';
  const semestres = new Set([...source.matchAll(/\b(?:semestre\s+|S)([12])\b/gi)].map(m => 'S' + m[1]));
  if (semestres.size === 1) return [...semestres][0];
  return semestres.size === 0 && /\bann[ée]e\b/i.test(source) ? 'Année' : null;
}

function reperesIdentifiant(id, connus = {}) {
  if (!id) return {};
  const nom = PRODUITS[id]?.nom || '';
  const slug = id.match(/-l([123])(?:-s([12]))?(?:-|$)/);
  const niveau = connus[id]?.niveau || nom.match(/\bL[123]\b/)?.[0] || (slug && 'L' + slug[1]) || NIVEAUX[id] || null;
  if (id.startsWith('pack-')) return { niveau };
  const periode = connus[id]?.periode || lirePeriode(nom) || (slug?.[2] && 'S' + slug[2])
    || PERIODES[id] || (ANNEE.test(id) ? 'Année' : null);
  return { niveau, periode };
}

function reperesCarte(carte, connus) {
  const meta = carte.match(META)?.[2] || '';
  const debut = meta.match(DEBUT_META);
  const titre = texte(carte.match(TITRE)?.[3] || '');
  const id = carte.match(/\bdata-tjd-produit="([^"]+)"/)?.[1];
  const produit = reperesIdentifiant(id, connus);
  const pack = !id || id.startsWith('pack-');
  const niveauxTitre = new Set(titre.match(/\bL(?:icence )?[123]\b/g) || []);
  const niveau = debut?.[2].toUpperCase()
    || (niveauxTitre.size === 1 && 'L' + [...niveauxTitre][0].slice(-1))
    || (/\bL[123] \+ L[123]/.test(texte(meta)) ? null : carte.match(/\bdata-niveau="(L[123])"/)?.[1] || produit.niveau);
  if (!niveau) return {};
  const semestre = carte.match(/\bdata-catalogue-semestre="([12])"/)?.[1];
  const periode = pack ? lirePeriode(debut?.[3])
    : lirePeriode(debut?.[3]) || lirePeriode(titre.replace(/toute l.année/i, 'année'))
      || connus[id]?.periode || lirePeriode(PRODUITS[id]?.nom) || (/-s([12])(?:-|$)/.test(id) && 'S' + id.match(/-s([12])(?:-|$)/)[1])
      || (semestre && 'S' + semestre) || produit.periode;
  return { niveau, periode: periode || null };
}

function pastilles({ niveau, periode }) {
  const annee = `<span class="repere repere--${niveau.toLowerCase()}">${niveau}</span>`;
  if (!periode) return annee;
  const libelle = /^S[12]$/.test(periode) ? 'Semestre ' + periode[1] : periode;
  const couleur = /^S[12]$/.test(periode) ? periode.toLowerCase() : 'annee';
  return `${annee} <span class="product__periode repere repere--${couleur}">${libelle}</span>`;
}

function preciserTitre(bloc, { periode }, condition = () => true) {
  if (!/^S[12]$/.test(periode || '')) return bloc;
  return bloc.replace(TITRE, (tout, debut, balise, contenu, fin) => {
    const lu = texte(contenu);
    if (/\b(?:S[12]|semestre)\b|ann[ée]e/i.test(lu) || !condition(lu)) return tout;
    return `${debut}${contenu.trimEnd()} (${periode})${fin}`;
  });
}

function marquerCarte(carte, connus) {
  const reperes = reperesCarte(carte, connus);
  if (!reperes.niveau) return carte;
  const avecTitre = preciserTitre(carte, reperes);
  if (!META.test(avecTitre)) {
    return avecTitre.replace(TITRE, tout => `${tout}\n              <div class="product__meta">${pastilles(reperes)}</div>`);
  }
  return avecTitre.replace(META, (_, debut, meta, fin) => {
    const contenu = DEBUT_META.test(meta)
      ? meta.replace(DEBUT_META, (tout, indentation) => indentation + pastilles(reperes))
      : pastilles(reperes) + '<span>·</span>' + meta.trimStart();
    return debut + contenu + fin;
  });
}

function marquerOffre(bloc, connus) {
  const titre = texte(bloc.match(TITRE)?.[3] || '');
  if (!titre) return bloc;
  let ids = [...new Set([...bloc.matchAll(/\bdata-(?:tjd-produit|apercu-cta)="([^"]+)"/g)].map(m => m[1]))];
  if (!ids.length) {
    ids = [...new Set([...bloc.matchAll(/assets\/(?:covers|apercus\/[a-z0-9-]+)\/([a-z0-9-]+)[./]/g)].map(m => m[1]))].filter(id => PRODUITS[id]);
  }
  const unitaires = ids.filter(id => !id.startsWith('pack-'));
  const lus = (unitaires.length ? unitaires : ids).map(id => reperesIdentifiant(id, connus));
  const commun = cle => new Set(lus.map(r => r[cle] || null)).size === 1 ? lus[0][cle] || null : null;
  const niveauxTitre = new Set(titre.match(/\bL[123]\b/g) || []);
  const niveau = niveauxTitre.size === 1 ? [...niveauxTitre][0] : niveauxTitre.size ? null : commun('niveau');
  if (!niveau) return bloc;
  const periode = /\bS1\b.*\bS2\b/.test(titre) ? null : lirePeriode(titre) || (commun('niveau') === niveau ? commun('periode') : null);
  const reperes = { niveau, periode };
  return preciserTitre(bloc, reperes, lu => /\bL[123]$/.test(lu))
    .replace(TITRE, tout => `${tout}\n    <p class="reperes">${pastilles(reperes)}</p>`);
}

function releverReperes(lirePage) {
  const connus = {};
  for (const page of CATALOGUES) {
    for (const [carte] of (lirePage(page) || '').matchAll(CARTE)) {
      const id = carte.match(/\bdata-tjd-produit="([^"]+)"/)?.[1];
      if (!id || id.startsWith('pack-')) continue;
      const { niveau, periode } = reperesCarte(carte, {});
      if (niveau && !connus[id]?.periode) connus[id] = { niveau, periode };
    }
  }
  return connus;
}

function ajouterReperes(html, connus = {}) {
  return html.replace(CARTE, carte => marquerCarte(carte, connus))
    .replace(ENCART, bloc => marquerOffre(bloc, connus))
    .replace(OFFRE, bloc => marquerOffre(bloc, connus))
    .replace(TITRE_SEUL, bloc => marquerOffre(bloc, connus));
}

module.exports = { ajouterReperes, releverReperes, reperesIdentifiant };
