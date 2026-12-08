const test = require('node:test');
const assert = require('node:assert/strict');

const candidature = {
  type: 'ambassadeur',
  nom: 'Prénom Nom',
  email: 'etudiant@example.org',
  message: 'L3 à Lyon 3. Je présenterais les fiches dans mon groupe de promo.',
};

test.before(() => {
  process.env.BREVO_API_KEY = 'test-local';
});

async function envoyer(body) {
  const { default: handler } = await import('../api/contact.js');
  const reponse = {
    statusCode: 0,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  await handler({
    method: 'POST',
    headers: { origin: 'https://trajectoiredroit.com' },
    body,
  }, reponse);
  return reponse;
}

test('les candidatures au programme arrivent avec un objet distinct', async (t) => {
  const envoi = t.mock.method(globalThis, 'fetch', async () => ({ ok: true }));

  const reponse = await envoyer(candidature);
  assert.equal(reponse.statusCode, 200);
  assert.equal(reponse.payload.ok, true);
  assert.equal(envoi.mock.callCount(), 1);

  const [url, requete] = envoi.mock.calls[0].arguments;
  assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
  const mail = JSON.parse(requete.body);
  assert.match(mail.subject, /^Candidature au programme d’ambassadeurs/);
  assert.equal(mail.replyTo.email, candidature.email);
  assert.ok(mail.htmlContent.includes(candidature.message));
  assert.doesNotMatch(mail.htmlContent, /WhatsApp|Niveau|Formule/);
});

test('une candidature incomplète ou filtrée ne déclenche aucun e-mail', async (t) => {
  const envoi = t.mock.method(globalThis, 'fetch', async () => ({ ok: true }));

  for (const champs of [{ nom: '' }, { email: 'adresse-invalide' }, { message: '  ' }]) {
    assert.equal((await envoyer({ ...candidature, ...champs })).statusCode, 400);
  }
  assert.equal((await envoyer({ ...candidature, site_web: 'rempli' })).statusCode, 200);
  assert.equal(envoi.mock.callCount(), 0);
});

test('une demande de cours garde ses champs et son objet', async (t) => {
  const envoi = t.mock.method(globalThis, 'fetch', async () => ({ ok: true }));

  const reponse = await envoyer({ ...candidature, type: 'cours', niveau: 'L3', formule: 'Pack 5 séances' });
  assert.equal(reponse.statusCode, 200);
  const mail = JSON.parse(envoi.mock.calls[0].arguments[1].body);
  assert.match(mail.subject, /^Nouvelle demande de cours/);
  assert.match(mail.htmlContent, /Pack 5 séances/);
});
