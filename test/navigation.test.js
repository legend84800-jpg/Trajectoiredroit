const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.resolve(__dirname, '..');
const pages = fs.readdirSync(racine)
  .filter((nom) => nom.endsWith('.html'))
  .map((nom) => ({ nom, html: fs.readFileSync(path.join(racine, nom), 'utf8') }))
  .filter(({ html }) => html.includes('<nav class="primary-nav"'))
  .filter(({ html }) => !/<html\s+lang="en"/i.test(html));

function extraire(html, debut, fin) {
  const positionDebut = html.indexOf(debut);
  assert.notEqual(positionDebut, -1, `Début introuvable pour ${debut}`);
  const positionFin = html.indexOf(fin, positionDebut);
  assert.notEqual(positionFin, -1, `Fin introuvable pour ${debut}`);
  return html.slice(positionDebut, positionFin + fin.length);
}

function verifierFinFormats(formats, nom) {
  const liens = [...formats.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
  assert.deepEqual(liens.slice(-3), [
    'flashcards-qcm.html',
    'podcasts-videos.html',
    'droit-des-contrats-en-images.html',
  ], nom);
  assert.equal(liens.filter((lien) => lien === 'podcasts-videos.html').length, 1, nom);
  assert.equal(liens.filter((lien) => lien === 'droit-des-contrats-en-images.html').length, 1, nom);
}

test('le titre des articles ouvre la même page que la couverture sans lien générique sous la carte', () => {
  const blog = fs.readFileSync(path.join(racine, 'blog.html'), 'utf8');
  const cartes = [...blog.matchAll(/<article class="post-card([^"]*)">([\s\S]*?)<\/article>/g)];
  assert.ok(cartes.length);
  for (const [, classes, carte] of cartes) {
    if (classes.includes('post-card--soon')) {
      assert.doesNotMatch(carte, /<a\b/);
      continue;
    }
    const couverture = carte.match(/<a\b(?=[^>]*\bclass="post-card__media\b)[^>]*\bhref="([^"]+)"/)?.[1];
    const titre = carte.match(/<h3 class="post-card__title"><a href="([^"]+)">([\s\S]+?)<\/a><\/h3>/);
    assert.ok(couverture && titre, carte.slice(0, 150));
    assert.equal(titre[1], couverture, titre[2]);
    assert.doesNotMatch(carte, /Lire l['’]article/, titre[2]);
  }
});

test('les pages françaises partagent quatre familles de navigation avec Portalis dans Par format', () => {
  assert.ok(pages.length >= 247, `Le contrôle doit couvrir au moins 247 pages, ${pages.length} trouvées`);

  for (const { nom, html } of pages) {
    const nav = extraire(html, '<nav class="primary-nav"', '</nav>');
    const familles = nav.match(/<div class="nav-item\b/g) || [];

    assert.equal(familles.length, 4, `${nom} doit avoir quatre familles`);
    const formats = extraire(nav, '<div class="megamenu__niveau-col megamenu__niveau-col--formats">', '</div>\n            <div class="megamenu__niveau-col">');
    assert.match(formats, /<a href="portalis\.html" role="menuitem"><span aria-hidden="true">🤖<\/span> Portalis IA<\/a>/, nom);
    assert.match(formats, /href="flashcards-qcm\.html" role="menuitem">🗂️ Flashcards et QCM<\/a>/, nom);
    verifierFinFormats(formats, nom);
    assert.match(formats, /href="kit-partiels\.html" role="menuitem"/, `${nom} doit proposer le Kit Partiels dans Par format`);
    assert.match(nav, />Fiches\s*</, `${nom} doit proposer Fiches`);
    assert.match(nav, />Cours particuliers\s*</, `${nom} doit proposer Cours particuliers`);
    assert.doesNotMatch(nav, /stage-methode|Stage en direct/, `${nom} doit retirer le stage`);
    assert.match(nav, />Ressources\s*</, `${nom} doit proposer Ressources`);
    assert.match(nav, />À propos\s*</, `${nom} doit proposer À propos`);
    const apropos = nav.slice(nav.indexOf('>À propos'));
    assert.equal((apropos.match(/href="ambassadeurs\.html"/g) || []).length, 1, nom);
    assert.match(apropos, /<strong>Devenir ambassadeur de Trajectoire Droit<\/strong>/, nom);
    assert.doesNotMatch(nav, />Méthode\s*</, `${nom} ne doit plus afficher Méthode au premier niveau`);
  }
});

test('Ressources conserve les articles et les quatre méthodes juridiques', () => {
  const liensAttendus = [
    'blog.html',
    'methode-fiche-arret.html',
    'methode-commentaire-arret.html',
    'methode-cas-pratique.html',
    'methode-dissertation-juridique.html',
    'methodologie-juridique.html',
  ];

  for (const { nom, html } of pages) {
    const nav = extraire(html, '<nav class="primary-nav"', '</nav>');
    assert.match(nav, /dropdown--resources/, `${nom} doit contenir le panneau Ressources`);
    assert.match(nav, />Le blog pour apprendre le droit</, `${nom} doit présenter clairement le blog`);
    assert.match(nav, />Grands arrêts, notions et conseils pour progresser\.</, `${nom} doit expliquer le contenu du blog`);
    assert.match(nav, />Découvrir le blog →</, `${nom} doit proposer un appel à l'action explicite`);
    assert.doesNotMatch(nav, />Articles pour apprendre le droit</, `${nom} ne doit plus afficher l'ancien titre du blog`);
    for (const lien of liensAttendus) {
      assert.ok(nav.includes(`href="${lien}"`), `${nom} doit conserver le lien ${lien}`);
    }
    assert.match(nav, />Notre approche</, `${nom} doit nommer clairement l'approche TrajectoireDroit`);
  }
});

test('Fiches montre les cinq Packs Ultra et Ressources accueille le quiz', () => {
  const packs = ['l1-s1', 'l1-s2', 'l2-s1', 'l2-s2', 'l3-s1'];
  for (const { nom, html } of pages) {
    const nav = extraire(html, '<nav class="primary-nav"', '</nav>');
    assert.match(nav, /<strong>Le Pack Ultra<\/strong><span>Choisis ton semestre<\/span><small>Payable en 3 fois · accès à vie<\/small>/, nom);
    for (const pack of packs) {
      assert.ok(nav.includes(`href="pack-ultra.html#pack-ultra-${pack}"`), `${nom}: ${pack}`);
      assert.ok(nav.includes(`src="assets/covers/pack-ultra-${pack}.webp"`), `${nom}: couverture ${pack}`);
      assert.ok(fs.existsSync(path.join(racine, `assets/covers/pack-ultra-${pack}.webp`)), `${nom}: fichier de couverture ${pack}`);
    }
    assert.ok(!nav.includes('href="pack-ultra.html#pack-ultra-l3-s2"'), `${nom}: L3 S2 suspendu`);
    assert.ok(!nav.includes('Pack Licence complète'), `${nom}: ancien pack dans Fiches`);
    assert.ok(!nav.includes('class="megamenu__footer"'), `${nom}: ancien encart quiz dans Fiches`);
    assert.ok(nav.indexOf('href="quiz-methode.html"') > nav.indexOf('dropdown--resources'), `${nom}: quiz dans Ressources`);
    assert.match(nav, /resources-menu__quiz-copy"><strong>Teste ta méthode<\/strong><small>10 questions pour voir où tu perds des points<\/small>/, `${nom}: présentation du quiz`);
  }
});

test('le menu mobile reprend les quatre familles avec divulgation progressive', () => {
  for (const { nom, html } of pages) {
    const navMobile = extraire(html, '<nav class="mobile-nav"', '</nav>');
    const formats = extraire(navMobile, '<div class="mobile-nav__subnav">', '</div>');
    assert.match(formats, /<a class="mobile-nav__format" href="portalis\.html"><span class="mobile-nav__format-icon" aria-hidden="true">🤖<\/span><span>Portalis IA<\/span><\/a>/, nom);
    verifierFinFormats(formats, nom);
    const groupes = navMobile.match(/<details class="mobile-nav__group/g) || [];

    assert.equal(groupes.length, 3, `${nom} doit regrouper Fiches, Ressources et À propos`);
    assert.match(navMobile, /<details class="mobile-nav__group[^>]*" open>/, `${nom} doit montrer les formats dès l'ouverture du menu`);
    assert.match(navMobile, />Choisir un format</, `${nom} doit nommer clairement le premier groupe`);
    assert.match(formats, /href="formations\.html#comparatif"[^>]*>Comparer tous les formats</, `${nom} doit proposer le comparatif dans Choisir un format`);
    assert.equal((navMobile.match(/href="formations\.html#comparatif"/g) || []).length, 1, `${nom} propose une seule fois le comparatif`);
    const pied = extraire(navMobile, '<div class="mobile-nav__cta">', '</div>');
    assert.match(pied, /href="mon-compte\.html"[^>]*>Mon compte<\/a>/, `${nom} doit proposer Mon compte en bas du menu`);
    assert.equal(pied.includes('aria-current="page"'), nom === 'mon-compte.html', nom);
    assert.equal((navMobile.match(/mobile-nav__format-icon/g) || []).length, 10, `${nom} doit illustrer les formats, les kits et le Pack Ultra`);
    assert.match(navMobile, /mobile-nav__format" href="kit-partiels\.html"/, `${nom} doit proposer le Kit Partiels sur mobile`);
    assert.match(navMobile, /mobile-nav__format--featured[^>]*href="pack-ultra\.html#pack-ultra"/, `${nom} doit mettre le Pack Ultra en avant`);
    assert.doesNotMatch(navMobile, /cours-fiches\.html|Cours complets/, nom);
    assert.match(navMobile, /href="formations\.html"[^>]*><span[^>]*>📄<\/span><span>Fiches complètes<\/span>/, `${nom} doit conserver les fiches complètes`);
    assert.match(navMobile, /href="revisions\.html"[^>]*><span[^>]*>📜<\/span><span>Fiches d[’']arrêt et citations<\/span>/, `${nom} doit conserver les fiches d'arrêt et les citations sur mobile`);
    assert.match(navMobile, /mobile-nav__top-link[^>]*href="cours-particuliers\.html"/, `${nom} doit garder les cours en accès direct`);
    assert.doesNotMatch(navMobile, /stage-methode|mobile-nav__stage/, `${nom} doit retirer le stage sur mobile`);
    assert.match(navMobile, />Ressources</, `${nom} doit proposer Ressources sur mobile`);
    assert.match(navMobile, />À propos</, `${nom} doit proposer À propos sur mobile`);
    assert.equal((navMobile.match(/mobile-nav__item-icon/g) || []).length, 14, `${nom} doit illustrer Ressources et À propos`);
    const apropos = extraire(navMobile, '<span>À propos</span>', '</details>');
    const ambassadeurs = apropos.match(/<a\b[^>]*href="ambassadeurs\.html"[^>]*>/g) || [];
    assert.equal(ambassadeurs.length, 1, nom);
    assert.equal(ambassadeurs[0].includes('aria-current="page"'), nom === 'ambassadeurs.html', nom);
    assert.match(apropos, /<span>Devenir ambassadeur de Trajectoire Droit<\/span>/, nom);
    assert.match(navMobile, /mobile-nav__quiz" href="quiz-methode\.html"/, `${nom} doit proposer le quiz dans Ressources`);
    assert.match(navMobile, /mobile-nav__quiz-time">3 min<\/span>/, `${nom} doit afficher la durée du quiz`);
    assert.match(navMobile, /href="blog\.html"[^>]*><span[^>]*>📰<\/span><span>Articles de droit<\/span>/, `${nom} doit illustrer les articles de droit`);
    assert.match(navMobile, /href="methode-cas-pratique\.html"[^>]*><span[^>]*>⚖️<\/span><span>Cas pratique<\/span>/, `${nom} doit illustrer le cas pratique`);
    assert.match(navMobile, /href="a-propos\.html"[^>]*><span[^>]*>🎓<\/span><span>Qui suis-je<\/span>/, `${nom} doit illustrer la présentation`);
    assert.match(navMobile, /href="temoignages\.html"[^>]*><span[^>]*>⭐<\/span><span>Témoignages<\/span>/, `${nom} doit illustrer les témoignages`);
  }
});

test('les contrôles tactiles de la navigation mobile gardent une hauteur suffisante', () => {
  const css = fs.readFileSync(path.join(racine, 'assets', 'style.css'), 'utf8');

  assert.match(css, /\.mobile-nav__subnav a\s*\{[^}]*min-height:\s*44px/s);
  assert.doesNotMatch(css, /\.site-header__cta \.btn--primary::before\s*\{[^}]*content:\s*["']Fiches["']/s);
});
