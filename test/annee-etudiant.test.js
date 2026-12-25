const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const PRODUITS = require("../api/_produits");
const RACINE = path.join(__dirname, "..");
const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");
const script = lire("assets/js/annee-etudiant.js");
const table = Object.fromEntries([...script.matchAll(/'([a-z0-9-]+)': \['([a-z0-9-]+)', '([a-z0-9-]+)'\]/g)]
  .filter(([, , l1]) => !/-p\d{3}$/.test(l1)).map(([, id, l1, l3]) => [id, [l1, l3]]));

test("chaque produit de l’article a une édition L1 et une édition L3 au même prix", () => {
  assert.equal(Object.keys(table).length, 9);
  for (const [id, editions] of Object.entries(table)) {
    editions.forEach((edition, i) => {
      const produit = PRODUITS[edition];
      assert.ok(produit, edition);
      assert.equal(produit.editionDe, id);
      assert.equal(produit.annee, ["L1 S2", "L3 S1"][i], edition);
      assert.equal(produit.prix, PRODUITS[id].prix, edition);
      assert.ok(produit.blobs.every((b) => b.includes(["-l1-s2", "-l3-s1"][i])), edition);
    });
  }
});

test("les articles de pénal général chargent le choix de l’année avant l’achat", () => {
  const pages = fs.readdirSync(RACINE).filter((f) => /^(?:arret-|decision-|la-|le-|contravention|(?:exemple-)?cas-pratique-).*\.html$/.test(f))
    .filter((f) => Object.keys(table).some((id) => lire(f).includes(`data-tjd-produit="${id}"`)));
  assert.ok(pages.length >= 21);
  for (const page of pages) {
    const html = lire(page);
    const choix = html.indexOf("assets/js/annee-etudiant.js");
    assert.ok(choix > 0 && choix < html.indexOf("assets/js/achat.js"), page);
  }
});

test("les aperçus et les couvertures du choix de l’année existent", () => {
  for (const [, id, pages] of script.matchAll(/'([a-z0-9-]+)': \[('[^\]]*-p\d{3}')\]/g)) {
    for (const [, page] of pages.matchAll(/'([^']+)'/g)) {
      assert.ok(fs.existsSync(path.join(RACINE, "assets/apercus/editions-20261223", id, page + ".webp")), `${id}, ${page}`);
    }
  }
  const couvertures = [...script.matchAll(/, '((?:covers|exercices-20260923|majeures)\/[^']+\.webp)'/g)];
  assert.equal(couvertures.length, 10);
  for (const [, image] of couvertures) {
    assert.match(image, /l1-?s2|l3-?s1/, "la photo porte l'année de l'édition");
    assert.ok(fs.existsSync(path.join(RACINE, "assets", image.startsWith("exercices") ? "covers/" + image : image)), image);
  }
});

test("les pastilles sous le titre suivent l’année choisie par l’étudiant", () => {
  const corps = script.match(/function pastilles\(origine\) \{[\s\S]*?\n  \}/)[0];
  const rendre = (annee) => new Function("annee", "LIBELLES", `${corps}; return pastilles("origine");`)(annee, { L1: "L1 S2", L3: "L3 S1" });
  assert.equal(rendre("L2"), "origine");
  assert.match(rendre("L1"), /repere--l1">L1<.*repere--s2">Semestre 2</);
  assert.match(rendre("L3"), /repere--l3">L3<.*repere--s1">Semestre 1</);
});
