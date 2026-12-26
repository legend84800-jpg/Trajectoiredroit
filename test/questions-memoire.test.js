const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const racine = path.resolve(__dirname, "..");
const nb = ["", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf"];

test("Chaque série de cours garde son titre, ses réponses indépendantes et la reprise du lendemain", () => {
  let series = 0;
  for (const nom of fs.readdirSync(racine).filter(n => n.endsWith(".html"))) {
    const html = fs.readFileSync(path.join(racine, nom), "utf8");
    const titre = html.match(/<h2[^>]*>((?:Quatre questions pour te tester|Trois questions d.application corrigées|(?:Quatre|Cinq|Six|Huit|Neuf) questions de cours)[^<]*)<\/h2>/);
    if (!titre) continue;
    const n = nb.indexOf(titre[1].split(" ")[0].toLowerCase());
    const bloc = html.split("<div data-questions-memoire>")[1]?.split('<p class="reprise-cours">')[0];
    assert.ok(bloc, nom);
    assert.equal((bloc.match(/<details\b/g) || []).length, n, nom);
    assert.equal((bloc.match(/<summary>/g) || []).length, n, nom);
    assert.doesNotMatch(bloc, /<details[^>]*\s(?:open|name)\b/, nom);
    assert.ok(bloc.includes("Afficher les " + nb[n] + " réponses"), nom);
    assert.equal(html.split("questions-memoire.js?").length, 2, nom);
    assert.equal(html.split("questions-memoire.css?").length, 2, nom);
    assert.equal(html.split("écris la tienne de mémoire").length, 2, nom);
    assert.equal(html.split("vérifie l’écart entre ta réponse et le corrigé").length, 2, nom);
    series++;
  }
  assert.ok(series >= 30);
});

test("Afficher ouvre le reste de la série, sans toucher aux autres ni refermer les réponses", () => {
  function serie() {
    const bouton = {hidden:true, addEventListener(type, fn) {assert.equal(type,"click");this.click = fn;}};
    const reponses = [{open:true},{open:false},{open:false}];
    return {bouton, reponses, querySelector: () => bouton, querySelectorAll: () => reponses};
  }
  const a = serie(), b = serie();
  const script = fs.readFileSync(path.join(racine, "assets/js/questions-memoire.js"), "utf8");
  vm.runInNewContext(script, {document:{querySelectorAll(selecteur) {
    assert.equal(selecteur,"[data-questions-memoire]");
    return [a,b];
  }}});
  assert.equal(a.bouton.hidden, false);
  a.bouton.click();
  a.bouton.click();
  assert.ok(a.reponses.every(r => r.open));
  assert.deepEqual(b.reponses.map(r => r.open), [true,false,false]);
});
