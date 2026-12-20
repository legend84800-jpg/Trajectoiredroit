const test=require('node:test');
const assert=require('node:assert/strict');
const {selectionner}=require('../api/_portalis-contexte');
const {relireEtVerifier}=require('../api/_portalis-redaction');

test('sélection par exercice et thème, sans tronquer les étapes ni les références obligatoires',()=>{
  const a='skills/commentateur-arret/SKILL.md',b='skills/redaction-julien/references/expliquer-comme-julien.md';
  const fichiers={
    [a]:{texte:"## PHASE 0\nAnalyse\n## PHASE 1\nPlan\n### Responsabilité\nDétail\n## Génération du PDF\nLogo\n## Commentaire comparé\nAutre"},
    [b]:{texte:'Version intégrale'}
  };
  const lire=s=>selectionner('commentaire',fichiers,[a,b],s);
  assert.deepEqual(lire('').get(a),['## PHASE 0\nAnalyse','## PHASE 1\nPlan']);
  assert.deepEqual(lire('responsabilité génération comparé').get(a),[...lire('').get(a),'### Responsabilité\nDétail']);
  assert.deepEqual(lire('').get(b),[fichiers[b].texte]);
  fichiers[a].texte='## Titre inconnu\nMéthode';
  assert.deepEqual(lire('').get(a),[fichiers[a].texte]);
});

test('correction longue, maintien de la note, des citations et des paragraphes inchangés',async()=>{
  for(const incomplet of [false,true]){
    const suite='« Citation originale » '.repeat(140);
    const note={textes:['Motif'],rendre(t){
      if(t?.length!==1)throw Error('redaction_evaluation_incomplete');
      return '\n\n14/20 '+t[0];
    }};
    let appels=0;
    const resultat=await relireEtVerifier(async(_,p)=>{
      appels++;
      const schema=p.output_config.format.schema;
      assert.ok(schema.required.includes('textesEvaluation'));
      if(appels===1)assert.ok(schema.required.includes('etape1')&&!schema.required.includes('reponse'));
      const r=appels===1?{etape1:'OK',paragraphes:[{indice:0,texte:'Rectifié.'}],textesEvaluation:incomplet?[]:['Précision']}:
        {reponse:'Rectifié.\n\n'+suite,textesEvaluation:['Précision']};
      return {stop_reason:'end_turn',usage:{input_tokens:3,output_tokens:2},content:[{type:'text',text:JSON.stringify(r)}]};
    },{reponse:'Premier.\n\n'+suite,dossier:'',style:'',note,etapes:['Analyse']},async()=>({valide:true}));
    assert.equal(appels,incomplet?2:1);
    assert.equal(resultat.reponse.replace(/ +\n/g,'\n'),'Rectifié.\n\n'+suite.trim()+'\n\n14/20 Précision');
  }
});

test('mesure de la relecture sans texte, espaces et doublons pris en compte',()=>{
  const {mesurerRelecture}=require('../api/_portalis-redaction');
  assert.deepEqual(mesurerRelecture('Un cas\n\nSuite\n\nSuite','Un  cas\n\nSuite\n\nAutre\n\nFin'),{avant:3,apres:4,identiques:2});
});

test('cas direct, contrôle automatique et annexes sans appel IA de relecture',async()=>{
  for(const valide of [true,false]){
    let controles=0;
    const reponse='La vendeuse propose son vélo à Amine.',annexes='\n\nSources';
    const fin=await relireEtVerifier(()=>assert.fail(),{reponse,annexes,sansRelecture:true},async texte=>{
      controles++;
      assert.equal(texte,reponse+annexes);
      return {valide,etapes:['vale']};
    });
    assert.equal(controles,1);
    assert.deepEqual(fin,{reponse:reponse+annexes,usage:{input_tokens:0,output_tokens:0}});
  }
});

