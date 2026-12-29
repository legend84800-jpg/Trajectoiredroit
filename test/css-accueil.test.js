const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PAGES, filtrer, integrerCssAccueil } = require('../scripts/css-accueil');

const racine = path.resolve(__dirname, '..');
const accueil = fs.readFileSync(path.join(racine, 'index.html'), 'utf8');

test('le filtre garde les règles de la page et retire les autres', () => {
  const noms = new Set(['.a', '#b']);
  assert.equal(filtrer('.a{x:1}.z{x:2}.a,.z{x:3}#b .a:not(.z){x:4}', noms), '.a{x:1}.a{x:3}#b .a:not(.z){x:4}');
  assert.equal(filtrer('@media (min-width:1px){.z{x:1}}@media print{.a{x:";}"}}', noms), '@media print{.a{x:";}"}}');
  assert.throws(() => filtrer('.a{x:1', noms));
});

test('l’accueil publié s’affiche sans attendre une feuille de style ni une police externe', () => {
  const page = integrerCssAccueil(accueil, racine);
  const entete = page.slice(0, page.indexOf('</head>')).replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  const liens = entete.match(/<link rel="stylesheet"[^>]*>/g);
  assert.ok(liens.length >= 8);
  assert.ok(liens.every(lien => /data-css-suite="[^"]+" media="print" onload=/.test(lien) && !/\shref=/.test(lien)));
  assert.match(entete, /l\.href=l\.dataset\.cssSuite/);
  assert.doesNotMatch(entete, /fonts\.googleapis\.com/);
  assert.match(entete, /<style data-css-accueil>[^<]*\.choix-annee__ligne/);
  assert.equal(page.slice(page.indexOf('</head>')), accueil.slice(accueil.indexOf('</head>')));
  for (const [, police] of entete.matchAll(/(\/assets\/fonts\/[^")]+)/g)) assert.ok(fs.existsSync(path.join(racine, police)), police);
});

test('l’accueil ne réserve plus de place au bandeau de saison et charge la vidéo au clic', () => {
  assert.doesNotMatch(accueil, /urgency-?reserve/i);
  assert.match(accueil, /<video[^>]*preload="none"/);
  assert.match(accueil, /exodroit\.webp"[^>]*fetchpriority="high"/);
});

test('le titre de l’accueil est visible sans attendre un script', () => {
  const css = fs.readFileSync(path.join(racine, 'assets/style.css'), 'utf8');
  assert.doesNotMatch(css, /\.fade-in[^{}]*\{[^}]*opacity:\s*0/);
});

test('le catalogue publié s’affiche sans attendre une feuille de style et garde la place de la recherche', () => {
  const page = integrerCssAccueil(fs.readFileSync(path.join(racine, 'formations.html'), 'utf8'), racine);
  const entete = page.slice(0, page.indexOf('</head>')).replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  assert.ok(PAGES.has('formations.html'));
  assert.doesNotMatch(entete, /fonts\.googleapis\.com|<link rel="stylesheet" href="[^"]*">/);
  assert.match(entete, /#recherche-formations-mobile:empty\{display:block;height:47px/);
  assert.match(entete, /\.catalogue-semestres__choix\{/);
  const [, premiere] = entete.match(/<link rel="expect" href="#([^"]+)" blocking="render"/);
  assert.equal(page.match(/<article id="([^"]+)"/)[1], premiere);
  assert.doesNotMatch(entete, /<script[^>]*src="https:\/\/www\.googletagmanager/);
  const [, couverture] = entete.match(/<link rel="preload" as="image" href="([^"]+)"/);
  assert.equal(page.match(/<article id=[\s\S]*?<img src="([^"]+)"/)[1], couverture);
});
