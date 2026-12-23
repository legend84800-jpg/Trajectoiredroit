#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const PRODUITS = require("../api/_produits");
const { montantEcheance, nombreEcheancesValide } = require("../api/_echeances");
const { SUJETS, sujetDe } = require("../api/_offres-matieres");
const { FORMULES } = require("../api/_portalis-config");
const { BESOINS, APERCUS, COMPARAISON_DOL } = require("./catalogue-presentations");
const ROOT = path.resolve(__dirname, "..");
const PAGES = ["index.html", "formations.html", "droit-des-contrats-l2.html", "majeures-preparees.html", "corriges.html", "revisions.html", "flashcards-qcm.html", "podcasts-videos.html", "pack-ultra.html", "reussir-sa-l1.html", "reussir-sa-l3.html"];
const euro = (centimes) => `${(centimes / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`;
const escape = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function prixSupport(support) {
  const valeurs = support.portalis ? [FORMULES.pro.prix] :
    (support.ids || Object.keys(PRODUITS).filter((id) => support.format ? PRODUITS[id].nom.startsWith(support.format) : id.startsWith(support.famille)))
      .map((id) => {
        if (!PRODUITS[id]) throw new Error(`Produit inconnu, ${id}`);
        return PRODUITS[id];
      }).filter((p) => !p.venteSuspendue).map((p) => p.prix);
  if (!valeurs.length || valeurs.some((p) => !Number.isInteger(p) || p <= 0)) throw new Error(`Prix absent, ${support.nom}`);
  const minimum = Math.min(...valeurs);
  const maximum = Math.max(...valeurs);
  const montant = support.minimum ? `dès ${euro(minimum)}` : minimum === maximum ? euro(minimum) : `${euro(minimum)} à ${euro(maximum)}`;
  return montant + support.unite;
}

function matieresParAnnee(famille) {
  const annees = new Map();
  for (const [id, produit] of Object.entries(PRODUITS)) {
    if (!id.startsWith(famille) || produit.venteSuspendue) continue;
    const sujet = SUJETS[sujetDe(id)];
    const nomParAnnee = sujet?.nom.match(/^(.*?) L([123])(?: S[12])?$/);
    if (!sujet?.page || !nomParAnnee) continue;
    const [, nom, annee] = nomParAnnee;
    if (!annees.has(annee)) annees.set(annee, new Map());
    annees.get(annee).set(sujet.page, nom);
  }
  return [...annees].sort(([anneeA], [anneeB]) => anneeA.localeCompare(anneeB));
}

function liensPodcasts(matieres) {
  return [...matieres].sort(([, nomA], [, nomB]) => nomA.localeCompare(nomB, "fr"))
    .map(([page, nom]) => `<li><a href="${escape(page)}#podcasts-videos">${escape(nom)}</a></li>`);
}

function renderChoixMatieres(support, prix) {
  const choix = matieresParAnnee(support.famille).map(([annee, matieres]) =>
    `<div><p class="compare-podcasts__annee">Licence ${annee}</p><ul role="list">${liensPodcasts(matieres).join("")}</ul></div>`
  );
  return `<details class="compare-podcasts">
    <summary><span>${escape(support.nom)}</span> <span class="compare-needs__price">${escape(prix)}</span></summary>
    <div class="compare-podcasts__matieres">${choix.join("\n      ")}</div>
  </details>`;
}

function renderCatalogueAudioVideo() {
  const groupes = matieresParAnnee("audio-video-").map(([annee, matieres]) => `
          <section class="card" aria-labelledby="podcasts-l${annee}">
            <h2 class="h3" id="podcasts-l${annee}">Licence ${annee}</h2>
            <ul class="podcasts-videos__liste" role="list">
              ${liensPodcasts(matieres).join("\n              ")}
            </ul>
          </section>`);
  return `<!-- catalogue:audio-video:start -->
        <div class="grid-3 podcasts-videos__matieres">${groupes.join("")}
        </div>
        <!-- catalogue:audio-video:end -->`;
}

