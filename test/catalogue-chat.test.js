const test = require("node:test");
const assert = require("node:assert/strict");
const { genererProduitsEtServices } = require("../api/_catalogue-chat");
const { FORMULES } = require("../api/_portalis-config");

test("le chatbot reçoit les liens des supports de droit pénal général en L1 S2", () => {
  const catalogue = genererProduitsEtServices();
  assert.ok(catalogue.includes("Droit pénal général · L1 S2 (/formations.html#fiche-penal-general-l1-s2)"));
  assert.ok(catalogue.includes("Droit pénal général · L1 S2 (/flashcards-qcm.html#flashcards-qcm-penal-general-l1-s2)"));
  assert.ok(catalogue.includes("/corriges.html#cas-pratique-penal-general-l1-s2"));
  assert.ok(catalogue.includes("Droit pénal général · L2 S2 (/formations.html#fiche-penal-general-l2-s2)"));
});

test("le chatbot connaît ExoDroit IA et les prix de ses formules", () => {
  const catalogue = genererProduitsEtServices();
  assert.ok(catalogue.includes("exodroit.html#formules"));
  assert.doesNotMatch(catalogue, /\d+\s+réponses? par mois/);
  for (const { nom, prix } of Object.values(FORMULES)) {
    assert.ok(catalogue.includes(`${nom} à ${prix / 100} € par mois`), nom);
  }
});
