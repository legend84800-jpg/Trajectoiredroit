const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('l’espace ExoDroit présente le lien de confidentialité', () => {
  const html = readFileSync(join(__dirname, '../exodroit.html'), 'utf8');
  assert.match(html, /<a\b[^>]*\bhref="confidentialite\.html#exodroit"/i);
  assert.ok(!/\banthropic\b/i.test(html), 'la page ExoDroit affiche le nom du fournisseur');
});
