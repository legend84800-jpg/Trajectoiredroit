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
