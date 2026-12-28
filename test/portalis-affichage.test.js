const test=require('node:test');
const assert=require('node:assert/strict');
const {rendreMarkdown,delaiRequete,preparerCopie,copierReponse}=require('../assets/js/portalis.js');

class Noeud {
  constructor(tag,texte=''){this.tag=tag;this.texte=texte;this.children=[];this.style={};}
  append(...enfants){this.children.push(...enfants);}
  replaceChildren(...enfants){this.texte='';this.children=[...enfants];}
  set textContent(texte){this.texte=String(texte);this.children=[];}
  get textContent(){return this.texte+this.children.map(n=>n.textContent).join('');}
  set innerHTML(_){throw new Error('Le texte du modèle ne doit pas être interprété comme du HTML.');}
}
function rendre(texte){
  const parent=new Noeud('div'),doc={createElement:tag=>new Noeud(tag),createTextNode:texte=>new Noeud('#text',texte)};
  rendreMarkdown(parent,texte,doc);return parent;
}
function descendants(noeud){return noeud.children.flatMap(n=>[n,...descendants(n)]);}

test('sépare titres et paragraphes même sans ligne vide et conserve le gras',()=>{
  const p=rendre('# **La règle**\nUne **condition** doit être établie.\nSon application reçoit une explication.\n\n## Application\nLe fait est vérifié.');
  assert.deepEqual(p.children.map(n=>n.tag),['h4','p','h5','p']);
  assert.equal(p.children[0].textContent,'La règle');
  assert.equal(p.children[0].children[0].tag,'strong');
  assert.equal(p.children[1].textContent,'Une condition doit être établie.\nSon application reçoit une explication.');
  assert.equal(p.children[1].children.find(n=>n.tag==='strong').textContent,'condition');
  assert.equal(p.children[3].textContent,'Le fait est vérifié.');
});

test('préserve une liste numérotée, ses sous-conditions et la reprise en prose',()=>{
  const p=rendre('3. Une condition\n   - Un premier indice\n     Une explication de cet indice.\n   - Un autre indice\n4. La condition suivante\n\nLa conclusion découle de ces faits.');
  assert.deepEqual(p.children.map(n=>n.tag),['ol','p']);
  const ol=p.children[0];assert.equal(ol.start,3);assert.equal(ol.children.length,2);
  assert.deepEqual(ol.children.map(n=>n.tag),['li','li']);
  const ul=ol.children[0].children.find(n=>n.tag==='ul');assert.equal(ul.children.length,2);
  assert.equal(ul.children[0].textContent,'Un premier indice\nUne explication de cet indice.');
  assert.equal(ol.children[1].textContent,'La condition suivante');
  assert.equal(p.children[1].textContent,'La conclusion découle de ces faits.');
});
test('les motifs cités forment un bloc distinct dont les mots et les balises restent du texte',()=>{
  const p=rendre('La Cour répond par ces motifs.\n> Une **condition** est recherchée.\n> <script>texte cité</script>\n\nLe raisonnement se poursuit.');
  assert.deepEqual(p.children.map(n=>n.tag),['p','blockquote','p']);
  assert.equal(p.children[1].textContent,'Une condition est recherchée.\n<script>texte cité</script>');
  assert.equal(descendants(p).filter(n=>n.tag==='script').length,0);
  assert.equal(p.children[2].textContent,'Le raisonnement se poursuit.');
  assert.equal(rendre('> Une citation en fin de réponse.').children[0].tag,'blockquote');
});

test('le contenu HTML fourni par le modèle reste du texte jusque dans le gras et les listes',()=>{
  const attaque='<img src=x onerror=alert(1)><script>alert(2)</script>';
  const p=rendre('# '+attaque+'\n\n**'+attaque+'**\n\n- '+attaque+'\n- [ouvrir](javascript:alert(3))');
  const balises=descendants(p).map(n=>n.tag);
  assert(balises.every(t=>['h4','p','strong','ul','li','#text'].includes(t)));
  assert.equal(descendants(p).filter(n=>n.tag==='img'||n.tag==='script'||n.tag==='a').length,0);
  assert(p.textContent.includes(attaque));
  assert(p.textContent.includes('[ouvrir](javascript:alert(3))'));
  assert.equal(p.children.find(n=>n.tag==='p').children[0].textContent,attaque);
});