test('livraison directe avec note, sources et contrôle du plan sans seconde génération',async()=>{
  const reponse='Analyse complète du raisonnement de la copie.';
  const note={textes:['motif'],rendre:()=> '\n\n15/20'};
  const options={reponse,note,annexes:'\n\nSources',sansRelecture:true,verifierStructure:()=>''};
  const controle=async()=>({valide:true});
  const fin=await relireEtVerifier(()=>assert.fail(),options,controle);
  assert.equal(fin.reponse,reponse+'\n\n15/20\n\nSources');
  await assert.rejects(relireEtVerifier(()=>assert.fail(),{...options,verifierStructure:()=>'plan incomplet'},controle),/structure_invalide/);
});

test('chaque règle numérotée de rédaction accompagne la méthode',()=>{
  const k='.claude/skills/redaction-julien/SKILL.md';
  const texte='## Auto-vérification avant chaque réponse\nContrôle\n### 2 bis. Précision\n\nRègle.\n\n'+'Exemple. '.repeat(300)+'\n### 21. Ouverture\n\nVariation.';
  const sortie=selectionner('cas',{[k]:{texte}},[k]).get(k).join('\n');
  assert.match(sortie,/Règle\./);assert.match(sortie,/Variation/);assert.doesNotMatch(sortie,/Exemple/);
});

test('le plan conserve le décorticage, les titres et la rédaction sans le développement',()=>{
  const a='.claude/skills/commentateur-arret/SKILL.md',b='.claude/skills/redaction-julien/SKILL.md';
  const fichiers={[a]:{texte:"### PHASE 0 — Lecture\nAnalyse\n### PHASE 1 — Construction\nTitres\n#### L'introduction (6 étapes)\nIntroduction\n#### Le corps du commentaire\nDéveloppement"},[b]:{texte:'### 9. Distinguer le certain\n\nRègle de style'}};
  const plan=selectionner('commentaire',fichiers,[a,b],'',{planCible:true});
  assert.match(plan.get(a).join(' '),/Analyse[\s\S]+Titres/);
  assert.doesNotMatch(plan.get(a).join(' '),/Introduction|Développement/);
  assert.match(plan.get(b).join(' '),/Règle de style/);
  assert.match(selectionner('commentaire',fichiers,[a,b]).get(a).join(' '),/Développement/);
});

test('la correction conserve son exemple, la rédaction garde les exemples de fond',()=>{
  const {methodeCompilee,profil}=require('../api/_portalis-contexte');
  for(const [nom,texte] of Object.entries(require('../api/_portalis-methodes'))){
    if(nom.includes('compare'))continue;
    assert.equal(methodeCompilee(texte,true),texte);
    assert.doesNotMatch(methodeCompilee(texte,false),/Une copie de commentaire porte sur un arrêt commercial/);
    assert.match(methodeCompilee(texte,false),/<enseignement>/);
    assert.equal(profil(nom,'rediger','','a'.repeat(5100)).taille,20000);
    assert.equal(profil(nom,'corriger','Introduction','').introduction,false);
  }
  assert.ok(profil('cas','rediger','','Un contrat ? Un dommage ?').taille===20000);
  assert.equal(profil('commentaire','rediger','','Cour de cassation et Conseil d’État').prive,false);
});

test('le cache réutilise les règles communes et exclut les données variables',()=>{
  const {systemeEnCache}=require('../api/_portalis-contexte');
  const prefixeCommun='style commun '.repeat(780);
  const prefixeSkill=prefixeCommun+'règle du commentaire '.repeat(600);
  const prefixeExercice=prefixeSkill+'consigne commune '.repeat(700);
  const preparer=(texte)=>systemeEnCache({style:prefixeCommun,prefixeCommun,prefixeSkill,prefixeExercice,
    system:prefixeExercice+texte});
  const a=preparer('cas de Paul'),b=preparer('cas de Jeanne');
  assert.deepEqual(a.slice(0,3),b.slice(0,3));
  assert.deepEqual(a.filter(x=>x.cache_control).map(x=>x.cache_control.type),Array(3).fill('ephemeral'));
  assert.equal(a[3].cache_control,undefined);
  assert.equal(a.map(x=>x.text).join(''),prefixeExercice+'cas de Paul');
  assert.equal(systemeEnCache({system:'court',style:'test',prefixeCommun:'court'})[0].cache_control,undefined);
});

