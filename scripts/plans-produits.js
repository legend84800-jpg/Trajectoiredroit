const majeures = require('./plans-majeures.json');
const fichesEtCorriges = require('./plans-fiches-corriges.json');
const { niveauMajeures } = require('./libelles-offres');
// Les éditions d'un même support ont le même plan.
for (const [id, { editionDe, sansCarte }] of Object.entries(require('../api/_produits'))) {
  for (const liste of [majeures, fichesEtCorriges]) {
    if (editionDe && !sansCarte && liste[editionDe]) liste[id] = liste[editionDe];
  }
}
const plans = { ...majeures, ...fichesEtCorriges };
const MAX_PAGES_APERCU = 6;
const ICONE_PLAN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>';

const BOUTON_APERCU = /<button\b(?=[^>]*\bdata-apercu-cta="([a-z0-9-]+)")(?=[^>]*\bdata-apercu='([^']+)')[^>]*>[\s\S]*?<\/button>/g;
const CARTE_PRODUIT = /<article\b(?=[^>]*\bclass="[^"]*\bcard--product\b)[^>]*>[\s\S]*?<\/article>/g;

function echapper(texte) {
  return texte.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const nombres = { 10: 'dix', 11: 'onze', 12: 'douze', 13: 'treize', 14: 'quatorze', 15: 'quinze', 16: 'seize', 17: 'dix-sept', 21: 'vingt et un', 24: 'vingt-quatre' };
function nomListe(id, nombre) {
  const nom = id.startsWith('commentaire-') ? 'commentaires' : id.startsWith('cas-pratique-') ? 'exercices' : 'sujets';
  return 'les ' + (nombres[nombre] || nombre) + ' ' + nom;
}
function rendrePlan(id, groupes) {
  const plan = plans[id];
  let index = 0;
  const sections = groupes.map(groupe => {
    const liste = (groupe.majeures ?? groupe.titres).map(([numero, nom, corrige]) => {
      const repere = numero ? `<span class="apercu-plan__numero">${echapper(numero)}.</span> ` : '';
      if (!plan.nombre) return `<li>${repere}<span>${echapper(nom)}</span></li>`;
      const page = plan.debuts?.[index++];
      const numeroPage = page ? `<span class="apercu-plan__page">p. ${page}</span>` : '';
      const bouton = index === 1 && plan.extraits && plan.planY
        ? `<button type="button" class="apercu-plan__brouillon" aria-haspopup="dialog" data-brouillon="${echapper(plan.extraits[0])}" data-position="${plan.planY}">Voir le plan du premier sujet</button>` : '';
      const lien = corrige ? `<a data-debut-corrige href="/${echapper(corrige.page)}#introduction">${echapper(corrige.libelle)}</a>` : '';
      return `<li><span class="apercu-plan__sujet">${echapper(nom)}${bouton}${lien}</span>${numeroPage}</li>`;
    }).join('\n');
    const titre = groupe.titre;
    const enTete = titre ? `<h4>${echapper(titre)}</h4>\n` : '';
    return `<section>${enTete}<ol role="list">\n${liste}\n</ol></section>`;
  }).join('\n');
  return `<template id="apercu-plan-${id}"><div class="apercu-plan">\n${sections}\n</div></template>`;
}

function compacterCarte(carte) {
  const id = carte.match(/\bdata-tjd-produit="([^"]+)"/)?.[1];
  const plan = fichesEtCorriges[id];
  if (!plan) return carte;
  const compacte = carte
    .replace(/<(p|div) class="product__desc"[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<details\b[^>]*\bclass="[^"]*\bproduct__sommaire\b[^>]*>[\s\S]*?<\/details>/g, '');
  if (!plan.nombre) return compacte;
  const type = id.startsWith('cas-pratique-') ? 'sujets corrigés'
    : id.startsWith('dissertation-') ? 'dissertations corrigées' : 'commentaires corrigés';
  return compacte.replace(/(<div class="product__meta">)([\s\S]*?)(<\/div>)/, (_, debut, meta, fin) => {
    const pages = meta.replace(/PDF · \d+ p\./, `PDF · ${plan.pages} p.`);
    const volume = /\d+ (?:cas pratiques|sujets|exercices|commentaires|dissertations)(?: corrig[ée]s)?(?=<)/;
    if (volume.test(pages)) return `${debut}${pages.replace(volume, `${plan.nombre} ${type}`)}${fin}`;
    return `${debut}${pages}<span>·</span><span>${plan.nombre} ${type}</span>${fin}`;
  });
}

