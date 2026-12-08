const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {gzipSync, gunzipSync} = require('node:zlib');

const STYLE = [
  '.claude/skills/redaction-julien/SKILL.md',
  '.claude/skills/redaction-julien/references/expliquer-comme-julien.md',
  '.claude/skills/redaction-julien/references/calibrages-par-support.md',
  '.claude/skills/redaction-julien/references/developper-posts-et-mails.md',
];
const SUPPORT = [
  '.claude/skills/redaction-julien/references/pdf-pedagogiques.md',
  'livrables/automatisation/modele-supports-droit.md',
  'livrables/automatisation/regles-abreviations-exemples.md',
  'livrables/automatisation/comparaison-completude.md',
];
const SKILLS = {
  fiche: 'createur-de-cours',
  commentaire: 'commentateur-arret',
  cas: 'correcteur-cas-pratique',
  dissertation: 'correcteur-dissertations-droit',
  'fiche-detaillee': 'createur-de-cours',
  'fiche-complete': 'createur-fiches-completes',
};
const CHATGPT = {
  fiche: ['Fiche d’arrêt', 'livrables/analyses-cours-audio/2026-10-23-lot-f4df5e14/P20-instructions-projet.txt'],
  commentaire: ['ComArrêt', 'livrables/analyses-cours-audio/2026-10-23-lot-f4df5e14/P21-instructions-projet.txt'],
  'commentaire-compare': ['Méthode commentaire d’arrêt comparé', 'livrables/portalis-ia/instructions-projet-commentaire-compare.txt'],
  cas: ['CaspratiqueL2', 'livrables/analyses-cours-audio/2026-10-15-zuno-98c7d433/ajouts-projets-chatgpt/instructions-P17-apres.txt'],
  dissertation: ['Dissertation Droit', 'livrables/analyses-cours-audio/2026-10-10-santo-coyote-dd645f5e/instructions-projet-P07-apres.txt'],
};
const DOCUMENTS_CHATGPT = {
  commentaire: 'livrables/analyses-cours-audio/2026-10-15-zuno-98c7d433/ajouts-projets-chatgpt/P18-comarret-da.md',
  cas: 'livrables/analyses-cours-audio/2026-10-15-zuno-98c7d433/ajouts-projets-chatgpt/P17-caspratiqueL2.md',
};
const CONTROLE = {
  '.vale.ini': '.vale.ini',
  '.vale/styles/RedactionJulien/TicsBannis.yml': '.vale/styles/RedactionJulien/TicsBannis.yml',
  'verificateur_anti_ia.py': 'livrables/automatisation/scripts/verificateur_anti_ia.py',
  'anti_ia_patterns.py': 'livrables/automatisation/scripts/anti_ia_patterns.py',
  'verificateur_style_positif.py': 'livrables/automatisation/scripts/verificateur_style_positif.py',
};
const digest = buffer => createHash('sha256').update(buffer).digest('hex');

function lireSource(workspace, fichier) {
  const source = fs.readFileSync(path.join(workspace, fichier));
  const texte = source.toString('utf8');
  assert(source.length > 0 && Buffer.from(texte, 'utf8').equals(source), fichier);
  return {texte, sha256: digest(source)};
}

function compiler(workspace, sourceEleves, sourceCours) {
  const fichiers = {};
  const exercices = {sujets: STYLE, 'commentaire-compare': [...STYLE, ...SUPPORT]};
  for (const [exercice, skill] of Object.entries(SKILLS)) {
    const dossier = '.claude/skills/' + skill;
    const racineReferences=path.join(workspace,dossier,'references');
    const references=(fs.existsSync(racineReferences)?fs.readdirSync(racineReferences):[])
      .filter(fichier => fichier.endsWith('.md')).sort()
      .map(fichier => dossier + '/references/' + fichier);
    exercices[exercice] = [...STYLE, dossier + '/SKILL.md', ...references, ...SUPPORT];
  }
  for (const fichier of new Set(Object.values(exercices).flat())) {
    fichiers[fichier] = lireSource(workspace, fichier);
  }
  const controle = Object.fromEntries(Object.entries(CONTROLE).map(([nom, fichier])=>[nom,lireSource(workspace,fichier)]));
  const extraitPrive = fichier=>lireSource(workspace,fichier).texte.split(/\r?\n/)
    .filter(ligne=>!/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(ligne)).join('\n').trim();
  const chatgpt = Object.fromEntries(Object.entries(CHATGPT).map(([exercice,[titre,fichier]])=>{
    const texte = exercice === 'commentaire-compare'
      ? lireSource(workspace, fichier).texte
      : extraitPrive(fichier).slice(0,12000);
    const document = DOCUMENTS_CHATGPT[exercice];
    return [exercice,{titre,texte,...(document?{exemple:extraitPrive(document)}:{})}];
  }));
  const eleves = JSON.parse(fs.readFileSync(sourceEleves,'utf8'));
  assert.deepEqual(Object.keys(eleves).sort(), Object.keys(chatgpt).sort());
  for (const extrait of Object.values(eleves)) {
    assert(typeof extrait.titre==='string' && typeof extrait.texte==='string' && extrait.texte.trim().length>10);
  }
  const coursEleves = JSON.parse(fs.readFileSync(sourceCours,'utf8'));
  assert(Array.isArray(coursEleves.sources) && coursEleves.sources.length > 0 &&
    Array.isArray(coursEleves.passages) && coursEleves.passages.length > 0);
  const archive = gzipSync(JSON.stringify({fichiers, exercices, controle, chatgpt, eleves, coursEleves}), {level: 9});
  const relecture = JSON.parse(gunzipSync(archive));
  for (const [fichier, valeur] of Object.entries(relecture.fichiers)) {
    const source = fs.readFileSync(path.join(workspace, fichier));
    assert(Buffer.from(valeur.texte).equals(source) && valeur.sha256 === digest(source), fichier);
  }
  return {archive, sha256: digest(archive), fichiers: Object.keys(fichiers).length};
}

function main() {
  const [workspace, sourceEleves, sourceCours, option] = process.argv.slice(2);
  if (!workspace || !sourceEleves || !sourceCours || (option && option !== '--verifier' && !option.startsWith('--preparer=')))
    throw Error('Usage: node scripts/synchroniser-skills-portalis.js RACINE_CLAUDE METHODES_ELEVES_JSON COURS_ELEVES_JSON [--preparer=DOSSIER_PRIVE|--verifier]');
  const {archive, sha256, fichiers} = compiler(workspace, sourceEleves, sourceCours);
  const manifeste = path.resolve(__dirname, '../api/_portalis-skills-manifest.json');
  if (option === '--verifier') assert.equal(JSON.parse(fs.readFileSync(manifeste)).sha256, sha256);
  if (option?.startsWith('--preparer=')) {
    const prive = fs.realpathSync(option.slice('--preparer='.length));
    const depuisDepot = path.relative(fs.realpathSync(path.resolve(__dirname, '..')), prive);
    assert(depuisDepot.startsWith('..'+path.sep), 'dossier_prive_requis');
    fs.writeFileSync(path.join(prive, 'portalis-skills.b64'), archive.toString('base64'), {mode: 0o600});
    fs.writeFileSync(manifeste, JSON.stringify({sha256, octets: archive.length}, null, 2) + '\n');
  }
  console.log(JSON.stringify({fichiers, sha256, octets: archive.length}));
}

if (require.main === module) main();
module.exports = {compiler};
