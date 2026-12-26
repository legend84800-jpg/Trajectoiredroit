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
    const aides = (bloc.match(/<details class="aide-cours">/g) || []).length;
    const attendu = {"sujets-droit-constitutionnel-l1.html":3, "sujets-relations-internationales-l1.html":1, "droit-constitutionnel-l1.html":1, "relations-internationales-l1.html":1};
    assert.equal(aides, attendu[nom] || 0, nom);
    assert.equal((bloc.match(/<details\b/g) || []).length, n + aides, nom);
    assert.equal((bloc.match(/<summary>/g) || []).length, n + aides, nom);
    assert.doesNotMatch(bloc, /<details[^>]*\s(?:open|name)\b/, nom);
    assert.ok(bloc.includes("Afficher les " + nb[n] + " réponses"), nom);
    assert.ok(bloc.includes("Masquer les " + nb[n] + " réponses"), nom);
    assert.equal(html.split("questions-memoire.js?").length, 2, nom);
    assert.equal(html.split("questions-memoire.css?").length, 2, nom);
    assert.equal(html.split("écris la tienne de mémoire").length, 2, nom);
    assert.equal(html.split("vérifie l’écart entre ta réponse et le corrigé").length, 2, nom);
    series++;
  }
  assert.ok(series >= 30);
});

test("Afficher garde les indices fermés et Masquer referme les aides avec les réponses de la série", () => {
  function serie() {
    const bouton = () => ({hidden:true, addEventListener(type, fn) {assert.equal(type,"click");this.click = fn;}});
    const boutons = {"[data-afficher-reponses]":bouton(), "[data-masquer-reponses]":bouton()};
    const reponses = [{open:true},{open:false},{open:false}];
    const indice = {open:false};
    return {boutons, reponses, indice, querySelector: s => boutons[s], querySelectorAll(s) {
      if (s === "details") return [...reponses, indice];
      assert.equal(s, "details:not(.aide-cours)");
      return reponses;
    }};
  }
  const a = serie(), b = serie();
  const script = fs.readFileSync(path.join(racine, "assets/js/questions-memoire.js"), "utf8");
  vm.runInNewContext(script, {document:{querySelectorAll(selecteur) {
    assert.equal(selecteur,"[data-questions-memoire]");
    return [a,b];
  }}});
  const [ouvrir, fermer] = Object.values(a.boutons);
  assert.equal(ouvrir.hidden || fermer.hidden, false);
  ouvrir.click();
  ouvrir.click();
  assert.ok(a.reponses.every(r => r.open));
  assert.equal(a.indice.open, false);
  a.indice.open = true;
  a.reponses[1].open = false;
  fermer.click();
  fermer.click();
  assert.ok(a.reponses.every(r => !r.open));
  assert.equal(a.indice.open, false);
  assert.deepEqual(b.reponses.map(r => r.open), [true,false,false]);
});
