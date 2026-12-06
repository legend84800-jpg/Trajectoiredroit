const test = require('node:test');
const assert = require('node:assert/strict');
const { offreDocument, cheminProduit } = require('../api/_offre-pdf');
const fs = require('node:fs');
const path = require('node:path');
const lead = require('../api/lead');
const produits = require('../api/_produits');
const fiches = require('../api/_fiches-arrets.json');
const plans = require('../api/_plans-commentaires.json');
const recommandations = require('../api/_recommandations-arrets.json');
const exercices = require('../api/_corriges-exercices.json');
const { COMPTES } = require('../api/_corriges-exercices');
const { CORRIGES_OFFERTS } = lead;

const racine = path.join(__dirname, '..');

test('la confirmation du corrigé de constitutionnel ouvre la liste des intitulés de la compilation payante', () => {
  const sujets = 'sujets-droit-constitutionnel-l1.html';
  for (const [fichier, lien] of [[sujets, '#sujets-pdf'], ['dissertation-separation-des-pouvoirs-corrige.html', sujets + '#sujets-pdf']]) {
    const page = fs.readFileSync(path.join(racine, fichier), 'utf8');
    // Depuis le 02/12, la page des sujets offre « La Constitution doit-elle toujours être écrite ? » (corrigé coupé sur la page).
    const id = fichier === sujets ? 'sujets-droit-constitutionnel-l1' : 'dissertation-separation-des-pouvoirs-corrige';
    assert.match(page, new RegExp('data-id="' + id + '" data-tjd-suite="suite-corrige-constitutionnel"'));
    if (fichier !== sujets) assert.match(page, /data-exercice="dissertation-separation-des-pouvoirs-corrige" data-tjd-suite="suite-corrige-constitutionnel"/);
    const suite = page.match(/<template id="suite-corrige-constitutionnel">([\s\S]*?)<\/template>/)[1];
    assert.ok(suite.includes(`href="${lien}">Voir les dix intitulés de la compilation</a>`));
    assert.match(suite, /14,99 €<\/span> contient les dix corrigés complets/);
  }
});

test('chaque fiche d’arrêt offerte renvoie vers sa page, son PDF et un produit vendu', () => {
  assert.ok(Object.keys(fiches).length >= 90);
  for (const [slug, fiche] of Object.entries(fiches)) {
    assert.ok(fs.existsSync(path.join(racine, fiche.page)), fiche.page);
    assert.ok(produits[fiche.produit], fiche.produit);
    assert.match(fiche.pdf, /^https:\/\/pub-[0-9a-f]+\.r2\.dev\/tjd\/fiche-arret\/.+\.pdf$/);
    const a = lead.attributsFiche(slug);
    assert.equal(a.SOURCE, 'fiche-arret');
    for (const [cle, valeur] of Object.entries(a)) {
      if (cle.startsWith('FICHE_')) assert.ok(valeur && !/undefined/.test(valeur), cle);
    }
    const url = new URL(a.FICHE_URL);
    if (!a.OFFRE_ARRET_FORMAT) {
      // Lien direct vers la page du produit de la même matière, comme la dernière page du PDF (C40).
      const offre = new URL(offreDocument('fiche-arret', slug, 'pdf').url);
      assert.equal(url.pathname + url.hash, offre.pathname + offre.hash, slug);
      const cible = fs.readFileSync(path.join(racine, url.pathname.slice(1)), 'utf8');
      if (url.hash) assert.ok(cible.includes('id="' + url.hash.slice(1) + '"'), url.href);
    }
    const page = fs.readFileSync(path.join(racine, fiche.page), 'utf8');
    assert.ok(page.includes('id="offre-matiere"'), fiche.page + ' sans ancre #offre-matiere');
    const email = lead.construireEmailFiche(a);
    assert.ok(email.texte.includes(a.FICHE_PDF));
    assert.ok(email.html.includes('<strong style="color:#0E2A47">la lire une fois en entier</strong>'), slug);
    assert.ok(email.html.includes('<strong style="color:#0E2A47">essaye de te rappeler chaque étape</strong>'), slug);
    assert.doesNotMatch(email.texte, /[—–]|à la dernière page/, slug);
    if (slug === 'arret-mandat-apparent-1962-explique') {
      assert.match(email.html, /<strong style="color:#000000">copie type 20\/20<\/strong>/);
      assert.match(email.html, /<strong style="color:#0E2A47">neuf<\/strong> autres commentaires corrigés/);
    }
  }
});

