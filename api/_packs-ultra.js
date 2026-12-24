// Composition des packs par semestre. Les références sont celles du catalogue
// vendu à l'unité. Un nouveau produit daté demande de valider le total attendu
// avant déploiement, pour éviter de modifier silencieusement le contenu vendu.
// Les références sans semestre explicite sont rattachées ci-dessous par matière.

const DEFINITIONS = {
  "pack-ultra-l1-s1": { nom: "Le Pack Ultra L1 semestre 1", prix: 19900, prixHistorique: 25900, attendus: 36 },
  "pack-ultra-l1-s2": { nom: "Le Pack Ultra L1 semestre 2", prix: 19900, prixHistorique: 22900, attendus: 26 },
  "pack-ultra-l2-s1": { nom: "Le Pack Ultra L2 semestre 1", prix: 19900, prixHistorique: 25900, attendus: 34 },
  "pack-ultra-l2-s2": { nom: "Le Pack Ultra L2 semestre 2", prix: 19900, prixHistorique: 23900, attendus: 30 },
  "pack-ultra-l3-s1": { nom: "Le Pack Ultra L3 semestre 1", prix: 22900, prixHistorique: 32900, attendus: 44 },
  "pack-ultra-l3-s2": { nom: "Le Pack Ultra L3 semestre 2", prix: 19900, attendus: 15, venteSuspendue: true },
};

const RATTACHEMENTS_ANNUELS = {
  "pack-ultra-l1-s1": ["intro-droit-l1", "hist-droit-l1", "personnes-l1", "relations-internationales-l1"],
  "pack-ultra-l1-s2": ["hist-institutions-l1", "penal-general-l1"],
  "pack-ultra-l2-s1": [],
  "pack-ultra-l2-s2": ["biens-l2"],
  "pack-ultra-l3-s1": ["contrats-speciaux-l3", "procedure-penale-l3", "penal-special-l3", "travail-l3", "societes-l3"],
  "pack-ultra-l3-s2": [],
};

const RATTACHEMENTS_GENERIQUES = {
  "pack-ultra-l1-s1": ["fiche-arret-personnes"],
  "pack-ultra-l1-s2": ["fiche-arret-penal", "fiche-arret-famille"],
  "pack-ultra-l2-s1": ["fiche-arret-penal", "fiche-arret-contrats", "fiche-arret-administratif"],
  "pack-ultra-l2-s2": ["fiche-arret-obligations", "fiche-arret-administratif", "fiche-arret-biens"],
  "pack-ultra-l3-s1": ["fiche-arret-procedure-penale", "fiche-arret-societes"],
  "pack-ultra-l3-s2": [],
};

// Produits vendus seuls pendant leur test, hors de toute composition de pack.
// Le cours en images est testé du 24/10 au 13/11/2026, son entrée dans le
// Pack Ultra L2 S1 se décide au bilan.
const HORS_PACKS = new Set(["cours-images-contrats-l2-s1"]);

const PENAL_GENERAL = new Set([
  "fiche-penal-general-l1",
  "flashcards-qcm-penal-general-l1",
  "cas-pratique-penal-general-l1",
  "audio-video-penal-general-l1",
  "fiche-arret-penal",
]);

function referencesPour(packId, catalogue) {
  const semestre = packId.slice(-5);
  const rattachements = RATTACHEMENTS_ANNUELS[packId];
  const generiques = RATTACHEMENTS_GENERIQUES[packId];
  return Object.keys(catalogue).filter((id) => {
    if (id.startsWith("pack-") || id.startsWith("stage-") || id === "stage-methode") return false;
    if (HORS_PACKS.has(id) || catalogue[id].editionDe) return false;
    if (id.includes(`-${semestre}`)) return true;
    if (rattachements.some((matiere) => id.endsWith(`-${matiere}`))) return true;
    return generiques.includes(id);
  });
}

function referenceVente(id) {
  return id === "pack-ultra-l1-s2" || id === "pack-ultra-l2-s1" ? id + "-revision-2" : id + "-revision";
}

function composer(definition, inclus, catalogue) {
  const blobs = [];
  const blobsMeta = [];
  for (const reference of inclus) {
    const produit = catalogue[reference];
    produit.blobs.forEach((url, index) => {
      const libelle = produit.blobsMeta?.[index]?.libelle;
      blobs.push(url);
      blobsMeta.push(libelle ? { reference, nom: produit.nom, libelle } : { reference, nom: produit.nom });
    });
  }
  return { nom: definition.nom, prix: definition.prix, inclus, blobs, blobsMeta };
}

function construireProduits(catalogue) {
  const packs = {};
  for (const [id, definition] of Object.entries(DEFINITIONS)) {
    const inclus = referencesPour(id, catalogue);
    if (inclus.length !== definition.attendus) {
      throw new Error(`${id}: ${inclus.length} références trouvées, ${definition.attendus} attendues. Vérifier la composition.`);
    }
    if (definition.prix === null) continue;
    packs[id] = {
      ...composer(definition, inclus, catalogue),
      prix: definition.prixHistorique ?? definition.prix,
      venteSuspendue: true,
    };
    if (definition.venteSuspendue) continue;

    // La nouvelle référence permet de livrer la composition d'origine aux anciens acheteurs.
    let inclusEnVente = inclus.filter((reference) => !catalogue[reference].venteSuspendue
      || (id === "pack-ultra-l2-s1" && reference === "fiche-penal-l2-s1"));
    if (id === "pack-ultra-l1-s2") {
      packs[id + "-revision"] = { ...composer(definition, inclusEnVente, catalogue), venteSuspendue: true };
      inclusEnVente = inclusEnVente.filter((reference) => !PENAL_GENERAL.has(reference));
    } else if (id === "pack-ultra-l2-s1" || id === "pack-ultra-l2-s2") {
      inclusEnVente = [...new Set([...inclusEnVente, ...[...PENAL_GENERAL].filter((reference) => !catalogue[reference].venteSuspendue)])];
    }
    if (id === "pack-ultra-l2-s1") {
      packs[id + "-revision"] = { ...composer(definition, inclusEnVente, catalogue), venteSuspendue: true };
      inclusEnVente = inclusEnVente.filter((reference) => reference !== "fiche-penal-l2-s1");
    }
    packs[referenceVente(id)] = composer(definition, inclusEnVente, catalogue);
  }
  return packs;
}

module.exports = { DEFINITIONS, RATTACHEMENTS_ANNUELS, referencesPour, referenceVente, construireProduits };
