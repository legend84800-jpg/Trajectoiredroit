const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const produits = require("../api/_produits");
const { referenceVente } = require("../api/_packs-ultra");
const { construireInclusionsPanier } = require("../scripts/generer-inclusions-panier");
const { construireIndex } = require("../scripts/generer-index-recherche");

const racine = path.join(__dirname, "..");
const lire = fichier => readFileSync(path.join(racine, fichier), "utf8");
const { inclusions } = construireInclusionsPanier(produits);
const formations = lire("formations.html");
const destinations = new Map(construireIndex(racine).flatMap(({ u }) => {
  const url = new URL(u, "https://trajectoiredroit.com");
  const produit = url.searchParams.get("matiere") || url.hash.slice(1);
  if (!produits[produit] || produits[produit].venteSuspendue) return [];
  const sommaire = url.pathname === "/formations.html" &&
    formations.includes(`<summary id="${produit}-sommaire"`);
  return [[produit, sommaire ? u + "-sommaire" : u]];
}));

function verifierLiens(bloc, attendus) {
  const liens = Array.from(bloc.matchAll(/<a href="([^"]+)" data-produit-inclus="([^"]+)"/g));
  assert.deepEqual(liens.map(([, , produit]) => produit).sort(), [...attendus].sort());
  for (const [, href, produit] of liens) {
    assert.ok(destinations.has(produit), produit);
    assert.equal(href, destinations.get(produit), produit);
  }
}

test("les packs Partiels renvoient à chaque support public de la bonne matière", () => {
  const blocs = Array.from(lire("packs-partiels.html").matchAll(
    /<article class="partiels-carte" id="(pack-partiel-[^"]+)"[^>]*>([\s\S]+?)<\/article>/g,
  ));
  assert.equal(blocs.length, 5);
  for (const [, id, bloc] of blocs) verifierLiens(bloc, inclusions[id]);
});

test("les packs Ultra renvoient au document vendu dans le bon semestre", () => {
  const blocs = Array.from(lire("pack-ultra.html").matchAll(
    /<details class="ultra-inclusions__item" id="pack-ultra-detail-([^"]+)">([\s\S]+?)<\/details>/g,
  ));
  assert.equal(blocs.length, 5);
  for (const [, semestre, bloc] of blocs) {
    const { inclus } = produits[referenceVente("pack-ultra-" + semestre)];
    verifierLiens(bloc, inclus.filter(produit => !produit.startsWith("audio-video-")));
  }
});

test("chaque fiche de citations ouvre sa propre carte depuis le pack annuel", () => {
  const html = lire("revisions.html");
  const packsVerifies = [];
  for (const [, article] of html.matchAll(/<article\b([^>]*>[\s\S]*?)<\/article>/g)) {
    const pack = article.match(/data-tjd-produit="(pack-citations-l[123])"/)?.[1];
    if (!pack) continue;
    packsVerifies.push(pack);
    const liste = article.match(/<details\b[^>]*>([\s\S]*?)<\/details>/)?.[1];
    assert.ok(liste, pack);
    const ancres = Array.from(liste.matchAll(/<a href="#(citations-[^"]+)"/g), ([, ancre]) => ancre);
    assert.deepEqual(ancres.sort(), [...inclusions[pack]].sort());
    for (const ancre of ancres) assert.equal(destinations.get(ancre), "/revisions.html#" + ancre);
  }
  assert.deepEqual(packsVerifies.sort(), ["pack-citations-l1", "pack-citations-l2", "pack-citations-l3"]);
});