test('le thème change sans déplacer le début du skill ni perdre les compléments',()=>{
  const k='skills/commentateur-arret/SKILL.md';
  const fichiers={[k]:{texte:'## PHASE 0\nAnalyse\n### Responsabilité\nDétail\n### Filiation\nAutre'}};
  const lire=sujet=>{
    const variables=new Map();
    const base=selectionner('commentaire',fichiers,[k],sujet,{variables});
    assert.deepEqual([...base.get(k),...variables.get(k)],selectionner('commentaire',fichiers,[k],sujet).get(k));
    return base;
  };
  assert.deepEqual(lire('Responsabilité'),lire('Filiation'));
});

test('les exemples TJD remplacent les illustrations sans supprimer les enseignements',()=>{
  const {methodeCompilee}=require('../api/_portalis-contexte');
  for(const nom of ['fiche','commentaire','cas','dissertation']){
    const m=require('../api/_portalis-methodes')[nom];
    const complet=methodeCompilee(m,false),court=methodeCompilee(m,false,true);
    assert.ok(court.length<complet.length);
    const lecons=s=>s.match(/<enseignement>[\s\S]*?<\/enseignement>/g);
    assert.deepEqual(lecons(court),lecons(complet));
    assert.equal(methodeCompilee(m,true,true),m);
  }
});

test('la méthode administrative reste disponible au moindre doute sur la décision',()=>{
  const {profil,methodeCompilee}=require('../api/_portalis-contexte');
  const source=require('../api/_portalis-methodes').commentaire;
  const extrait="Selon l'arrêt attaqué, il fait grief à l'arrêt de la cour d'appel. PAR CES MOTIFS, CASSE ET ANNULE";
  const prive=(texte,question='')=>profil('commentaire','rediger',question,texte).prive;
  assert.equal(prive(extrait),true);
  assert.equal(prive('Cour de cassation, chambre sociale'),true);
  for(const autre of ['Conseil d’État','droit administratif','CE, 2022','tribunal des conflits','comparaison']){
    assert.equal(prive(extrait,autre),false);
    assert.equal(prive(autre+' '+extrait),false);
  }
  assert.equal(prive('CASSE ET ANNULE'),false);
  assert.equal(profil('commentaire','corriger','',extrait).prive,false);
  const normal=methodeCompilee(source,false,true);
  const filtre=methodeCompilee(source,false,true,true);
  assert.match(normal,/## Introduction en droit administratif/);
  assert.doesNotMatch(filtre,/## Introduction en droit administratif/);
  assert.ok(filtre.startsWith(normal.split('## Introduction en droit administratif')[0]));
  assert.equal(filtre.slice(filtre.indexOf('Une limite du dossier apparaît')),normal.slice(normal.indexOf('Une limite du dossier apparaît')));
  const modifie=source.replace('les quatre étapes de la méthode administrative','les règles de la méthode administrative');
  assert.equal(methodeCompilee(modifie,false,true,true),methodeCompilee(modifie,false,true));
});
test('les commandes PDF connues disparaissent mais toute modification est conservée',()=>{
  const k='skills/createur-de-cours/SKILL.md';
  const ligne='**Critère de fin.** Compiler avec `python3 generate_fiche_XX.py`, puis envoyer le PDF via SendUserFile.';
  const rendu=s=>selectionner('fiche-detaillee',{[k]:{texte:'## Workflow\n\nUne règle.\n\n'+s+'\n\nSon exemple.'}},[k]).get(k).join('');
  assert.equal(rendu(ligne),'## Workflow\n\nUne règle.\n\nSon exemple.');
  assert.ok(rendu(ligne+' Une règle nouvelle.').includes('Une règle nouvelle.'));
});
