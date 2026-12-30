(function () {
  'use strict';

  const formules = new Set(['portalis', 'classique', 'pro']);
  const tentatives = new Map();
  let enCours = false;
  let statut;

  function afficherStatut(lien, message) {
    statut = lien.closest('.portalis-home') && document.getElementById('portalisAccueilPaiement');
    if (!statut) {
      statut = document.getElementById('portalisPaiement');
      if (!statut) {
        statut = document.createElement('p');
        statut.id = 'portalisPaiement';
        statut.setAttribute('role', 'status');
        statut.style.cssText = 'position:fixed;z-index:10000;bottom:24px;left:50%;transform:translateX(-50%);width:max-content;max-width:calc(100% - 32px);box-sizing:border-box;margin:0;padding:12px 16px;border-radius:8px;background:#14233d;color:white;';
        document.body.append(statut);
      }
    }
    statut.hidden = false;
    statut.textContent = message;
  }

  function jetonCompte() {
    try {
      const stockage = localStorage.getItem('tjd-compte-rester-connecte') === '1' ? localStorage : sessionStorage;
      return JSON.parse(stockage.getItem('sb-ksqkhktcdgwrmzfcfjoe-auth-token'))?.access_token;
    } catch (_) { return undefined; }
  }

  function codeEnquete() {
    try {
      const promo = JSON.parse(localStorage.getItem('tjd_code_promo'));
      if (promo?.expire > Date.now() && /^ENQUETE-[A-F0-9]{18}$/i.test(promo.code)) return promo.code;
    } catch (_) {}
    return undefined;
  }

  async function ouvrirPaiement(lien, formule) {
    if (enCours) return;
    enCours = true;
    afficherStatut(lien, 'Ouverture du paiement…');
    const jeton = jetonCompte();
    const code = codeEnquete();
    const maintenant = Date.now();
    let corps = tentatives.get(formule);
    if (!corps || corps.code !== code || maintenant - corps.attemptCreatedAt >= 600000) {
      corps = { mode: 'subscription', formule, code, attemptId: window.crypto?.randomUUID?.(), attemptCreatedAt: maintenant };
      tentatives.set(formule, corps);
    }
    const controle = new AbortController();
    const delai = setTimeout(() => controle.abort(), 30000);
    try {
      const reponse = await fetch('/api/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
        body: JSON.stringify(corps),
        signal: controle.signal
      });
      const resultat = await reponse.json();
      if (resultat.code === 'confirmation_changement' || (jeton && reponse.status === 401)) {
        location.assign(lien.href);
        return;
      }
      if (!reponse.ok) {
        enCours = false;
        statut.textContent = resultat.erreur || 'Le paiement est momentanément indisponible. Tu peux réessayer.';
        return;
      }
      const url = new URL(resultat.url);
      if (url.origin !== 'https://checkout.stripe.com') throw new Error('checkout_url');
      location.assign(url.href);
    } catch (_) {
      enCours = false;
      statut.textContent = 'Le paiement est momentanément indisponible. Tu peux réessayer.';
    } finally {
      clearTimeout(delai);
    }
  }

  document.addEventListener('click', (event) => {
    const lien = event.target.closest('a[data-tjd-portalis-formule]');
    if (lien?.hasAttribute?.('data-tjd-portalis-essai')) return;
    const formule = lien?.dataset.tjdPortalisFormule;
    if (!formules.has(formule) || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    ouvrirPaiement(lien, formule);
  }, true);

  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    enCours = false;
    if (statut) statut.hidden = true;
  });
})();
