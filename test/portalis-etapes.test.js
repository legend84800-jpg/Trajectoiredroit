const test=require('node:test');
const assert=require('node:assert/strict');
const {indexer,verifierArret,etapes}=require('../api/_portalis-etapes');
const {preparerLecture,relireEtVerifier}=require('../api/_portalis-redaction');
const {serialiserTexte,bibliographie}=require('../api/_portalis-web');

test('les citations proviennent du thème, avec attribution, sans choix par défaut',()=>{
  const chercher=indexer([['Les pourparlers','Extrait','Auteur','Ouvrage','fiche',7],['Les servitudes','Autre','Autre','Livre','biens',2]]);
  assert.deepEqual(chercher('rupture des pourparlers').map(c=>[c.auteur,c.page]),[['Auteur',7]]);
  assert.deepEqual(chercher('La Cour de cassation'),[]);
});
test('les références identiques sur deux fragments ne coupent plus la phrase',()=>{
  const url='https://www.legifrance.gouv.fr/juri/id/JURITEXT000007049778';
  const citation={type:'web_search_result_location',title:'France, Cour de cassation, Chambre commerciale, 26 novembre 2003, 00-10243 - Légifrance',url};
  const texte=serialiserTexte([{type:'text',text:'La Cour',citations:[citation]},{type:'text',text:' rejette les pourvois.',citations:[{...citation,url:url+'?page=1'}]}]);
  assert.equal(texte,'La Cour rejette les pourvois.\n\n## Sources\n\n- [Cour de cassation, Chambre commerciale, 26 novembre 2003]('+url+')');
  assert.equal(bibliographie([{titre:'doublon',url}],[{url}]),'');
});
test('le contrôle retrouve les étapes manquantes et respecte les demandes partielles',()=>{
  const opts={exercice:'commentaire',question:'',sujet:'Il fait grief. REJETTE les pourvois'};
  const texte='En l’espèce, les vendeurs ont négocié.\nIls soutiennent le contraire.\nEst-ce possible ? La Cour rejette les deux pourvois.\n'+['I','A','B','II','A','B'].map(n=>'## '+n+'. Titre\nDéveloppement.').join('\n');
  assert.equal(verifierArret(texte,opts),'');
  for(const omission of ['En l’espèce','soutiennent','?','rejette les deux pourvois','## A.','## II.']){
    assert.ok(verifierArret(texte.replace(omission,''),opts),omission);
  }
  assert.equal(verifierArret('Une introduction.',{...opts,question:'Rédige uniquement l’introduction.'}),'');
});
test('la lecture ne perd aucun paragraphe et exige toutes les étapes',()=>{
  const l=preparerLecture('Premier.\n\nSecond.',['une','deux']);
  const r={etape1:'a',etape2:'b',paragraphes:[{indice:2,texte:'Modifié.'}]};
  assert.equal(l.assembler(JSON.stringify(r)),'Premier.\n\nModifié.');
  for(const defaut of [{etape1:''},{etape2:undefined},{paragraphes:[...r.paragraphes,...r.paragraphes]},{paragraphes:[{indice:1,texte:'abc'}]}])
    assert.equal(l.assembler(JSON.stringify({...r,...defaut})),'');
});
test('la relecture par étapes contrôle le résultat assemblé et reprend intégralement un rapport incomplet',async()=>{
  const reponse='Premier.\n\n'+'Second. '.repeat(330);
  for(const invalide of [true,false]){
    const controles=[];let appels=0;
    const fin=reponse.replace('Premier.','Rectifié.');
    const resultat=await relireEtVerifier(async(_,payload)=>{
      appels++;
      if(appels===1)assert.ok(payload.output_config.format.schema.required.includes('etape4'));
      const texte=appels>1?fin:JSON.stringify({etape1:'a',etape2:'b',etape3:'c',etape4:invalide?'':'d',paragraphes:[{indice:0,texte:'Rectifié.'}]});
      return {stop_reason:'end_turn',usage:{input_tokens:10,output_tokens:5},content:[{type:'text',text:texte}]};
    },{reponse,dossier:'',style:'',etapes:etapes('cas',false)},async t=>{controles.push(t);return {valide:true};});
    assert.equal(appels,invalide?2:1);
    assert.equal(resultat.reponse.trim(),fin.trim());
    assert.deepEqual(controles,[reponse.trim(),fin.trim()]);
  }
});