test('les fiches génériques reprennent le conseil validé et nomment le produit effectivement proposé', () => {
  const exemples = [
    ['arret-agent-commercial-2020-explique', 'La fiche complète coûte', 'Voir la fiche complète de droit commercial (L3 S1)', 'réviser toute la matière'],
    ['arret-estoppel-2009-explique', 'Les majeures préparées coûtent', 'Voir les majeures préparées de procédure civile (L3 S1)', 'viser plus de 15/20 en cas pratique et en commentaire d’arrêt'],
    ['arret-tocqueville-1998-explique', 'Le cours coûte', 'Voir le cours « Le droit des contrats en images » (L2 S1)', 'je te conseille le cours ci-dessous'],
    ['arret-rubin-de-servens-1962-explique', 'La fiche complète coûte', 'Voir la fiche complète de droit administratif (L2 S1)', 'réviser le rôle du juge administratif'],
    ['arret-fixation-prix-1995-explique', 'La fiche complète coûte', 'Voir la fiche complète de droit des contrats spéciaux (L3)', 'réviser toute la matière'],
  ];
  for (const [slug, prix, bouton, recommandation] of exemples) {
    const a = lead.attributsFiche(slug);
    const { html, texte } = lead.construireEmailFiche({ ...a, PRENOM: 'Camille' });
    assert.match(texte, /^Salut Camille,/);
    assert.match(texte, /Ensuite, sans regarder la fiche, essaye de te rappeler chaque étape\./);
    assert.match(texte, /C’est la meilleure façon de réviser par cœur cette fiche, mais aussi tes cours en général\./);
    assert.ok(texte.includes(recommandation), slug);
    assert.ok(texte.includes(`${prix} ${a.FICHE_OFFRE_PRIX}.\n\n${bouton}\n${a.FICHE_URL}`), slug);
    assert.match(html, /background:#EDF3FA;color:#0E2A47;[^>]+>Télécharger la fiche d’arrêt offerte<\/a>/);
  }
});

test('le mail du 7 février 1986 donne le bouton principal à la fiche complète L3 S1', () => {
  const a = lead.attributsFiche('arret-action-directe-fabricant-1986-explique');
  const { html, texte } = lead.construireEmailFiche({ ...a, PRENOM: 'Camille' });

  assert.match(texte, /^Salut Camille,/);
  assert.match(texte, /Cet arrêt fait partie du programme du droit des contrats spéciaux \(L3 S1\)\./);
  assert.match(texte, /Si tu veux réviser toute la matière avant tes partiels afin de viser 17\/20, je te conseille la fiche complète ci-dessous\./);
  assert.match(texte, /Pour apprendre cette fiche d’arrêt par cœur/);
  assert.match(texte, /C’est la meilleure façon de réviser par cœur cette fiche, mais aussi tes cours en général\./);
  assert.match(texte, /Si tu as une question sur mes formats, n’hésite pas à répondre à cet email\.\n\nJulien/);
  assert.doesNotMatch(texte, /\bsemestre\b/i);
  assert.doesNotMatch(texte, /effort de mémoire|Je lis moi-même les réponses|mes ressources/);
  assert.ok(texte.includes(`Télécharger la fiche d’arrêt offerte\n${a.FICHE_PDF}`));
  assert.ok(texte.includes(`Voir la fiche complète de droit des contrats spéciaux (L3 S1)\n${a.FICHE_URL}`));
  assert.match(html, /<p><a [^>]+color:#1A2851;[^>]+text-decoration:underline[^>]*>Télécharger la fiche d’arrêt offerte<\/a><\/p>/);
  assert.match(html, /<p>C’est la meilleure façon de réviser par cœur cette fiche, mais aussi tes cours en général\.<\/p><p>Cet arrêt/);
  assert.doesNotMatch(html, /padding-bottom:26px/);
  for (const expression of ['rédigée intégralement', '17/20', 'complètes', 'agréables', 'claires']) {
    assert.ok(html.includes(`<strong style="color:#0F172A">${expression}</strong>`), expression);
  }
  assert.match(html, /<a [^>]+background:#0E2A47;color:#FFFFFF;[^>]+>Voir la fiche complète de droit des contrats spéciaux \(L3 S1\)<\/a>/);
});

test('le mail Iron Mountain présente le téléchargement en bleu clair et la fiche complète en bleu marine', () => {
  const a = lead.attributsFiche('arret-iron-mountain-2020-explique');
  const { html, texte } = lead.construireEmailFiche({ ...a, PRENOM: 'Camille' });

  assert.match(texte, /^Salut Camille,/);
  assert.match(texte, /Cet arrêt fait partie du programme de droit des sociétés en L3 S1\./);
  assert.match(texte, /C’est la meilleure façon de réviser par cœur cette fiche, mais aussi tes cours en général\./);
  assert.match(texte, /Si tu as une question sur mes formats, n’hésite pas à répondre à cet email\.\n\nJulien/);
  assert.ok(texte.includes(`Télécharger la fiche d’arrêt offerte\n${a.FICHE_PDF}`));
  assert.ok(texte.includes([
    'je te conseille la fiche complète ci-dessous.',
    `La fiche complète coûte ${a.FICHE_OFFRE_PRIX}.`,
    `Voir la fiche complète de droit des sociétés (L3 S1)\n${a.FICHE_URL}`,
    'Je retravaille ces fiches tous les jours',
  ].join('\n\n')));
  assert.doesNotMatch(texte, /17\/20|effort de mémoire|Je lis moi-même les réponses/);
  assert.match(html, /<a [^>]+padding:8px 11px;background:#EDF3FA;color:#0E2A47;text-decoration:underline;font-weight:600">Télécharger la fiche d’arrêt offerte<\/a>/);
  assert.match(html, /<a [^>]+background:#0E2A47;color:#FFFFFF;[^>]+>Voir la fiche complète de droit des sociétés \(L3 S1\)<\/a>/);
});

test('Bardou place le bouton de la fiche complète juste après la recommandation', () => {
  const a = lead.attributsPlan('bardou-1931');
  const { sujet, html, texte } = lead.construireEmailPlan({ ...a, PRENOM: 'Camille' });
  const descriptionPdf = 'Le PDF contient l’introduction ainsi que le I.A. rédigé entièrement.';

  assert.equal(sujet, `Ton plan offert pour commenter ${a.PLAN_ARRET}`);
  assert.ok(texte.startsWith(`Salut Camille,\n\nTu as demandé le plan du commentaire de ${a.PLAN_ARRET}. ${descriptionPdf}`));
  assert.ok(html.includes(`${descriptionPdf}</div>`));
  assert.ok(texte.includes(`Télécharger le plan offert\n${a.PLAN_PDF}\n\nSi tu veux t’entraîner`));
  assert.match(texte, /viser plus de 15\/20 en cas pratique et en commentaire d’arrêt avant tes partiels/);
  assert.ok(texte.includes([
    'je te conseille la fiche complète ci-dessous.',
    `Voir la fiche complète de droit du travail (L3 S1)\n${a.PLAN_URL}`,
    'Je retravaille ces fiches tous les jours',
  ].join('\n\n')));
  assert.match(texte, /Si tu as une question sur mes formats, n’hésite pas à répondre à cet email\.\n\nRespectueusement,\nJulien\nTrajectoire Droit$/);
  assert.match(html, /<strong style="color:#0F172A">15\/20<\/strong>/);
  assert.match(html, /<a [^>]+background:#EDF3FA;color:#0E2A47;text-decoration:underline;[^>]+>Télécharger le plan offert<\/a>/);
  assert.match(html, /<a [^>]+background:#0E2A47;color:#FFFFFF;[^>]+>Voir la fiche complète de droit du travail \(L3 S1\)<\/a>/);
});

test('Baldus et Poussin livrent leur propre PDF et présentent les majeures validées', () => {
  for (const slug of ['arret-baldus-explique', 'arret-poussin-1978-explique']) {
    const a = lead.attributsFiche(slug);
    const { html, texte } = lead.construireEmailFiche({ ...a, PRENOM: 'Camille' });

    assert.match(texte, /^Salut Camille,/);
    assert.match(texte, /plus de 15\/20 en cas pratique et en commentaire d’arrêt avant tes partiels/);
    assert.match(texte, /condition par condition, exception par exception, parfaitement prêt pour rédiger tes cas pratiques/);
    assert.match(texte, /Si tu as une question sur mes formats, n’hésite pas à répondre à cet email\.\n\nJulien/);
    assert.ok(texte.includes(`Les majeures préparées coûtent ${a.FICHE_OFFRE_PRIX}.`));
    assert.ok(texte.includes(`Télécharger la fiche d’arrêt offerte\n${a.FICHE_PDF}`));
    assert.ok(texte.includes(`Voir les majeures préparées de droit des contrats (L2 S1)\n${a.FICHE_URL}`));
    assert.equal(new URL(a.FICHE_URL).hash, '#maj-contrats-l2-s1');
    for (const expression of ['15/20', 'cas pratique', 'condition par condition']) {
      assert.ok(html.includes(`<strong style="color:#0F172A">${expression}</strong>`), expression);
    }
    assert.match(html, /<a [^>]+background:#EDF3FA;color:#0E2A47;[^>]+>Télécharger la fiche d’arrêt offerte<\/a>/);
    assert.match(html, /<a [^>]+background:#174E86;color:#FFFFFF;[^>]+>Voir les majeures préparées de droit des contrats \(L2 S1\)<\/a>/);
  }
});

test('les plans offerts et les fiches d’arrêt renvoient vers les supports de l’arrêt demandé', () => {
  const controles = new Set();
  const formats = new Set();
  const formulaires = new Set();
  for (const [produit, recommandation] of Object.entries(recommandations)) {
    assert.ok(produits[produit], produit);
    const destination = new URL(recommandation.destination, 'https://trajectoiredroit.com');
    const cible = fs.readFileSync(path.join(racine, destination.pathname.slice(1)), 'utf8');
    const position = cible.indexOf('id="' + destination.hash.slice(1) + '"');
    assert.ok(position >= 0, recommandation.destination);
    const bloc = cible.slice(position).match(/^[\s\S]*?<\/(?:article|section)>/)[0];
    assert.ok(bloc.includes('data-tjd-produit="' + produit + '"'), produit);

    for (const slug of recommandation.plans) {
      assert.ok(plans[slug] && !controles.has(slug), slug);
      controles.add(slug);
      const plan = plans[slug];
      const page = plan.page;
      const article = fs.readFileSync(path.join(racine, page), 'utf8');
      assert.doesNotMatch(article, /data-tjd-produit="coma-/);
      assert.equal((article.match(/\bdata-tjd-plan\b|data-tjd-pdf-offert="fiche"/g) || []).length, 1, page);
      const id = page.replace(/\.html$/, '');
      const aPlan = lead.attributsPlan(slug);
      const verifierEmail = (attributs, url, email, pdf) => {
        const offre = new URL(url);
        // Fiche d'arrêt dont le produit recommandé est une fiche complète : carte produit (C40).
        const attendu = attributs.SOURCE === 'fiche-arret' && produit.startsWith('fiche-')
          ? new URL(cheminProduit(produit), 'https://trajectoiredroit.com/') : destination;
        assert.equal(offre.pathname, attendu.pathname);
        assert.equal(offre.hash, attendu.hash);
        assert.equal(offre.searchParams.get('utm_campaign'), attributs.SOURCE);
        assert.equal(offre.searchParams.get('utm_content'), attributs.PLAN_SLUG || attributs.FICHE_SLUG);
        assert.ok(email.texte.includes(pdf) && email.texte.includes(url), page);
        assert.ok(email.texte.indexOf(pdf) < email.texte.indexOf(url), page);
        assert.equal((email.html.match(/<a href="/g) || []).length, 2, page);
        assert.doesNotMatch(email.texte, /(?<![0-9])4,99|\brecueil\b|undefined/i);
        formats.add(attributs.OFFRE_ARRET_FORMAT);
      };
      const emailPlan = lead.construireEmailPlan({ ...aPlan, PRENOM: 'Camille' });
      const offrePlan = new URL(aPlan.PLAN_URL);
      assert.equal(offrePlan.pathname, plan.compilation ? '/commentaires-arret-corriges.html' : destination.pathname, slug);
      assert.equal(offrePlan.hash, plan.compilation ? '#' + plan.compilation : destination.hash, slug);
      const pageOffrePlan = fs.readFileSync(path.join(racine, offrePlan.pathname.slice(1)), 'utf8');
      assert.ok(pageOffrePlan.includes('id="' + offrePlan.hash.slice(1) + '"'), offrePlan.href);
      assert.equal(offrePlan.searchParams.get('utm_campaign'), 'plan-commentaire');
      assert.equal(offrePlan.searchParams.get('utm_content'), slug);
      assert.match(aPlan.PLAN_PDF, /\/plan-commentaire\/extraits\/coma-.+-[0-9a-f]{12}\.pdf$/);
      assert.match(emailPlan.sujet, /^Ton plan offert pour commenter /);
      assert.match(emailPlan.texte, /^Salut Camille,/);
      if (!['bardou-1931', 'bac-eloka', 'solidarite-commerciale-1920'].includes(slug)) {
        assert.ok(emailPlan.html.includes('<strong style="color:#0E2A47">la problématique</strong>'), slug);
        assert.ok(emailPlan.html.includes('<strong style="color:#0E2A47">la solution du juge</strong>'), slug);
        assert.match(emailPlan.texte, /le I\.A\. rédigé|la première sous-partie \(I\.A\.\) rédigée/);
        assert.match(emailPlan.texte, /Si tu as une question sur le commentaire, tu peux m’envoyer un message en répondant à cet email\.\n\nRespectueusement,\nJulien\nTrajectoire Droit$/);
      }
      assert.ok(emailPlan.html.includes('Respectueusement,<br>Julien<br>Trajectoire Droit'), slug);
      assert.ok(emailPlan.texte.includes(aPlan.PLAN_PDF) && emailPlan.texte.includes(aPlan.PLAN_URL));
      assert.equal((emailPlan.html.match(/<a href="/g) || []).length, plan.compilation ? 3 : 2, slug);
      if (plan.compilation) {
        assert.match(emailPlan.texte, /Ensuite, une fois que tu as fini, compare ce que tu as fait avec mon commentaire corrigé\./);
        assert.match(emailPlan.texte, /thème de l’arrêt\.\n\nCependant,[^\n]+corrections complètes\./);
        assert.match(emailPlan.texte, /Je travaille tous les jours depuis deux ans sur mes fiches afin de créer les meilleures fiches de droit en France\./);
        assert.match(emailPlan.texte, /Donc si tu veux réviser avec mes fiches, n’hésite pas à prendre aussi celles de ta matière\./);
        const offreFiche = new URL(aPlan.PLAN_FICHE_URL);
        assert.equal(offreFiche.pathname, '/formations.html');
        assert.equal(offreFiche.hash, '#' + plan.fiche);
        assert.ok(fs.readFileSync(path.join(racine, 'formations.html'), 'utf8').includes('id="' + plan.fiche + '"'));
        assert.ok(emailPlan.texte.includes(aPlan.PLAN_FICHE_URL));
        assert.ok(emailPlan.texte.includes((COMPTES[plan.compilation] - 1) + ' autres commentaires'), slug);
      } else {
        const ancienLien = article.match(/<p id="commentaire-integral">([\s\S]*?)<\/p>/);
        assert.ok(ancienLien, slug);
        assert.ok(ancienLien[1].includes(`href="${destination.pathname.slice(1)}${destination.hash}"`), slug);
        assert.match(ancienLien[1], /Le formulaire juste au-dessus permet de recevoir le plan offert par email/);
        assert.doesNotMatch(emailPlan.texte, /commentaire complet|commentaire rédigé en entier|4,99/i, slug);
      }
      formats.add(aPlan.OFFRE_ARRET_FORMAT);
      if (fiches[id]) {
        assert.ok(article.includes('data-id="' + id + '"'));
        const aFiche = lead.attributsFiche(id);
        verifierEmail(aFiche, aFiche.FICHE_URL, lead.construireEmailFiche(aFiche), aFiche.FICHE_PDF);
        formulaires.add('fiche');
      } else {
        assert.ok(article.includes('data-plan="' + slug + '"'));
        formulaires.add('plan');
      }
    }
  }
  assert.deepEqual(controles, new Set(Object.keys(plans)));
  assert.deepEqual(formats, new Set(['compilation', 'majeures', 'fiche']));
  assert.deepEqual(formulaires, new Set(['fiche', 'plan']));
});

test('les trois plans hors compilation livrent leur PDF avant le suivi, par un email adapté', async t => {
  const anciennesVariables = {
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    BREVO_LIST_ID: process.env.BREVO_LIST_ID,
  };
  t.after(() => {
    for (const [cle, valeur] of Object.entries(anciennesVariables)) {
      if (valeur === undefined) delete process.env[cle];
      else process.env[cle] = valeur;
    }
  });
  process.env.BREVO_API_KEY = 'test-local';
  process.env.BREVO_LIST_ID = '3';
  const appels = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const route = new URL(url).pathname;
    appels.push({ route, corps: options.body && JSON.parse(options.body) });
    if (!options.method) return Response.json({ listIds: [], attributes: { PRENOM: 'Camille' } });
    return new Response(null, { status: 201 });
  });

  const cas = [
    ['bac-eloka', '/majeures-preparees.html', '#maj-da-l2-s1', 'Voir les majeures préparées de droit administratif (L2 S1)'],
    ['bardou-1931', '/droit-du-travail-l3.html', '#offre', 'Voir la fiche complète de droit du travail (L3 S1)'],
    ['solidarite-commerciale-1920', '/droit-commercial-l3.html', '#offre', 'Voir la fiche complète de droit commercial (L3 S1)'],
  ];
  for (const [index, [slug, chemin, ancre, bouton]] of cas.entries()) {
    appels.length = 0;
    const email = `plan${index}@example.org`;
    const res = {
      status(code) { this.code = code; return this; },
      json(data) { this.data = data; return this; },
    };

    await lead({
      method: 'POST',
      headers: { 'x-forwarded-for': '192.0.2.' + (index + 1) },
      body: { email, plan: slug },
    }, res);

    assert.equal(res.code, 200, slug);
    assert.deepEqual(res.data, { ok: true, envoye: true });
    assert.deepEqual(appels.map(a => a.route), ['/v3/contacts/' + encodeURIComponent(email), '/v3/contacts', '/v3/smtp/email', '/v3/contacts']);
    const [, contact, envoi, suivi] = appels.map(a => a.corps);
    assert.equal(contact.attributes.LIVRAISON_PDF_SITE, true);
    assert.equal(contact.attributes.PLAN_PDF, plans[slug].pdf);
    assert.equal(contact.listIds, undefined);
    const offre = new URL(contact.attributes.PLAN_URL);
    assert.equal(offre.pathname, chemin);
    assert.equal(offre.hash, ancre);
    assert.deepEqual(envoi.to, [{ email }]);
    assert.deepEqual(envoi.tags, ['plan-commentaire', slug]);
    assert.equal(envoi.templateId, undefined);
    assert.match(envoi.textContent, /^Salut Camille,/);
    assert.match(envoi.textContent, /Le PDF contient l’introduction ainsi que le I\.A\. rédigé entièrement\./);
    assert.match(envoi.textContent, /compare le corrigé à ta copie afin de voir ce qu’il y a à améliorer\./);
    assert.match(envoi.textContent, /viser plus de 15\/20 en cas pratique et en commentaire d’arrêt/);
    assert.ok(envoi.textContent.includes(`${bouton}\n${contact.attributes.PLAN_URL}`));
    assert.match(envoi.htmlContent, /background:#EDF3FA;color:#0E2A47;[^>]+>Télécharger le plan offert<\/a>/);
    assert.ok(envoi.textContent.indexOf(plans[slug].pdf) >= 0);
    assert.ok(envoi.textContent.indexOf(contact.attributes.PLAN_URL) > envoi.textContent.indexOf(plans[slug].pdf));
    assert.doesNotMatch(envoi.htmlContent, /commentaire complet|commentaire rédigé en entier|4,99/i);
    assert.deepEqual(suivi, { email, updateEnabled: true, listIds: [17] });
  }
});

test('chaque carte du premier écran vise un PDF que /api/lead sait livrer', () => {
  const pages = fs.readdirSync(racine).filter(f => f.endsWith('.html'));
  let cartes = 0;
  for (const page of pages) {
    const html = fs.readFileSync(path.join(racine, page), 'utf8');
    const blocs = [...html.matchAll(/<div data-tjd-pdf-offert="([a-z]+)"(?: data-id="([^"]*)")?[^>]*><\/div>/g)];
    if (!blocs.length) continue;
    assert.equal(blocs.length, 1, page + ' porte plusieurs cartes');
    assert.match(html, /<script src="\/assets\/js\/pdf-offert\.js\?v=[0-9a-f]{8}" defer><\/script>/, page);
    const [, type, id] = blocs[0];
    if (type === 'fiche') assert.ok(fiches[id], page + ' : fiche ' + id);
    else if (type === 'exercice') assert.ok(exercices[id], page + ' : exercice ' + id);
    else if (type === 'matiere') assert.ok(!id || CORRIGES_OFFERTS[id], page + ' : matière ' + id);
    else assert.fail(page + ' : type inconnu ' + type);
    assert.doesNotMatch(blocs[0][0], /[—–]/, page);
    cartes += 1;
  }
  assert.ok(cartes >= 120, cartes + ' cartes seulement');
});
