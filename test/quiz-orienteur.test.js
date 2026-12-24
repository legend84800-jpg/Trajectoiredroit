const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const produits = require("../api/_produits");

const racine = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(racine, "quiz-orienteur.html"), "utf8");
const catalogue = fs.readFileSync(path.join(racine, "formations.html"), "utf8");
const script = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), match => match[1])
  .find(source => source.includes("var MATIERES"));

function quiz() {
  const elements = new Map();
  function element() {
    return {
      enfants: [],
      listeners: {},
      style: {},
      focus() {},
      addEventListener(nom, callback) { this.listeners[nom] = callback; },
      appendChild(enfant) { this.enfants.push(enfant); },
      set innerHTML(value) { this.html = value; this.enfants = []; },
      get innerHTML() { return this.html || ""; },
    };
  }
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  const document = { getElementById, createElement: element };
  const contexte = { document, window: { scrollTo() {} } };
  vm.runInNewContext(script, contexte);

  function choisir(reponse) {
    const option = getElementById("optionsBox").enfants.find(bouton => bouton.textContent === reponse);
    assert.ok(option, reponse);
    option.listeners.click();
  }
  function allerAuxObjectifs(niveau, matiere, echeance) {
    getElementById("startBtn").listeners.click();
    for (const reponse of [niveau, matiere, echeance]) choisir(reponse);
  }

  return {
    matieres: contexte.MATIERES,
    objectifs(niveau, matiere) {
      allerAuxObjectifs(niveau, matiere, "Moins de 2 semaines");
      return getElementById("optionsBox").enfants.map(bouton => bouton.textContent);
    },
    repondre(niveau, matiere, objectif, echeance = "Moins de 2 semaines") {
      allerAuxObjectifs(niveau, matiere, echeance);
      choisir(objectif);
      return {
        titre: getElementById("resultTitle").textContent,
        conseil: getElementById("resultLead").textContent,
        cta: getElementById("ctaMain").innerHTML,
        complement: getElementById("ctaSecondary").innerHTML,
      };
    },
  };
}

test("chaque matière du quiz renvoie à des supports disponibles", () => {
  for (const matiere of Object.values(quiz().matieres).flat()) {
    if (!matiere.fiche) {
      assert.equal(matiere.majeure, "maj-biens-l3");
      continue;
    }
    const fiche = produits[matiere.fiche];
    assert.ok(fiche && !fiche.venteSuspendue, matiere.fiche);

    if (matiere.nom === "Droit pénal" && matiere.fiche === "fiche-penal-general-l1") {
      assert.equal(matiere.fc, "flashcards-qcm-penal-l2-s1");
      assert.ok(produits[matiere.fc] && !produits[matiere.fc].venteSuspendue);
      continue;
    }

    const suffixe = matiere.fiche.match(/^fiche-(.+)$/);
    const idFlashcards = suffixe && "flashcards-qcm-" + suffixe[1];
    const flashcards = idFlashcards && produits[idFlashcards];
    if (flashcards && !flashcards.venteSuspendue && !matiere.casPratiques?.produit) {
      assert.equal(matiere.fc, idFlashcards, matiere.nom);
      continue;
    }

    if (matiere.ficheCatalogue) {
      const carte = catalogue.match(new RegExp('<article id="' + matiere.fiche + '"[^>]*>([\\s\\S]*?)</article>'));
      assert.ok(carte, matiere.fiche);
      assert.equal(matiere.ficheCatalogue.titre, fiche.nom);
      assert.ok(carte[1].includes('<h3 class="product__title">' + matiere.nom + '</h3>'), matiere.nom);
      assert.ok(carte[1].includes('<p class="product__desc">' + matiere.ficheCatalogue.description + '</p>'), matiere.nom);
      continue;
    }

    assert.equal(matiere.fc, undefined, matiere.nom);
    if (matiere.casPratiques) {
      const id = matiere.casPratiques.id;
      const casCorriges = produits[matiere.casPratiques.produit || id];
      assert.ok(casCorriges && !casCorriges.venteSuspendue, id);
      const page = fs.readFileSync(path.join(racine, "cas-pratiques-corriges.html"), "utf8");
      assert.equal(page.split('id="recueils-cas-pratiques"').length, 2);
      assert.ok(page.includes(`<option value="${id}"`), id);
      continue;
    }

    // Le droit du travail S2 est vendu depuis le 23/12/2026 avec sa fiche complète et ses majeures.
    if (matiere.fiche === "fiche-contrats-speciaux-l3-s2") {
      assert.equal(matiere.majeure, "maj-contrats-speciaux-l3-s2");
      assert.equal(matiere.arretsDansFiche, true);
      continue;
    }
    if (!matiere.guide) {
      assert.equal(matiere.fiche, "fiche-travail-l3-s2");
      assert.equal(matiere.majeure, "maj-travail-l3-s2");
      assert.equal(matiere.arretsDansFiche, true);
      continue;
    }

    const [page, ancre] = matiere.guide.split("#");
    assert.equal(ancre, "teste-toi");
    const guide = fs.readFileSync(path.join(racine, page), "utf8");
    const questions = guide.match(/<section[^>]*id="teste-toi"[^>]*>([\s\S]*?)<\/section>/);
    assert.ok(questions, matiere.guide);
    assert.equal((questions[1].match(/<details\b/g) || []).length, 4, matiere.guide);
  }
});

