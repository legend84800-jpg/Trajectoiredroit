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
    // La carte L2 S1 du pénal général garde son identifiant et vend l'édition L2 S1.
    if (id === 'fiche-penal-general-l1') continue;
    const carte = id === 'fiche-penal-general-l2-s1' ? 'fiche-penal-general-l1' : id;
    const ancre = new RegExp(`<button[^>]* id="${carte}-sommaire"[^>]*data-apercu-plan="apercu-plan-${id}"`, 'g');
    assert.equal([...catalogue.matchAll(ancre)].length, 1, id);
    assert.ok(catalogue.includes(`<template id="apercu-plan-${id}">`), id);
  }
  assert.doesNotMatch(catalogue, /class="product__sommaire"/);
  assert.doesNotMatch(catalogue, /premier-chapitre\.js/);
});

test('un aperçu garde six pages et leurs légendes, avec le plan complet à côté', () => {
  const id = 'cas-pratique-personnes-l1';
  const sommaire = plans[id].sommaires[0];
  assert.ok(sommaire);
  const pages = Array.from({ length: 8 }, (_, i) => `/apercus/chapitre-${i + 1}.webp`);
  const sources = [`/apercus/${sommaire}?v=2026`, ...pages];
  const legendes = sources.map((_, i) => `Page ${i + 1}`);
  const bouton = `<button data-apercu-cta="${id}" data-apercu='${JSON.stringify(sources)}' data-apercu-legendes='${JSON.stringify(legendes)}'>Voir un aperçu</button>`;
  const sortie = ajouterPlansProduits(`<body>${bouton}</body>`);
  const choix = sortie.match(/<span class="apercu-choix-plan" data-recueil>([\s\S]+?)<\/span>/)[1];
  const valeur = (attr) => JSON.parse(choix.match(new RegExp(`${attr}='([^']+)'`))[1].replaceAll('&quot;', '"'));
  assert.deepEqual(valeur('data-apercu'), pages.slice(0, 6));
  assert.deepEqual(valeur('data-apercu-legendes'), legendes.slice(1, 7));
  assert.deepEqual([...choix.matchAll(/>([^<]+)<\/button>/g)].map(match => match[1]), ['Voir un aperçu', 'Voir les treize exercices']);
  assert.match(choix, /data-apercu-plan="[^"]+"[^>]*><svg[^>]+aria-hidden="true"[^>]*>[^<]*<path[^>]*\/><\/svg>Voir les treize exercices/);
  const chapitres = plans[id].groupes.reduce((total, groupe) => total + groupe.titres.length, 0);
  assert.equal([...sortie.matchAll(/<li>/g)].length, chapitres);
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
  assert.match(carte, /Voir les trois extraits du premier exercice<\/button>/);
  assert.doesNotMatch(carte, /data-apercu-sub="[^"]*\bsommaire\b/i);
  assert.match(carte, /data-apercu-plan="apercu-plan-cas-pratique-personnes-l1"/);
});

test('deux cartes du même produit gardent leur ancre et partagent un seul plan', () => {
  const id = 'fiche-contrats-speciaux-l3';
  const autreCarte = 'fiche-contrats-speciaux-autre-carte';
  const html = readFileSync(join(__dirname, '..', 'formations.html'), 'utf8');
  const source = html.match(new RegExp(`<article id="${id}"[\\s\\S]*?</article>`))[0];
  const copie = source.replace(`id="${id}"`, `id="${autreCarte}"`);
  const rendu = ajouterPlansProduits(copie + source + '</body>', 'formations.html');
  for (const ancre of [autreCarte, id]) {
    const carte = rendu.match(new RegExp(`<article id="${ancre}"[\\s\\S]*?</article>`))[0];
    assert.match(carte, new RegExp(`id="${ancre}-sommaire"[^>]*data-apercu-plan="apercu-plan-${id}"`));
  }
  assert.equal(rendu.split(`<template id="apercu-plan-${id}">`).length, 2);
});

test('les sommaires suivent les pages du fichier vendu et les extraits du premier sujet', () => {
  const catalogue = page('corriges.html');
  const recueils = Object.entries(plans).filter(([id, plan]) => plan.nombre && id !== 'cas-pratique-penal-general-l1');
  assert.ok(recueils.length >= 34);
  for (const [id, plan] of recueils) {
    const liste = catalogue.split(`<template id="apercu-plan-${id}">`)[1].split('</template>')[0];
    const pages = [...liste.matchAll(/class="apercu-plan__page">p\. (\d+)/g)].map(m => Number(m[1]));
    assert.equal(pages.length, plan.nombre, id);
    assert.deepEqual(pages, plan.debuts, id);
    assert.ok(pages.every((p, i) => p > (pages[i-1] || 0) && p <= plan.pages), id);
    assert.equal(liste.includes('Voir le plan du premier sujet'), id.startsWith('dissertation-'), id);
    if (plan.extraits) {
      assert.equal(plan.extraits.length, 3);
      assert.ok(plan.planY > 0 && plan.planY < 1);
      for (const extrait of plan.extraits) {
        assert.ok(catalogue.includes(extrait), extrait);
        assert.ok(readFileSync(join(__dirname, '..', extrait)).length > 5000);
      }
    }
  }
});
test('liens de la banque, contenu du recueil et retour au compte', () => {
  const html = page('sujets-droit-constitutionnel-l1.html');
  assert.match(html, /Lire le corrigé sur la Constitution écrite/);
  assert.match(html, /Voir les dix sujets<\/button>/);
  assert.match(html, /Voir les trois extraits du sujet 1/);
  assert.match(html, /L’introduction rédigée/);
  assert.match(html, /Le début de la première partie/);
  assert.match(html, /viser plus de 15 sur 20 en dissertation/);
  assert.match(html, /Après le paiement, tu reçois le lien par mail/);
  assert.deepEqual(plans['dissertation-constit-l1-s1'].debuts,[2,11,18,25,32,39,46,53,59,66]);
  for (const i of [3,5,9]) {
    const ancre = 'dissertation-pdf-' + i;
    const texte = html.split('href="#' + ancre + '">')[1].split('</a>')[0];
    assert.ok(html.includes('id="' + ancre + '">' + texte + '</li>'));
  }
});
