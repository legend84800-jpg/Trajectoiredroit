const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../assets/js/achat.js'), 'utf8');
const sourcePortalis = fs.readFileSync(require.resolve('../assets/js/portalis-achat.js'), 'utf8');
const flush = () => new Promise(setImmediate);

function environnement({ panier = null, jeton, catalogue = true, search = '' } = {}) {
  const demandes = [], entetes = [], redirections = [], messages = [], timers = new Map(), evenements = {}, clics = [];
  let sequence = 0, comportement = 'suspendu';
  const bouton = { id: panier ? 'tjdPanierCta' : '', textContent: panier ? 'Passer au paiement' : 'Acheter · 14,99 €', disabled: false, getAttribute: () => null };
  const stockage = { getItem: (cle) => cle === 'tjd_panier' && panier ? JSON.stringify(panier)
    : cle.endsWith('-auth-token') && jeton ? JSON.stringify({ access_token: jeton }) : null, setItem() {}, removeItem() {} };
  const retraits = (panier || []).map(() => ({ disabled: false, addEventListener() {} }));
  const elements = { tjdPanierCta: bouton, tjdPanierListe: { innerHTML: '', querySelectorAll: () => retraits }, tjdPanierTotal: {}, tjdPanierTotalMontant: {}, tjdPanierTemporaire: {}, portalisAccueilPaiement: {} };
  const window = {
    location: { search, hostname: 'localhost', pathname: '/formations.html', hash: '', protocol: 'http:', assign: url => redirections.push(url) },
    crypto: { randomUUID: () => 'tentative-attente-' + (++sequence) },
    addEventListener: (nom, fn) => {
      const precedent = evenements[nom];
      evenements[nom] = precedent ? (event) => { precedent(event); fn(event); } : fn;
    }
  };
  const document = {
    readyState: 'loading', cookie: '', referrer: '', addEventListener(nom, fn) { if (nom === 'click') clics.push(fn); },
    documentElement: { clientWidth: 390, clientHeight: 844 },
    querySelectorAll: () => [bouton],
    getElementById: (id) => id === 'portalisPaiement' ? elements[id] || null : elements[id] || bouton,
    createElement: () => ({ style: {}, setAttribute() {} }),
    body: { append: (element) => { elements[element.id] = element; } }
  };
  const fetch = (url, options) => {
    if (url === '/assets/panier-inclusions.json') return Promise.resolve({ ok: false });
    demandes.push(JSON.parse(options.body));
    entetes.push(options.headers);
    if (comportement === 'erreur') throw new Error('Connexion refusée');
    if (comportement === 'succes') return Promise.resolve({ ok: true, json: async () => ({ url: 'https://checkout.stripe.com/paiement' }) });
    if (comportement === 'changement') return Promise.resolve({ ok: false, status: 409, json: async () => ({ code: 'confirmation_changement', erreur: 'Confirme le changement.' }) });
    return new Promise(resolve => { demandes.at(-1).resoudre = resolve; });
  };
  const sourceTest = source.replace(/\}\)\(\);\s*$/, 'window.__payerPanier = panierCheckout; window.__rendrePanier = panierRendreListe; })();');
  const contexte = {
    window, document, location: window.location, localStorage: stockage, sessionStorage: stockage, URL, URLSearchParams,
    fetch, AbortController, alert: texte => messages.push(texte),
    setTimeout: (fn, delai) => { const id = ++sequence; timers.set(id, { fn, delai }); return id; },
    clearTimeout: id => timers.delete(id)
  };
  if (catalogue) vm.runInNewContext(sourceTest, contexte);
  vm.runInNewContext(sourcePortalis, contexte);
  return { window, document, bouton, retraits, demandes, entetes, redirections, messages, evenements, timers, elements,
    choisirPortalis(formule, accueil = true, essai = false) {
      const lien = { dataset: { tjdPortalisFormule: formule }, closest: () => accueil, href: 'exodroit.html?formule=' + formule + '#choix',
        hasAttribute: nom => essai && nom==='data-tjd-portalis-essai' };
      const clic = { target: { closest: selecteur => selecteur === 'a[data-tjd-portalis-formule]' ? lien : null },
        preventDefault() { this.defaultPrevented = true; } };
      clics.forEach(fn => fn(clic));
      assert.equal(!!clic.defaultPrevented, !essai);
    },
    repondre(mode) { comportement = mode; },
    remplacerPanier(produits) { panier = produits; },
    expirer() { for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); } }
  };
}