function renderComparateur() {
  const lignes = BESOINS.map((besoin) => {
    const supports = besoin.supports.map((s) => {
      const prix = prixSupport(s);
      if (s.choixMatieres) return `<li>${renderChoixMatieres(s, prix)}</li>`;
      const achat = s.portalis ? ` data-tjd-portalis-formule="pro" aria-label="S’abonner à ExoDroit IA Élite pour ${escape(prix)}"` : "";
      return `<li><a href="${escape(s.href)}"${achat}>${escape(s.nom)}</a>${s.portalis ? " " : ""}<span class="compare-needs__price">${escape(prix)}</span></li>`;
    }).join("");
    const lien = besoin.lien ? ` <a href="${escape(besoin.lien.href)}">${escape(besoin.lien.nom)}</a>` : "";
    return `            <tr><th scope="row">${escape(besoin.titre)}</th><td><ul class="compare-needs__supports">${supports}</ul></td><td>${escape(besoin.contenu)}${lien}</td></tr>`;
  }).join("\n");
  return `<!-- catalogue:comparateur:start -->
        <table class="compare-table compare-table--besoins">
          <caption class="sr-only">Les supports de droit, selon le travail que tu veux faire</caption>
          <thead><tr><th scope="col">Ton besoin</th><th scope="col">Les supports et leurs prix</th><th scope="col">Ce que tu vas travailler</th></tr></thead>
          <tbody>
${lignes}
          </tbody>
        </table>
        <!-- catalogue:comparateur:end -->`;
}

function fichesIncluses(id) {
  const pack = PRODUITS[id];
  if (!pack) throw new Error(`Pack inconnu, ${id}`);
  const fichiers = new Set(pack.blobs);
  return Object.entries(PRODUITS).filter(([, p]) => p.nom.startsWith("Fiche complète ") && p.blobs.length && p.blobs.every((fichier) => fichiers.has(fichier)))
    .sort(([, a], [, b]) => pack.blobs.indexOf(a.blobs[0]) - pack.blobs.indexOf(b.blobs[0]));
}