function ajouterPlansProduits(html, fichier = '') {
  const presents = new Set();
  const ancres = new Set();
  const traiterApercus = (contenu, idCarte, aliasSommaire) => contenu.replace(BOUTON_APERCU, (bouton, id, source) => {
    const plan = plans[id];
    if (!plan) return bouton;
    const originales = JSON.parse(source);
    const extraits = originales
      .map((page, index) => ({ page, index }))
      .filter(({ page }) => !plan.sommaires.includes(page.split(/[?#]/)[0].split('/').at(-1)))
      .slice(0, MAX_PAGES_APERCU);
    if (!extraits.length) throw new Error(`Aucun extrait rédigé pour ${id}.`);
    const titre = bouton.match(/\bdata-apercu-title="([^"]*)"/)?.[0] ?? '';
    const prix = bouton.match(/\bdata-apercu-price="([^"]*)"/)?.[0] ?? '';
    const niveau = niveauMajeures(id);
    // Deux matières du même semestre peuvent figurer sur une seule page.
    const achat = niveau && html.match(new RegExp(`data-tjd-produit="${id}"[^>]*>Acheter (les majeures de [^<]+?) ${niveau} · `));
    const precisionAchat = achat ? ` data-apercu-libelle-achat="${echapper(achat[1])}"` : '';
    const repere = niveau ? ` data-apercu-niveau="${niveau}"` + precisionAchat : '';
    const semestre = bouton.match(/\(S([12])(?: · [^<]*)?\)\s*<\/button>$/)?.[1];
    const precision = semestre ? ` (S${semestre})` : '';
    const recueil = plan.nombre && extraits.length === 3 && extraits.every(({ page }) => page.includes('/' + id + '/'));
    const dissertation = recueil && plan.extraits;
    const pages = dissertation || extraits.map(({ page }) => page);
    let extrait = bouton
      .replace(`data-apercu='${source}'`, `data-apercu='${echapper(JSON.stringify(pages))}' aria-haspopup="dialog"${repere}`)
      .replace(/\sdata-apercu-sub="[^"]*\b(?:sommaire|plan du cours)\b[^"]*"/gi, '')
      .replace(/(?:Voir un aperçu (?:de la |des )[^<]+|Aperçu du PDF)(?=\s*<\/button>)/, 'Voir un aperçu');
    if (pages.length !== originales.length) {
      extrait = extrait.replace(/data-apercu-legendes='([^']+)'/, (_, contenu) => {
        const legendes = JSON.parse(contenu);
        const legendesExtraits = extraits.map(({ index }) => legendes[index]);
        return `data-apercu-legendes='${echapper(JSON.stringify(legendesExtraits))}'`;
      });
    }
    if (recueil) {
      const objet = id.startsWith('commentaire-') ? 'commentaire 1' : id.startsWith('cas-pratique-') ? 'premier exercice' : 'sujet 1';
      extrait = extrait.replace(/Voir un aperçu(?=\s*<\/button>)/, 'Voir les trois extraits du ' + objet);
    }
    if (dissertation) {
      const legendes = ['Le brouillon et le plan en deux parties', 'L’introduction rédigée', 'Le début de la première partie'];
      extrait = extrait.replace(/\sdata-apercu-legendes='[^']*'/, '')
        .replace('<button ', `<button data-apercu-legendes='${echapper(JSON.stringify(legendes))}' `);
    }
    let ancre = '';
    if (fichier === 'formations.html' && idCarte && fichesEtCorriges[id] && !plan.nombre && !ancres.has(idCarte)) {
      ancre = ` id="${idCarte}-sommaire"`;
      if (aliasSommaire) ancre += ` data-catalogue-alias="${echapper(aliasSommaire)}"`;
      ancres.add(idCarte);
    }
    const libellePlan = bouton.match(/\bdata-apercu-plan-libelle="([^"]+)"/)?.[1];
    const liste = plan.nombre && nomListe(id, plan.nombre);
    const textePlan = libellePlan ? echapper(libellePlan) : `Voir le plan${precision}`;
    const titreListe = liste ? ` data-titre-liste="L${liste.slice(1)} du PDF"` : '';
    const titreProduit = id === 'dissertation-intro-droit-l1' && !recueil
      ? 'data-apercu-title="Dissertations corrigées Introduction au droit L1 S1"' : titre;
    const premierCas = recueil && id.startsWith('cas-pratique-') && pages.every(src => {
      const page = Number(src.match(/-p(\d+)\.webp(?:[?#].*)?$/)?.[1]);
      return page >= plan.debuts[0] && page < plan.debuts[1];
    });
    const accesCas = premierCas ? ` data-extraits-cas='${echapper(JSON.stringify(pages))}'` : '';
    const lienPlan = `<button type="button" class="apercu-link"${ancre} aria-haspopup="dialog" data-apercu="[]" data-apercu-plan="apercu-plan-${id}"${accesCas}${titreListe}${repere} ${titreProduit} ${prix} data-apercu-cta="${id}">${ICONE_PLAN}${textePlan}</button>`;
    presents.add(id);
    return `<span class="apercu-choix-plan"${liste ? ' data-recueil' : ''}>${extrait}${lienPlan}</span>`;
  });
  const blocs = html.split(new RegExp(`(${CARTE_PRODUIT.source})`, 'g'));
  const sortie = blocs.map((bloc, index) => {
    if (index % 2 === 0) return traiterApercus(bloc);
    const idCarte = bloc.match(/^<article\b[^>]*\sid="([a-z0-9-]+)"/)?.[1];
    const aliasSommaire = bloc.match(/<summary\b[^>]*\bdata-catalogue-alias="([^"]+)"/)?.[1];
    return traiterApercus(compacterCarte(bloc), idCarte, aliasSommaire);
  }).join('');
  if (!presents.size) return sortie;
  const modeles = [...presents].map(id => rendrePlan(id, plans[id].groupes)).join('\n');
  return sortie.replace(/<\/body>/i, `\n${modeles}\n</body>`);
}

module.exports = { ajouterPlansProduits };