test('garde les marqueurs incomplets lisibles et remplace entièrement une réponse précédente',()=>{
  const parent=rendre('Ancienne réponse');
  const doc={createElement:tag=>new Noeud(tag),createTextNode:texte=>new Noeud('#text',texte)};
  rendreMarkdown(parent,'Une **citation incomplète\n\n*Une remarque* et `un terme`.',doc);
  assert(!parent.textContent.includes('Ancienne réponse'));
  assert(parent.textContent.includes('**citation incomplète'));
  assert.equal(descendants(parent).find(n=>n.tag==='em').textContent,'Une remarque');
  assert.equal(descendants(parent).find(n=>n.tag==='code').textContent,'un terme');
});

test('accorde 775 secondes à la génération et conserve 115 secondes aux autres actions',()=>{
  assert.equal(delaiRequete({action:'generer'}),775000);
  assert.equal(delaiRequete({action:'generer',exercice:'commentaire-compare'}),775000);
  for(const body of [undefined,null,{}, {action:'importer'},{action:'upload'},{action:'synchroniser'}])assert.equal(delaiRequete(body),115000);
});


test('les sources HTTP et HTTPS deviennent des liens avec une ouverture isolée',()=>{
  const p=rendre('La règle figure sur [Légifrance](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040778).\n\n- [Texte archivé](http://example.com/texte?version=1&article=2)');
  const liens=descendants(p).filter(n=>n.tag==='a');
  assert.equal(liens.length,2);
  assert.equal(liens[0].href,'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040778');
  assert.equal(liens[0].textContent,'Légifrance');
  assert.equal(liens[1].href,'http://example.com/texte?version=1&article=2');
  for(const lien of liens){assert.equal(lien.target,'_blank');assert.equal(lien.rel,'noopener noreferrer');}
});

test('les liens conservent le gras et les URLs avec parenthèses',()=>{
  const p=rendre('**[La décision](https://example.com/arret_(version_2))** et [**Le texte**](https://example.com/a%28b%29).');
  const liens=descendants(p).filter(n=>n.tag==='a');
  assert.equal(liens.length,2);
  assert.equal(p.children[0].children[0].tag,'strong');
  assert.equal(liens[0].href,'https://example.com/arret_(version_2)');
  assert.equal(liens[1].href,'https://example.com/a%28b%29');
  assert.equal(liens[1].children[0].tag,'strong');
  assert.equal(p.textContent,'La décision et Le texte.');
});

test('les protocoles actifs, les URLs relatives et les credentials restent du texte',()=>{
  const attaques=[
    '[ouvrir](javascript:alert(1))','[ouvrir](JaVaScRiPt:alert(1))',
    '[ouvrir](data:text/html,<script>alert(1)</script>)','[ouvrir](//example.com)',
    '[ouvrir](/api/generer)','[ouvrir](https://user:secret@example.com)',
    '[ouvrir](https://user@example.com)','[ouvrir](https://example.com\\@evil.example)',
    '[ouvrir](https:\n//example.com)','[ouvrir](https://example.com/\u0000attaque)'
  ];
  for(const attaque of attaques){
    const p=rendre(attaque);
    assert.equal(descendants(p).filter(n=>n.tag==='a').length,0,attaque);
    assert.equal(p.textContent,attaque);
  }
});

test('le libellé HTML malveillant reste du texte et les crochets échappés sont lisibles',()=>{
  const attaque='<img src=x onerror=alert(1)><script>alert(2)</script>';
  const p=rendre('['+attaque+'](https://example.com/?a=%22onclick%3Dalert%281%29) et [Titre \\[version 2\\]](https://example.com/texte).');
  const liens=descendants(p).filter(n=>n.tag==='a');
  assert.equal(liens.length,2);
  assert.equal(liens[0].textContent,attaque);
  assert.equal(liens[1].textContent,'Titre [version 2]');
  assert.equal(descendants(p).filter(n=>n.tag==='img'||n.tag==='script').length,0);
  assert.equal(liens[0].href,'https://example.com/?a=%22onclick%3Dalert%281%29');
});

test('le code inline conserve un lien littéral et un lien incomplet reste lisible',()=>{
  const p=rendre('`[Légifrance](https://www.legifrance.gouv.fr)` et [lien incomplet](https://example.com/arret_(suite).');
  assert.equal(descendants(p).filter(n=>n.tag==='a').length,0);
  assert.equal(descendants(p).find(n=>n.tag==='code').textContent,'[Légifrance](https://www.legifrance.gouv.fr)');
  assert.ok(p.textContent.endsWith('[lien incomplet](https://example.com/arret_(suite).'));
});


