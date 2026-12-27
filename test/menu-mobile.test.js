const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../assets/js/main.js'), 'utf8');
const code = source.slice(source.indexOf('// ----- 3. Burger menu mobile'), source.indexOf('// ----- 4. Bascule saisonnière'));

function environnement({ avecFiches = false, accesDirect = false } = {}) {
  const document = { body: { style: { overflow: 'auto' } } };
  function cible(attributs = {}) {
    const classes = new Set();
    const ecouteurs = {};
    const element = {
      style: {},
      tabIndex: 0,
      classList: {
        contains: nom => classes.has(nom),
        add: nom => classes.add(nom),
        toggle(nom, actif) { if (actif) classes.add(nom); else classes.delete(nom); }
      },
      getAttribute: nom => attributs[nom] ?? null,
      setAttribute(nom, valeur) { attributs[nom] = valeur; },
      getClientRects: () => [1],
      addEventListener(nom, agir) { ecouteurs[nom] = agir; },
      emettre(nom, evenement = {}) { ecouteurs[nom]?.(evenement); },
      click() { element.emettre('click', { target: element }); },
      focus() { document.activeElement = element; }
    };
    return element;
  }
  const bouton = cible({ 'aria-label': 'Ouvrir le menu', 'aria-expanded': 'false' });
  const menu = cible();
  const media = Object.assign(cible(), { matches: true });
  const recherche = cible(), declencheurRecherche = cible(), sommaire = cible(), dernier = cible();
  const rubriques = [{ open: true }, { open: false }, { open: false }];
  rubriques[0].querySelector = () => sommaire;
  const livre = { cloneNode: () => livre };
  const lienFiches = {
    querySelector: () => livre,
    cloneNode: () => ({ childNodes: [livre, 'Fiches'] }),
    closest: () => ({ after: element => { boutonFiches = element; } })
  };
  const catalogue = cible();
  catalogue.prepend = icone => { catalogue.icone = icone; };
  let boutonFiches;
  const invisible = cible(), masque = cible(), inactif = cible();
  invisible.getClientRects = () => [];
  masque.visibility = 'hidden';
  inactif.disabled = true;
  let retourRecherche;
  let dialogueOuvert = false;
  declencheurRecherche.addEventListener('click', () => { retourRecherche = document.activeElement; dialogueOuvert = true; });
  const clavier = cible();
  Object.assign(document, {
    getElementById: id => ({ burgerBtn: bouton, mobileNav: menu }[id]),
    querySelector: selecteur => ({
      '.site-header': { getBoundingClientRect: () => ({ bottom: 70 }) },
      '.primary-nav .has-megamenu > .nav-item__link': avecFiches ? lienFiches : null,
      '.site-header__cta a[href*="formations.html"]': accesDirect ? catalogue : null,
      '.search-trigger': declencheurRecherche
    }[selecteur]),
    createElement: () => Object.assign(cible(), { append() {} }),
    addEventListener: clavier.addEventListener
  });
  menu.hidden = true;
  menu.id = 'mobileNav';
  menu.querySelector = selecteur => ({
    '[data-mobile-search]': recherche,
    '.mobile-nav__format': avecFiches ? { closest: () => rubriques[0] } : null
  }[selecteur]);
  menu.querySelectorAll = selecteur => selecteur === 'details.mobile-nav__group[open]'
    ? rubriques.filter(rubrique => rubrique.open)
    : [recherche, sommaire, invisible, masque, inactif, dernier];
  const window = { matchMedia: () => media, tjdDialogues: { estOuvert: () => dialogueOuvert } };
  const getComputedStyle = el => ({ visibility: el.visibility || 'visible' });
  runInNewContext(code, { document, window, getComputedStyle });

  function touche(key, shiftKey = false) {
    const evenement = { key, shiftKey, preventDefault() { this.defaultPrevented = true; } };
    clavier.emettre('keydown', evenement);
    return evenement.defaultPrevented === true;
  }
  return { bouton, boutonFiches, catalogue, menu, media, recherche, sommaire, dernier, rubriques, document, touche, retourRecherche: () => retourRecherche };
}

