const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { preparerPublication } = require('../scripts/preparer-publication');

function versionScript(texte) {
  return createHash('sha256').update(texte).digest('hex').slice(0, 8);
}

function projet(t) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'tjd-publication-'));
  t.after(() => fs.rmSync(racine, { recursive: true, force: true }));
  function ecrire(relatif, texte = 'fichier de test') {
    const fichier = path.join(racine, relatif);
    fs.mkdirSync(path.dirname(fichier), { recursive: true });
    fs.writeFileSync(fichier, texte);
  }
  const scriptPrincipal = 'window.exemple = true;';
  const versionPrincipale = versionScript(scriptPrincipal);
  ecrire('index.html', `<a href="/cours.html#extrait">Cours</a><script src="/assets/js/main.js?v=${versionPrincipale}"></script><a href="/jeu/">Jeu</a>`);
  ecrire('cours.html', '<main id="extrait"><img src="apercus/page.webp"></main>');
  ecrire('assets/js/main.js', scriptPrincipal);
  ecrire('assets/style.css', 'body{color:black}');
  ecrire('apercus/page.webp');
  ecrire('jeu/index.html', '<script src="jeu.js"></script>');
  ecrire('jeu/jeu.js', 'fetch("data/questions.json")');
  ecrire('jeu/data/questions.json', '[]');
  ecrire('robots.txt', 'User-agent: *');
  ecrire('sitemap.xml', '<urlset/>');
  ecrire('llms.txt', 'Trajectoire Droit');
  return { racine, ecrire };
}

test('la sortie conserve les pages, ressources et adresses du site et du jeu', (t) => {
  const p = projet(t);
  p.ecrire('.well-known/apple-developer-merchantid-domain-association', 'preuve de test');
  p.ecrire('produit-template.html');
  const { sortie } = preparerPublication(p.racine);
  assert.equal(fs.existsSync(path.join(sortie, 'produit-template.html')), false);
  for (const relatif of ['index.html', 'cours.html', 'assets/js/main.js', 'assets/style.css', 'apercus/page.webp', 'jeu/index.html', 'jeu/jeu.js', 'jeu/data/questions.json', 'robots.txt', 'sitemap.xml', 'llms.txt', '.well-known/apple-developer-merchantid-domain-association']) {
    assert.equal(fs.readFileSync(path.join(sortie, relatif), 'utf8'), fs.readFileSync(path.join(p.racine, relatif), 'utf8'), relatif);
  }
});

test('la publication reprend en pastilles les périodes déjà affichées sur les cartes', (t) => {
  const p = projet(t);
  const anciensReperes = [
    '<span>L1</span><span>·</span><span>Semestre 2</span>',
    '<span>L3 · S1</span>',
    '<span>L2 semestre 1</span>',
    '<span>L1 · Année</span>',
    '<span>L2</span><span>·</span><span>S1 / S2</span>'
  ];
  const suite = '<span>·</span><span>PDF · 75 p.</span></div>';
  p.ecrire('formations.html', anciensReperes.map(meta => '<article class="card card--product"><h3 class="product__title">Droit commercial</h3><div class="product__meta">' + meta + suite + '</article>').join('\n'));
  const { sortie } = preparerPublication(p.racine);
  const catalogue = fs.readFileSync(path.join(sortie, 'formations.html'), 'utf8');
  const libelles = [...catalogue.matchAll(/<span class="repere repere--l[123]">(L[123])<\/span> <span class="product__periode repere repere--(?:s[12]|annee)">([^<]+)<\/span>/g)]
    .map(([, niveau, periode]) => [niveau, periode]);
  assert.deepEqual(libelles, [
    ['L1', 'Semestre 2'], ['L3', 'Semestre 1'], ['L2', 'Semestre 1'], ['L1', 'Année'], ['L2', 'S1 / S2']
  ]);
  assert.equal(catalogue.split(suite).length - 1, anciensReperes.length);
  assert.equal(catalogue.split('Droit commercial (S1)</h3>').length - 1, 2);
});

