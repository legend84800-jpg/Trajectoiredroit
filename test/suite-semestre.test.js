const test = require('node:test');
const assert = require('node:assert/strict');
const { suggererSuiteSemestre } = require('../api/_suggestions-post-achat');

test('les majeures du S1 ouvrent toutes les majeures du S2 de la même année', () => {
  const suite = suggererSuiteSemestre(['maj-contrats-l2-s1']);
  assert.equal(suite.depuis, 'les majeures préparées de Droit des contrats');
  assert.equal(suite.produits[0].id, 'maj-obligations-l2-s2');
  assert.deepEqual(suite.produits.map((p) => p.id).sort(),
    ['maj-biens-l2', 'maj-da-l2-s2', 'maj-obligations-l2-s2', 'maj-penal-l2-s2']);
});

test('une matière déjà achetée disparaît et un achat du S2 seul ne propose rien', () => {
  const suite = suggererSuiteSemestre(['maj-da-l2-s2', 'maj-da-l2-s1']);
  assert.ok(!suite.produits.some((p) => p.id === 'maj-da-l2-s2'));
  assert.equal(suggererSuiteSemestre(['maj-da-l2-s2']), null);
  assert.equal(suggererSuiteSemestre([]), null);
});
