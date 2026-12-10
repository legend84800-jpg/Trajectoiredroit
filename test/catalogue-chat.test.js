const test = require("node:test");
const assert = require("node:assert/strict");
const { genererProduitsEtServices } = require("../api/_catalogue-chat");

test("le chatbot reçoit les liens des supports de droit pénal général en L1 S2", () => {
  const catalogue = genererProduitsEtServices();
  assert.ok(catalogue.includes("Droit pénal général · L1 S2 (/formations.html#fiche-penal-general-l1-s2)"));
  assert.ok(catalogue.includes("Droit pénal général · L1 S2 (/flashcards-qcm.html#flashcards-qcm-penal-general-l1-s2)"));
  assert.ok(catalogue.includes("/corriges.html#cas-pratique-penal-general-l1-s2"));
  assert.ok(catalogue.includes("Droit pénal général · L2 S2 (/formations.html#fiche-penal-general-l2-s2)"));
});
