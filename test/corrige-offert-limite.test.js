// Un seul corrigé offert par adresse et première source gardée (décisions de Julien du 30/11/2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const lead = require('../api/lead');
const { attributsExercice } = require('../api/_corriges-exercices');

let ip = 0;
function preparer(t, profil) {
  process.env.BREVO_API_KEY = 'test';
  process.env.BREVO_LIST_ID = '3';
  const appels = [];
  t.mock.method(global, 'fetch', async (url, options = {}) => {
    const route = new URL(url).pathname;
    appels.push({ route, corps: options.body ? JSON.parse(options.body) : undefined });
    if (!options.method) return profil === 404 ? new Response(null, { status: 404 }) : Response.json(profil);
    if (url.endsWith('/smtp/email')) return new Response(null, { status: 201 });
    return new Response(null, { status: 204 });
  });
  return {
    appels,
    async demander(body) {
      appels.length = 0;
      const res = { status(c) { this.code = c; return this; }, json(d) { this.data = d; return this; } };
      await lead({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.' + (ip += 1) }, body }, res);
      return res;
    },
  };
}

test('un deuxième corrigé différent est refusé, le même corrigé peut être redemandé', async t => {
  const dejaRecu = { listIds: [3], attributes: {
    SOURCE: 'corrige-offert', SOURCE_INITIALE: 'newsletter',
    CORRIGE_PDF: 'https://exemple/tjd/corrige-offert/cas-pratique-da-l2-s1.pdf',
    CORRIGE_MATIERE: 'droit administratif L2 S1' } };
  const { appels, demander } = preparer(t, dejaRecu);

  let res = await demander({ email: 'eleve@example.org', matiere: 'cas-pratique-intro-droit-l1' });
  assert.equal(res.code, 403);
  assert.equal(res.data.dejaRecu, true);
  assert.match(res.data.error, /droit administratif L2 S1/);
  assert.deepEqual(appels.map(a => a.route), ['/v3/contacts/eleve%40example.org']);

  res = await demander({ email: 'eleve@example.org', exercice: 'commentaire-arret-uber-2020-corrige' });
  assert.equal(res.code, 403);

});

test('le même corrigé est renvoyé à la même adresse', async t => {
  let { appels, demander } = preparer(t, 404);
  assert.equal((await demander({ email: 'perdu@example.org', matiere: 'cas-pratique-da-l2-s1' })).code, 200);
  const recu = appels[1].corps.attributes;
  t.mock.restoreAll();
  ({ demander } = preparer(t, { listIds: [3], attributes: recu }));
  assert.equal((await demander({ email: 'perdu@example.org', matiere: 'cas-pratique-da-l2-s1' })).code, 200);
  assert.equal((await demander({ email: 'perdu@example.org', matiere: 'cas-pratique-biens-l2' })).code, 403);
});

test('le bouton de renvoi livre le premier corrigé sans réinscrire le contact', async t => {
  const premier = attributsExercice('dissertation-separation-des-pouvoirs-corrige');
  const email = 'renvoi@example.org';
  const { appels, demander } = preparer(t, { listIds: [3], attributes: { ...premier, PRENOM: 'Camille' } });
  const demande = { email, exercice: 'td-droit-constitutionnel-l1-corrige' };
  const refus = await demander(demande);
  assert.equal(refus.code, 403);
  assert.equal(refus.data.renvoiPossible, true);
  assert.match(refus.data.error, /l’objet commence par « Ton corrigé offert »/);

  const renvoi = await demander({ ...demande, renvoyerCorrige: true });
  assert.equal(renvoi.code, 200);
  assert.equal(renvoi.data.renvoye, true);
  assert.equal(renvoi.data.titreCorrige, 'La séparation des pouvoirs');
  assert.match(renvoi.data.suiteCorrige.url, /produit=dissertation-constit-l1-s1/);
  assert.deepEqual(appels.map(a => a.route), ['/v3/contacts/renvoi%40example.org', '/v3/smtp/email']);
  assert.deepEqual(appels[1].corps.to, [{ email }]);
  assert.equal(appels[1].corps.params.CORRIGE_PDF, premier.CORRIGE_PDF);
  assert.equal(appels[1].corps.params.CORRIGE_OBJET_TITRE, 'La séparation des pouvoirs');
  assert.match(appels[1].corps.params.CORRIGE_INCLUSION, /neuf autres dissertations corrigées/);
  assert.equal(appels[1].corps.params.PRENOM, 'Camille');
  assert.ok(appels[1].corps.tags.includes('renvoi-corrige'));
});

test('un renvoi avec un ancien corrigé de matière reprend le PDF déjà associé', async t => {
  const premier = lead.attributsCorrige('cas-pratique-da-l2-s1');
  const { appels, demander } = preparer(t, { attributes: premier });
  const renvoi = await demander({
    email: 'ancien-renvoi@example.org', matiere: 'cas-pratique-intro-droit-l1', renvoyerCorrige: true,
  });
  assert.equal(renvoi.code, 200);
  assert.equal(renvoi.data.renvoye, true);
  assert.equal(appels[1].corps.params.CORRIGE_PDF, premier.CORRIGE_PDF);
  assert.equal(appels[1].corps.params.MATIERE, 'cas-pratique-da-l2-s1');
});

test('le renvoi exige un premier corrigé associé à l’adresse', async t => {
  const { appels, demander } = preparer(t, 404);
  const res = await demander({ email: 'sans-corrige@example.org', matiere: 'cas-pratique-da-l2-s1', renvoyerCorrige: true });
  assert.equal(res.code, 409);
  assert.deepEqual(appels.map(a => a.route), ['/v3/contacts/sans-corrige%40example.org']);
});

test('la confirmation du référendum ouvre le sommaire du semestre 2 sans annoncer son inclusion', async t => {
  const { appels, demander } = preparer(t, 404);
  const res = await demander({ email: 'ref-s2@example.org', exercice: 'td-droit-constitutionnel-l1-corrige' });
  assert.equal(res.code, 200);
  assert.equal(res.data.titreCorrige, 'Le référendum législatif sous la Ve République');
  assert.equal(res.data.suiteCorrige.url, '/corriges.html?produit=dissertation-constit-l1-s2&apercu=sommaire#recueil-selectionne');
  assert.equal(res.data.suiteCorrige.texte, 'Voir les sujets du semestre 2');
  const email = appels.find(a => a.route === '/v3/smtp/email').corps;
  assert.equal(email.params.CORRIGE_OBJET_TITRE, res.data.titreCorrige);
  assert.equal(email.params.CORRIGE_INCLUSION, '');
});

test('la source initiale est posée une fois et jamais réécrite', async t => {
  let { appels, demander } = preparer(t, 404);
  await demander({ email: 'neuf@example.org', matiere: 'cas-pratique-da-l2-s1' });
  assert.equal(appels[1].corps.attributes.SOURCE_INITIALE, 'corrige-offert');
  t.mock.restoreAll();

  ({ appels, demander } = preparer(t, { attributes: { SOURCE: 'newsletter' } }));
  await demander({ email: 'ancien@example.org', matiere: 'cas-pratique-da-l2-s1' });
  assert.equal(appels[1].corps.attributes.SOURCE, 'corrige-offert');
  assert.equal(appels[1].corps.attributes.SOURCE_INITIALE, 'newsletter');
  t.mock.restoreAll();

  ({ appels, demander } = preparer(t, { attributes: { SOURCE: 'plan-commentaire', SOURCE_INITIALE: 'assistant-chat' } }));
  await demander({ email: 'fidele@example.org', matiere: 'cas-pratique-da-l2-s1' });
  assert.equal(appels[1].corps.attributes.SOURCE_INITIALE, undefined);
});
