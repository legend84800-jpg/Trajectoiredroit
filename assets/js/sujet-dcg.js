/* Envoi du sujet blanc du DCG par email (24/12/2026), page sujet-dcg-ue2-droit-des-affaires-corrige.html.
   Le serveur (api/lead.js, branche dcg) inscrit l'adresse à une liste réservée au DCG.
   Mesure Matomo : catégorie Lead, action sujet-dcg, nom ue2-2027. */
(function () {
  'use strict';
  function interne() {
    try { return window.tjdTestInterne === true || localStorage.getItem('tjd_internal_test') === '1'; } catch (_) { return false; }
  }
  function monter(form) {
    var email = form.querySelector('input[type="email"]');
    var piege = form.querySelector('input[name="site"]');
    var bouton = form.querySelector('button[type="submit"]');
    var statut = form.querySelector('[role="status"]');
    var libelle = bouton.textContent;
    var confirme = '';
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (bouton.disabled) return;
      if (!email.value || !email.checkValidity()) { email.focus(); email.reportValidity(); return; }
      var adresse = email.value.trim();
      bouton.disabled = true; bouton.textContent = 'Envoi…'; statut.textContent = '';
      fetch('/api/lead', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adresse, dcg: form.getAttribute('data-sujet-dcg'), site: piege.value, confirmerDomaine: confirme === adresse.toLowerCase() })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.ok) return;
          var err = new Error('lead');
          err.suggestion = d.suggestion;
          err.lisible = r.status === 429 && d.error;
          throw err;
        });
      }).then(function () {
        if (!interne() && window._paq) window._paq.push(['trackEvent', 'Lead', 'sujet-dcg', form.getAttribute('data-sujet-dcg')]);
        var fin = document.createElement('p');
        fin.setAttribute('role', 'status');
        fin.className = 'dcg-form__succes';
        fin.textContent = 'Le sujet et son corrigé partent à l’adresse ' + adresse + '. Si tu ne vois pas l’email d’ici quelques minutes, regarde dans les spams ou dans l’onglet Promotions.';
        form.replaceWith(fin);
      }).catch(function (err) {
        bouton.disabled = false; bouton.textContent = libelle;
        if (err.suggestion) {
          confirme = adresse.toLowerCase();
          statut.textContent = 'Ton adresse contient peut-être une faute de frappe. Voulais-tu écrire ' + err.suggestion + ' ? Corrige-la, ou clique encore une fois sur le bouton pour garder ton adresse.';
        } else {
          statut.textContent = err.lisible || 'L’envoi n’a pas fonctionné. Vérifie ton adresse email, puis réessaie dans quelques secondes.';
        }
      });
    });
  }
  document.querySelectorAll('form[data-sujet-dcg]').forEach(monter);
})();