test('les cartes d’essai laissent le navigateur ouvrir ExoDroit IA et les liens de paiement direct ouvrent Stripe', async () => {
  const accueil = fs.readFileSync(require.resolve('../index.html'), 'utf8');
  const portalis = fs.readFileSync(require.resolve('../exodroit.html'), 'utf8');
  assert.match(accueil, /<a class="ph-button" href="exodroit\.html#formules">Comparer les modèles<\/a>/);
  assert.match(portalis, /<section id="formules" class="plans-section"/);

  for (const formule of ['portalis', 'classique', 'pro']) {
    const carte = new RegExp(`<a class="ph-plan-link" data-tjd-portalis-essai[^>]*data-tjd-portalis-formule="${formule}"`);
    assert.match(accueil, carte);
    const e = environnement();
    e.repondre('succes');
    e.choisirPortalis(formule, true, true);
    await flush();
    assert.equal(e.demandes.length, 0);
    e.choisirPortalis(formule);
    e.choisirPortalis(formule);
    await flush();
    assert.equal(e.demandes.length, 1);
    assert.equal(e.demandes[0].mode, 'subscription');
    assert.equal(e.demandes[0].formule, formule);
    assert.equal(e.demandes[0].emailAchat, undefined);
    assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
  }
});

test('un lien ExoDroit IA ouvre Stripe sur une page sans panier', async () => {
  const e = environnement({ catalogue: false });
  e.repondre('succes');
  e.choisirPortalis('pro', false);
  await flush();
  assert.equal(e.demandes.length, 1);
  assert.equal(e.demandes[0].formule, 'pro');
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
  assert.equal(e.elements.portalisPaiement.hidden, false);
  e.evenements.pageshow({ persisted: true });
  assert.equal(e.elements.portalisPaiement.hidden, true);
});

test('le clic de l’abonné ouvre le récapitulatif seulement si le serveur le demande', async () => {
  const e = environnement({ jeton: 'fixture' });
  e.repondre('changement');
  e.choisirPortalis('pro');
  await flush();
  assert.equal(e.entetes[0].Authorization, 'Bearer fixture');
  assert.deepEqual(e.redirections, ['exodroit.html?formule=pro#choix']);
});

test('un paiement suspendu rend le bouton disponible et ignore une réponse tardive', async () => {
  const e = environnement();
  e.window.tjdAcheter('fiche-da-l2-s1', e.bouton);
  await flush();
  assert.equal(e.bouton.disabled, true);
  assert.equal([...e.timers.values()][0].delai, 30000);
  e.expirer(); await flush();
  assert.equal(e.bouton.disabled, false);
  assert.equal(e.bouton.textContent, 'Acheter · 14,99 €');
  e.demandes[0].resoudre({ ok: true, json: async () => ({ url: 'https://checkout.stripe.com/tardif' }) });
  await flush();
  assert.deepEqual(e.redirections, []);
});

test('une nouvelle tentative après attente conserve la référence Stripe et ouvre le paiement', async () => {
  const e = environnement();
  e.window.tjdAcheter('fiche-da-l2-s1', e.bouton); await flush();
  const reference = e.demandes[0].attemptId;
  e.expirer(); await flush();
  e.repondre('succes');
  e.window.tjdAcheter('fiche-da-l2-s1', e.bouton); await flush();
  assert.equal(e.demandes[1].attemptId, reference);
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
  assert.equal(e.timers.size, 0);
});

