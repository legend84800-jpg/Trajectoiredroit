// Un seul corrigé offert par adresse et première source gardée (décisions de Julien du 30/11/2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const lead = require('../api/lead');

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