test("le nombre affiché correspond aux matières distinctes du quiz", () => {
  const distinctes = new Set(Object.values(quiz().matieres).flat().map(matiere => matiere.nom));
  assert.match(html, new RegExp('>' + distinctes.size + '</div><div[^>]+>matières couvertes'));
});

// Finances publiques a ses flashcards depuis le 6 décembre 2026 : l’objectif de révision
// et le complément d’échéance proche s’y ajoutent.
for (const [nom, ancre, fc] of [
  ["Finances publiques", "cours-fiche-finances-publiques-l2-s1", "flashcards-qcm-finances-publiques-l2-s1"],
  ["Philosophie du droit", "cours-fiche-philo-droit-l2-s1", null],
]) {
  const matiere = nom + " (S1)";
  const comprendre = "Comprendre et apprendre tout le cours";
  const reviser = "Réviser vite en testant ce que je retiens";
  const methode = "Revoir la méthode des exercices plutôt que le contenu";
  const aide = "Je bloque sur un point précis, j'ai besoin d'aide individuelle";
  test(nom + " propose la fiche, les méthodes, l’aide individuelle et ses flashcards s’il en a", () => {
    assert.deepEqual(quiz().objectifs("L2", matiere), fc ? [comprendre, reviser, methode, aide] : [comprendre, methode, aide]);
    assert.ok(quiz().repondre("L2", matiere, methode).cta.includes('href="methodologie-juridique.html"'));
    assert.ok(quiz().repondre("L2", matiere, aide).cta.includes('href="cours-particuliers.html#reserver"'));

    for (const echeance of ["Moins de 2 semaines", "Je commence tout juste le semestre"]) {
      const resultat = quiz().repondre("L2", matiere, comprendre, echeance);
      assert.equal(resultat.titre, produits[ancre].nom);
      assert.ok(resultat.cta.includes('href="formations.html#' + ancre + '"'));
      assert.match(resultat.cta, /Voir la fiche du S1/);
      assert.doesNotMatch(resultat.cta, /data-tjd-produit|Acheter|€/);
      if (fc && echeance === "Moins de 2 semaines") assert.ok(resultat.complement.includes(`href="flashcards-qcm.html#${fc}"`));
      else assert.equal(resultat.complement, "");
    }
  });
}

