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
  const window = { location: { hash }, addEventListener(nom, fn) { events[nom] = fn; } };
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
  vm.runInNewContext(script, { window, document });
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