test('le titre échappé par le serveur conserve exactement sa ponctuation comme texte',()=>{
  const titre=String.raw`Article 1880 \(version en vigueur\) & <repère> \*littéral\* \[annexe\]`;
  const p=rendre('['+titre+'](https://www.legifrance.gouv.fr/texte)');
  const lien=descendants(p).find(n=>n.tag==='a');
  assert.ok(lien);
  assert.equal(lien.textContent,'Article 1880 (version en vigueur) & <repère> *littéral* [annexe]');
  assert.equal(descendants(lien).filter(n=>['em','strong','code','img','script','a'].includes(n.tag)).length,0);
});

test('les échappements Markdown restent littéraux avant les autres marqueurs',()=>{
  const p=rendre(String.raw`\*littéral\* et \[texte\](https://example.com) puis [**gras volontaire**](https://example.com/texte).`);
  assert.equal(p.textContent,'*littéral* et [texte](https://example.com) puis gras volontaire.');
  const liens=descendants(p).filter(n=>n.tag==='a');
  assert.equal(liens.length,1);
  assert.equal(liens[0].children[0].tag,'strong');
});

const REPONSE='## I. La **règle** stricte\n\nUne *idée* & <b>un</b> fait.\nSuite.\n\n2. Condition\n   a. Indice\n3. Autre\n\n> Motif\n\n[Source](https://example.com/a?b=1&c=2)';
test('la copie met les titres en gras et retire les signes Markdown',()=>{
  const {html,texte}=preparerCopie(REPONSE);
  assert.match(html,/<p style="[^"]+"><b>I\. La <strong>règle<\/strong> stricte<\/b><\/p>/);
  assert.match(html,/<em>idée<\/em> &amp; &lt;b&gt;un&lt;\/b&gt; fait\.<br>Suite\./);
  assert.match(html,/<ol type="1" start="2"><li>Condition<ol type="a" start="1"><li>Indice<\/li><\/ol><\/li><li>Autre<\/li><\/ol>/);
  assert.match(html,/href="https:\/\/example\.com\/a\?b=1&amp;c=2"/);
  assert.equal(texte,'I. La règle stricte\n\nUne idée & <b>un</b> fait.\nSuite.\n\n2. Condition\n   a. Indice\n3. Autre\n\nMotif\n\nSource (https://example.com/a?b=1&c=2)');
});
test('la copie fournit le texte simple si le format riche est absent ou refusé',async()=>{
  class Item{constructor(formats){this.formats=formats;}}
  let recu,simple;
  await copierReponse(REPONSE,{write:async([i])=>{recu=i;},writeText:async()=>assert.fail()},Item);
  assert.deepEqual(Object.keys(recu.formats),['text/html','text/plain']);
  for(const [presse,type] of [[{write:async()=>{throw Error('refus');},writeText:async t=>{simple=t;}},Item],[{writeText:async t=>{simple=t;}},undefined]]){
    simple='';await copierReponse(REPONSE,presse,type);assert.match(simple,/^I\. La règle stricte/);
  }
});

test('la copie ne laisse aucun signe Markdown, même dans une mise en forme rare',()=>{
  for(const [source,attendu] of [
    ['##Titre collé','Titre collé'],['    ## Titre en retrait','Titre en retrait'],['- ## Titre en puce','- Titre en puce'],['> ### Titre cité','Titre cité'],
    ['***gras italique***','gras italique'],['**gras *italique* dedans**','gras italique dedans'],['**gras *final***','gras final'],['**gras sur\ndeux lignes**','gras sur\ndeux lignes'],
    ['__gras__ et _italique_','gras et italique'],['Avant\n\n---\n\nAprès','Avant\n\nAprès'],['| Règle | Effet |\n|:--|---|\n| **Nullité** | Rétroactif |\n\nSuite','Règle\tEffet\nNullité\tRétroactif\n\nSuite'],
    ['```\nbloc\n```','bloc'],['~~barré~~','barré'],['Un<br>deux','Un\ndeux'],
    ['5 * 3 * 2','5 * 3 * 2'],['https://example.com/a_b_c','https://example.com/a_b_c'],['**A** puis **B**','A puis B'],
  ])assert.equal(preparerCopie(source).texte,attendu);
  assert.match(preparerCopie('| Règle | Effet |\n|---|---|\n| Nullité | Rétroactif |').html,/<table[^>]*><tr><th>Règle<\/th><th>Effet<\/th><\/tr><tr><td>Nullité<\/td><td>Rétroactif<\/td><\/tr><\/table>/);
});