const cas = [
  ["L1", "Histoire des institutions (S2)", "histoire-des-institutions-l1.html#teste-toi"],
];
for (const [niveau, matiere, guide] of cas) {
  test(matiere + " permet de réviser gratuitement sans proposer de flashcards indisponibles", () => {
    const revision = quiz().repondre(niveau, matiere, "Réviser vite en testant ce que je retiens");
    assert.equal(revision.titre, "Quatre questions pour te tester");
    assert.ok(revision.cta.includes('href="' + guide + '"'));
    assert.doesNotMatch(revision.cta, /data-tjd-produit|Acheter/);

    const comprendre = quiz().repondre(niveau, matiere, "Comprendre et apprendre tout le cours");
    assert.match(comprendre.cta, /data-tjd-produit="fiche-/);
    assert.equal(comprendre.complement, "");
  });
}

test("en histoire des institutions, le quiz recommande les dates et les textes du cours", () => {
  const resultat = quiz().repondre("L1", "Histoire des institutions (S2)", "Retenir les dates et les textes clés");
  assert.equal(resultat.titre, "Les dates et les textes clés du S2");
  assert.match(resultat.cta, /href="histoire-des-institutions-l1\.html#reperes"/);
  assert.match(resultat.cta, /Voir les textes et dates à retenir/);

  const guide = fs.readFileSync(path.join(racine, "histoire-des-institutions-l1.html"), "utf8");
  assert.equal(guide.split('id="reperes"').length, 2);

  const arrets = quiz().repondre("L2", "Droit administratif (S2)", "Connaître les arrêts par cœur");
  assert.match(arrets.cta, /href="revisions\.html#fiche-arret-administratif"/);
});

test("une matière qui a des flashcards garde le bouton d’achat et le conseil avant l’examen", () => {
  const matiere = "Droit administratif (S2)";
  const revision = quiz().repondre("L2", matiere, "Réviser vite en testant ce que je retiens");
  assert.match(revision.cta, /data-tjd-produit="flashcards-qcm-da-l2-s2"/);
  assert.match(revision.cta, /Acheter les flashcards · 9,99 €/);

  const comprendre = quiz().repondre("L2", matiere, "Comprendre et apprendre tout le cours");
  assert.match(comprendre.cta, /data-tjd-produit="fiche-da-l2-s2"/);
  assert.ok(comprendre.complement.includes('href="flashcards-qcm.html#flashcards-qcm-da-l2-s2"'));
});

const societesS2 = "Droit des sociétés (S2)";
const lienCasSocietesS2 = "cas-pratiques-corriges.html?matiere=cas-pratique-societes-l3-s2#recueils-cas-pratiques";

test("le quiz distingue les fiches de droit des sociétés des deux semestres", () => {
  const objectif = "Comprendre et apprendre tout le cours";
  const s2 = quiz().repondre("L3", societesS2, objectif);
  assert.match(s2.cta, /data-tjd-produit="fiche-societes-l3-s2"/);
  assert.ok(s2.complement.includes('href="flashcards-qcm.html#flashcards-qcm-societes-l3-s2"'));

  const s1 = quiz().repondre("L3", "Droit des sociétés (S1)", objectif);
  assert.match(s1.cta, /data-tjd-produit="fiche-societes-l3-s1"/);
  assert.ok(s1.complement.includes('href="flashcards-qcm.html#flashcards-qcm-societes-l3-s1"'));
});

test("le quiz ouvre les majeures de droit des sociétés du S2 pour les cas pratiques", () => {
  const resultat = quiz().repondre("L3", societesS2, "Avoir plus de 15/20 en cas pratique et en commentaire");
  const majeures = fs.readFileSync(path.join(racine, "majeures-preparees.html"), "utf8");
  assert.equal(majeures.split('id="maj-societes-l3-s2"').length, 2);
  assert.equal(resultat.titre, "Les majeures préparées");
  assert.ok(resultat.cta.includes('href="majeures-preparees.html?niveau=l3#maj-societes-l3-s2"'));
  assert.match(resultat.cta, /Voir les majeures préparées du S2/);
});

test("le quiz propose la fiche et les majeures de droit du travail du S2", () => {
  const travailS2 = "Droit du travail (S2)";
  const comprendre = quiz().repondre("L3", travailS2, "Comprendre et apprendre tout le cours");
  assert.match(comprendre.cta, /data-tjd-produit="fiche-travail-l3-s2"/);
  const arrets = quiz().repondre("L3", travailS2, "Connaître les arrêts par cœur");
  assert.match(arrets.cta, /href="formations\.html#fiche-travail-l3-s2"/);
  const cas = quiz().repondre("L3", travailS2, "Avoir plus de 15/20 en cas pratique et en commentaire");
  assert.equal(cas.titre, "Les majeures préparées");
  assert.ok(cas.cta.includes('href="majeures-preparees.html?niveau=l3#maj-travail-l3-s2"'));
});

test("le quiz propose les cas pratiques corrigés du S2 pour réviser", () => {
  for (const objectif of ["Réviser vite en testant ce que je retiens"]) {
    const resultat = quiz().repondre("L3", societesS2, objectif);
    assert.equal(resultat.titre, "Les cas pratiques corrigés du S2");
    assert.equal(resultat.conseil, "Les 12 cas pratiques et les 4 sujets de partiel sont tous corrigés. Traite d’abord un énoncé. Ensuite, compare ton raisonnement avec le corrigé.");
    assert.ok(resultat.cta.includes(`href="${lienCasSocietesS2}"`));
    assert.match(resultat.cta, /Voir les cas pratiques corrigés/);
    assert.doesNotMatch(resultat.cta, /data-tjd-produit|Acheter/);
  }
});

test("pour les arrêts de droit des sociétés du S2, le quiz renvoie à la fiche du semestre", () => {
  const resultat = quiz().repondre("L3", societesS2, "Connaître les arrêts par cœur");
  const formations = fs.readFileSync(path.join(racine, "formations.html"), "utf8");
  assert.equal(formations.split('id="fiche-societes-l3-s2"').length, 2);
  assert.equal(resultat.titre, "Les arrêts dans la fiche du S2");
  assert.equal(resultat.conseil, "La fiche présente les décisions avec les règles du cours qu’elles illustrent.");
  assert.match(resultat.cta, /href="formations\.html#fiche-societes-l3-s2"/);
  assert.match(resultat.cta, /Voir la fiche du S2/);
});

test("les conseils du quiz ouvrent une offre précise qui existe sur le site", () => {
  const objectif = "Comprendre et apprendre tout le cours";
  const flashcards = fs.readFileSync(path.join(racine, "flashcards-qcm.html"), "utf8");
  const formations = fs.readFileSync(path.join(racine, "formations.html"), "utf8");

  for (const [niveau, matieres] of Object.entries(quiz().matieres)) {
    for (const matiere of matieres) {
      const nom = matiere.nom + (matiere.sem ? ` (${matiere.sem})` : "");
      if (matiere.fc) {
        const { complement } = quiz().repondre(niveau, nom, objectif);
        const ancre = matiere.fcCarte || matiere.fc;
        assert.ok(complement.includes(`href="flashcards-qcm.html#${ancre}"`), nom);
        assert.equal(flashcards.split(`id="${ancre}"`).length, 2, nom);
      }
      if (matiere.ficheCarte) {
        const { cta } = quiz().repondre(niveau, nom, objectif);
        assert.ok(cta.includes(`href="formations.html?niveau=${niveau.toLowerCase()}#${matiere.ficheCarte}"`), nom);
        verifierCarte("formations.html", matiere.ficheCarte, niveau);
      }
    }

    const premiereMatiere = matieres[0];
    const nom = `${premiereMatiere.nom} (${premiereMatiere.sem})`;
    const { complement } = quiz().repondre(niveau, nom, objectif, "Je commence tout juste le semestre");
    const pack = `pack-${niveau.toLowerCase()}`;
    assert.ok(complement.includes(`href="formations.html#${pack}"`), niveau);
    assert.equal(formations.split(`id="${pack}"`).length, 2, niveau);
  }
});

function verifierCarte(page, id, niveau) {
  const html = fs.readFileSync(path.join(racine, page), "utf8");
  const carte = html.match(new RegExp(`<article\\b([^>]*\\sid="${id}"[^>]*)>([\\s\\S]*?)</article>`));
  assert.ok(carte, `${page}#${id}`);
  assert.ok(carte[1].match(/data-niveau="([^"]+)"/)?.[1].split(",").includes(niveau), id);
  const produit = carte[1].match(/data-catalogue-produit="([^"]+)"/)?.[1] || id;
  assert.ok(carte[2].includes(`data-tjd-produit="${produit}"`), id);
  assert.ok(produits[produit] && !produits[produit].venteSuspendue, id);
}

