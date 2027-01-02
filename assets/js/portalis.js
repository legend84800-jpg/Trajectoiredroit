(function(){
  'use strict';
  function delaiRequete(body){return body?.action==='generer'?775000:115000;}
  const DUREE_PDF=60*60*1000;
  const MESSAGE_PDF_EXPIRE='Il faut remplacer ou retirer les PDF expirés avant de lancer la réponse.';
  const estCreation=mode=>mode==='creer-fiche'||mode==='creer-sujets';
  function volumeDemande({mode='rediger',texte='',copie='',question='',documents=[]}){
    const corriger=mode==='corriger',docs=documents.filter(d=>corriger||d.role!=='copie');
    const sujet=texte.trim().length+docs.filter(d=>d.role!=='copie').reduce((n,d)=>n+d.caracteres,0);
    const travail=corriger?copie.trim().length+docs.filter(d=>d.role==='copie').reduce((n,d)=>n+d.caracteres,0):0;
    const sujetComplet=corriger?sujet>=20:estCreation(mode)?sujet>=3:sujet+question.trim().length>=20;
    return {chars:sujet+travail+question.trim().length,pages:Math.ceil((texte.trim().length+(corriger?copie.trim().length:0))/4000)+docs.reduce((n,d)=>n+d.pages,0),complet:sujetComplet&&(!corriger||travail>=20)};
  }
  function construireDemande({demandeId,mode='rediger',exercice,texte,copie,question,documents=[]}){
    return {action:'generer',demandeId,mode:estCreation(mode)?'rediger':mode,exercice,texte,question,documents:documents.filter(d=>d.role!=='copie').map(d=>d.id),
      ...(mode==='corriger'?{copie,documentsCopie:documents.filter(d=>d.role==='copie').map(d=>d.id)}:{})};
  }
  function lireLien(text,debut){
    let position=debut+1,titre='',adresse='',profondeur=1;
    while(position<text.length&&text[position]!==']'&&text[position]!=='\n'){
      if(text[position]==='\\'&&/[\\`*_{}\[\]()!#+\-.>|]/.test(text[position+1]||'')){
        titre+=text.slice(position,position+2);position+=2;continue;
      }
      titre+=text[position++];
    }
    if(text.slice(position,position+2)!=='](')return null;
    position+=2;
    while(position<text.length&&profondeur){
      const caractere=text[position++];
      if(/[\s\u0000-\u001f\u007f<>\\]/.test(caractere))return null;
      if(caractere==='(')profondeur++;
      if(caractere===')'){profondeur--;if(!profondeur)break;}
      adresse+=caractere;
    }
    if(profondeur||!/^https?:\/\//i.test(adresse))return null;
    try{
      const url=new URL(adresse);
      if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password)return null;
      return {titre,adresse:url.href,fin:position};
    }catch(_){return null;}
  }
  function texteInline(parent,text,doc,liens=true){
    text=text.replace(/<br\s*\/?>/gi,'\n');
    const marqueurs=/\\([\\`*_{}\[\]()!#+\-.>|~])|\*\*\*([^*\s](?:[^*\n]*[^*\s])?)\*\*\*|\*\*(?=\S)((?:[^*]|\*(?!\*))*?[^\s*]\*?)\*\*|\*([^*\s](?:[^*\n]*[^*\s])?)\*|`([^`\n]+)`|\[|__([^_\s](?:[^_\n]*[^_\s])?)__(?![A-Za-zÀ-ÿ0-9_])|_([^_\s](?:[^_\n]*[^_\s])?)_(?![A-Za-zÀ-ÿ0-9_])|~~([^~\n]+)~~/g;
    let debut=0,match;
    while((match=marqueurs.exec(text))){
      if(match.index>debut)parent.append(doc.createTextNode(text.slice(debut,match.index)));
      if(match[1]!==undefined)parent.append(doc.createTextNode(match[1]));
      else if(match[0]==='['){
        const lien=liens&&lireLien(text,match.index);
        if(lien){
          const node=doc.createElement('a');node.href=lien.adresse;node.target='_blank';node.rel='noopener noreferrer';
          texteInline(node,lien.titre,doc,false);parent.append(node);marqueurs.lastIndex=lien.fin;
        }else parent.append(doc.createTextNode('['));
      }else if(match[0][0]==='_'&&/[A-Za-zÀ-ÿ0-9_]/.test(text[match.index-1]||'')){
        // Le tiret bas d'une adresse ou d'un nom de fichier reste du texte.
        parent.append(doc.createTextNode(match[0]));
      }else if(match[2]!==undefined){
        const node=doc.createElement('strong'),em=doc.createElement('em');
        texteInline(em,match[2],doc,liens);node.append(em);parent.append(node);
      }else{
        const node=doc.createElement((match[3]??match[6])!==undefined?'strong':(match[4]??match[7])!==undefined?'em':match[8]!==undefined?'del':'code');
        const contenu=match[3]??match[6]??match[4]??match[7]??match[8]??match[5];
        if(match[5]!==undefined)node.textContent=contenu;
        else texteInline(node,contenu,doc,liens);
        parent.append(node);
      }
      debut=marqueurs.lastIndex;
    }
    if(debut<text.length)parent.append(doc.createTextNode(text.slice(debut)));
  }
  function decrirePuce(ligne,listes){
    const puce=ligne.match(/^([ \t]*)([-+*▪]|\d+[.)]|[a-z]+\.)[ \t]+(.+)$/);
    if(!puce)return null;
    const retrait=puce[1].replace(/\t/g,'    ').length;
    const repere=puce[2];
    const parent=listes.findLast(liste=>liste.retrait<retrait);
    const contenu=puce[3];
    if(/^\d/.test(repere))return {retrait,contenu,format:'1',debut:parseInt(repere,10)};
    if(/^[-+*]$/.test(repere))return {retrait,contenu,format:'puce'};
    if(repere==='▪')return {retrait,contenu,format:'carre'};
    if(parent?.format==='1'&&/^[a-z]\.$/.test(repere))
      return {retrait,contenu,format:'a',debut:repere.charCodeAt(0)-96};
    if(parent?.format==='a'&&/^[ivxlcdm]+\.$/.test(repere)){
      const valeurs={i:1,v:5,x:10,l:50,c:100,d:500,m:1000};
      const signes=repere.slice(0,-1).split('').map(lettre=>valeurs[lettre]);
      const debut=signes.reduce((total,valeur,i)=>total+(valeur<signes[i+1]?-valeur:valeur),0);
      return {retrait,contenu,format:'i',debut};
    }
    return null;
  }
  // Un titre placé dans une puce ou une citation devient du gras.
  function titreEnGras(ligne){
    return ligne.replace(/^\s*#{1,6}\s+(.+?)\s*#*$/,(_,titre)=>'**'+titre.replace(/\*\*/g,'')+'**');
  }
  function cellules(ligne){
    return ligne.trim().replace(/\\\|/g,'\u0000').replace(/^\||\|$/g,'').split('|').map(c=>c.replace(/\u0000/g,'|').trim());
  }
  function rendreMarkdown(parent,text,doc){
    parent.replaceChildren();
    let paragraphe=[],listes=[],citation=[];
    const fiche=/^#{2,3} I\. /m.test(text)&&/^#{3,4} A\. /m.test(text);
    function finirParagraphe(){
      if(!paragraphe.length)return;
      const p=doc.createElement('p');p.style.whiteSpace='pre-line';texteInline(p,paragraphe.join('\n'),doc);parent.append(p);paragraphe=[];
    }
    function finirCitation(){
      if(!citation.length)return;
      const bloc=doc.createElement('blockquote');texteInline(bloc,citation.join('\n'),doc);parent.append(bloc);citation=[];
    }
    const lignes=String(text).replace(/\r\n?/g,'\n').split('\n');
    for(let i=0;i<lignes.length;i++){
      const ligne=lignes[i];
      if(/^\s*```/.test(ligne))continue;
      const extrait=ligne.match(/^ {0,3}>\s?(.*)$/);
      if(extrait){finirParagraphe();listes=[];citation.push(titreEnGras(extrait[1]));continue;}
      finirCitation();
      if(!ligne.trim()){finirParagraphe();continue;}
      if(/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(ligne)){finirParagraphe();listes=[];parent.append(doc.createElement('hr'));continue;}
      const separateur=lignes[i+1]||'';
      if(ligne.includes('|')&&separateur.includes('|')&&/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(separateur)){
        finirParagraphe();listes=[];
        const table=doc.createElement('table');
        for(let j=i;j<lignes.length&&lignes[j].includes('|');j++){
          i=j;
          if(lignes[j]===separateur)continue;
          const tr=doc.createElement('tr');
          for(const contenu of cellules(lignes[j])){
            const cellule=doc.createElement(table.premiere?'td':'th');cellule.style.whiteSpace='pre-line';texteInline(cellule,contenu,doc);tr.append(cellule);
          }
          table.premiere=true;table.append(tr);
        }
        parent.append(table);continue;
      }
      const titre=ligne.match(/^\s*(#{1,6})\s+(.+?)\s*#*$/)||ligne.match(/^\s*(#{2,6})([^#\s].*?)\s*#*$/);
      if(titre){
        finirParagraphe();listes=[];
        const h=doc.createElement('h'+Math.min(6,titre[1].length+3));texteInline(h,titre[2],doc);parent.append(h);continue;
      }
      const puce=decrirePuce(ligne,listes);
      if(puce){
        finirParagraphe();
        const {retrait,format,debut}=puce,contenu=titreEnGras(puce.contenu);
        while(listes.length&&retrait<listes[listes.length-1].retrait)listes.pop();
        if(listes.length&&retrait===listes[listes.length-1].retrait&&format!==listes[listes.length-1].format)listes.pop();
        let liste=listes[listes.length-1];
        if(!liste||retrait>liste.retrait){
          const ordonnee=debut!==undefined;
          const node=doc.createElement(ordonnee?'ol':'ul');
          if(ordonnee){node.type=format;node.start=debut;}
          if(fiche&&(ordonnee||format==='carre'))node.className='conditions-fiche';
          if(format==='carre')node.style.listStyleType='square';
          const support=liste?.dernier||parent;
          support.append(node);liste={node,retrait,format,dernier:null};listes.push(liste);
        }
        const li=doc.createElement('li');li.style.whiteSpace='pre-line';texteInline(li,contenu,doc);liste.node.append(li);liste.dernier=li;continue;
      }
      const retrait=ligne.match(/^\s*/)[0].replace(/\t/g,'    ').length,liste=listes[listes.length-1];
      if(liste&&retrait>liste.retrait){texteInline(liste.dernier,'\n'+ligne.trim(),doc);continue;}
      listes=[];paragraphe.push(ligne);
    }
    finirParagraphe();finirCitation();
  }
  // Préparer la copie vers Word, Pages ou Google Docs sans les signes Markdown.
  function preparerCopie(text){
    const noeud=(tag,contenu='')=>({tag,contenu,enfants:[],style:{},
      append(...n){this.enfants.push(...n);},replaceChildren(...n){this.enfants=n;},
      set textContent(t){this.enfants=[noeud('#text',String(t))];}});
    const racine=noeud('div');
    rendreMarkdown(racine,text,{createElement:tag=>noeud(tag),createTextNode:t=>noeud('#text',t)});
    const echapper=t=>t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const tailles={h4:16,h5:14,h6:12};
    function html(n){
      if(n.tag==='hr')return '';
      if(n.tag==='#text')return echapper(n.contenu).replace(/\n/g,'<br>');
      const dedans=n.enfants.map(html).join('');
      if(tailles[n.tag])return '<p style="margin:14pt 0 6pt;font-size:'+tailles[n.tag]+'pt"><b>'+dedans+'</b></p>';
      if(n.tag==='p')return '<p style="margin:0 0 8pt">'+dedans+'</p>';
      if(n.tag==='blockquote')return '<blockquote style="margin:0 0 8pt 24pt">'+dedans+'</blockquote>';
      if(n.tag==='a')return '<a href="'+echapper(n.href)+'">'+dedans+'</a>';
      if(n.tag==='ol')return '<ol type="'+n.type+'" start="'+n.start+'">'+dedans+'</ol>';
      if(n.tag==='ul')return '<ul'+(n.style.listStyleType?' style="list-style-type:square"':'')+'>'+dedans+'</ul>';
      if(n.tag==='table')return '<table border="1" cellpadding="5" style="border-collapse:collapse;margin:0 0 8pt">'+dedans+'</table>';
      return '<'+n.tag+'>'+dedans+'</'+n.tag+'>';
    }
    function repere(liste,index){
      if(liste.tag==='ul')return liste.style.listStyleType?'▪':'-';
      let rang=liste.start+index;
      if(liste.type==='a')return String.fromCharCode(96+rang)+'.';
      if(liste.type!=='i')return rang+'.';
      let romain='';
      for(const [valeur,signe] of [[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']])while(rang>=valeur){romain+=signe;rang-=valeur;}
      return romain+'.';
    }
    function brut(n,retrait=''){
      if(n.tag==='#text')return n.contenu;
      if(n.tag==='table')return n.enfants.map(tr=>tr.enfants.map(c=>brut(c).replace(/\n/g,' ')).join('\t')).join('\n');
      if(n.tag==='ol'||n.tag==='ul')return n.enfants.map((li,i)=>retrait+repere(n,i)+' '+li.enfants.map(e=>
        e.tag==='ol'||e.tag==='ul'?'\n'+brut(e,retrait+'   '):brut(e)).join('')).join('\n');
      const contenu=n.enfants.map(e=>brut(e)).join('');
      return n.tag==='a'&&contenu!==n.href?contenu+' ('+n.href+')':contenu;
    }
    return {html:'<div style="font-family:\'Times New Roman\',serif;font-size:12pt">'+racine.enfants.map(html).join('')+'</div>',
      texte:racine.enfants.filter(n=>n.tag!=='hr').map(n=>brut(n)).join('\n\n')};
  }
  async function copierReponse(text,presse,Item){
    const {html,texte}=preparerCopie(text);
    if(Item&&presse.write)try{
      await presse.write([new Item({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob([texte],{type:'text/plain'})})]);
      return;
    }catch(_){/* Le navigateur peut refuser le texte mis en forme. */}
    await presse.writeText(texte);
  }
  if(typeof module==='object'&&module.exports){module.exports={preparerCopie,copierReponse,rendreMarkdown,delaiRequete,volumeDemande,construireDemande};return;}
  const $=id=>document.getElementById(id);
  const euros=cents=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:2}).format(cents/100);
  const tarifMensuel=cents=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:0}).format(cents/100);
  const sessionKey='sb-ksqkhktcdgwrmzfcfjoe-auth-token';
  const memory={};
  function storage(){try{return localStorage.getItem('tjd-compte-rester-connecte')==='1'?localStorage:sessionStorage;}catch(_){return null;}}
  const adapter={
    getItem:key=>{try{return memory[key]||storage()?.getItem(key)||null;}catch(_){return memory[key]||null;}},
    setItem:(key,value)=>{try{const target=storage();if(!target)throw new Error('stockage');target.setItem(key,value);delete memory[key];}catch(_){memory[key]=value;}},
    removeItem:key=>{delete memory[key];try{localStorage.removeItem(key);sessionStorage.removeItem(key);}catch(_){}}
  };
  try{if(localStorage.getItem('tjd-compte-rester-connecte')!=='1')localStorage.removeItem(sessionKey);}catch(_){}
  const sb=window.supabase?.createClient('https://ksqkhktcdgwrmzfcfjoe.supabase.co','sb_publishable_Ahl2DDtcburQJZl1h2NHZQ_5eKh-isk',
    {auth:{storage:adapter,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  let session=null,userId=null,epoch=0,config=null,state=null,selected=null,documents=[],answer='',working=false,importing=false,compteurEnAttente=false;
  const nomsFormules=Object.freeze({portalis:'Classique',classique:'Expert',pro:'Élite'});
  const paramsInitiaux=new URLSearchParams(location.search);
  const sessionStripe=paramsInitiaux.get('session_id');
  let paiementEnRetour=/^cs_(live|test)_[a-zA-Z0-9]+$/.test(sessionStripe||'')?sessionStripe:null;
  let carteEnRetour=/^cs_(live|test)_[a-zA-Z0-9]+$/.test(paramsInitiaux.get('carte')||'')?paramsInitiaux.get('carte'):null;
  let recapEssai=null,contrat=null,gestion=null,verification=false,gestionEnCours=false,actualisation;
  const dateEssai=valeur=>new Date(valeur).toLocaleString('fr-FR',{dateStyle:'long',timeStyle:'short',timeZone:'Europe/Paris'});
  let formuleInitiale=paramsInitiaux.get('formule'),compteCharge=false,boutonPaiement=null;
  let pdfARemplacer=null,alerteExpiration;
  const retraitsEnCours=new Set();
  const exercices=[...document.querySelectorAll('input[name="exercice"]')];
  const exerciceCourant=()=>exercices.find(choix=>choix.checked);
  const compterReponses=n=>`${n} réponse${n>1?'s':''}`;
  const compterJetons=n=>`${n.toLocaleString('fr-FR')} jeton${n>1?'s':''}`;
  const modes={rediger:'modeRediger',corriger:'modeCorriger','creer-fiche':'modeFiche','creer-sujets':'modeSujets'};
  const modeCourant=()=>Object.keys(modes).find(mode=>$(modes[mode]).checked)||'rediger';
  const exerciceDemande=()=>{
    const mode=modeCourant();
    if(mode==='creer-fiche')return $('formatComplet').checked?'fiche-complete':'fiche-detaillee';
    return mode==='creer-sujets'?'sujets':exerciceCourant().value;
  };
  const controllers=new Set();
  function message(id,text,error=false){const el=$(id);el.textContent=text||'';el.hidden=!text;el.classList.toggle('error',error);}
  async function api(path,body){
    const controller=new AbortController();if(!path.includes('action=configuration'))controllers.add(controller);
    const timer=setTimeout(()=>controller.abort(),delaiRequete(body));
    try{
      const response=await fetch(path,{method:body?'POST':'GET',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',...(session?{Authorization:`Bearer ${session.access_token}`}:{})},
        ...(body?{body:JSON.stringify(body)}:{})});
      const data=await response.json();
      if(!response.ok)throw Object.assign(new Error(data.erreur||'La demande a échoué.'),{code:data.code});
      return data;
    }finally{clearTimeout(timer);controllers.delete(controller);}
  }
  const essaiDisponible=()=>!!config?.essai && !state?.actif && (!session||state?.essaiPossible===true) && !codeEnqueteActif();
  const peutGenerer=()=>state?.actif && (state.restant>0||(!state.essai&&state.recharges>0));
  function afficherSolde(){
    const jauge=$('jaugeJetons'),recharge=$('soldeRecharge'),quota=$('quota');
    const enJetons=state?.actif&&state.unite==='jetons'&&!compteurEnAttente;
    jauge.hidden=!enJetons;
    recharge.hidden=!enJetons;
    if(!state?.formule)return;
    if(compteurEnAttente){
      quota.textContent='Le compteur doit être actualisé. Recharge la page pour le vérifier.';
    }else if(!state.actif){
      quota.textContent='Abonnement inactif';
    }else if(state.essai){
      quota.textContent=state.restant?`Il te reste ${compterReponses(state.restant)} sur 5.`:'Tes 5 réponses gratuites ont été utilisées.';
    }else if(enJetons){
      const {restant,quota:total}=state;
      const proportion=100*restant/total;
      const pourcentage=proportion>0&&proportion<0.1?'< 0,1 %'
        :proportion>99.9&&proportion<100?'> 99,9 %'
        :`${proportion.toLocaleString('fr-FR',{maximumFractionDigits:1})} %`;
      jauge.style.setProperty('--solde',`${proportion}%`);
      jauge.textContent=pourcentage;
      jauge.setAttribute('aria-valuemax',total);
      jauge.setAttribute('aria-valuenow',restant);
      quota.textContent=`Il te reste ${compterJetons(restant)} sur ${total.toLocaleString('fr-FR')} ce mois-ci.`;
      const pourcentageLu=pourcentage.replace('<','moins de').replace('>','plus de');
      jauge.setAttribute('aria-valuetext',`${quota.textContent} Il reste ${pourcentageLu} du total.`);
      recharge.textContent=state.recharges?`Tu as aussi ${compterReponses(state.recharges)} en recharge.`:'Tu n’as pas de recharge.';
    }else{
      quota.textContent=`Il te reste ${compterReponses(state.restant)} dans ton abonnement et ${compterReponses(state.recharges)} dans tes recharges.`;
    }
  }
  function renderState(){
    const actif=!!state?.actif;
    const essai=essaiDisponible();
    const enEssai=actif&&!!state.essai;
    $('offreEssai').textContent=essai?'0 € aujourd’hui · Carte bancaire requise':enEssai?'Ton essai est en cours.':'Les abonnements mensuels';
    $('promoDirecte').hidden=actif||!codeEnqueteActif();
    document.querySelectorAll('[data-essai]').forEach(element=>element.hidden=!essai);
    $('formules')?.toggleAttribute?.('data-tjd-portalis-abonne', actif);
    const connexion=$('connexion');
    connexion.hidden=!!session;
    connexion.href='mon-compte.html?retour=portalis'+(paiementEnRetour?`&session_id=${encodeURIComponent(paiementEnRetour)}`:carteEnRetour?`&carte=${encodeURIComponent(carteEnRetour)}`:'');
    connexion.textContent=paiementEnRetour?'Activer mon abonnement':'Me connecter';
    $('retrouverAbonnement').hidden=!session||!state||actif||state.statut==='impaye'||!!carteEnRetour||!!state.commandeEnCours;
    $('abonnement').hidden=!state?.formule;
    afficherSolde();
    $('champs').disabled=!peutGenerer()||working||importing;
    $('choixMode').disabled=working||importing;
    $('choixExercices').disabled=working||importing;
    $('choixFiche').disabled=working||importing;
    $('recharges').hidden=!actif||enEssai;
    $('gerer').hidden=enEssai;
    $('resilierLien').hidden=!!state?.resilieFin;
    $('etat').textContent=!session?(paiementEnRetour?'Connecte-toi avec l’adresse email du paiement. Ton compte sera créé à cette étape si tu n’en as pas encore.':'Choisis une formule pour commencer. Si tu es déjà abonné, connecte-toi à ton espace.'):
      actif?'Ton espace est prêt. Choisis ce que tu veux préparer.':
      state?.statut==='impaye'?'Ton paiement doit être régularisé. Ouvre la gestion de ton abonnement.':'Choisis une formule pour commencer à travailler ton exercice.';
    if(enEssai&&!state.restant)$('etat').textContent=state.resilieFin?'Tu as utilisé tes 5 réponses gratuites.':'Tu as utilisé tes 5 réponses gratuites. Tu pourras continuer dès le premier paiement.';
    if(actif&&!enEssai&&!peutGenerer())$('etat').textContent=state.unite==='jetons'?'Tu as utilisé tous tes jetons du mois. Tu peux ajouter une recharge.':'Tu as utilisé toutes tes réponses du mois. Tu peux ajouter une recharge.';
    if(state?.commandeEnCours)$('etat').textContent='Ton abonnement est en cours de vérification. Actualise ton espace dans un instant.';
    if(!actif&&['essai','actif'].includes(state?.statut))$('etat').textContent='Ton paiement est en cours de vérification. Actualise ton espace dans un instant.';
    if(carteEnRetour&&!session)$('etat').textContent='Connecte-toi pour confirmer ton abonnement.';
    document.querySelectorAll('[data-choisir]').forEach(button=>{
      const code=button.dataset.choisir,plan=config?.formules?.[code],actuelle=actif&&state.formule===code;
      button.disabled=!compteCharge||!!(session&&!state)||!config?.abonnementsOuverts||!plan?.prix||actuelle||button===boutonPaiement||enEssai||!!state?.commandeEnCours||!!recapEssai;
      const action=actif&&plan?.prix>config?.formules?.[state.formule]?.prix?'Passer à':'Choisir';
      button.textContent=actuelle?'Ta formule actuelle':essai?'Essayer gratuitement':`${action} ${nomsFormules[code]}`;
      button.setAttribute?.('aria-label',essai?`Essayer gratuitement ${nomsFormules[code]}`:button.textContent);
    });
    if(state?.formule){
      const plan=config?.formules?.[state.formule];
      $('formuleActive').textContent=nomsFormules[state.formule]||'ExoDroit IA';
      const date=state.renouvellement?new Date(state.renouvellement).toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}):'';
      $('renouvellement').textContent=date?(state.resilieFin?'Accès jusqu’au ':'Prochain renouvellement le ')+date:'';
      if(enEssai){
        $('formuleActive').textContent=`Essai gratuit · ${nomsFormules[state.formule]}`;
        const fin=dateEssai(state.renouvellement);
        $('renouvellement').textContent=state.resilieFin?`Accès jusqu’au ${fin} · Aucun paiement prévu`:`Premier paiement de ${tarifMensuel(plan?.prix)} prévu le ${fin} (heure de Paris).`;
      }
      document.querySelectorAll('[data-recharge]').forEach(button=>{
        const n=Number(button.dataset.recharge),price=plan?.recharges?.[n];
        button.textContent=price?`${n} réponses · ${euros(price)}`:`${n} réponses · tarif à confirmer`;
        button.disabled=!price||working||importing;
      });
    }
    if(selected)afficherChangement(selected,false);
    clearTimeout(actualisation);
    if(enEssai){
      const attente=Date.parse(state.renouvellement)-Date.now();
      if(attente>0)actualisation=setTimeout(actualiserEspace,attente+1000);
    }
  }
  async function actualiserEspace(){
    const current=epoch;
    try{
      const etat=await api('/api/generer');
      if(current!==epoch)return;
      state=etat;renderState();volume();
    }catch(error){if(current===epoch)message('travailMessage',error.message,true);}
  }
  function renderConfig(){
    document.querySelectorAll('[data-price]').forEach(el=>{
      const price=config.formules[el.dataset.price].prix;
      el.textContent=price?tarifMensuel(price):'Tarif à confirmer';el.classList.toggle('awaiting',!price);
    });
    renderState();
  }
  function afficherChangement(code,scroll=true){
    const choix=$('choix'),active=config?.formules?.[state?.formule];
    if(!state?.actif||!active||state.essai){choix.hidden=true;selected=null;return;}
    selected=code;const plan=config.formules[code];
    choix.hidden=false;$('choixNom').textContent=nomsFormules[code];
    const difference=plan.prix-active.prix;
    const date=state?.renouvellement?new Date(state.renouvellement).toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}):'';
    $('choixDetail').textContent=difference>0?`${euros(difference)} à payer pour la période en cours. La formule coûte ensuite ${euros(plan.prix)} par mois.`:`${euros(plan.prix)} par mois`;
    const solde=state.unite==='jetons'&&difference>0
      ?`Après paiement, il te restera ${compterJetons(plan.jetonsMensuels-state.utilise)} ce mois-ci. Tu gardes tes recharges.`
      :'Tes réponses restantes sont conservées.';
    $('choixCompte').textContent=difference>0?`${solde} ${state.resilieFin?'Ton accès se termine toujours le ': 'Ton prochain renouvellement reste fixé au '}${date}.`:difference===0?'Cette formule est déjà active sur ton compte.':'Contacte Julien pour passer à une formule moins chère.';
    $('payer').textContent=difference>0?`Payer ${euros(difference)} et changer de formule`:'Continuer vers le paiement';
    $('payer').disabled=!config.abonnementsOuverts||!plan.prix||difference<=0||!!boutonPaiement;
    if(scroll){
      message('paiementMessage','');
      choix.focus({preventScroll:true});
      choix.scrollIntoView({block:'center'});
    }
  }
  function ouvrirFormule(button){
    if(!button||button.disabled||boutonPaiement)return;
    const code=button.dataset.choisir;
    if(state?.actif)afficherChangement(code);
    else if(essaiDisponible()&&!session)location.assign(`mon-compte.html?retour=portalis&formule=${code}`);
    else payment({mode:'subscription',formule:code,...(essaiDisponible()?{essai:true}:{})},button);
  }
  function ouvrirFormuleInitiale(){
    if(!formuleInitiale||!compteCharge||!config||(session&&!state))return;
    const code=formuleInitiale;formuleInitiale=null;
    if(!Object.hasOwn(nomsFormules,code))return;
    if(state?.essai){$('espace').scrollIntoView({block:'start'});return;}
    if(config.essai&&!essaiDisponible()&&!state?.actif){
      $('formules').scrollIntoView({block:'start'});
      return;
    }
    if(state?.actif&&state.formule===code){afficherChangement(code);return;}
    ouvrirFormule(Array.from(document.querySelectorAll('[data-choisir]')).find(button=>button.dataset.choisir===code));
  }
  let refusVolume=null;
  const demandeCourante=()=>construireDemande({mode:modeCourant(),exercice:exerciceDemande(),texte:$('texte').value,copie:$('copie').value,question:$('question').value,documents});
  function volume(){
    const mode=modeCourant(),maintenant=Date.now();
    const {chars,pages,complet}=volumeDemande({mode,texte:$('texte').value,copie:$('copie').value,question:$('question').value,documents});
    const expire=documents.some(doc=>doc.expireLe<=maintenant&&(mode==='corriger'||doc.role!=='copie'));
    const nb=documents.filter(d=>mode==='corriger'||d.role!=='copie').length;
    $('compteurs').textContent=nb+' / 4 PDF · '+pages+' / 10 pages · '+chars.toLocaleString('fr-FR')+' / 40 000 caractères';
    if(refusVolume&&refusVolume.demande!==JSON.stringify(demandeCourante()))refusVolume=null;
    const limite=refusVolume?.message||(nb>4?'Garde au maximum 4 PDF pour cette demande.':chars>40000?'Ramène ta demande à 40 000 caractères.':
      pages>10?'Réduis le contenu de ta demande à 10 pages.':'');
    message('limiteDemande',limite,!!limite);
    if(refusVolume&&limite.includes('. ')){
      const fin=limite.indexOf('. ')+1;
      const titre=document.createElement('strong');
      titre.textContent=limite.slice(0,fin);
      const alerte=$('limiteDemande');
      alerte.replaceChildren();
      alerte.append(titre,document.createElement('br'),document.createTextNode(limite.slice(fin+1)));
    }
    $('generer').disabled=!!limite||!complet||expire||working||importing||!peutGenerer();
    return {chars,pages,complet,expire,limite};
  }
  function renderDocuments(){
    clearTimeout(alerteExpiration);
    const maintenant=Date.now();
    const prochaine=Math.min(...documents.map(doc=>doc.expireLe).filter(expireLe=>expireLe>maintenant));
    if(Number.isFinite(prochaine))alerteExpiration=setTimeout(()=>{renderDocuments();volume();},prochaine-maintenant);
    $('documents').replaceChildren();$('documentsCopie').replaceChildren();
    documents.forEach(doc=>{
      const li=document.createElement('li'),label=document.createElement('span'),button=document.createElement('button');
      const expire=doc.expireLe<=maintenant;
      const indisponible=working||importing||retraitsEnCours.has(doc.id);
      let remplacer;
      label.textContent=expire?doc.nom:`${doc.nom} · ${doc.pages} page${doc.pages>1?'s':''}`;
      li.append(label);
      if(expire){
        li.className='document-a-remplacer';
        const etat=document.createElement('span');
        etat.className='document-expire';
        etat.textContent='PDF expiré';
        label.append(etat);
        remplacer=document.createElement('button');
        remplacer.type='button';
        remplacer.textContent='Remplacer le PDF';
        remplacer.setAttribute('aria-label',`Remplacer le PDF ${doc.nom}`);
        remplacer.disabled=indisponible;
        remplacer.addEventListener('click',()=>{
          pdfARemplacer=doc;
          const input=$('pdfRemplacement');
          input.value='';
          input.click();
        });
        li.append(remplacer);
      }
      button.type='button';button.textContent='Retirer';button.setAttribute('aria-label',`Retirer ${doc.nom}`);
      button.disabled=indisponible;
      button.addEventListener('click',async()=>{
        const current=epoch;
        retraitsEnCours.add(doc.id);
        button.disabled=true;
        if(remplacer)remplacer.disabled=true;
        try{await api('/api/generer',{action:'retirer',documentId:doc.id});if(current!==epoch)return;documents=documents.filter(d=>d.id!==doc.id);}
        catch(error){if(current===epoch)message('travailMessage',error.message,true);}
        finally{if(current===epoch){retraitsEnCours.delete(doc.id);renderDocuments();volume();}}
      });li.append(button);$(doc.role==='copie'?'documentsCopie':'documents').append(li);
    });
  }
  function renderAnswer(text){
    answer=text;rendreMarkdown($('reponse'),text,document);
    $('resultat').hidden=false;$('resultat').focus({preventScroll:true});$('resultat').scrollIntoView({block:'start',behavior:'smooth'});
  }
  function pendingKey(){return userId?`tjd-portalis-demande-${userId}`:null;}
  function savePending(id){try{sessionStorage.setItem(pendingKey(),id);}catch(_){}}
  function clearPending(){try{sessionStorage.removeItem(pendingKey());}catch(_){}}
  async function recover(id,current){
    for(let n=0;n<160;n++){
      if(current!==epoch)return false;
      try{
        const result=await api(`/api/generer?demandeId=${encodeURIComponent(id)}`);
        if(current!==epoch)return false;
        if(result.statut==='terminee'&&result.reponse){clearPending();state=result.etat;renderAnswer(result.reponse);renderState();message('travailMessage','Ta réponse a été récupérée.');return true;}
        if(result.statut==='terminee'){clearPending();message('travailMessage','Cette réponse a expiré. Elle ne peut plus être récupérée.',true);return false;}
        if(result.statut!=='reservee'){clearPending();message('travailMessage','La demande n’a pas abouti. Son crédit a été restitué. Tu peux réessayer.',true);return false;}
      }catch(error){if(error.code==='demande'){clearPending();return false;}if(error.code==='connexion_requise')return false;}
      await new Promise(resolve=>setTimeout(resolve,5000));
    }
    message('travailMessage','La réponse n’a pas encore pu être récupérée. Actualise ton espace dans un instant.',true);return false;
  }
  function afficherEssai(recap) {
    selected=null;recapEssai=recap;
    $('choixNom').textContent='ExoDroit IA · '+nomsFormules[recap.formule];
    $('choixDetail').textContent='0 € aujourd’hui · 5 réponses gratuites pendant 8 jours';
    $('choixCompte').textContent='Après la cinquième réponse, tu attends le premier paiement pour continuer.';
    $('debitEssai').textContent=`Premier paiement automatique de ${tarifMensuel(recap.prix)} le ${recap.date}. Puis ${tarifMensuel(recap.prix)} par mois.`;
    $('debitEssai').hidden=false;
    $('finEssai').hidden=false;
    $('accordsEssai').hidden=false;
    for(const id of ['conditions','accesImmediat','accordRetractation']) {
      $(id).checked=false;$(id).required=true;
    }
    $('payer').textContent=`S’abonner et payer ${tarifMensuel(recap.prix)} par mois dès le ${recap.date}`;
    $('payer').disabled=false;
    $('choix').hidden=false;renderState();
    $('choix').focus({preventScroll:true});$('choix').scrollIntoView({block:'center'});
  }
  function terminerEssai(etat){
    state=etat;recapEssai=null;carteEnRetour=null;
    $('choix').hidden=true;$('accordsEssai').hidden=true;$('debitEssai').hidden=true;
    $('finEssai').hidden=true;
    $('accesImmediat').required=false;$('accordRetractation').required=false;
    history.replaceState(null,'',location.pathname+'#espace');
    renderState();volume();
    message('travailMessage',state.essai?'Ton essai gratuit est activé.':'Ton abonnement a été vérifié.');
    $('espace').scrollIntoView({block:'start'});
  }
  async function retourCarte(){
    const current=epoch;
    try{
      const resultat=await api('/api/generer',{action:'recapitulatif_essai',sessionId:carteEnRetour});
      if(current!==epoch)return;
      if(resultat.etat)terminerEssai(resultat.etat);
      else afficherEssai(resultat);
    }catch(error){
      if(current===epoch)message('paiementMessage',error.message,true);
    }
  }
  async function confirmerEssai(){
    const current=epoch, bouton=$('payer');
    bouton.disabled=true;
    message('confirmationMessage','Vérification de ton abonnement…');
    try{
      const resultat=await api('/api/generer',{action:'confirmer_essai',sessionId:carteEnRetour,...recapEssai,
        accordConditions:$('conditions').checked,accesImmediat:$('accesImmediat').checked,accordRetractation:$('accordRetractation').checked});
      if(current===epoch)terminerEssai(resultat.etat);
    }catch(error){
      if(current===epoch)message('confirmationMessage',error.message,true);
    }finally{if(current===epoch)bouton.disabled=false;}
  }
  async function changeSession(next){
    const prochainId=next?.user?.id||null;
    if(compteCharge&&prochainId===userId){session=next;return;}
    const current=++epoch;
    controllers.forEach(c=>c.abort());controllers.clear();
    compteCharge=true;boutonPaiement=null;
    contrat=null;recapEssai=null;gestion=null;gestionEnCours=false;verification=false;selected=null;
    $('choix').hidden=true;$('gestion').hidden=true;$('accordsEssai').hidden=true;$('debitEssai').hidden=true;
    $('finEssai').hidden=true;
    $('accesImmediat').required=false;$('accordRetractation').required=false;
    $('gestionNom').value='';$('gestionEmail').value='';$('gestionContrat').textContent='';
    message('confirmationMessage','');
    refusVolume=null;session=next;userId=prochainId;state=null;documents=[];pdfARemplacer=null;retraitsEnCours.clear();answer='';working=false;importing=false;compteurEnAttente=false;
    $('texte').value='';$('copie').value='';$('question').value='';$('resultat').hidden=true;$('reponse').replaceChildren();renderDocuments();renderState();volume();message('travailMessage','');
    if(!session){ouvrirFormuleInitiale();ouvrirGestionInitiale();return;}
    try{
      const fresh=await api('/api/generer');if(current!==epoch)return;state=fresh;renderState();volume();
      if(paiementEnRetour)await activerAbonnement({action:'synchroniser',sessionId:paiementEnRetour});
      if(current!==epoch)return;
      if(carteEnRetour)await retourCarte();
      if(current!==epoch)return;
      ouvrirGestionInitiale();
      ouvrirFormuleInitiale();
      let pending;try{pending=sessionStorage.getItem(pendingKey());}catch(_){}
      if(pending){working=true;renderState();message('travailMessage','Récupération de ta dernière demande…');await recover(pending,current);if(current===epoch){working=false;renderState();volume();}}
    }catch(error){if(current===epoch)message('travailMessage',error.message,true);}
  }
  async function activerAbonnement(body){
    const current=epoch,bouton=$('retrouverAbonnement');
    bouton.disabled=true;
    message('travailMessage','Vérification du paiement…');
    try{
      const paid=await api('/api/generer',body);
      if(current!==epoch)return;
      state=paid;
      if(state.actif&&paiementEnRetour){
        paiementEnRetour=null;
        history.replaceState(null,'',`${location.pathname}#espace`);
      }
      renderState();volume();
      message('travailMessage',state.actif?'Ton abonnement est disponible.':'Le paiement n’est pas encore confirmé. Tu peux actualiser ton espace dans un instant.');
    }catch(error){if(current===epoch)message('travailMessage',error.message,true);}
    finally{bouton.disabled=false;}
  }
  function codeEnqueteActif() {
    try {
      const code = JSON.parse(localStorage.getItem("tjd_code_promo") || "null");
      return code?.expire > Date.now() && /^ENQUETE-[A-F0-9]{18}$/i.test(code.code) ? code.code : undefined;
    } catch { return undefined; }
  }

  async function payment(body,button){
    if(boutonPaiement)return;
    const current=epoch;boutonPaiement=button;button.disabled=true;message('paiementMessage',body.essai?'Ouverture de Stripe…':'Ouverture du paiement…');
    try{
      const result=await api('/api/create-checkout',{...body,code:codeEnqueteActif(),attemptId:crypto.randomUUID()});
      if(current!==epoch)return;
      if(result.termine){
        boutonPaiement=null;state=result.etat;renderState();volume();
        message('paiementMessage','Ta nouvelle formule est disponible.');
        $('espace').scrollIntoView({block:'start',behavior:'smooth'});return;
      }
      const target=new URL(result.url);
      if(!['checkout.stripe.com','billing.stripe.com','invoice.stripe.com'].includes(target.hostname)||target.protocol!=='https:')throw new Error('Le lien de paiement est invalide.');
      location.assign(target.href);
    }catch(error){if(current===epoch){boutonPaiement=null;button.disabled=false;renderState();message('paiementMessage',error.message,true);$('paiementMessage').scrollIntoView({block:'center'});}}
  }
  window.addEventListener?.('pageshow',event=>{
    if(!event.persisted||!boutonPaiement)return;
    boutonPaiement.disabled=false;boutonPaiement=null;renderState();message('paiementMessage','');
  });
  document.querySelectorAll('[data-choisir]').forEach(button=>button.addEventListener('click',()=>ouvrirFormule(button)));
  $('choix').addEventListener('submit',event=>{
    event.preventDefault();
    if(recapEssai){
      if(!$('payer').disabled)confirmerEssai();
      return;
    }
    if(!selected||!state?.actif||$('payer').disabled)return;
    if(!$('conditions').checked){message('paiementMessage','Accepte les conditions de vente pour continuer.',true);$('conditions').focus();return;}
    payment({mode:'subscription',formule:selected,accordConditions:true,
      montantChangement:config.formules[selected].prix-config.formules[state.formule].prix},$('payer'));
  });
  function afficherGestion(){
    const retrait=gestion==='retractation';
    const bouton=$('gestionValider');
    $('gestionTitre').textContent=retrait?'Se rétracter ici':'Résilier mon abonnement';
    $('gestionForm').hidden=!contrat;
    $('gestionConnexion').hidden=!!session;
    if(!session){
      $('gestionConnexion').href=`mon-compte.html?retour=portalis&gestion=${gestion}`;
      message('gestionMessage','Connecte-toi pour retrouver ton abonnement.');
      return;
    }
    if(!contrat)return;
    const formule=nomsFormules[contrat.formule];
    const date=dateEssai(contrat.fin);
    const recu=contrat.retire||(!retrait&&contrat.resilie);
    $('gestionForm').hidden=recu;
    $('gestionContrat').textContent=`ExoDroit IA ${formule} · ${contrat.reference}`;
    if(recu){
      const confirmation=contrat.retire?'Ta rétractation est enregistrée. Ton abonnement a pris fin.':
        `Ta résiliation est confirmée. Ton accès prend fin le ${date} (heure de Paris). Aucun nouveau paiement n’est prévu.`;
      message('gestionMessage',confirmation);
      return;
    }
    if(retrait&&contrat.retractable===false){
      $('gestionForm').hidden=true;
      message('gestionMessage','Pour une demande après les 14 jours, écris à Julien à l’adresse julien.prof1@gmail.com.');
      return;
    }
    $('gestionEffet').textContent=retrait?'La rétractation met fin à ton accès dès la confirmation.':
      contrat.essai?`Si tu confirmes, tu paieras 0 €. Tu gardes tes réponses gratuites jusqu’au ${date} (heure de Paris).`:
      `Ton abonnement prend fin le ${date} (heure de Paris). Tu gardes l’accès jusque-là.`;
    $('gestionNom').readOnly=verification;
    $('gestionModifier').hidden=!verification;
    bouton.disabled=gestionEnCours;
    bouton.textContent=retrait?'Confirmer la rétractation':verification?'Confirmer ma résiliation':'Vérifier ma résiliation';
    message('gestionMessage','');
  }
  async function ouvrirGestion(action){
    if(gestionEnCours)return;
    const current=epoch;
    gestion=action;contrat=null;verification=false;
    $('gestion').hidden=false;afficherGestion();
    $('gestion').focus({preventScroll:true});$('gestion').scrollIntoView({block:'center'});
    if(!session)return;
    message('gestionMessage','Recherche de ton abonnement…');
    try{
      const resultat=await api('/api/generer',{action:'contrat'});
      if(current!==epoch||gestion!==action)return;
      contrat=resultat.contrat;
      $('gestionNom').value=contrat.nom;$('gestionEmail').value=contrat.email;
      afficherGestion();
    }catch(error){if(current===epoch&&gestion===action)message('gestionMessage',error.message,true);}
  }
  function ouvrirGestionInitiale(){
    const action=location.hash?.slice(1);
    if(['resilier','retractation'].includes(action))ouvrirGestion(action);
  }
  document.querySelectorAll('[data-gestion]').forEach(lien=>lien.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(gestionEnCours)return;
    history.replaceState(null,'',location.pathname+'#'+lien.dataset.gestion);
    ouvrirGestion(lien.dataset.gestion);
  }));
  $('gestionFermer').addEventListener('click',()=>{
    if(gestionEnCours)return;
    gestion=null;contrat=null;$('gestion').hidden=true;
    history.replaceState(null,'',location.pathname+'#espace');
    $('espace').scrollIntoView({block:'start'});
  });
  $('gestionModifier').addEventListener('click',()=>{
    verification=false;afficherGestion();$('gestionNom').focus();
  });
  $('gestionForm').addEventListener('submit',async event=>{
    event.preventDefault();
    if(!contrat||gestionEnCours)return;
    const nom=$('gestionNom').value.trim();
    if(!nom){$('gestionNom').focus();return;}
    if(!verification&&gestion==='resilier'){
      verification=true;afficherGestion();$('gestionValider').focus();return;
    }
    const current=epoch;
    gestionEnCours=true;
    $('gestionValider').disabled=true;$('gestionModifier').disabled=true;
    message('gestionMessage','Enregistrement de ta demande…');
    try{
      const resultat=await api('/api/generer',{action:gestion==='resilier'?'resilier':'retracter',confirmer:true,
        reference:contrat.reference,fin:contrat.fin,nom,email:contrat.email});
      if(current!==epoch)return;
      state=resultat.etat;contrat=resultat.contrat;
      renderState();volume();afficherGestion();
    }catch(error){if(current===epoch)message('gestionMessage',error.message,true);}
    finally{
      if(current===epoch){
        gestionEnCours=false;$('gestionValider').disabled=false;$('gestionModifier').disabled=false;
      }
    }
  });
  $('retrouverAbonnement').addEventListener('click',()=>activerAbonnement({action:'retrouver_abonnement'}));
  $('gerer').addEventListener('click',()=>payment({type:'portal'},$('gerer')));
  document.querySelectorAll('[data-recharge]').forEach(button=>button.addEventListener('click',()=>payment({type:'portalis_recharge',formule:state.formule,nombre:Number(button.dataset.recharge)},button)));
  const libellesCreation={
    'creer-fiche':{
      titre:'Créer une fiche',bouton:'Créer ma fiche',
      aide:'La fiche détaillée développe le chapitre point par point. La fiche complète réunit les règles et leurs conditions dans un texte plus court. Une fiche compte pour une seule réponse.',
      consigne:'Précise les points que tu veux revoir.',
    },
    'creer-sujets':{
      titre:'Créer des sujets',bouton:'Créer mes sujets',
      aide:'Tu peux indiquer un thème. Pour travailler sur ton cours, colle le texte ou joins son PDF. Une liste de sujets compte pour une seule réponse.',
      consigne:'Par exemple, 5 sujets de dissertation sur ce chapitre.',
    },
  };
  function actualiserExercice(){
    const mode=modeCourant(),creation=libellesCreation[mode],exercice=exerciceCourant();
    const corriger=mode==='corriger';
    $('choixExercices').hidden=!!creation;
    $('choixFiche').hidden=mode!=='creer-fiche';
    $('creationAide').hidden=!creation;
    $('creationAide').textContent=creation?.aide||'';
    $('copieZone').hidden=!corriger;
    $('modeSelectionne').textContent=creation?creation.titre:corriger?'Corriger ma copie':'Rédiger une copie';
    $('separateurExercice').hidden=mode==='creer-sujets';
    $('exerciceSelectionne').textContent=mode==='creer-fiche'?($('formatComplet').checked?'Fiche complète':'Fiche détaillée'):
      creation?'':exercice.parentElement.textContent.trim();
    $('texteLabel').textContent=creation?'Ton cours ou le thème à travailler':corriger?'Le sujet et les documents à étudier':'Ton texte ou ton sujet';
    const ajoutSujet=$('sujetUpload');
    const destination=corriger?$('sujetZone'):$('actionsSaisie');
    if(ajoutSujet.parentElement!==destination){
      if(corriger)destination.append(ajoutSujet);
      else destination.prepend(ajoutSujet);
    }
    $('texte').rows=12;
    $('texte').placeholder=creation?'Le dol en droit des contrats':'Colle ton arrêt, ton cas pratique ou ton sujet de dissertation.';
    $('question').placeholder=creation?creation.consigne:corriger?'Ajoute les attentes de ton enseignant et le barème s’il est court. Tu peux joindre les documents plus longs avec le sujet.':'Précise les points que tu veux travailler ou ajoute la consigne de ton chargé de TD.';
    $('generer').textContent=creation?creation.bouton:corriger?'Corriger ma copie':'Rédiger ma copie';
    volume();
  }
  const modeLien=new URLSearchParams(location.search).get('mode');
  let modeSauve;try{modeSauve=sessionStorage.getItem('tjd-portalis-mode');}catch(_){}
  const initial=modeLien||modeSauve;
  if(Object.hasOwn(modes,initial)){
    Object.values(modes).forEach(id=>{$(id).checked=id===modes[initial];});
  }
  $('formatDetaille').addEventListener('change',actualiserExercice);
  $('formatComplet').addEventListener('change',actualiserExercice);
  document.querySelectorAll('input[name="mode"]').forEach(input=>input.addEventListener('change',()=>{
    try{sessionStorage.setItem('tjd-portalis-mode',modeCourant());}catch(_){}
    actualiserExercice();
  }));
  exercices.forEach(choix=>choix.addEventListener('change',actualiserExercice));
  const ecranEtroit=window.matchMedia?.('(max-width: 600px)');
  if(ecranEtroit){
    $('reglages').open=!ecranEtroit.matches;
    ecranEtroit.addEventListener('change',event=>{$('reglages').open=!event.matches;});
  }
  actualiserExercice();
  $('texte').addEventListener('input',volume);$('copie').addEventListener('input',volume);$('question').addEventListener('input',volume);
  async function importerPDF(input,role,remplacement){
    const fichiers=Array.from(input.files||[]);
    if(!fichiers.length||working||importing||!peutGenerer())return;
    input.value='';
    const current=epoch;
    const selection=remplacement?fichiers.slice(0,1):fichiers;
    const valide=file=>file.size<=10485760&&file.name.toLowerCase().endsWith('.pdf');
    if(!remplacement&&documents.filter(d=>modeCourant()==='corriger'||d.role!=='copie').length+selection.filter(valide).length>4){
      message('travailMessage','Garde au maximum 4 PDF pour cette demande.',true);
      return;
    }
    const echecs=[];
    importing=true;renderState();renderDocuments();
    message('travailMessage',selection.length===1?'Import et lecture du PDF…':'Import et lecture des PDF…');
    try{
      for(const file of selection){
        if(!valide(file)){
          echecs.push(`« ${file.name} » doit être un PDF de 10 Mo au maximum.`);
          continue;
        }
        const expireLe=Date.now()+DUREE_PDF;
        try{
          const upload=await api('/api/generer',{action:'upload',nom:file.name,taille:file.size});
          if(current!==epoch)return;
          const result=await sb.storage.from('portalis-documents').uploadToSignedUrl(upload.chemin,upload.token,file,{contentType:'application/pdf',upsert:false});
          if(current!==epoch)return;
          if(result.error)throw new Error('L’import a échoué. Tu peux réessayer.');
          const doc=await api('/api/generer',{action:'importer',documentId:upload.id});
          if(current!==epoch)return;
          const importe={...doc,nom:file.name,role,expireLe};
          if(remplacement)documents=documents.map(d=>d.id===remplacement.id?importe:d);
          else documents.push(importe);
          volume();
        }catch(error){
          if(current!==epoch)return;
          echecs.push(`« ${file.name} » · ${error.message}`);
        }
      }
      const reussis=selection.length-echecs.length;
      const confirmation=reussis===1?'Un PDF a été ajouté.':reussis>1?`${reussis} PDF ont été ajoutés.`:'';
      message('travailMessage',[confirmation,...echecs].filter(Boolean).join('\n'),echecs.length>0);
    }finally{if(current===epoch){importing=false;renderDocuments();renderState();volume();}}
  }
  $('pdf').addEventListener('change',()=>importerPDF($('pdf'),'sujet'));
  $('pdfCopie').addEventListener('change',()=>importerPDF($('pdfCopie'),'copie'));
  $('pdfRemplacement').addEventListener('change',()=>{
    const doc=pdfARemplacer;
    pdfARemplacer=null;
    if(doc&&!retraitsEnCours.has(doc.id)&&documents.some(d=>d.id===doc.id))return importerPDF($('pdfRemplacement'),doc.role,doc);
  });
  $('exerciceForm').addEventListener('submit',async event=>{
    event.preventDefault();const v=volume();if(!peutGenerer()||working||importing)return;
    if(v.expire){renderDocuments();message('travailMessage',MESSAGE_PDF_EXPIRE,true);return;}
    if(!v.complet||v.limite)return;
    const demande=demandeCourante();
    const current=epoch,id=crypto.randomUUID();working=true;savePending(id);renderState();renderDocuments();
    $('resultat').hidden=true;message('travailMessage',estCreation(modeCourant())?
      'Ta réponse est en préparation. Garde cette page ouverte.':modeCourant()==='corriger'?
      'ExoDroit IA examine ta copie et prépare les explications de sa correction. Le rapport et la note sont ensuite relus. Garde cette page ouverte pendant la préparation.':
      'ExoDroit IA travaille sur ton exercice. Garde cette page ouverte pendant la préparation de la réponse.');
    try{
      const result=await api('/api/generer',{...demande,demandeId:id});
      if(current!==epoch)return;clearPending();if(result.etat)state=result.etat;compteurEnAttente=!result.etat;renderAnswer(result.reponse);
      message('travailMessage','Ta réponse est prête.');
    }catch(error){
      if(current!==epoch)return;
      if(!error.code){message('travailMessage','La connexion a été interrompue. Recherche de ta réponse…');await recover(id,current);}
      else if(error.code==='volume'){
        clearPending();
        refusVolume={demande:JSON.stringify(demande),message:error.message};
        message('travailMessage','');
        volume();
        $('limiteDemande').focus?.();
      }
      else{clearPending();message('travailMessage',error.code==='document_expire'&&volume().expire?MESSAGE_PDF_EXPIRE:error.message,true);}
    }finally{if(current===epoch){working=false;renderState();renderDocuments();volume();}}
  });
  $('copier').addEventListener('click',async()=>{try{await copierReponse(answer,navigator.clipboard,window.ClipboardItem);$('copier').textContent='Réponse copiée';setTimeout(()=>{$('copier').textContent='Copier la réponse';},2000);}catch(_){message('travailMessage','Sélectionne le texte de la réponse pour le copier.',true);}});
  api('/api/generer?action=configuration').then(data=>{
    config=data;
    renderConfig();
    ouvrirFormuleInitiale();
  }).catch(error=>{console.warn('ExoDroit IA configuration',error.message);message('paiementMessage','Les formules n’ont pas pu être chargées. Actualise la page.',true);});
  sb?.auth.onAuthStateChange((_event,next)=>{setTimeout(()=>changeSession(next),0);});
  if(sb)sb.auth.getSession().then(result=>changeSession(result.data.session)).catch(()=>changeSession(null));
  else changeSession(null);
  volume();
})();
