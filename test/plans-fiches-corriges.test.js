const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { ajouterPlansProduits } = require('../scripts/plans-produits');
const plans = require('../scripts/plans-fiches-corriges.json');

const page = (nom) => ajouterPlansProduits(readFileSync(join(__dirname, '..', nom), 'utf8'), nom);

test('les fiches gardent les ancres de plan des packs et une seule action pour ouvrir le plan', () => {
  const catalogue = page('formations.html');
  for (const id of Object.keys(plans).filter(id => id.startsWith('fiche-') || id.startsWith('cours-fiche-'))) {
    const ancre = new RegExp(`<button[^>]* id="${id}-sommaire"[^>]*data-apercu-plan="apercu-plan-${id}"`, 'g');
    assert.equal([...catalogue.matchAll(ancre)].length, 1, id);
    assert.ok(catalogue.includes(`<template id="apercu-plan-${id}">`), id);
  }
  assert.doesNotMatch(catalogue, /class="product__sommaire"/);
});

test('les compilations de corrigés indiquent le volume du PDF et ouvrent tous ses sujets', () => {
  const catalogue = page('corriges.html');
  const plan = plans['cas-pratique-personnes-l1'];
  const carte = catalogue.match(/<article[^>]* id="cas-pratique-personnes-l1"[^>]*>[\s\S]*?<\/article>/)[0];
  const modele = catalogue.match(/<template id="apercu-plan-cas-pratique-personnes-l1">([\s\S]*?)<\/template>/)[1];
  assert.match(carte, new RegExp(`PDF · ${plan.pages} p\\.`));
  assert.match(carte, new RegExp(`${plan.nombre} sujets corrigés`));
  assert.doesNotMatch(carte, /class="product__desc"/);
  assert.equal([...modele.matchAll(/<li>/g)].length, plan.nombre);
  assert.match(carte, /Voir un aperçu<\/button>/);
  assert.doesNotMatch(carte, /data-apercu-sub="[^"]*\bsommaire\b/i);
  assert.match(carte, /data-apercu-plan="apercu-plan-cas-pratique-personnes-l1"/);
});