test("les fiches d’arrêt recommandées ouvrent leur carte dans le catalogue", () => {
  for (const [niveau, matieres] of Object.entries(quiz().matieres)) {
    for (const matiere of matieres) {
      if (!matiere.arret) continue;
      const nom = matiere.nom + (matiere.sem ? ` (${matiere.sem})` : "");
      const { cta } = quiz().repondre(niveau, nom, "Connaître les arrêts par cœur");
      assert.ok(cta.includes(`href="revisions.html#${matiere.arret}"`), nom);
      verifierCarte("revisions.html", matiere.arret, niveau);
    }
  }

  for (const semestre of ["S1", "S2"]) {
    const constitutionnel = quiz().repondre("L1", `Droit constitutionnel (${semestre})`, "Connaître les arrêts par cœur");
    assert.ok(constitutionnel.cta.includes(`#fiche-arret-constit-l1-${semestre.toLowerCase()}`));
  }
  const histoire = quiz().repondre("L1", "Histoire du droit (S1)", "Retenir les dates et les textes clés");
  assert.equal(histoire.titre, "Les dates et les textes clés du S1");
  assert.match(histoire.cta, /href="histoire-du-droit-l1\.html#reperes"/);
});

test("les majeures recommandées ouvrent la carte et le niveau voulus", () => {
  const objectif = "Avoir plus de 15/20 en cas pratique et en commentaire";
  for (const [niveau, matieres] of Object.entries(quiz().matieres)) {
    for (const matiere of matieres) {
      if (!matiere.majeure) continue;
      const nom = matiere.nom + (matiere.sem ? ` (${matiere.sem})` : "");
      const conseil = quiz().repondre(niveau, nom, objectif);
      const destination = `majeures-preparees.html?niveau=${niveau.toLowerCase()}#`;
      assert.ok(conseil.cta.includes(`href="${destination}${matiere.majeure}"`), nom);
      verifierCarte("majeures-preparees.html", matiere.majeure, niveau);
      if (matiere.majeurePeines) {
        assert.ok(conseil.complement.includes(`href="${destination}${matiere.majeurePeines}"`), nom);
        verifierCarte("majeures-preparees.html", matiere.majeurePeines, niveau);
      }
    }
  }
  for (const semestre of ["S1", "S2"]) {
    const administratif = quiz().repondre("L2", `Droit administratif (${semestre})`, objectif);
    assert.ok(administratif.cta.includes(`#maj-da-l2-${semestre.toLowerCase()}`));
  }
});

