const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { ajouterPlansProduits } = require('../scripts/plans-produits');
const plans = require('../scripts/plans-majeures.json');

const lirePage = (fichier) => readFileSync(join(__dirname, '..', fichier), 'utf8');

test('chaque carte de majeures ouvre son plan et des pages rédigées distinctes', () => {
  const catalogue = ajouterPlansProduits(lirePage('majeures-preparees.html'));
  const cartes = [...catalogue.matchAll(/<article\b[^>]*\bid="(maj-[a-z0-9-]+)"[^>]*>[\s\S]*?<\/article>/g)];
  const traites = new Set();
  assert.ok(cartes.length);
  for (const [carte, idCarte] of cartes) {
    const produit = carte.match(/data-tjd-produit="([^"]+)"/)[1];
    const extrait = carte.match(/data-apercu='([^']+)'/)[1].replaceAll('&quot;', '"');
    assert.ok(JSON.parse(extrait).length, idCarte);
    assert.ok(JSON.parse(extrait).every(page => !plans[produit].sommaires.includes(page.split('/').at(-1))), idCarte);
    assert.match(carte, new RegExp(`data-apercu-plan="apercu-plan-${produit}"`), idCarte);
    assert.doesNotMatch(carte, /class="product__desc"/, idCarte);
    traites.add(produit);
  }
  assert.deepEqual([...traites].sort(), Object.keys(plans).sort());
  assert.equal((catalogue.match(/<template id="apercu-plan-maj-biens-l2">/g) || []).length, 1);
});

test('les deux semestres ouvrent des plans propres à leur offre sur une page matière', () => {
  const page = ajouterPlansProduits(lirePage('droit-administratif-l2.html'));
  for (const semestre of ['s1', 's2']) {
    assert.ok(page.includes(`data-apercu-plan="apercu-plan-maj-da-l2-${semestre}"`));
    assert.ok(page.includes(`<template id="apercu-plan-maj-da-l2-${semestre}">`));
  }
  assert.match(page, /Voir le plan \(S1\)/);
  assert.match(page, /Voir le plan \(S2\)/);
});