test('plan seul du commentaire, sans modifier une correction ni un plan détaillé',()=>{
  const complet=etapes('commentaire',false);
  assert.match(complet.join(' '),/au moins deux connaissances vérifiées par sous-partie/);
  assert.match(complet.join(' '),/« dans cet arrêt »/);
  assert.match(etapes('commentaire',false,'Donne uniquement le plan.').at(-1),/six intitulés/);
  assert.deepEqual(etapes('commentaire',false,'Juste le plan détaillé'),complet);
  assert.deepEqual(etapes('commentaire',true,'Juste le plan'),etapes('commentaire',true));
});

test('isoler les six titres dans leur ordre sans couper un plan incomplet',()=>{
  const {extrairePlan}=require('../api/_portalis-etapes');
  const texte='Préambule\nI. Un\nA. Deux\nB. Trois\nII. Quatre\nA. Cinq\nB. Six\nConclusion';
  assert.equal(extrairePlan(texte),'## I. Un\n\n### A. Deux\n\n### B. Trois\n\n## II. Quatre\n\n### A. Cinq\n\n### B. Six');
  assert.equal(extrairePlan('I. Seul'),'I. Seul');
});

test('le commentaire retrouve ses six titres sans réécrire les motifs',()=>{
  const {reparerCommentaire}=require('../api/_portalis-etapes');
  const opts={exercice:'commentaire',question:'',sujet:'Cour de cassation. Il fait grief.'};
  const intro='**Faits :** En l’espèce, [le salarié](https://example.org) conteste la rupture.\nLa rupture est-elle valable ?\nLa Cour répond par la négative (n° 22-19.584).';
  const titres=['I','A','B','II','A','B'].map(n=>'**'+n+') Titre**\nDéveloppement.');
  const brut=[intro,...titres].join('\n\n');
  assert.ok(verifierArret(brut,opts));
  const rendu=reparerCommentaire(brut);
  assert.match(rendu,/^En l’espèce, le salarié/);
  assert.match(rendu,/## II\. Titre/);
  assert.equal(reparerCommentaire(rendu),rendu);
  assert.equal(verifierArret(rendu,opts),'');
  const citation='« La Cour statue (n° 22-19.584). »';
  assert.equal(reparerCommentaire(citation),citation);
  for(const [manque,code] of [['conteste','arguments'],['?','question'],['En l’espèce','faits'],['## II.','titres'],['Développement.','vide_I']]){
    const motifs=[];
    assert.ok(verifierArret(rendu.replace(manque,''),{...opts,motifs}));
    assert.deepEqual(motifs,[code]);
  }
});

test('les titres de deux commentaires sont remis en forme séparément',()=>{
  const {reparerCommentaire}=require('../api/_portalis-etapes');
  const plan=['I','A','B','II','A','B'].map((n,i)=>'**'+n+') Partie '+i+'**\nTexte '+i+'.').join('\n\n');
  const sujet='## Commentaire 1\n\n'+plan+'\n\n## Commentaire 2\n\n'+plan;
  const rendu=reparerCommentaire(sujet);
  assert.deepEqual(rendu.match(/^#{2,3} [IAB]+\./gm),Array(2).fill(['## I.','### A.','### B.','## II.','### A.','### B.']).flat());
  assert.equal(reparerCommentaire(rendu),rendu);
  const incomplet=plan.replace('**B) Partie 5**','');
  assert.equal(reparerCommentaire(sujet.replace(/## Commentaire 2[\s\S]+/,'## Commentaire 2\n\n'+incomplet)),
    rendu.split('## Commentaire 2')[0]+'## Commentaire 2\n\n'+incomplet);
});

test('la dissertation retrouve ses titres sans inventer une introduction ou une sous-partie',()=>{
  const {normaliserPlans}=require('../api/_portalis-etapes');
  const {verifierPlanDissertation}=require('../api/_portalis-generation');
  const brut='**Introduction**\nDébut.\n**I. Titre**\nA) Un\nPremier.\nB) Deux\nDeuxième.\nII. Titre\nA. Trois\nTroisième.\nB. Quatre\nQuatrième.';
  const rendu=normaliserPlans(brut,true);
  assert.equal(verifierPlanDissertation(rendu),'');
  assert.equal(normaliserPlans(rendu,true),rendu);
  assert.equal(normaliserPlans(rendu.replace('A. Un','A. La **règle**'),true),rendu.replace('A. Un','A. La **règle**'));
  for(const absence of ['**Introduction**','B. Quatre']){
    const incomplet=brut.replace(absence,'');
    assert.equal(normaliserPlans(incomplet,true),incomplet);
  }
  assert.ok(verifierPlanDissertation(normaliserPlans(brut.replace('Quatrième.',''),true)));
});
