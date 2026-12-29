const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function essai(t) {
  process.env.BREVO_API_KEY = 'simulation';
  const { default: contact } = await import('../api/contact.js');
  const mails = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    mails.push(JSON.parse(options.body));
    return { ok: true };
  });
  return async data => {
    const avant = mails.length;
    const res = {
      status(code) { this.code = code; return this; },
      json(body) { this.body = body; }
    };
    await contact({ method: 'POST', headers: { origin:'https://trajectoiredroit.com' },
      body: { type:'cours', ...data } }, res);
    assert.equal(mails.length - avant, res.code === 200 ? 1 : 0);
    return { code:res.code, champ:res.body.champ, mail:mails[avant] };
  };
}

test('une demande sans moyen de réponse valable reste à corriger', async t => {
  const envoyer = await essai(t);
  for (const email of ['', 'lea@', 'lea@domaine', 'lea@.fr', 'lea..test@example.org', 'a'.repeat(210)+'@example.org']) {
    assert.equal((await envoyer({email})).champ,'email');
  }
  for (const whatsapp of ['', '07', '06 00', 'incomplet','+0000000000000']) {
    assert.equal((await envoyer({canal:'whatsapp',whatsapp})).champ,'whatsapp');
  }
  const {mail} = await envoyer({email:'lea+td@example.org',message:'',formule:'Je ne sais pas encore'});
  assert.equal(mail.replyTo.email,'lea+td@example.org');
  assert.match(mail.htmlContent,/Je ne sais pas encore/);
});

test('le choix de WhatsApp accepte les formats français et internationaux', async t => {
  const envoyer = await essai(t);
  for (const whatsapp of ['06 12 34 56 78', '+33 (0)6 12 34 56 78', '+57 310 123 4567', '00 1 202 555 0148', '+32 471 12 34 56']) {
    const {mail} = await envoyer({canal:'whatsapp',whatsapp, email:'lea@'});
    assert.ok(mail, whatsapp);
    assert.ok(mail.htmlContent.includes(whatsapp));
    assert.doesNotMatch(mail.htmlContent,/lea@/);
  }
  const deux = { email:'test@example.org', whatsapp:'+1 202 555 0148' };
  for (const canal of ['email','whatsapp']) {
    const {mail} = await envoyer({...deux,canal});
    assert.equal(mail.htmlContent.includes('WhatsApp (choisi)'),canal==='whatsapp');
  }
});

test('le dernier caractère reste intact et tout dépassement empêche l’envoi',async t => {
  const envoyer = await essai(t);
  const email = 'lea@example.org';
  const message = 'a'.repeat(3997)+'\r\ne\u0301😀';
  const {mail} = await envoyer({ email, message });
  assert.ok(mail.htmlContent.includes('a'.repeat(3997)+'<br>é😀'));
  for (const suite of ['X', ' ', '😀']) {
    const rejet = await envoyer({ email, message:message+suite });
    assert.equal(rejet.code,400);
    assert.equal(rejet.champ,'message');
  }
});

test('seuls les tarifs et les entrées correspondant à un tarif précisent une formule', () => {
  const page = fs.readFileSync(path.join(__dirname,'../cours-particuliers.html'),'utf8');
  assert.equal((page.match(/href="(?:cours-particuliers.html)?#reserver">Demander un cours →/g)||[]).length,2);
  for (const n of [1,5,10]) assert.ok(page.includes('href="#reserver" data-formule-cours="formule-cours-'+n+'"'));
});