test("les matières sans majeures en vente proposent un corrigé de la matière", () => {
  const objectif = "Avoir plus de 15/20 en cas pratique et en commentaire";
  const corriges = [
    ["Histoire du droit (S1)", "dissertation-heritage-droit-romain-corrigee.html"],
    ["Droit constitutionnel (S1)", "sujets-droit-constitutionnel-l1.html#dissertation"],
    ["Droit constitutionnel (S2)", "td-droit-constitutionnel-l1-corrige.html#dissertation"],
    ["Histoire des institutions (S2)", "sujets-histoire-des-institutions-l1.html#commentaire"],
    ["Relations internationales", "dissertation-realisme-liberalisme-relations-internationales-corrigee.html"]
  ];
  for (const [matiere, lien] of corriges) {
    const { titre, cta } = quiz().repondre("L1", matiere, objectif);
    assert.equal(titre, "Un sujet corrigé pour t’entraîner");
    assert.ok(cta.includes(`href="${lien}"`), matiere);
    const [page, ancre] = lien.split("#");
    const contenu = fs.readFileSync(path.join(racine, page), "utf8");
    if (ancre) assert.ok(contenu.includes(`id="${ancre}"`), lien);
    assert.doesNotMatch(cta, /data-tjd-produit|Acheter/);
  }
});