test('la publication ajoute l’année et le semestre aux cartes et aux encarts qui ne les affichent pas', () => {
  const { ajouterReperes } = require('../scripts/reperes-produits');
  const carte = (id, titre, meta = '') => `<article class="card card--product"><h3 class="product__title">${titre}</h3>${meta}<button data-tjd-produit="${id}"></button></article>`;
  const contrats = ajouterReperes(carte('fiche-arret-contrats', 'Droit des contrats', '<div class="product__meta"><span>L2</span><span>·</span><span>PDF · 56 p.</span></div>'));
  assert.match(contrats, /Droit des contrats \(S1\)<\/h3>.*L2<\/span> <span[^>]*>Semestre 1<\/span><span>·<\/span><span>PDF · 56 p\./);
  assert.match(ajouterReperes(carte('fiche-biens-l2', 'Droit des biens')), /repere--l2">L2<\/span> <span[^>]*repere--annee">Année</);
  assert.match(ajouterReperes(carte('pack-majeures-l3', 'Majeures préparées L3')), /repere--l3">L3<\/span><\/div>/);
  assert.match(ajouterReperes(carte('citations-ue', "Droit de l'Union européenne")), /européenne \(S2\)<.*repere--l2">L2<.*Semestre 2/s);
  assert.match(ajouterReperes(carte('citations-libertes-fondamentales', 'Libertés fondamentales')), /Libertés fondamentales<.*repere--l3">L3<.*S1 \/ S2/s);
  assert.doesNotMatch(ajouterReperes(carte('produit-inconnu', 'Culture juridique')), /repere/);
  const encart = titre => `<div class="article-produit-inline"><p class="article-produit-inline__title">${titre}</p><div class="article-produit-inline__actions"><a data-tjd-produit="fiche-da-l2-s2"></a></div></div>`;
  assert.match(ajouterReperes(encart('Droit administratif L2')), /Droit administratif L2 \(S2\)<\/p>\s*<p class="reperes">.*Semestre 2/);
});

test('la sortie actualise les versions des ressources partagées sans modifier les sources', (t) => {
  const p = projet(t);
  const consentement = 'window.consentement = true;';
  const principal = 'window.nouvelleVersion = true;';
  const style = 'body{color:blue}';
  const achat = 'window.achat = true;';
  const extrait = 'window.apercuPages = true;';
  const avant = '<script src="/assets/js/cookie-consent.js?v=00000000"></script>'
    + '<script src="assets/js/portalis-achat.js?v=55550000"></script>'
    + '<link rel="stylesheet" href="assets/portalis-encart-article.css?v=55551111">'
    + '<script src="assets/js/main.js?v=11111111"></script>'
    + '<script src="assets/js/autre.js?v=22222222"></script>'
    + '<script src="assets/js/achat.js?v=44444444"></script>'
    + '<script src="/assets/js/apercu-pages.js?v=55555555"></script>'
    + '<link rel="stylesheet" href="/assets/style.css?v=33333333">';
  p.ecrire('assets/js/cookie-consent.js', consentement);
  p.ecrire('assets/js/portalis-achat.js', achat);
  p.ecrire('assets/portalis-encart-article.css', style);
  p.ecrire('assets/js/main.js', principal);
  p.ecrire('assets/js/achat.js', achat);
  p.ecrire('assets/js/apercu-pages.js', extrait);
  p.ecrire('assets/style.css', style);
  p.ecrire('cours.html', avant);
  const { sortie } = preparerPublication(p.racine);
  const coursPublie = fs.readFileSync(path.join(sortie, 'cours.html'), 'utf8');
  assert.equal(coursPublie, avant.replace('00000000', versionScript(consentement))
    .replace('55550000', versionScript(achat)).replace('55551111', versionScript(style))
    .replace('11111111', versionScript(principal)).replace('33333333', versionScript(style))
    .replace('44444444', versionScript(achat)).replace('55555555', versionScript(extrait)));
  assert.equal(fs.readFileSync(path.join(p.racine, 'cours.html'), 'utf8'), avant);
  const accueil = fs.readFileSync(path.join(p.racine, 'index.html'), 'utf8');
  assert.equal(fs.readFileSync(path.join(sortie, 'index.html'), 'utf8'),
    accueil.replace(/main\.js\?v=[a-f0-9]+/, `main.js?v=${versionScript(principal)}`));
});

test('les inclusions du panier sont publiées sans les références des fichiers', (t) => {
  const p = projet(t);
  p.ecrire('assets/js/achat.js');
  const { sortie, fichiers } = preparerPublication(p.racine);
  const relatif = 'assets/panier-inclusions.json';
  const contenu = fs.readFileSync(path.join(sortie, relatif), 'utf8');
  const { inclusions, noms } = JSON.parse(contenu);
  assert.ok(fichiers.includes(relatif));
  assert.ok(inclusions['pack-matiere-da-l2'].includes('fiche-da-l2-s1'));
  assert.equal(noms['fiche-da-l2-s1'], 'Fiche complète Droit administratif L2 S1');
  assert.doesNotMatch(contenu, /r2:\/\/|\/tjd\/|\.pdf|\.apkg/);
  assert.equal(fs.existsSync(path.join(p.racine, relatif)), false);
  const config = require('../vercel.json');
  const enTetes = config.headers.find(({ source }) => source === '/' + relatif).headers;
  assert.ok(enTetes.some(({ key, value }) => key === 'Cache-Control' && value.includes('must-revalidate')));
});

test('les arrêts, les décisions et la méthode de la fiche d’arrêt proposent le même essai ExoDroit IA', (t) => {
  const p = projet(t);
  const contenu = '<main><article>Le contenu de l’article</article></main>';
  for (const page of ['arret-exemple.html', 'decision-exemple.html', 'blog.html']) {
    p.ecrire(page, contenu);
  }
  const methode = 'methode-fiche-arret.html';
  p.ecrire(methode, fs.readFileSync(path.join(__dirname, '..', methode), 'utf8'));
  const { sortie } = preparerPublication(p.racine);
  for (const page of ['arret-exemple.html', 'decision-exemple.html', methode]) {
    const rendu = fs.readFileSync(path.join(sortie, page), 'utf8');
    if (page === methode) {
      assert.match(rendu, /id="encart-portalis"[\s\S]*?class="portalis-article__offres"/);
    } else {
      assert.equal([...rendu.matchAll(/id="portalis-article"/g)].length, 1);
      assert.match(rendu, /<section class="portalis-article"[\s\S]*?<\/section>\s*<\/main>/);
      assert.match(rendu, /les cas pratiques et les dissertations/);
      assert.equal(fs.readFileSync(path.join(p.racine, page), 'utf8'), contenu);
    }
    assert.deepEqual(
      [...rendu.matchAll(/<a class="portalis-article__offre" data-tjd-portalis-essai href="\/exodroit\.html\?formule=([a-z]+)#choix" data-tjd-portalis-formule="\1">/g)].map((m) => m[1]),
      ['portalis', 'classique', 'pro'],
    );
    assert.match(rendu, /<a class="portalis-article__abonnement" href="\/exodroit\.html#formules">Essayer gratuitement<\/a>/);
    assert.equal([...rendu.matchAll(/class="portalis-article__essai"/g)].length, 1);
    assert.match(rendu, /<strong>5 réponses gratuites pendant 8 jours<\/strong>\s+0&nbsp;€ aujourd’hui · Carte bancaire requise/);
    assert.deepEqual([...rendu.matchAll(/Puis <strong>(\d+)\s€<\/strong> par mois/g)].map(m => m[1]), ['8', '12', '18']);
    assert.doesNotMatch(rendu, /\d+\s+réponses?\s*<\/strong> par mois/);
  }
  assert.equal(fs.readFileSync(path.join(sortie, 'blog.html'), 'utf8'), contenu);
});

test('les sources serveur, brouillons et fichiers de configuration restent hors de la sortie', (t) => {
  const p = projet(t);
  for (const relatif of ['api/_stripe.js', 'lib/moteur.js', 'scripts/prive.js', 'node_modules/exemple/index.js', 'brouillons/page.html', 'blob_urls.json', 'ambassadeurs.js', 'package.json', '.env', 'assets/.env.local', 'assets/partials/_header.html', 'assets/js/main.js.map', 'jeu/README.md', 'jeu/scripts/generer.js']) p.ecrire(relatif);
  const { sortie } = preparerPublication(p.racine);
  for (const relatif of ['api', 'lib', 'scripts', 'node_modules', 'brouillons', 'blob_urls.json', 'ambassadeurs.js', 'package.json', '.env', 'assets/.env.local', 'assets/partials', 'assets/js/main.js.map', 'jeu/README.md', 'jeu/scripts']) assert.equal(fs.existsSync(path.join(sortie, relatif)), false, relatif);
  assert.equal(fs.existsSync(path.join(p.racine, 'api/_stripe.js')), true);
});

test('une nouvelle préparation nettoie uniquement build/site-public', (t) => {
  const p = projet(t);
  p.ecrire('build/a-conserver.txt', 'autre sortie');
  p.ecrire('build/site-public/ancien-fichier.js', 'ancienne publication');
  const premier = preparerPublication(p.racine);
  assert.equal(fs.existsSync(path.join(premier.sortie, 'ancien-fichier.js')), false);
  assert.equal(fs.readFileSync(path.join(p.racine, 'build/a-conserver.txt'), 'utf8'), 'autre sortie');
  p.ecrire('cours.html', '<main id="extrait">Nouvelle page</main>');
  preparerPublication(p.racine);
  assert.equal(fs.readFileSync(path.join(premier.sortie, 'cours.html'), 'utf8'), '<main id="extrait">Nouvelle page</main>');
  assert.equal(fs.existsSync(path.join(p.racine, 'index.html')), true);
});

test('un lien symbolique vers une source privée interrompt la préparation', (t) => {
  const p = projet(t);
  p.ecrire('lib/prive.js');
  fs.symlinkSync(path.join(p.racine, 'lib/prive.js'), path.join(p.racine, 'assets/js/source.js'));
  assert.throws(() => preparerPublication(p.racine), /lien symbolique/);
  assert.equal(fs.existsSync(path.join(p.racine, 'build/site-public')), false);
});

test('Vercel sert la sortie publique et garde les fonctions natives à la racine', () => {
  const config = require('../vercel.json');
  const commande = require('../package.json').scripts.build;
  assert.equal(config.outputDirectory, 'build/site-public');
  assert.ok(commande.indexOf('synchroniser-presentations-catalogue.js --check') < commande.indexOf('generer-index-recherche.js'));
  assert.ok(commande.indexOf('generer-index-recherche.js') < commande.indexOf('preparer-publication.js'));
  assert.ok(config.functions['api/generer.js']);
  assert.ok(config.functions['api/personnaliser-pdf.py']);
  assert.equal(fs.existsSync(path.join(__dirname, '../api/create-checkout.js')), true);
});

test('le symbole euro reste collé au prix dans les boutons, jamais dans les attributs ni la prose', (t) => {
  const p = projet(t);
  p.ecrire('cours.html', '<p>Prix 9,99 €</p><button class="btn product__cta" data-prix="14,99 €">Acheter · <b>14,99 €</b></button><a class="btn" href="/x">Voir · 5 €</a>');
  const { sortie } = preparerPublication(p.racine);
  assert.equal(fs.readFileSync(path.join(sortie, 'cours.html'), 'utf8'),
    '<p>Prix 9,99 €</p><button class="btn product__cta" data-prix="14,99 €">Acheter · <b>14,99\u00a0€</b></button><a class="btn" href="/x">Voir · 5\u00a0€</a>');
});