test('un double clic lance une seule requête et le retour navigateur rétablit le bouton', async () => {
  const e = environnement();
  e.repondre('succes');
  e.window.tjdAcheter('fiche-da-l2-s1', e.bouton);
  e.window.tjdAcheter('fiche-da-l2-s1', e.bouton); await flush();
  assert.equal(e.demandes.length, 1);
  e.evenements.pageshow({ persisted: true });
  assert.equal(e.bouton.disabled, false);
  assert.equal(e.bouton.textContent, 'Acheter · 14,99 €');
});

test('une erreur de connexion synchrone libère également le bouton', async () => {
  const e = environnement();
  e.repondre('erreur');
  assert.doesNotThrow(() => e.window.tjdAcheter('fiche-da-l2-s1', e.bouton));
  await flush();
  assert.equal(e.bouton.disabled, false);
  assert.equal(e.messages.length, 1);
  assert.equal(e.timers.size, 0);
});


const panierInitial = [{ id: 'fiche-da-l2-s1', nom: 'Fiche Droit administratif', prixCentimes: 1499 }];

test('le panier reste occupé après un nouveau rendu et un double clic lance une seule requête', async () => {
  const e = environnement({ panier: panierInitial });
  e.window.__payerPanier();
  e.window.__rendrePanier();
  assert.equal(e.bouton.disabled, true);
  e.window.__payerPanier(); await flush();
  assert.equal(e.demandes.length, 1);
  e.expirer(); await flush();
  assert.equal(e.bouton.disabled, false);
  assert.equal(e.bouton.textContent, 'Passer au paiement');
});

test('le délai du panier ignore une réponse tardive et le réessai conserve sa référence', async () => {
  const e = environnement({ panier: panierInitial });
  e.window.__payerPanier(); await flush();
  const reference = e.demandes[0].attemptId;
  e.expirer(); await flush();
  e.demandes[0].resoudre({ ok: true, json: async () => ({ url: 'https://checkout.stripe.com/tardif' }) });
  await flush();
  assert.deepEqual(e.redirections, []);
  e.repondre('succes');
  e.window.__payerPanier(); await flush();
  assert.equal(e.demandes[1].attemptId, reference);
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
  assert.equal(e.timers.size, 0);
  e.evenements.pageshow({ persisted: true });
  assert.equal(e.bouton.disabled, false);
  assert.equal(e.bouton.textContent, 'Passer au paiement');
});

test('le retour du paiement rétablit toutes les croix du panier conservé par le navigateur', async () => {
  const panier = [...panierInitial, { id: 'fiche-da-l2-s2', nom: 'Fiche S2', prixCentimes: 1999 }];
  const e = environnement({ panier });
  e.repondre('succes');
  e.window.__payerPanier();
  await flush();
  assert.equal(e.demandes.length, 1);
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
  assert.equal(e.bouton.disabled, true);
  assert.deepEqual(e.retraits.map(bouton => bouton.disabled), [true, true]);

  e.evenements.pageshow({ persisted: false });
  assert.deepEqual(e.retraits.map(bouton => bouton.disabled), [true, true]);

  e.evenements.pageshow({ persisted: true });
  assert.equal(e.bouton.disabled, false);
  assert.equal(e.bouton.textContent, 'Passer au paiement');
  assert.deepEqual(e.retraits.map(bouton => bouton.disabled), [false, false]);
  assert.equal(e.demandes.length, 1);
});

test('le panier attend la fin de la demande si le navigateur restaure la page pendant le chargement', async () => {
  const e = environnement({ panier: panierInitial });
  e.window.__payerPanier();
  await flush();
  e.evenements.pageshow({ persisted: true });
  assert.equal(e.bouton.disabled, true);
  assert.equal(e.retraits[0].disabled, true);
  e.window.__payerPanier();
  await flush();
  assert.equal(e.demandes.length, 1);

  e.demandes[0].resoudre({ ok: true, json: async () => ({ url: 'https://checkout.stripe.com/paiement' }) });
  await flush();
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
  e.evenements.pageshow({ persisted: true });
  assert.equal(e.bouton.disabled, false);
  assert.equal(e.retraits[0].disabled, false);
});

