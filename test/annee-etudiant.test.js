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
  for (const [, image] of script.matchAll(/, '((?:covers|exercices-20260923|majeures)\/[^']+\.webp)'\]/g)) {
    assert.ok(fs.existsSync(path.join(RACINE, "assets", image.startsWith("exercices") ? "covers/" + image : image)), image);
  }
});
