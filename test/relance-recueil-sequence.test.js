// La relance J+3 laisse la place à la séquence Brevo du corrigé offert (30/11/2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const { eligible } = require('../api/_relance-recueil');

test('la relance J+3 saute les contacts de la séquence Brevo, garde les autres', () => {
  const maintenant = Date.parse('2026-12-10T12:00:00Z');
  const il_y_a = h => new Date(maintenant - h * 3600000).toISOString();
  const base = { attributes: { SOURCE: 'corrige-offert', MATIERE: 'cas-pratique-da-l2-s1' }, createdAt: il_y_a(80) };
  assert.equal(eligible({ ...base, listIds: [3, 17] }, maintenant), 'sequence-brevo');
  assert.equal(eligible({ ...base, listIds: [3] }, maintenant), '');
  const ancien = Date.parse('2026-11-28T10:00:00Z');
  assert.equal(eligible({ ...base, createdAt: new Date(ancien - 80 * 3600000).toISOString(), listIds: [3, 17] }, ancien), '');
});