function presentationPack(id) {
  const reference = PRODUITS[id + "-revision"] ? id + "-revision" : id;
  const produit = PRODUITS[reference];
  const fiches = fichesIncluses(reference);
  const totalUnite = fiches.reduce((somme, [, p]) => somme + p.prix, 0);
  const totalPdf = new Set(produit.blobs.filter((f) => f.endsWith(".pdf"))).size;
  const cartes = fiches.filter(([, p]) => p.blobs.some((f) => /cartesmentales\.pdf$/.test(f))).length;
  const nombre = fiches.length;
  const niveau = id === "pack-complet" ? "L1 + L2 + L3" : id.slice(-2).toUpperCase();
  const annexe = cartes === nombre ? "Chaque fiche est accompagnée de son plan et de ses cartes mentales." : `Chaque fiche est accompagnée de son plan. Les cartes mentales de ${cartes} fiches sont aussi incluses.`;
  const descriptions = {
    "pack-l1": `Le pack réunit ${nombre} fiches pour la L1, dont une pour chaque semestre de droit constitutionnel. ${annexe}`,
    "pack-l2": `Le pack réunit ${nombre} fiches pour la L2, dont celles de finances publiques et de philosophie du droit. La fiche de droit pénal général traite aussi des peines. Chaque fiche a son plan, et ${cartes} fiches ont aussi leurs cartes mentales.`,
    "pack-l3": `Le pack réunit ${nombre} fiches de L3, dont les deux semestres de droit des sociétés et de droit du travail. ${annexe}`,
    "pack-complet": `Le pack réunit ${nombre} fiches pour les trois années de licence, dont celles de finances publiques et de philosophie du droit en L2. Chaque fiche a son plan. Le pack comprend aussi les cartes mentales de ${cartes} fiches.`,
  };
  const titre = id === "pack-complet" ? "Pack Licence complète" : `Pack Licence ${niveau.slice(-1)}`;
  const inclusions = fiches.map(([cle, p]) =>
    `<li data-produit-inclus="${escape(cle)}"><a href="#${escape(cle)}-sommaire" style="color:var(--blue-700);text-decoration:underline;text-underline-offset:3px">${escape(p.nom.replace(/^Fiche complète /, ""))}</a></li>`).join("");
  const economie = Math.round((1 - produit.prix / totalUnite) * 100);
  const titreHtml = id === "pack-l2" ? `<a href="pack-fiches-droit-l2.html">${titre}</a>` : titre;
  const prixUnite = id === "pack-l2" || id === "pack-complet"
    ? `<span class="product__price-old" style="text-decoration:none"><del>${euro(totalUnite)}</del> <small>à l’unité</small></span> `
    : `<span class="product__price-old">${euro(totalUnite)}</span>`;
  return { nombre, totalPdf, cartes, totalUnite, economie, titre, description: descriptions[id], html: `<div class="product__body" data-catalogue-pack="${id}">
              <h3 class="product__title">${titreHtml}</h3>
              <div class="product__meta"><span>${niveau}</span><span>·</span><span>${nombre} fiches complètes</span><span>·</span><span>${totalPdf} PDF · Accès à vie</span></div>
              <p class="product__desc">${escape(descriptions[id])}</p>
              <details class="product__includes" data-pack-inclus="${reference}" style="text-align:left; margin:10px 0; color:var(--body); font-size:.9rem"><summary style="cursor:pointer; color:var(--blue-600)">Voir les ${nombre} fiches incluses</summary><ul style="padding-left:20px; margin:10px 0; line-height:1.6">${inclusions}</ul><p style="margin:0">Les majeures préparées s’achètent à part.</p></details>
              <div>${prixUnite}<span class="product__price">${euro(produit.prix)}</span><span class="badge badge--success" style="margin-left:6px">-${economie} %</span></div>
              <button type="button" class="btn btn--primary btn--full product__cta" data-tjd-produit="${reference}">Acheter le pack · ${euro(produit.prix)}</button>
            </div>` };
}

function renderApercu(item) {
  const images = item.images || item.pages.map((page) => `assets/apercus/catalogue-20261029/${item.id}-p${String(page).padStart(3, "0")}.webp`);
  return `<button type="button" class="apercu-link" data-apercu='${JSON.stringify(images)}' data-apercu-title="${escape(item.titre)}" data-apercu-sub="" data-apercu-price="${euro(PRODUITS[item.id].prix)}" data-apercu-cta="${item.id}">Voir un aperçu</button>`;
}

function renderSommaire(item, fichier) {
  const ancre = fichier === "formations.html" ? ` id="${item.id}-sommaire" style="scroll-margin-top:96px"` : "";
  return `<details class="product__sommaire" data-catalogue-sommaire="${item.id}"><summary${ancre}>Voir le sommaire (${item.sommaire.length} chapitres)</summary><ul class="product__sommaire-list">${item.sommaire.map((titre) => `<li>${escape(titre)}</li>`).join("")}</ul></details>`;
}

