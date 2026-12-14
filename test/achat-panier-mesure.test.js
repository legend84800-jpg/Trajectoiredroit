const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const fichier = path.join(__dirname, '..', 'assets', 'js', 'achat.js');
const source = fs.readFileSync(fichier, 'utf8');
const sourceTest = source.replace(/\}\)\(\);\s*$/, 'window.__payerPanier = panierCheckout;\n})();');
assert.notEqual(sourceTest, source, 'Le test doit accéder au vrai flux du panier');

async function executerPanier(panne) {
  const appels = [];
  const bouton = { textContent: 'Passer au paiement', disabled: false };
  const gtag = (_type, evenement) => {
    appels.push(evenement);
    if (panne === 'ga4' && evenement === 'checkout_session_created') throw new Error('GA4 indisponible');
  };
  const window = {
    location: {
      search: '', hostname: 'trajectoiredroit.com', protocol: 'https:',
      pathname: '/formations.html', hash: '',
      assign: (url) => appels.push(`redirige:${url}`),
    },
    crypto: { randomUUID: () => 'test-panier' },
    innerWidth: 390,
    innerHeight: 800,
    gtag,
    _paq: {
      push: (valeur) => {
        appels.push(valeur[2]);
        if (panne === 'matomo' && valeur[2] === 'CheckoutCree') throw new Error('Matomo indisponible');
      },
    },
    setTimeout: () => appels.push('attente'),
  };
  const document = {
    readyState: 'loading',
    addEventListener: () => {},
    documentElement: { clientWidth: 390, clientHeight: 800 },
    getElementById: () => bouton,
  };
  const panier = JSON.stringify([{ id: 'fiche-da-l2-s1', nom: 'Fiche DA', prixCentimes: 1499 }]);
  const localStorage = {
    // Visiteur qui a déjà donné son adresse avant un paiement : l'étape email est sautée.
    getItem: (cle) => cle === 'tjd_panier' ? panier
      : cle === 'tjd_email_achat' ? JSON.stringify({ email: 'etudiant@example.invalid', accord: true }) : null,
    setItem: () => {},
  };
  const fetch = async (url, options) => {
    appels.push(`requete:${url}`);
    if (options && options.body) appels.push(`corps:${options.body}`);
    return { ok: true, json: async () => ({ url: 'https://checkout.stripe.com/test' }) };
  };

  vm.runInNewContext(sourceTest, {
    window, document, localStorage, sessionStorage: { getItem: () => null },
    fetch, gtag, URLSearchParams, alert: () => appels.push('alerte'),
  });
  window.__payerPanier();
  await new Promise(setImmediate);
  return { appels, bouton };
}

test('le panier mesure la session créée et ouvre Stripe sans attente supplémentaire', async () => {
  const { appels, bouton } = await executerPanier();
  assert.ok(appels.includes('checkout_session_created'));
  assert.ok(appels.includes('CheckoutCree'));
  assert.equal(appels.at(-1), 'redirige:https://checkout.stripe.com/test');
  assert.ok(!appels.includes('attente'));
  assert.equal(bouton.textContent, 'Chargement…');
});

for (const panne of ['ga4', 'matomo']) {
  test(`le panier ouvre Stripe même si ${panne} échoue`, async () => {
    const { appels } = await executerPanier(panne);
    assert.equal(appels.at(-1), 'redirige:https://checkout.stripe.com/test');
    assert.ok(!appels.includes('alerte'));
  });
}

async function executerAchatDirect(panne, complementBarreCoche) {
  const appels = [];
  const bouton = {
    textContent: 'Acheter · 19,99 €', disabled: false,
    getAttribute: () => null,
  };
  const produitId = complementBarreCoche === undefined ? 'fiche-da-l2-s1' : 'fiche-contrats-l2-s1';
  const caseComplement = { checked: complementBarreCoche };
  if (complementBarreCoche !== undefined) {
    bouton.tjdOffreAvecComplement = { getAttribute: (nom) => ({
      'data-tjd-bump': 'fiche-obligations-l2-s2',
      'data-tjd-bump-checkbox': 'bump-contrats-s1',
    }[nom] || null) };
  }
  const gtag = (_type, evenement) => {
    appels.push(evenement);
    if (panne === 'ga4' && evenement === 'checkout_session_created') throw new Error('GA4 indisponible');
    if (panne === 'ga4-clic' && evenement === 'begin_checkout') throw new Error('GA4 indisponible');
  };
  const window = {
    location: {
      search: '', hostname: 'trajectoiredroit.com', protocol: 'https:',
      pathname: '/fiches-droit-administratif-l2.html', hash: '',
      assign: (url) => appels.push(`redirige:${url}`),
    },
    crypto: { randomUUID: () => 'test-direct' },
    innerWidth: 390, innerHeight: 800,
    gtag,
    _paq: {
      push: (valeur) => {
        appels.push(valeur[2]);
        if (panne === 'matomo' && valeur[2] === 'CheckoutCree') throw new Error('Matomo indisponible');
        if (panne === 'matomo-clic' && valeur[2] === 'ClicAcheter') throw new Error('Matomo indisponible');
      },
    },
    setTimeout: () => appels.push('attente'),
  };
  const document = {
    readyState: 'loading', cookie: '',
    addEventListener: () => {},
    documentElement: { clientWidth: 390, clientHeight: 800 },
    querySelectorAll: () => [bouton],
    getElementById: (id) => id === 'bump-contrats-s1' ? caseComplement : null,
  };
  const localStorage = {
    getItem: (cle) => cle === 'tjd_email_achat' ? JSON.stringify({ email: 'etudiant@example.invalid', accord: false }) : null,
    setItem: () => {},
  };
  const fetch = async (url, options) => {
    appels.push(`requete:${url}`);
    if (options && options.body) appels.push(`corps:${options.body}`);
    return { ok: true, json: async () => ({ url: 'https://checkout.stripe.com/test' }) };
  };
  vm.runInNewContext(sourceTest, {
    window, document, localStorage, sessionStorage: { getItem: () => null },
    fetch, gtag, URLSearchParams, alert: () => appels.push('alerte'),
  });
  window.tjdAcheter(produitId, bouton);
  await new Promise(setImmediate);
  return { appels, bouton };
}

