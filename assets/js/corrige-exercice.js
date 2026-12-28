(function(){
  function el(tag,attrs,text){var x=document.createElement(tag);Object.keys(attrs||{}).forEach(function(k){x.setAttribute(k,attrs[k]);});if(text)x.textContent=text;return x;}
  function gras(tag,attrs,texte){var x=el(tag,attrs);texte.split('**').forEach(function(m,i){if(!m)return;if(i%2){var b=document.createElement('strong');b.textContent=m;x.appendChild(b);}else x.appendChild(document.createTextNode(m));});return x;}
  function interne(){return(window.tjdEstTestInterne&&window.tjdEstTestInterne())||new URLSearchParams(location.search).get('tjd_test')==='1';}
  function monter(bloc){
    if(bloc.dataset.exercicePret)return;bloc.dataset.exercicePret='1';
    var id=bloc.dataset.exercice,carte=el('div',{'class':'tjd-co'});
    var lu=bloc.dataset.lu||'le début de ce corrigé',suite=bloc.dataset.suite||'**la suite rédigée** et **la conclusion**',libelle=bloc.dataset.bouton||'Recevoir le corrigé complet par mail';
    carte.appendChild(el('h3',{'class':'tjd-co__titre'},bloc.dataset.accroche||'Le corrigé complet est offert par mail'));
    carte.appendChild(gras('p',{'class':'tjd-co__intro'},bloc.dataset.texte||'Tu viens de lire '+lu+'. Le PDF envoyé par mail contient '+suite+', avec le même niveau de détail que sur cette page. Il est **gratuit** et arrive en quelques minutes.'));
    var form=el('form',{'class':'tjd-co__form'}),label=el('label',{'class':'tjd-co__label'},'Ton email');
    var input=el('input',{'class':'tjd-co__champ',type:'email',required:'',autocomplete:'email',placeholder:'ton@email.com'});label.appendChild(input);form.appendChild(label);
    var piege=el('input',{type:'text',name:'site',tabindex:'-1',autocomplete:'off','class':'tjd-co__piege','aria-hidden':'true'});form.appendChild(piege);
    var button=el('button',{type:'submit','class':'tjd-co__bouton'},libelle);form.appendChild(button);
    form.appendChild(el('p',{'class':'tjd-co__rgpd'},'Tu reçois ce corrigé et les emails de Trajectoire Droit.'));
    form.appendChild(el('a',{href:'/confidentialite.html','class':'tjd-co__rgpd'},'Politique de confidentialité'));
    var status=el('p',{role:'status','aria-live':'polite','class':'tjd-co__statut'});form.appendChild(status);
    var confirme='';input.addEventListener('input',function(){confirme='';status.textContent='';});
    function soumettre() {
      if (!input.checkValidity()) { input.reportValidity(); return; }
      var email = input.value.trim().toLowerCase();
      envoyer({ email: email, exercice: id, site: piege.value, confirmerDomaine: confirme === email });
    }

    async function envoyer(corps) {
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'Envoi…';
      status.className = 'tjd-co__statut';
      status.textContent = '';
      var simulation = interne();
      try {
        var d = {};
        if (!simulation) {
          var r = await fetch('/api/lead', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(corps)
          });
          d = await r.json();
          if (r.status === 409 && d.suggestion) {
            status.textContent = 'Le domaine de ton adresse ressemble à une faute de frappe. Tu peux choisir l’adresse à utiliser. ';
            var corriger = el('button', { type: 'button', 'class': 'btn btn--outline' }, 'Utiliser ' + d.suggestion);
            var garder = el('button', { type: 'button', 'class': 'btn btn--outline' }, 'Garder cette adresse');
            corriger.addEventListener('click', function () { input.value = d.suggestion; confirme = ''; soumettre(); });
            garder.addEventListener('click', function () { confirme = corps.email; soumettre(); });
            status.appendChild(corriger);
            status.appendChild(garder);
            return;
          }
          if (r.status === 403 && d.renvoiPossible && corps.email === input.value.trim().toLowerCase()) {
            status.className = 'tjd-co__statut tjd-co__statut--renvoi';
            status.textContent = d.error;
            var renvoi = el('button', {
              type: 'button', 'class': 'tjd-co__bouton tjd-co__renvoi'
            }, 'Renvoyer le corrigé déjà reçu');
            renvoi.addEventListener('click', function () {
              envoyer(Object.assign({}, corps, { renvoyerCorrige: true }));
            });
            status.appendChild(renvoi);
            return;
          }
          if (!r.ok) throw new Error(d.error || 'L’envoi a échoué. Tu peux réessayer dans quelques minutes.');
        }
        var titre = d.titreCorrige || bloc.dataset.titre;
        carte.textContent = '';
        carte.appendChild(el('h3', {'class':'tjd-co__titre'}, titre
          ? 'Ton corrigé « ' + titre + ' » est ' + (d.renvoye ? 'renvoyé.' : 'envoyé.')
          : 'Ton corrigé est envoyé.'));
        var confirmation = el('div', { 'class': 'tjd-co__succes', role: 'status' });
        if (window.tjdCorrigeOffert?.confirmationGmail?.(confirmation, corps.email)) {
          carte.appendChild(confirmation);
        } else {
          carte.appendChild(el('p', null, 'Le PDF part à l’adresse ' + corps.email + '. Tu peux aussi vérifier les spams et l’onglet Promotions.'));
        }
        var suite = !d.renvoye && bloc.dataset.tjdSuite && document.getElementById(bloc.dataset.tjdSuite);
        if (suite && suite.content) carte.appendChild(suite.content.cloneNode(true));
        else if (d.suiteCorrige) carte.appendChild(el('a', {
          href: d.suiteCorrige.url, 'class': 'tjd-co__bouton', style: 'text-align:center;text-decoration:none'
        }, d.suiteCorrige.texte));
        if (simulation || d.renvoye) return;
        if (window._paq) window._paq.push(['trackEvent','Lead','CorrigeExercice',id]);
        if (typeof window.gtag === 'function') window.gtag('event','generate_lead',{lead_source:'corrige-exercice',exercice:id});
      } catch (e) {
        status.className = 'tjd-co__statut tjd-co__statut--erreur';
        status.textContent = e.message;
      } finally {
        button.disabled = false;
        button.textContent = libelle;
      }
    }
    form.addEventListener('submit',function(e){e.preventDefault();soumettre();});carte.appendChild(form);bloc.textContent='';bloc.appendChild(carte);
  }
  function init(){document.querySelectorAll('[data-exercice]').forEach(monter);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
