const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const lead = require('../api/lead');

function preparer(t, profil) {
  process.env.BREVO_API_KEY = 'test';
  process.env.BREVO_LIST_ID = '3';
  const appels = [];
  t.mock.method(global, 'fetch', async (url, options = {}) => {
    appels.push({ route: new URL(url).pathname, corps: options.body ? JSON.parse(options.body) : undefined });
    if (!options.method) return profil ? Response.json(profil) : new Response(null, { status: 404 });
    return new Response(null, { status: url.endsWith('/smtp/email') ? 201 : 204 });
  });
  return appels;
}
async function demander(body, ip) {
  const res = { status(c) { this.code = c; return this; }, json(d) { this.data = d; return this; }, setHeader() {}, getHeader() {} };
  await lead({ method: 'POST', headers: { 'x-forwarded-for': ip }, body }, res);
  return res;
}

test('le sujet du DCG part par email et inscrit seulement à sa propre liste', async t => {
  const appels = preparer(t);
  const res = await demander({ email: 'candidat@example.org', dcg: 'ue2-2027' }, '198.51.100.201');
  assert.equal(res.code, 200);
  const contact = appels.find(a => a.route === '/v3/contacts').corps;
  assert.deepEqual(contact.listIds, [lead.SUJET_DCG.liste]);
  assert.equal(contact.attributes.SOURCE, 'sujet-dcg-ue2');
  const envois = appels.filter(a => a.route === '/v3/smtp/email');
  assert.equal(envois.length, 1);
  assert.ok(envois[0].corps.textContent.includes(lead.SUJET_DCG.pdf));
  assert.doesNotMatch(envois[0].corps.textContent, /[—–]|undefined/);
});

test('un sujet inconnu est refusé et le champ piège n’envoie rien', async t => {
  const appels = preparer(t);
  assert.equal((await demander({ email: 'a@example.org', dcg: 'autre' }, '198.51.100.202')).code, 400);
  assert.equal((await demander({ email: 'b@example.org', dcg: 'ue2-2027', site: 'spam' }, '198.51.100.203')).code, 200);
  assert.equal(appels.length, 0);
});

test('la page du sujet porte le formulaire, son script et le nombre de pages du sujet', () => {
  const page = fs.readFileSync(path.join(__dirname, '../sujet-dcg-ue2-droit-des-affaires-corrige.html'), 'utf8');
  assert.match(page, /<form[^>]+data-sujet-dcg="ue2-2027"/);
  assert.match(page, /assets\/js\/sujet-dcg\.js/);
  assert.doesNotMatch(page, /sujet-blanc-dcg-ue2-2027-corrige\.pdf/);
});
