const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const PRODUITS = require('../api/_produits');

const lire = f => readFileSync(path.join(__dirname, '..', f), 'utf8');
const PAGES = {
  'corriges.html': { 'cas-pratique-penal-general': 4, 'cas-pratique-commercial': 3 },
  'formations.html': { 'fiche-penal-general': 4, 'fiche-commercial': 2 },
  'majeures-preparees.html': { 'maj-commercial': 2, 'maj-biens': 2, 'maj-penal': 4 },
  'flashcards-qcm.html': { 'flashcards-qcm-penal-general': 4 },
  'fiche-arrets.html': { 'fiche-arret-penal': 3 },
  'revisions.html': { 'fiche-arret-penal': 3, 'flashcards-qcm-penal-general': 4 }
};

// Le pénal de L3 garde un seul recueil au choix, l'autre s'ouvre par son lien direct.
const edition3 = (cle, niveau, balise) => cle !== 'maj-penal' || niveau !== 'L3' ? '' : / data-catalogue-sur-lien[ >]/.test(balise) ? '-infraction' : '-peines';

test('les éditions d’une même matière tiennent sur une seule carte, avec le bon PDF pour chaque année', () => {
  for (const [page, attendus] of Object.entries(PAGES)) {
    const html = lire(page);
    assert.match(html, /assets\/js\/catalogue-semestres\.js\?v=/, page);
    const vus = {};
    for (const [, balise, corps] of html.matchAll(/<article\b([^>]*data-catalogue-annees="[^"]*"[^>]*)>([\s\S]*?)<\/article>/g)) {
      const attribut = nom => balise.match(new RegExp(`(?:^|\\s)${nom}="([^"]*)"`))?.[1];
      const cle = attribut('data-catalogue-annees');
      const annee = `${cle}-${attribut('data-niveau').toLowerCase()}`;
      const contenu = edition3(cle, attribut('data-niveau'), balise);
      const edition = PRODUITS[annee] && cle === 'maj-biens' ? annee : `${annee}-s${attribut('data-catalogue-semestre')}${contenu}`;
      const achats = [...corps.matchAll(/data-tjd-produit="([^"]*)"/g)].map(m => m[1]);
      assert.ok(attribut('id'), `${page}, ${edition}`);
      assert.ok(achats.includes(edition), `${page}, ${edition}, ${achats}`);
      assert.ok(PRODUITS[edition] && !PRODUITS[edition].venteSuspendue, edition);
      for (const [, apercu] of corps.matchAll(/editions-20261223\/([^/"]+)\//g)) assert.equal(apercu, edition, page);
      vus[cle] = (vus[cle] || 0) + 1;
    }
    assert.deepEqual(vus, attendus, page);
  }
});
