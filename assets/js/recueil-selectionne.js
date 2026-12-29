(function(){
  var params=new URLSearchParams(location.search),id=params.get('produit'),block=document.getElementById('recueil-selectionne');if(!id||!block)return;
  fetch('/api/corriges-offerts').then(function(r){if(!r.ok)throw new Error();return r.json();}).then(function(d){
    var x=(d.recueils||[]).find(function(p){return p.id===id;});if(!x)return;
    var euro=function(n){return(n/100).toFixed(2).replace('.',',')+' €';},code=(params.get('code')||'').toUpperCase(),remise=code==='CORRIGE10',relance=/^(?:RECUEIL|COMPILATION)-[A-F0-9]{8}$/.test(code),prixRelance=x.prix-Math.round(x.prix*.15);
    var title=document.createElement('h2');title.className='h2';title.textContent=x.nom;
    var libelleAchat = 'Acheter les commentaires corrigés';
    var contenu = x.nombre + ' commentaires d’arrêt rédigés en entier';
    if (id.startsWith('cas-pratique-')) {
      var consigne = document.createElement('strong');
      consigne.className = 'consigne-cas';
      consigne.textContent = 'Compare ta réponse au corrigé de chaque cas';
      title.appendChild(consigne);
      libelleAchat = 'Acheter les cas pratiques corrigés';
      contenu = x.nombre + ' exercices corrigés en entier, dont des cas pratiques et des sujets de partiel';
      if (id === 'cas-pratique-contrats-l2-s1') {
        contenu = '10 cas pratiques corrigés et 3 sujets de partiel';
      }
    } else if (id.startsWith('dissertation-')) {
      libelleAchat = 'Acheter les dissertations corrigées';
      contenu = x.nombre + ' dissertations corrigées en entier';
    }
    var text=document.createElement('p');text.textContent='Ce PDF contient '+contenu+'. Tu le reçois par email après le paiement.';
    var price=document.createElement('p');price.textContent=relance?'Avec ton code '+code+', tu paies '+euro(prixRelance)+' au lieu de '+euro(x.prix)+'. La réduction de 15 % s’applique au moment du paiement, pendant les 48 heures indiquées dans ton email.':remise?'Avec ton code CORRIGE10, tu paies '+euro(x.prixRemise)+' au lieu de '+euro(x.prix)+'. La réduction de 10 % s’applique au moment du paiement.':'Ce PDF coûte '+euro(x.prix)+'.';
    var button=document.createElement('button');button.type='button';button.className='btn btn--primary btn--lg';button.setAttribute('data-tjd-produit',id);button.textContent=libelleAchat+' · '+euro(relance?prixRelance:remise?x.prixRemise:x.prix);
    block.appendChild(title);block.appendChild(text);
    var source = document.querySelector('.card--product [data-apercu-cta="' + id + '"][data-apercu]:not([data-apercu-plan])');
    var plan = source && source.parentElement.querySelector('[data-apercu-plan]');
    if (source) {
      var choix = document.createElement('div');
      choix.className = 'apercu-choix-plan';
      function ajouterLien(libelle, declencheur) {
        if (!declencheur) return;
        var lien = document.createElement('button');
        lien.type = 'button';
        lien.className = 'apercu-link';
        lien.setAttribute('aria-haspopup', 'dialog');
        lien.textContent = libelle;
        lien.addEventListener('click', function () { declencheur.click(); });
        choix.appendChild(lien);
      }
      ajouterLien((source.textContent || '').trim() || 'Voir un aperçu', source);
      if (plan) ajouterLien((plan.textContent || '').trim() || 'Voir les sujets du PDF', plan);
      block.appendChild(choix);
    }
    price.dataset.tjdPrixRecueil = x.prix;
    block.appendChild(price);block.appendChild(button);block.hidden=false;
    var sommaire = plan || source;
    if (sommaire && params.get('apercu') === 'sommaire') sommaire.click();
  }).catch(function(){block.hidden=false;block.textContent='Le PDF choisi est momentanément indisponible ici. Tu peux retrouver les corrigés dans les rubriques ci-dessous.';});
})();
