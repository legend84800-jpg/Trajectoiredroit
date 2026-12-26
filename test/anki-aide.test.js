const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const page = fs.readFileSync(path.join(__dirname, '../flashcards-qcm.html'), 'utf8');
const script = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .find(([, code]) => code.includes('#importer-anki'))[1];

function charger(hash) {
  const events = {};
  const ecouteurs = {};
  const window = {
    location: { hash },
    addEventListener(nom, fn) {
      (ecouteurs[nom] ||= new Set()).add(fn);
      events[nom] = e => ecouteurs[nom].forEach(f => f(e));
    },
    removeEventListener(nom, fn) { ecouteurs[nom].delete(fn); }
  };
  let rappel;
  function setTimeout(fn) { rappel = fn; }
  function clearTimeout() { rappel = undefined; }
  events.fin = () => rappel?.();
  const volet = { open: false, defilements: 0 };
  const document = {
    getElementById(id) {
      assert.equal(id, 'importer-anki');
      return {
        closest(sel) { assert.equal(sel, 'details'); return volet; },
        scrollIntoView() { assert.ok(volet.open); volet.defilements++; }
      };
    }
  };
  vm.runInNewContext(script, { window, document, setTimeout, clearTimeout });
  return { events, volet, window };
}

test('Le lien direct ouvre la réponse au chargement et au rechargement', () => {
  assert.match(page, /<details[^>]*>\s*<summary>.*?<\/summary>\s*<div[^>]*id="importer-anki"/);
  const { events, volet } = charger('#importer-anki');
  events.pageshow({ persisted: false });
  assert.ok(volet.open);
  volet.open = false;
  events.pageshow({ persisted: false });
  assert.ok(volet.open);
  assert.equal(volet.defilements, 2);
});

test('La page restaurée garde le volet fermé par le lecteur', () => {
  const { events, volet } = charger('#importer-anki');
  events.pageshow({ persisted: true });
  assert.deepEqual(volet, { open: false, defilements: 0 });
});

test('Seule l’ancre Anki ouvre le volet et déplace la page', () => {
  const { window, events, volet } = charger('');
  events.pageshow({ persisted: false });
  window.location.hash = '#l1';
  events.hashchange();
  assert.deepEqual(volet, { open: false, defilements: 0 });
  window.location.hash = '#importer-anki';
  events.hashchange();
  assert.deepEqual(volet, { open: true, defilements: 1 });
});

test('Le changement de hauteur du catalogue est compensé tant que le lecteur reste inactif', () => {
  for (const geste of [null, 'wheel', 'touchstart', 'pointerdown', 'keydown', 'pagehide']) {
    const { events, volet } = charger('#importer-anki');
    events.pageshow({ persisted: false });
    if (geste) events[geste]();
    events.fin();
    assert.equal(volet.defilements, geste ? 1 : 2);
  }
});

test('La correction de position respecte une fermeture ou un autre lien', () => {
  for (const cas of ['fermer', 'lien']) {
    const { window, events, volet } = charger('#importer-anki');
    events.pageshow({ persisted: false });
    if (cas === 'fermer') volet.open = false;
    else {
      window.location.hash = '#l1';
      events.hashchange();
    }
    events.fin();
    assert.equal(volet.defilements, 1);
    assert.equal(volet.open, cas !== 'fermer');
  }
});

test('Le tutoriel accompagne seulement la confirmation avec Anki et donne accès à l’aide', () => {
  const lire = nom => fs.readFileSync(path.join(__dirname, '..', nom), 'utf8');
  const confirmation = lire('merci-achat.html');
  const aide = confirmation.match(/<p id="purchaseAnkiHelp" hidden[^>]*>(.*?)<\/p>/)[1];
  assert.match(aide, /href="tutoriel-anki\.html"/);
  assert.equal(confirmation.split('href="tutoriel-anki.html"').length, 2);
  const film = lire('tutoriel-anki.html');
  assert.match(film, /<video controls playsinline/);
  assert.match(film, /kind="captions"[^>]+srclang="fr"/);
  assert.match(film, /flashcards-qcm\.html#importer-anki/);
  for (const ext of ['mp4','vtt','webp']) {
    const chemin = 'assets/video/premiere-revision.' + ext;
    assert.ok(film.includes(chemin));
    assert.ok(fs.statSync(path.join(__dirname,'..',chemin)).size > 100);
  }
  const cues = [...lire('assets/video/premiere-revision.vtt').matchAll(/^(\d+:\d+:\d+\.\d+) --> (\d+:\d+:\d+\.\d+)/gm)];
  assert.ok(cues.length > 20);
  let fin = '00:00:00.000';
  for (const [,debut,suite] of cues) {
    assert.ok(fin <= debut && debut < suite && suite <= '00:02:00.000');
    fin = suite;
  }
});

test('Les deux catalogues distinguent les questions du PDF, les cartes à trous et le QCM', () => {
  const descriptions = html => {
    const lignes = [...html.matchAll(/<p class="product__desc">([^\n]*?questions du PDF[^\n]*?)<\/p>/g)];
    assert.equal(lignes.length, 26);
    return lignes.map(([,texte]) => {
      const [,pdf,trous,total,qcm] = texte.replaceAll(' ','').match(/(\d+) questions du PDF.*?(\d+) cartes à trous.*?(\d+) cartes<\/strong> en tout.*?(\d+) questions du QCM/);
      assert.equal(Number(pdf) + Number(trous), Number(total));
      return [pdf,trous,total,qcm].join('/');
    }).sort();
  };
  const offres = descriptions(page);
  assert.ok(offres.includes('850/618/1468/508'));
  assert.deepEqual(offres, descriptions(fs.readFileSync(path.join(__dirname, '../revisions.html'),'utf8')));
});
