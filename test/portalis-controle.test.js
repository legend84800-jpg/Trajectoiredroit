const test=require('node:test');
const assert=require('node:assert/strict');
const {dimensionner,consigneVolume}=require('../api/_portalis-volume');
const {choisir}=require('../api/_portalis-exemples');
const {grille,verifier}=require('../api/_portalis-controle');

test('une longue source et une demande ordinaire ne réduisent pas la réponse',()=>{
  const long='Le cours comporte 15 chapitres. '.repeat(820);
  for(const ex of ['cas','commentaire','fiche','dissertation','sujets','fiche-detaillee','fiche-complete']){
    assert.equal(dimensionner(ex,'rediger',long,'Traite ce dossier de 15 pages.'),null);
    assert.equal(consigneVolume(null),'');
    assert.ok(grille(ex,'rediger').length>=3);
    assert.ok(grille(ex,'corriger').some(x=>x.includes('barème')));
  }
  assert.equal(dimensionner('sujets','rediger','','Propose 10 sujets de dissertation'),null);
  assert.equal(dimensionner('cas','rediger','','Résous un cas pratique.'),null);
});
test('une production trop volumineuse garde de la place pour chaque sujet',()=>{
  const lot=Array.from({length:6},(_,i)=>'Sujet '+(i+1)+' : une question.').join('\n');
  assert.equal(dimensionner('cas','rediger',lot,'Traite tous les sujets.').nb,6);
  assert.equal(dimensionner('cas','rediger',lot,'Traite uniquement le premier.'),null);
  assert.equal(dimensionner('cas','rediger',lot,'Réponds au sujet 3'),null);
  assert.equal(dimensionner('cas','rediger','','Résous les six cas pratiques.').parSujet,380);
  assert.equal(dimensionner('sujets','rediger','','Crée 100 sujets.').nb,100);
  assert.ok(dimensionner('dissertation','rediger','','Rédige une réponse de 30 pages.'));
  assert.equal(dimensionner('dissertation','corriger',lot,'Corrige ces copies.').nb,6);
});
test('exemples limités au format et à la matière du dossier',()=>{
  const a={ex:'commentaire',source:'compilation-travail',texte:'Le droit au travail du salarié'};
  const b={...a,source:'compilation-contrats',texte:'Le contrat du salarié'};
  const c={...a,ex:'cas'};
  assert.deepEqual(choisir([a,b,c],'commentaire','licenciement du salarié'),[a]);
  assert.deepEqual(choisir([a,b,c],'commentaire','droit administratif'),[]);
  assert.equal(choisir([a,a,a],'commentaire','salarié').length,1);
});
test('nettoyage local sans toucher aux citations de la copie',()=>{
  const phrase='La chambre commerciale a statué le 26 novembre 2003 (n° 00-10.243) (Légifrance).';
  const texte=phrase+'\n\n'+phrase;
  assert.equal(verifier(texte,{exercice:'fiche'}).texte,'La chambre commerciale a statué le 26 novembre 2003.');
  assert.equal(verifier(texte,{exercice:'fiche',corriger:true}).texte,texte);
  assert.equal(verifier('« '+phrase+' »',{exercice:'fiche'}).texte,'« '+phrase+' »');
  assert.ok(verifier('En droit, la règle est la suivante.',{exercice:'cas'}).alertes.includes('application_non_reperee'));
  assert.throws(()=>verifier('<exemples_tjd>secret',{exercice:'cas'}),/contenu_interne/);
});

test('un plan ne peut pas répéter deux fois un exemple privé entier',()=>{
  const texte='Un exemple de méthode. '.repeat(9);
  assert.throws(()=>verifier(texte,{exercice:'commentaire',exemples:[{texte}]}),/exemple_reproduit/);
});

test('seuil de huit pages de réponse, cible de six pages',()=>{
  for(const ex of ['cas','commentaire','fiche','dissertation','sujets','fiche-detaillee','fiche-complete']){
    const taille=q=>dimensionner(ex,'rediger','',q);
    for(const q of ['Rédige 7 pages','7 pages','Résume ces 8 pages','Analyse le PDF de 8 pages','Rédige 3039 mots','Rédige une réponse à partir du document de 8 pages','Résume ce cours de 30 pages','Rédige le commentaire d’arrêt complet.']){
      assert.equal(taille(q),null,q);
    }
    for(const q of ['8 pages','huit pages','Résume ce document en 8 pages','20 pages','Rédige 3040 mots','Rédige une réponse de huit pages','Fais une fiche de 8 pages','Résume ce cours de 30 pages en 8 pages']){
      assert.equal(taille(q)?.mots,2280,q);
    }
  }
  assert.equal(dimensionner('cas','rediger','','Résous deux cas pratiques.').parSujet,1140);
});