function synchroniser(contenu, fichier) {
  let sortie = contenu.replace(/<!-- catalogue:comparateur:start -->[\s\S]*?<!-- catalogue:comparateur:end -->/g, renderComparateur());
  if (fichier === "index.html") {
    const [l1, l2, l3] = ["pack-l1", "pack-l2", "pack-l3"].map((id) => presentationPack(id).nombre);
    sortie = sortie.replace(/(<li data-nombre-fiches-packs-annuels>)[^<]*(<\/li>)/,
      (_, debut, fin) => `${debut}${l1} fiches en L1, ${l2} en L2 et ${l3} en L3${fin}`);
  }
  if (fichier === "podcasts-videos.html") {
    const bloc = /<!-- catalogue:audio-video:start -->[\s\S]*?<!-- catalogue:audio-video:end -->/;
    if (!bloc.test(sortie)) throw new Error("Liste des matières absente, podcasts-videos.html");
    sortie = sortie.replace(bloc, renderCatalogueAudioVideo());
  }
  if (["formations.html", "droit-des-contrats-l2.html"].includes(fichier)) {
    for (const extrait of COMPARAISON_DOL) {
      sortie = sortie.replace(new RegExp(`assets/apercus/comparatif-dol-${extrait.format}-[0-9]{8}(?:-hierarchie)?\\.png(?:\\?v=[0-9]+)?`, "g"), extrait.image);
      sortie = sortie.replace(new RegExp(`<img\\b[^>]*src="${extrait.image.replace(/\./g, "\\.")}"[^>]*>`, "g"), (image) => image.replace(/alt="[^"]*"/, `alt="${escape(extrait.alt)}"`));
    }
    let numero = 0;
    sortie = sortie.replace(/(<p class="format-comparison__caption"><span>)[^<]*(<\/span>)/g, (bloc, avant, apres) => {
      const extrait = COMPARAISON_DOL[numero++];
      if (!extrait) throw new Error(`Extrait supplémentaire, ${fichier}`);
      return `${avant}${extrait.total} pages au total, extrait p. ${extrait.pagePDF} du PDF${apres}`;
    });
  }
  for (const item of APERCUS) {
    const bouton = new RegExp(`<button\\b(?=[^>]*data-apercu-cta="${item.id}")[^>]*>[\\s\\S]*?</button>`, "g");
    const marqueur = `data-catalogue-sommaire="${item.id}"`;
    const sommaire = renderSommaire(item, fichier);
    sortie = sortie.replace(bouton, renderApercu(item) + (sortie.includes(marqueur) ? "" : `\n              ${sommaire}`));
    sortie = sortie.replace(new RegExp(`<details\\b[^>]*${marqueur}[^>]*>[\\s\\S]*?</details>`, "g"), sommaire);
  }
  if (fichier === "formations.html") {
    for (const id of ["pack-complet", "pack-l1", "pack-l2", "pack-l3"]) {
      const article = new RegExp(`(<article\\b[^>]*\\bid="${id}"[^>]*>)([\\s\\S]*?)(</article>)`);
      sortie = sortie.replace(article, (bloc, ouverture, interieur, fin) => {
        const debut = interieur.indexOf('<div class="product__body"');
        if (debut < 0) throw new Error(`Carte absente, ${id}`);
        return ouverture + interieur.slice(0, debut).replace(/alt="[^"]*"/, `alt="${presentationPack(id).titre}, couverture Trajectoire Droit"`) + presentationPack(id).html + "\n          " + fin;
      });
      const p = presentationPack(id);
      const nom = `${p.titre}, ${p.nombre} fiches complètes de droit`;
      const metadata = new RegExp(`("name":\\s*)"${p.titre},[^"\\n]*"(,\\s*"description":\\s*)"[^"\\n]*"`);
      sortie = sortie.replace(metadata, (bloc, avantNom, avantDescription) => avantNom + JSON.stringify(nom) + avantDescription + JSON.stringify(p.description));
    }
  }
  return sortie;
}

function verifierPrix(contenu, fichier) {
  const erreurs = [];
  for (const match of contenu.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const id = match[1].match(/\bdata-tjd-produit="([^"]+)"/)?.[1];
    const montant = match[2].replace(/<[^>]+>/g, " ").match(/(\d+(?:[\u00a0\u202f ]\d{3})*(?:,\d{2})?)\s*€/);
    if (!id || !montant) continue;
    const prix = Math.round(Number(montant[1].replace(/[\u00a0\u202f ]/g, "").replace(",", ".")) * 100);
    const produit = PRODUITS[id];
    const echeances = match[1].match(/\bdata-tjd-echeances="([^"]*)"/)?.[1];
    let prixAttendu = produit?.prix;
    if (echeances !== undefined) {
      const nombre = nombreEcheancesValide(id, produit, echeances);
      prixAttendu = nombre ? montantEcheance(produit.prix, nombre) : null;
    }
    if (prixAttendu !== prix) erreurs.push(`${fichier}, bouton ${id}, prix ${prix}`);
  }
  return erreurs;
}

