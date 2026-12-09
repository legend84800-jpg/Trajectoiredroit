const plans = require('./plans-majeures.json');

const BOUTON_MAJEURES = /<button\b(?=[^>]*\bdata-apercu-cta="(maj-[a-z0-9-]+)")(?=[^>]*\bdata-apercu='([^']+)')[^>]*>[\s\S]*?<\/button>/g;

function echapper(texte) {
  return texte.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function rendrePlan(id, groupes) {
  const sections = groupes.map(({ titre, majeures }) => {
    const liste = majeures.map(([numero, nom]) =>
      `<li><span class="apercu-plan__numero">${echapper(numero)}.</span> <span>${echapper(nom)}</span></li>`
    ).join('\n');
    const enTete = titre ? `<h4>${echapper(titre)}</h4>\n` : '';
    return `<section>${enTete}<ol role="list">\n${liste}\n</ol></section>`;
  }).join('\n');
  return `<template id="apercu-plan-${id}"><div class="apercu-plan">\n${sections}\n</div></template>`;
}

function ajouterPlansMajeures(html) {
  const presents = new Set();
  const sortie = html.replace(BOUTON_MAJEURES, (bouton, id, source) => {
    const plan = plans[id];
    if (!plan) return bouton;
    const pages = JSON.parse(source).filter(page => !plan.sommaires.includes(page.split('/').at(-1)));
    if (!pages.length) throw new Error(`Aucun extrait rédigé pour ${id}.`);
    const titre = bouton.match(/\bdata-apercu-title="([^"]*)"/)?.[0] ?? '';
    const prix = bouton.match(/\bdata-apercu-price="([^"]*)"/)?.[0] ?? '';
    const semestre = bouton.match(/\(S([12])(?: · [^<]*)?\)\s*<\/button>$/)?.[1];
    const precision = semestre ? ` (S${semestre})` : '';
    const extrait = bouton
      .replace(`data-apercu='${source}'`, `data-apercu='${echapper(JSON.stringify(pages))}' aria-haspopup="dialog"`)
      .replace(/Voir un aperçu des majeures(?: préparées)?(?=\s*<\/button>)/, 'Voir un aperçu');
    const lienPlan = `<button type="button" class="apercu-link" aria-haspopup="dialog" data-apercu="[]" data-apercu-plan="apercu-plan-${id}" ${titre} ${prix} data-apercu-cta="${id}">Voir le plan${precision}</button>`;
    presents.add(id);
    return `<span class="apercu-choix-majeures">${extrait}${lienPlan}</span>`;
  });
  if (!presents.size) return sortie;
  const modeles = [...presents].map(id => rendrePlan(id, plans[id].groupes)).join('\n');
  return sortie.replace(/<\/body>/i, `\n${modeles}\n</body>`);
}

module.exports = { ajouterPlansMajeures };