test('l’achat direct ouvre Stripe sans les 500 ms d’attente précédents', async () => {
  const { appels, bouton } = await executerAchatDirect();
  assert.ok(appels.includes('checkout_session_created'));
  assert.ok(appels.includes('CheckoutCree'));
  assert.ok(!appels.includes('attente'));
  assert.equal(appels.at(-1), 'redirige:https://checkout.stripe.com/test');
  assert.equal(bouton.textContent, 'Chargement…');
});

test('la barre transmet le complément seulement quand la case de l’offre principale est cochée', async () => {
  for (const coche of [false, true]) {
    const { appels } = await executerAchatDirect(undefined, coche);
    const corps = JSON.parse(appels.find((appel) => appel.startsWith('corps:')).slice(6));
    assert.equal(corps.produitId, 'fiche-contrats-l2-s1');
    assert.equal(corps.bumpId, coche ? 'fiche-obligations-l2-s2' : undefined);
    assert.equal(appels.at(-1), 'redirige:https://checkout.stripe.com/test');
  }
});

for (const panne of ['ga4', 'matomo', 'ga4-clic', 'matomo-clic']) {
  test(`l’achat direct reste accessible si ${panne} échoue`, async () => {
    const { appels } = await executerAchatDirect(panne);
    assert.ok(appels.includes('requete:/api/create-checkout'));
    assert.equal(appels.at(-1), 'redirige:https://checkout.stripe.com/test');
    assert.ok(!appels.includes('alerte'));
  });
}

test('la page du stage conserve sa redirection par rappel immédiat', () => {
  const appels = [];
  const window = {
    location: { search: '', hostname: 'trajectoiredroit.com', protocol: 'https:', pathname: '/stage-methode.html' },
    gtag: () => appels.push('ga4'),
    _paq: { push: () => appels.push('matomo') },
    setTimeout: () => appels.push('attente'),
  };
  const document = { readyState: 'loading', addEventListener: () => {}, documentElement: {} };
  vm.runInNewContext(sourceTest, {
    window, document,
    localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null },
    gtag: window.gtag, URLSearchParams,
  });
  window.tjdMesurerCheckout('CheckoutCree', 'stage-methode', () => appels.push('redirige'));
  assert.deepEqual(appels, ['ga4', 'matomo', 'redirige']);
  assert.ok(!appels.includes('attente'));
});

test("le panier et l'achat direct ouvrent Stripe sans demander d'adresse ni d'accord de rappel sur le site", async () => {
  for (const executer of [executerAchatDirect, executerPanier]) {
    const resultat = await executer();
    const corps = JSON.parse(resultat.appels.find(a => String(a).startsWith('corps:')).slice(6));
    assert.equal(corps.emailAchat, undefined);
    assert.equal(corps.accordRelance, undefined);
    assert.equal(resultat.appels.at(-1), 'redirige:https://checkout.stripe.com/test');
    assert.ok(!resultat.appels.includes('attente'));
  }
});

test('un ancien accord mémorisé ne coche pas le choix de rappel de la nouvelle visite', async () => {
  const resultat = await executerPanier();
  const corps = JSON.parse(resultat.appels.find(a => String(a).startsWith('corps:')).slice(6));
  assert.equal(corps.accordRelance, undefined);
  assert.equal(resultat.appels.at(-1), 'redirige:https://checkout.stripe.com/test');
});

test('le retour L3 attend les onglets même si le navigateur affiche déjà la page', () => {
  const extrait = source.slice(source.indexOf('  function initPanier() {'), source.indexOf('  function initAchatsBarresAvecComplement() {'));
  for (const readyState of ['loading', 'interactive', 'complete']) {
    const evenements = [], images = [], appels = [];
    const rien = () => {};
    const contexte = {
      retourStripe: '0-pack-partiel-l3-societes-contrats-speciaux',
      panierUIPrete: false,
      panierInjecterCSS: rien, panierInjecterMarkup: rien, panierRafraichir: rien, initPanierBoutons: rien,
      document: { readyState, addEventListener(nom, fn) { if (nom === 'DOMContentLoaded') evenements.push(fn); } },
      window: { requestAnimationFrame(fn) { images.push(fn); } },
      retrouverOffre() { appels.push('retour'); }
    };
    vm.runInNewContext(extrait, contexte);
    if (readyState !== 'complete') assert.equal(images.length, 0);
    evenements.forEach(fn => fn());
    images.forEach(fn => fn());
    assert.deepEqual(appels, ['retour']);
  }
});