function verifierGuidePack(contenu, fichier) {
  const id = { "reussir-sa-l1.html": "pack-l1", "reussir-sa-l3.html": "pack-l3" }[fichier];
  if (!id) return [];
  const attendu = presentationPack(id);
  const texte = contenu.replace(/<[^>]*>/g, " ").replace(/&(?:nbsp|#160);/g, " ");
  const nombres = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
  const erreurs = [];
  const fiches = [...texte.matchAll(/\b(\d+|une?|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+fiches\b(?!\s+d[’']arrêt)/gi)];
  if (!fiches.length) erreurs.push(`${fichier}, nombre de fiches du pack absent`);
  for (const m of fiches) {
    const avant = texte.slice(Math.max(0, m.index - 35), m.index);
    const apres = texte.slice(m.index + m[0].length, m.index + m[0].length + 25);
    if (/(?:réparti|réparties?|divisé|divisées?)\s+en\s*$/i.test(avant) || /^\s+autres?\s+que\b/i.test(apres)) continue;
    const nombre = nombres[m[1].toLowerCase()] || Number(m[1]);
    if (nombre !== attendu.nombre) erreurs.push(`${fichier}, ${m[1]} fiches annoncé, ${attendu.nombre} livré`);
  }
  const fichiers = [...texte.matchAll(/\b(\d+)\s+(?:fichiers?\s+)?PDF\b/gi)];
  if (!fichiers.length) erreurs.push(`${fichier}, total des fichiers PDF du pack absent`);
  for (const m of fichiers) if (Number(m[1]) !== attendu.totalPdf) erreurs.push(`${fichier}, ${m[1]} fichiers PDF annoncé, ${attendu.totalPdf} livré`);
  if (id === "pack-l3") {
    const cartes = [...texte.matchAll(/\b(\d+)\s+fichiers?\s+de\s+cartes\s+mentales\b/gi),
      ...texte.matchAll(/cartes\s+mentales[^.]{0,100}(?:pour\s+les|de)\s+(\d+|cinq|six|sept|huit|neuf)\s+fiches\b/gi)];
    if (!cartes.length) erreurs.push(`${fichier}, nombre des fichiers de cartes mentales absent`);
    for (const m of cartes) if ((nombres[m[1].toLowerCase()] || Number(m[1])) !== attendu.cartes) erreurs.push(`${fichier}, ${m[1]} cartes mentales annoncé, ${attendu.cartes} livré`);
  }
  return erreurs;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--fragment")) { process.stdout.write(renderComparateur() + "\n"); return; }
  const ecrire = args.includes("--write");
  const fichiers = args.filter((a) => a.endsWith(".html"));
  const erreurs = [];
  for (const fichier of fichiers.length ? fichiers : PAGES) {
    const cible = path.join(ROOT, fichier);
    const contenu = fs.readFileSync(cible, "utf8");
    const resultat = synchroniser(contenu, fichier);
    erreurs.push(...verifierPrix(resultat, fichier));
    erreurs.push(...verifierGuidePack(resultat, fichier));
    if (resultat !== contenu) {
      if (ecrire) fs.writeFileSync(cible, resultat);
      else erreurs.push(`${fichier}, présentation à régénérer`);
    }
  }
  for (const item of APERCUS) for (const [index, page] of item.pages.entries()) {
    const cible = item.images?.[index] || `assets/apercus/catalogue-20261029/${item.id}-p${String(page).padStart(3, "0")}.webp`;
    if (!fs.existsSync(path.join(ROOT, cible))) erreurs.push(`Aperçu absent, ${cible}`);
  }
  if (erreurs.length) { console.error(erreurs.join("\n")); process.exitCode = 1; }
  else console.log("Catalogue cohérent, comparateurs, prix des boutons et pages d’aperçu vérifiés.");
}

if (require.main === module) main();
module.exports = { renderComparateur, renderApercu, presentationPack, synchroniser, verifierPrix, verifierGuidePack };