test('un panier modifié après le délai reçoit une nouvelle référence de paiement', async () => {
  const e = environnement({ panier: panierInitial });
  e.window.__payerPanier(); await flush();
  const reference = e.demandes[0].attemptId;
  e.expirer(); await flush();
  e.remplacerPanier([{ id: 'maj-da-l2-s1', nom: 'Majeures Droit administratif', prixCentimes: 1499 }]);
  e.repondre('succes');
  e.window.__payerPanier(); await flush();
  assert.notEqual(e.demandes[1].attemptId, reference);
  assert.deepEqual(e.demandes[1].produitIds, ['maj-da-l2-s1']);
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
});

const ancienPackFlashcards = { id: 'pack-flashcards-qcm-l1', nom: 'Ancien pack Flashcards L1', prixCentimes: 6000 };
const refusIndisponible = {
  ok: false, status: 400, json: async () => ({
    erreur: 'Produit indisponible', code: 'produit_indisponible',
    produitIdsIndisponibles: [ancienPackFlashcards.id, 'reference-hors-panier'],
  }),
};

test('un article indisponible est signalé sur sa ligne et garde les autres articles affichés', async () => {
  const e = environnement({ panier: [ancienPackFlashcards, ...panierInitial] });
  e.window.__payerPanier();
  await flush();
  e.demandes[0].resoudre(refusIndisponible);
  await flush();
  const html = e.elements.tjdPanierListe.innerHTML;
  assert.match(html, /data-tjd-panier-retirer="pack-flashcards-qcm-l1"[^>]*aria-describedby="tjdPanierIndisponible0"/);
  assert.match(html, /id="tjdPanierIndisponible0">Cet article est indisponible/);
  assert.match(html, /data-tjd-panier-retirer="fiche-da-l2-s1"/);
  assert.equal((html.match(/Cet article est indisponible/g) || []).length, 1);
  assert.equal(e.bouton.disabled, true);
  assert.equal(e.messages.length, 0);
  e.window.__payerPanier();
  await flush();
  assert.equal(e.demandes.length, 1);

  e.remplacerPanier(panierInitial);
  e.window.__rendrePanier();
  assert.equal(e.bouton.disabled, false);
  assert.doesNotMatch(e.elements.tjdPanierListe.innerHTML, /indisponible/);
  e.repondre('succes');
  e.window.__payerPanier();
  await flush();
  assert.deepEqual(e.demandes[1].produitIds, ['fiche-da-l2-s1']);
  assert.notEqual(e.demandes[1].attemptId, e.demandes[0].attemptId);
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
});

test('une réponse tardive ne signale rien ni ne redirige si le panier a changé entre-temps', async () => {
  for (const reponse of [refusIndisponible, { ok: true, json: async () => ({ url: 'https://checkout.stripe.com/paiement' }) }]) {
    const e = environnement({ panier: [ancienPackFlashcards] });
    e.window.__payerPanier();
    await flush();
    e.remplacerPanier(panierInitial);
    e.demandes[0].resoudre(reponse);
    await flush();
    assert.equal(e.bouton.disabled, false);
    assert.match(e.elements.tjdPanierListe.innerHTML, /fiche-da-l2-s1/);
    assert.doesNotMatch(e.elements.tjdPanierListe.innerHTML, /pack-flashcards-qcm-l1|indisponible/);
    assert.deepEqual(e.messages, []);
    assert.deepEqual(e.redirections, []);
  }
});