test('Fiches ouvre les formats en un clic et Échap rend le focus au bouton Fiches', () => {
  const e = environnement({ avecFiches: true });
  assert.equal(e.boutonFiches.getAttribute('aria-controls'), 'mobileNav');
  e.boutonFiches.click();
  assert.equal(e.menu.hidden, false);
  assert.equal(e.boutonFiches.getAttribute('aria-expanded'), 'true');
  assert.equal(e.rubriques[0].open, true);
  assert.equal(e.document.activeElement, e.sommaire);
  e.touche('Escape');
  assert.equal(e.menu.hidden, true);
  assert.equal(e.document.activeElement, e.boutonFiches);
  assert.equal(e.boutonFiches.getAttribute('aria-expanded'), 'false');
  e.bouton.click();
  assert.equal(e.rubriques[0].open, false);
  e.media.matches = false;
  e.media.emettre('change');
  assert.equal(e.boutonFiches.getAttribute('aria-expanded'), 'false');
  assert.equal(e.document.body.style.overflow, 'auto');
});

test('la page qui propose déjà Voir les fiches garde un seul accès dans son en-tête mobile', () => {
  const e = environnement({ avecFiches: true, accesDirect: true });
  assert.ok(e.catalogue.icone);
  assert.equal(e.catalogue.classList.contains('fiches-direct'), true);
  assert.equal(e.boutonFiches, undefined);
});

test('Échap ferme le menu, remet le nom d’ouverture et rend le focus au bouton', () => {
  const e = environnement();
  e.bouton.click();
  assert.equal(e.bouton.getAttribute('aria-label'), 'Fermer le menu');
  assert.equal(e.bouton.getAttribute('aria-expanded'), 'true');
  assert.equal(e.document.body.style.overflow, 'hidden');
  e.dernier.focus();
  assert.equal(e.touche('Escape'), true);
  assert.equal(e.menu.hidden, true);
  assert.equal(e.document.activeElement, e.bouton);
  assert.equal(e.bouton.getAttribute('aria-label'), 'Ouvrir le menu');
  assert.equal(e.bouton.getAttribute('aria-expanded'), 'false');
  assert.equal(e.document.body.style.overflow, 'auto');
  assert.equal(e.touche('Tab'), false);
});

test('Tab boucle sur la croix et les seules commandes visibles du menu', () => {
  const e = environnement();
  e.bouton.click();
  e.bouton.focus();
  for (const cible of [e.recherche, e.sommaire, e.dernier, e.bouton]) {
    assert.equal(e.touche('Tab'), true);
    assert.equal(e.document.activeElement, cible);
  }
  assert.equal(e.touche('Tab', true), true);
  assert.equal(e.document.activeElement, e.dernier);
  assert.equal(e.touche('Enter'), false);
});

test('ouvrir ou rouvrir le menu replie ses rubriques et remet son défilement en haut', () => {
  const e = environnement();
  e.bouton.click();
  assert.deepEqual(e.rubriques.map(rubrique => rubrique.open), [false, false, false]);
  e.rubriques[1].open = true;
  e.menu.scrollTop = 450;
  e.bouton.click();
  assert.equal(e.menu.scrollTop, 450);
  e.bouton.click();
  assert.deepEqual(e.rubriques.map(rubrique => rubrique.open), [false, false, false]);
  assert.equal(e.menu.scrollTop, 0);
  assert.equal(e.bouton.getAttribute('aria-expanded'), 'true');
});

test('liens, recherche et passage à la navigation desktop libèrent le défilement', () => {
  const e = environnement();
  e.bouton.click();
  e.menu.emettre('click', { target: { closest: () => null } });
  assert.equal(e.menu.hidden, false);
  e.menu.emettre('click', { target: { closest: () => true } });
  assert.equal(e.menu.hidden, true);
  e.bouton.click();
  e.media.matches = false;
  e.media.emettre('change');
  assert.equal(e.menu.hidden, true);
  assert.equal(e.document.body.style.overflow, 'auto');
  assert.equal(e.touche('Tab'), false);
  e.bouton.click();
  assert.equal(e.menu.hidden, true);
  e.media.matches = true;
  e.bouton.click();
  e.recherche.click();
  assert.equal(e.menu.hidden, true);
  assert.equal(e.document.body.style.overflow, 'auto');
  assert.equal(e.retourRecherche(), e.bouton);
});