for (const [mode, articles] of [['achat direct', null], ['panier', panierInitial]]) {
  test(`le retour du catalogue en ${mode} réserve la reprise locale à une redirection réussie`, async () => {
    const e = environnement({ panier: articles });
    const appels = [];
    e.window.location.search = '?niveau=l2&recherche=confidentiel-factice';
    e.window.location.hash = '#a-l-unite';
    e.window.tjdRetourCatalogue = {
      adresse() { return 'formations.html#retour-paiement'; },
      memoriser(adresse) { appels.push(['memoire', adresse]); }
    };
    e.window.location.assign = url => appels.push(['redirection', url]);
    function lancer() {
      if (articles) e.window.__payerPanier();
      else e.window.tjdAcheter('fiche-da-l2-s1', e.bouton);
    }
    e.repondre('erreur'); lancer(); await flush();
    assert.deepEqual(appels, []);
    e.repondre('succes'); lancer(); await flush();
    assert.equal(e.demandes.length, 2);
    for (const demande of e.demandes) {
      assert.equal(demande.pageActuelle, 'formations.html#retour-paiement');
      assert.doesNotMatch(JSON.stringify(demande), /confidentiel-factice|niveau=l2/);
    }
    assert.deepEqual(appels, [
      ['memoire', 'formations.html#retour-paiement'],
      ['redirection', 'https://checkout.stripe.com/paiement'],
    ]);
  });
}

test('le retour depuis une autre page reste celui de la page et de son ancre', async () => {
  const e = environnement();
  e.window.location.pathname = '/contrats-speciaux-l3.html';
  e.window.location.hash = '#programme';
  e.repondre('succes');
  e.window.tjdAcheter('fiche-contrats-speciaux-l3', e.bouton);
  await flush();
  assert.equal(e.demandes[0].pageActuelle, 'contrats-speciaux-l3.html#programme');
  assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
});

for (const depuisPanier of [false, true]) {
  test('le client choisit le plein tarif après un refus cadeau ' + (depuisPanier ? 'dans le panier' : 'sur un bouton produit'), async () => {
    const produit = { id: 'pack-l1-revision', nom: 'Pack Licence 1', prixCentimes: 8700 };
    const e = environnement({
      search: '?code=CADEAU15-0123456789ABCDEF0123',
      panier: depuisPanier ? [produit] : null,
    });
    let bloc;
    e.document.createElement = () => ({
      style: {}, enfants: [], setAttribute() {},
      appendChild(enfant) { this.enfants.push(enfant); },
      addEventListener(_nom, fn) { this.cliquer = fn; },
      remove() { bloc = null; },
    });
    e.bouton.parentNode = { querySelector: () => bloc };
    e.bouton.insertAdjacentElement = (_position, message) => { bloc = message; };
    if (depuisPanier) e.window.__payerPanier();
    else e.window.tjdAcheter(produit.id, e.bouton);
    await flush();
    const premiere = e.demandes[0];
    premiere.resoudre({ ok: false, status: 400, json: async () => ({
      code: 'cadeau_ineligible', repriseCadeau: { prixCentimes: 8700, plafondCentimes: 1500 },
    }) });
    await flush();
    assert.equal(e.demandes.length, 1);
    assert.deepEqual(e.redirections, []);
    assert.match(bloc.enfants[0].textContent, /15\s€ maximum/);
    const reprise = bloc.enfants[1];
    assert.match(reprise.textContent, /Continuer à 87\s€ sans le code/);

    e.repondre('succes');
    reprise.cliquer();
    reprise.cliquer();
    await flush();
    assert.equal(e.demandes.length, 2);
    assert.notEqual(e.demandes[1].attemptId, premiere.attemptId);
    assert.equal(e.demandes[1].code, premiere.code);
    assert.deepEqual(e.demandes[1].repriseCadeau, {
      prixCentimes: 8700, tentativeInitiale: premiere.attemptId,
    });
    assert.deepEqual(e.redirections, ['https://checkout.stripe.com/paiement']);
  });
}
