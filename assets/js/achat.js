/* Intégration paiement TJD (Stripe). Gère tous les boutons [data-tjd-produit] du site. */
(function () {
  var TEXTES_ORIGINAUX = {};

  function texteSansAffichageRemise(element) {
    return window.tjdTexteAvantRemise ? window.tjdTexteAvantRemise(element) : element.textContent;
  }
  var TENTATIVES_PAIEMENT = {};
  var BOUTONS_PAIEMENT = [];
  var ATTENTE_PAIEMENT_MS = 30000;

  function preparerTentative(corps, cle) {
    var copie = Object.assign({}, corps);
    delete copie.attemptId;
    delete copie.attemptCreatedAt;
    var empreinte = JSON.stringify(copie);
    var precedente = TENTATIVES_PAIEMENT[cle];
    if (precedente && precedente.empreinte === empreinte && Date.now() - precedente.date < 600000) {
      return precedente.corps;
    }
    TENTATIVES_PAIEMENT[cle] = { empreinte: empreinte, corps: corps, date: Date.now() };
    return corps;
  }

  function formaterPrixPaiement(centimes) {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2
    }).format(centimes / 100);
  }

  function messagePaiement(bouton, erreur, reprendre) {
    if (!document.createElement || !bouton.parentNode) {
      alert('Le paiement est momentanément indisponible. Tu peux réessayer.');
      return;
    }
    var reprise = erreur && erreur.tjdRepriseCadeau;
    if (reprise && reprendre) {
      var bloc = document.createElement('div');
      bloc.className = 'tjd-checkout-message';
      bloc.style.cssText = 'font-size:.9rem;line-height:1.5;margin:10px 0;color:var(--ink,#17223b)';
      var raison = document.createElement('p');
      raison.setAttribute('role', 'alert');
      raison.textContent = 'Ce code cadeau s’applique à un seul produit à '
        + formaterPrixPaiement(reprise.plafondCentimes) + ' maximum.';
      var choix = document.createElement('button');
      choix.type = 'button';
      choix.className = 'btn btn--outline';
      choix.style.cssText = 'display:block;width:100%;white-space:normal;margin-top:8px';
      choix.textContent = 'Continuer à ' + formaterPrixPaiement(reprise.prixCentimes) + ' sans le code';
      choix.addEventListener('click', function () {
        if (reprendre(reprise.prixCentimes) === false) bloc.remove();
      });
      bloc.appendChild(raison);
      bloc.appendChild(choix);
      bouton.insertAdjacentElement('afterend', bloc);
      return;
    }

    var message = bouton.parentNode.querySelector('.tjd-checkout-message');
    if (!message) {
      message = document.createElement('p');
      message.className = 'tjd-checkout-message';
      message.setAttribute('role', 'alert');
      message.style.cssText = 'font-size:.9rem;line-height:1.5;margin:10px 0;color:var(--ink,#17223b)';
      bouton.insertAdjacentElement('afterend', message);
    }
    message.textContent = erreur && erreur.tjdType === 'delai'
      ? 'L’ouverture du paiement prend trop de temps. Tu peux réessayer.'
      : 'Le paiement est momentanément indisponible. Tu peux réessayer.';
  }

  // Identifiant anonyme du navigateur (A5, 10/12/2026) : il permet de compter une
  // seule fois les ouvertures répétées du paiement par la même personne.
  function visiteurAnonyme() {
    try {
      var v = localStorage.getItem('tjd_vid');
      if (!v || !/^[a-z0-9]{8,40}$/.test(v)) {
        v = (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).slice(0, 24);
        localStorage.setItem('tjd_vid', v);
      }
      return v;
    } catch (_) { return ''; }
  }

  function demanderPaiement(corps, bouton, texteInitial) {
    if (corps && !corps.visiteur) corps.visiteur = visiteurAnonyme();
    var controle = typeof AbortController === 'function' ? new AbortController() : null;
    var minuteur;
    var message = bouton.parentNode && bouton.parentNode.querySelector('.tjd-checkout-message');
    if (message) message.remove();
    bouton.tjdPaiementEnCours = true;
    if (!BOUTONS_PAIEMENT.some(function (entree) { return entree.bouton === bouton; })) BOUTONS_PAIEMENT.push({ bouton: bouton, texte: texteInitial });
    var requete = Promise.resolve().then(function () { return fetch('/api/create-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
      signal: controle ? controle.signal : undefined
    }); }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) {
          var erreur = creerErreurCheckout(d.erreur || 'Création du paiement impossible', d.code || 'http', r.status);
          if (erreur.tjdType === 'produit_indisponible' && Array.isArray(d.produitIdsIndisponibles)) {
            erreur.tjdIndisponibles = d.produitIdsIndisponibles;
          }
          var reprise = d.repriseCadeau;
          if (erreur.tjdType === 'cadeau_ineligible' && reprise
            && Number.isInteger(reprise.prixCentimes) && reprise.prixCentimes > 0
            && Number.isInteger(reprise.plafondCentimes) && reprise.plafondCentimes > 0) {
            erreur.tjdRepriseCadeau = reprise;
          }
          throw erreur;
        }
        if (!d.url) throw creerErreurCheckout('URL Stripe absente', 'reponse_incomplete', 200);
        return d;
      });
    });
    var attente = typeof setTimeout === 'function' ? Promise.race([
      requete,
      new Promise(function (_, rejeter) {
        minuteur = setTimeout(function () {
          rejeter(creerErreurCheckout('Délai du paiement dépassé', 'delai', 0));
          if (controle) controle.abort();
        }, ATTENTE_PAIEMENT_MS);
      })
    ]) : requete;
    return attente.then(function (donnees) {
      bouton.tjdPaiementEnCours = false;
      if (minuteur) clearTimeout(minuteur);
      return donnees;
    }, function (erreur) {
      bouton.tjdPaiementEnCours = false;
      if (minuteur) clearTimeout(minuteur);
      throw erreur;
    });
  }

  if (window.addEventListener) window.addEventListener('pageshow', function (evenement) {
    if (!evenement.persisted) return;
    BOUTONS_PAIEMENT = BOUTONS_PAIEMENT.filter(function (entree) {
      var panier = entree.bouton.id === 'tjdPanierCta';
      if (panier && entree.bouton.tjdPaiementEnCours) return true;
      entree.bouton.tjdPaiementEnCours = false;
      entree.bouton.disabled = panier && panierPaiementBloque(panierLire());
      if (entree.bouton.tjdActualiserAchatBarre) entree.bouton.tjdActualiserAchatBarre();
      else entree.bouton.textContent = entree.texte;
      if (panier) panierDesactiverRetraits(false);
      return false;
    });
  });
  // Le stockage du navigateur peut être refusé ou plein. Les données utiles au
  // paiement restent alors en mémoire dans cette page, sans inventer de consentement.
  var STOCKAGE_EN_MEMOIRE = { localStorage: {}, sessionStorage: {} };

  function lireStockage(type, cle) {
    if (Object.prototype.hasOwnProperty.call(STOCKAGE_EN_MEMOIRE[type], cle)) {
      return STOCKAGE_EN_MEMOIRE[type][cle];
    }
    try {
      return (type === 'localStorage' ? localStorage : sessionStorage).getItem(cle);
    } catch (_) { return null; }
  }

  function ecrireStockage(type, cle, valeur) {
    try {
      (type === 'localStorage' ? localStorage : sessionStorage).setItem(cle, valeur);
      delete STOCKAGE_EN_MEMOIRE[type][cle];
      return true;
    } catch (_) {
      STOCKAGE_EN_MEMOIRE[type][cle] = String(valeur);
      return false;
    }
  }

  function retirerStockage(type, cle) {
    try {
      (type === 'localStorage' ? localStorage : sessionStorage).removeItem(cle);
      delete STOCKAGE_EN_MEMOIRE[type][cle];
    } catch (_) { STOCKAGE_EN_MEMOIRE[type][cle] = null; }
  }
  var CLES_ATTRIBUTION_PUBLICATION = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  var CLE_ATTRIBUTION_PUBLICATION = 'tjd_attribution';
  var DUREE_ATTRIBUTION_PUBLICATION = 30 * 24 * 60 * 60 * 1000;
  var REFERENCE_PUBLICATION = /^diffusion\.[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  var REFERENCE_ORIENTATION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  var attributionPublicationEnMemoire = null;

  function lireAttributionPublication() {
    var contact;
    try { contact = JSON.parse(lireStockage('localStorage', CLE_ATTRIBUTION_PUBLICATION) || 'null'); }
    catch (_) { contact = attributionPublicationEnMemoire; }
    if (!contact || typeof contact !== 'object' || typeof contact.ts !== 'number'
      || !Number.isFinite(contact.ts) || Date.now() - contact.ts < 0
      || Date.now() - contact.ts >= DUREE_ATTRIBUTION_PUBLICATION) return null;
    return contact;
  }

  function memoriserAttributionPublication() {
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (_) { return; }
    var porteUtm = CLES_ATTRIBUTION_PUBLICATION.some(function (cle) { return !!params.get(cle); });
    if (!porteUtm && !params.has('ap_ref') && !params.has('oq_ref')) return;
    var reference = params.get('ap_ref') || '';
    var referenceValide = reference.length === 83 && REFERENCE_PUBLICATION.test(reference);
    var orientation = params.get('oq_ref') || '';
    var orientationValide = params.getAll('oq_ref').length === 1 && orientation.length === 36 && REFERENCE_ORIENTATION.test(orientation);
    var contact = lireAttributionPublication();
    if (porteUtm || referenceValide || orientationValide) {
      // Le dernier lien de campagne remplace le contact précédent, avec ses seuls UTM.
      contact = {
        landing_page: window.location.pathname.replace(/^\//, '') || '/',
        referrer: (document.referrer || '').slice(0, 200),
        ts: Date.now()
      };
      CLES_ATTRIBUTION_PUBLICATION.forEach(function (cle) {
        var valeur = params.get(cle);
        if (valeur) contact[cle] = valeur.slice(0, 100);
        try {
          if (contact[cle]) ecrireStockage('sessionStorage', 'tjd_' + cle, contact[cle]);
          else retirerStockage('sessionStorage', 'tjd_' + cle);
        } catch (_) {}
      });
      try {
        ecrireStockage('sessionStorage', 'tjd_landing_page', contact.landing_page);
        if (contact.referrer) ecrireStockage('sessionStorage', 'tjd_referrer', contact.referrer);
        else retirerStockage('sessionStorage', 'tjd_referrer');
      } catch (_) {}
    }
    if (!contact) return;
    delete contact.atelierPublicationRef;
    delete contact.atelierOrientationRef;
    if (referenceValide) contact.atelierPublicationRef = reference;
    if (orientationValide) contact.atelierOrientationRef = orientation;
    attributionPublicationEnMemoire = contact;
    try { ecrireStockage('localStorage', CLE_ATTRIBUTION_PUBLICATION, JSON.stringify(contact)); } catch (_) {}
  }
  memoriserAttributionPublication();
  var contactAttributionAuChargement = lireAttributionPublication();
  var signatureContactAuChargement = signatureContactAttribution(contactAttributionAuChargement);

  function signatureContactAttribution(contact) {
    if (!contact) return '';
    return JSON.stringify([contact.ts, contact.landing_page || '', contact.referrer || '',
      contact.atelierPublicationRef || '', contact.atelierOrientationRef || '',
      contact.utm_source || '', contact.utm_medium || '', contact.utm_campaign || '', contact.utm_content || '']);
  }

  function ajouterAttributionPublication(corps) {
    var contact = lireAttributionPublication();
    if (!contact || signatureContactAttribution(contact) !== signatureContactAuChargement) return;
    // Une autre page peut avoir reçu un nouveau contact, même avec des UTM identiques.
    if (!CLES_ATTRIBUTION_PUBLICATION.every(function (cle) { return (contact[cle] || '') === (corps[cle] || ''); })) return;
    if (typeof contact.atelierPublicationRef === 'string' && contact.atelierPublicationRef.length === 83
      && REFERENCE_PUBLICATION.test(contact.atelierPublicationRef)) corps.atelierPublicationRef = contact.atelierPublicationRef;
    if (typeof contact.atelierOrientationRef === 'string' && contact.atelierOrientationRef.length === 36
      && REFERENCE_ORIENTATION.test(contact.atelierOrientationRef)) corps.atelierOrientationRef = contact.atelierOrientationRef;
  }

  function ajouterRecuComportement(corps) {
    delete corps.comportementReceipt;
    try {
      if (estTestInterne() || window.tjdCookieConsent?.getPreferences()?.behavior !== true || window.tjdCookieConsent?.allowsPurchaseLink?.() !== true) return;
      var recu = window.AtelierComportement?.getPurchaseReceipt?.();
      if (typeof recu === 'string' && /^acb3\.[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.\d{10}\.\d{10}\.[A-Za-z0-9_-]{43}$/.test(recu)) corps.comportementReceipt = recu;
    } catch (_) { /* Le paiement reste disponible lorsque le relevé est absent. */ }
  }

  // Ouvre dès le chargement la connexion vers Stripe sur les pages qui vendent,
  // pour que la page de paiement s'affiche plus vite après le clic sur Acheter.
  function preconnecterStripe() {
    if (!document.querySelector('[data-tjd-produit]')) return;
    ['https://checkout.stripe.com', 'https://js.stripe.com', 'https://m.stripe.network'].forEach(function (origine) {
      if (document.querySelector('link[rel="preconnect"][href="' + origine + '"]')) return;
      var lien = document.createElement('link');
      lien.rel = 'preconnect';
      lien.href = origine;
      lien.crossOrigin = 'anonymous';
      document.head.appendChild(lien);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', preconnecterStripe);
  else preconnecterStripe();

  function estTestInterne() {
    try {
      var parametre = new URLSearchParams(window.location.search).get('tjd_test');
      if (parametre === '1') ecrireStockage('localStorage', 'tjd_internal_test', '1');
      if (parametre === '0') retirerStockage('localStorage', 'tjd_internal_test');
      return lireStockage('localStorage', 'tjd_internal_test') === '1'
        || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)
        || window.location.protocol === 'file:';
    } catch (_) {
      return window.tjdTestInterne === true
        || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)
        || window.location.protocol === 'file:';
    }
  }

  // Codes promo (chantier conversion du 10/10/2026). Le champ code promo de Stripe
  // est masqué par défaut. Un lien du site qui porte ?code=XXX (email J+8, lien
  // ambassadeur) garde le code 30 jours pour l'appliquer d'office au paiement, et un
  // visiteur qui a déjà acheté (clé posée par merci-achat.html) garde le champ.
  var CLE_CODE_PROMO = 'tjd_code_promo';
  var CLE_DEJA_ACHETEUR = 'tjd_deja_acheteur';
  var DUREE_CODE_PROMO = 30 * 24 * 60 * 60 * 1000;
  var CODE_PROMO_VALIDE = /^[A-Za-z0-9_-]{3,40}$/;

  function lireCodePromoPage() {
    try {
      var code = (new URLSearchParams(window.location.search).get('code') || '').trim();
      return CODE_PROMO_VALIDE.test(code) ? code : '';
    } catch (_) { return ''; }
  }

  var CODE_PROMO_PAGE = lireCodePromoPage();
  if (CODE_PROMO_PAGE) {
    ecrireStockage('localStorage', CLE_CODE_PROMO, JSON.stringify({
      code: CODE_PROMO_PAGE, expire: Date.now() + DUREE_CODE_PROMO
    }));
  }

  function lireCodePromo() {
    try {
      var brut = lireStockage('localStorage', CLE_CODE_PROMO);
      if (!brut) return '';
      var donnees = JSON.parse(brut);
      if (!donnees || !CODE_PROMO_VALIDE.test(donnees.code || '') || !(donnees.expire > Date.now())) {
        retirerStockage('localStorage', CLE_CODE_PROMO);
        return '';
      }
      return donnees.code;
    } catch (_) { return ''; }
  }

  function estDejaAcheteur() {
    try { return lireStockage('localStorage', CLE_DEJA_ACHETEUR) === '1'; } catch (_) { return false; }
  }

  function lirePrixAffiche(element) {
    var prixReduits = element.querySelectorAll?.('.tjd-prix-remise strong') || [];
    if (prixReduits.length > 1) return null;
    var texte = prixReduits.length ? prixReduits[0].textContent : (element.innerText || element.textContent);
    return texte && texte.split('€').length === 2 ? euroVersCentimes(texte) : null;
  }

  function reprendreSansCadeau(corps, prixCentimes) {
    return {
      code: corps.code,
      prixCentimes: prixCentimes,
      tentativeInitiale: corps.repriseCadeau?.tentativeInitiale || corps.attemptId
    };
  }

  function ajouterCodePromo(corps, codeContextuel, elementPrixPack, reprise) {
    if (estDejaAcheteur()) corps.dejaAcheteur = true;
    if (reprise) {
      corps.code = reprise.code;
      corps.repriseCadeau = { prixCentimes: reprise.prixCentimes, tentativeInitiale: reprise.tentativeInitiale };
      return;
    }
    var codeChoisi = typeof codeContextuel === 'string' && CODE_PROMO_VALIDE.test(codeContextuel)
      ? codeContextuel : (lireCodePromoPage() || CODE_PROMO_PAGE);
    var code = codeChoisi || lireCodePromo();
    if (code) corps.code = code;
    // Le serveur peut écarter un cadeau déjà utilisé s'il vient seulement de la mémoire du navigateur.
    if (code && !codeChoisi) corps.codeMemorise = true;
    if (code && !codeChoisi && elementPrixPack) {
      var prixAffiche = lirePrixAffiche(elementPrixPack);
      if (prixAffiche > 0) corps.prixAfficheSansCadeauMemorise = prixAffiche;
    }
  }

  // Emplacement du bouton cliqué (C9, 15/11/2026) : attribut data-emplacement
  // s'il existe, sinon déduit du conteneur, sinon du tiers de la page où il se trouve.
  function emplacementClic(btnEl) {
    try {
      var porteur = btnEl.closest('[data-emplacement]');
      if (porteur) return porteur.getAttribute('data-emplacement');
      if (btnEl.closest('#stickyCta, .sticky-cta-bar')) return 'barre-collante';
      if (btnEl.closest('[data-offre-fin-arret]')) return 'fin';
      if (btnEl.closest('header, .megamenu, .mobile-nav')) return 'menu';
      var zone = btnEl.closest('main') || document.body;
      var rz = zone.getBoundingClientRect();
      var rb = btnEl.getBoundingClientRect();
      var ratio = (rb.top - rz.top) / Math.max(rz.height, 1);
      if (ratio < 0.25) return 'haut';
      if (ratio < 0.75) return 'milieu';
      return 'bas';
    } catch (_) { return 'inconnu'; }
  }

  function typeAppareil() {
    var largeur = Math.max(document.documentElement.clientWidth || 0, window.innerWidth || 0);
    if (largeur < 768) return 'mobile';
    if (largeur < 1100) return 'tablette';
    return 'ordinateur';
  }

  function lireCookie(nom) {
    var m = document.cookie.match('(?:^|; )' + nom + '=([^;]*)');
    return m ? decodeURIComponent(m[1]) : null;
  }

  function creerAttemptId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'tjd-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14);
  }

  function codeDiagnostic(valeur, valeurParDefaut) {
    return typeof valeur === 'string' && /^[a-z0-9_-]{1,40}$/.test(valeur)
      ? valeur
      : valeurParDefaut;
  }

  function creerErreurCheckout(message, type, statut) {
    var erreur = new Error(message || 'Création du paiement impossible');
    erreur.tjdType = codeDiagnostic(type, 'http');
    erreur.tjdStatut = Number.isInteger(statut) ? statut : 0;
    return erreur;
  }

  function mesurerCheckout(action, produitId, apresMesure, diagnostic) {
    if (typeof apresMesure !== 'function') {
      diagnostic = apresMesure || diagnostic;
      apresMesure = null;
    }
    if (estTestInterne()) {
      if (apresMesure) apresMesure();
      return;
    }
    diagnostic = diagnostic || {};
    var typeErreur = codeDiagnostic(diagnostic.type, 'inconnue');
    var statutErreur = Number.isInteger(diagnostic.statut) ? diagnostic.statut : 0;
    // Nom de l'erreur JavaScript (TypeError, AbortError...), ajouté le 13/12/2026 pour
    // comprendre les erreurs réseau du navigateur intégré de l'appli Google.
    var nomErreur = codeDiagnostic(String(diagnostic.nom || '').toLowerCase(), 'inconnu');
    if (typeof window.gtag === 'function') {
      try {
        var parametresGtag = {
          items: [{ item_id: produitId }],
          page_path: window.location.pathname
        };
        if (action === 'CheckoutErreur') {
          parametresGtag.error_type = typeErreur;
          parametresGtag.http_status = statutErreur;
          parametresGtag.error_name = nomErreur;
        }
        gtag('event', action === 'CheckoutCree' ? 'checkout_session_created' : 'checkout_error', parametresGtag);
      } catch (_) {
        // Un outil de mesure indisponible ne doit pas bloquer le paiement.
      }
    }
    if (window._paq) {
      try {
        window._paq.push(['trackEvent', 'Ecommerce', action, produitId]);
        if (action === 'CheckoutErreur') {
          window._paq.push([
            'trackEvent',
            'EcommerceDiagnostic',
            'CheckoutErreurDetail',
            produitId + '|' + typeErreur + '|' + statutErreur + '|' + nomErreur
          ]);
        }
      } catch (_) {
        // Le suivi reste facultatif pour ouvrir Stripe.
      }
    }
    if (apresMesure) apresMesure();
  }

  function complementPour(bouton, produitId) {
    var id = bouton.getAttribute('data-tjd-bump');
    var caseId = bouton.getAttribute('data-tjd-bump-checkbox');
    var caseComplement = caseId ? document.getElementById(caseId) : null;
    return id && id !== produitId && caseComplement ? { id: id, caseComplement: caseComplement } : null;
  }

  // Les filtres et les ancres du catalogue restent indépendants du retour Stripe.
  var retourStripe = window.location.search && new URLSearchParams(window.location.search).get('retour_tjd');
  var cleRetour = 'tjd_depart_stripe';

  function preparerRetour(corps, bouton) {
    if (corps.produitIds) corps.retourPanier = true;
    else if (bouton && /^[a-z0-9-]+$/.test(corps.produitId)) {
      var choix = document.querySelectorAll('[data-tjd-produit="' + corps.produitId + '"]');
      var rang = Array.prototype.indexOf.call(choix, bouton);
      if (rang >= 0) corps.rangOffre = rang;
    }
  }

  function mesureRetourAutorisee() {
    try {
      return !window.tjdTestInterne && !estTestInterne()
        && window.tjdCookieConsent?.getPreferences?.()?.analytics === true
        && window.tjdCookieConsent?.allowsPurchaseLink?.() === true;
    } catch (_) { return false; }
  }

  function retenirDepart(corps) {
    var selection = corps.retourPanier && document.querySelector?.('[data-offre-partiels] [data-annee]:not([hidden]).offre-partiels__panneau .offre-partiels__cta');
    ecrireStockage('sessionStorage', cleRetour, JSON.stringify({
      page: window.location.pathname,
      choix: corps.retourPanier ? 'panier' : corps.rangOffre + '-' + corps.produitId,
      pack: selection && selection.getAttribute('data-tjd-produit'),
      tentative: !corps.internalTest && mesureRetourAutorisee() ? corps.attemptId : null
    }));
  }

  // Aucun travail de mesure avant affichage. En cas de refus, de panne ou de
  // navigateur sans créneau libre, on laisse simplement le retour sans mesure.
  function compterRetour(cible, tentative) {
    if (!tentative || !window.requestIdleCallback || !window.IntersectionObserver || !window.crypto?.subtle) return;
    function autorise() {
      return mesureRetourAutorisee() && document.visibilityState === 'visible' && window._paq;
    }
    window.requestIdleCallback(function () {
      if (!autorise()) return;
      var observation = new IntersectionObserver(function (entrees) {
        observation.disconnect();
        if (!autorise() || !entrees.some(function (e) { return e.isIntersecting && e.intersectionRatio > 0; })) return;
        Promise.resolve().then(function () {
          return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode('retour:' + tentative));
        }).then(function (empreinte) {
          var repere = Array.from(new Uint8Array(empreinte).slice(0, 12), function (n) {
            return n.toString(16).padStart(2, '0');
          }).join('');
          if (autorise()) window._paq.push(['trackEvent', 'Ecommerce', 'RetourOffreStripe', repere]);
        }).catch(function () {});
      });
      observation.observe(cible);
    });
  }

  function retrouverOffre() {
    var correspondance = /^(\d{1,4})-([a-z0-9-]{1,100})$/.exec(retourStripe);
    if (!correspondance && retourStripe !== 'panier') return;
    var depart;
    try { depart = JSON.parse(lireStockage('sessionStorage', cleRetour)); } catch (_) {}
    if (depart?.page !== window.location.pathname || depart?.choix !== retourStripe) depart = null;
    if (depart) retirerStockage('sessionStorage', cleRetour);
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete('retour_tjd');
      window.history.replaceState(window.history.state, '', url);
    } catch (_) {}
    var produit = correspondance ? correspondance[2] : depart?.pack;
    var encart = document.querySelector('[data-offre-partiels]');
    if (encart && produit && produit.startsWith('pack-partiel-')) {
      encart.retablirPack?.(produit);
      initPanierBoutons();
    }
    if (!correspondance) {
      if (!panierLire().length) return;
      document.getElementById('tjdPanierFab').click();
      compterRetour(document.getElementById('tjdPanierTitre'), depart?.tentative);
      return;
    }
    var boutons = Array.from(document.querySelectorAll('[data-tjd-produit="' + produit + '"]'));
    var bouton = boutons[Number(correspondance[1])] || boutons[0];
    function memeAnnee() {
      var niveau = /(?:^|-)(l[123])(?:-|$)/.exec(produit);
      if (niveau) window.location.replace('/formations.html?niveau=' + niveau[1] + '#a-l-unite');
    }
    if (!bouton || bouton.disabled) { memeAnnee(); return; }
    // La barre flottante peut être masquée au chargement. L'offre correspondante
    // dans l'article permet de relire le nom et le prix dans ce cas aussi.
    if (bouton.closest('#stickyCta, .sticky-cta-bar')) {
      bouton = boutons.find(function (b) { return !b.closest('#stickyCta, .sticky-cta-bar') && b.getClientRects().length; }) || bouton;
    }
    var parent = bouton.closest('details');
    if (parent) parent.open = true;
    var bloc = bouton.closest('.offre-partiels__achat, .conversion-offer__option, .partiels-carte, .card--product, [data-emplacement], .sticky-cta-bar') || bouton.parentElement;
    if (!bloc || !bouton.getClientRects().length) return;
    if (!bloc.hasAttribute('tabindex')) bloc.tabIndex = -1;
    bloc.focus({ preventScroll: true });
    bouton.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (!/-l[123](?:-|$)/.test(produit)) return compterRetour(bouton, depart?.tentative);
    // Une offre peut avoir été suspendue depuis le chargement de l'article.
    panierChargerInclusions().then(function () {
      if (document.activeElement === bloc && inclusionsPanier?.noms && Object.keys(inclusionsPanier.noms).length
        && !Object.hasOwn(inclusionsPanier.noms, produit)) return memeAnnee();
      compterRetour(bouton, depart?.tentative);
    });
  }


  function adresseRetourPaiement() {
    return window.tjdRetourCatalogue?.adresse() || window.location.pathname.replace(/^\//, '') + window.location.hash;
  }

  function ouvrirPaiement(url, adresseRetour, corps) {
    try { retenirDepart(corps); } catch (_) {}
    window.tjdRetourCatalogue?.memoriser(adresseRetour);
    window.location.assign(url);
  }

  function tjdAcheter(produitId, btnEl, reprise) {
    if (!btnEl) btnEl = document.querySelector('[data-tjd-produit="' + produitId + '"]');
    if (!btnEl) return;
    if (btnEl.disabled || btnEl.tjdPaiementEnCours) return;
    var idx = produitId + '-' + Array.from(document.querySelectorAll('[data-tjd-produit="' + produitId + '"]')).indexOf(btnEl);
    TEXTES_ORIGINAUX[idx] = TEXTES_ORIGINAUX[idx] || texteSansAffichageRemise(btnEl).trim();

    // Order bump : si le bouton référence une checkbox cochée, on ajoute ce produit à la même session.
    var complement = complementPour(btnEl.tjdOffreAvecComplement || btnEl, produitId);
    var bumpActif = complement && complement.caseComplement.checked;

    // Identifiants Meta transmis uniquement si le visiteur a accepté les cookies,
    // pour permettre à l'API Conversions de recouper l'achat avec le pixel côté serveur.
    var corps = bumpActif ? { produitId: produitId, bumpId: complement.id } : { produitId: produitId };
    // Paiement en 2 ou 3 fois sans frais (Packs Ultra) : le serveur revérifie le produit.
    var echeances = parseInt(btnEl.getAttribute('data-tjd-echeances') || '', 10);
    if (echeances === 2 || echeances === 3) corps.echeances = echeances;
    corps.attemptId = creerAttemptId();
    corps.attemptCreatedAt = Math.floor(Date.now() / 1000);
    if (lireStockage('localStorage', 'tjd_consent') === 'granted') {
      var fbp = lireCookie('_fbp');
      var fbc = lireCookie('_fbc');
      if (fbp) corps.fbp = fbp;
      if (fbc) corps.fbc = fbc;
      corps.consentMarketing = true;
    }

    // Attribution capturée par main.js à la première page vue de la session,
    // pour relier chaque vente à sa page et sa source d'origine.
    corps.landingPage = lireStockage('sessionStorage', 'tjd_landing_page') || window.location.pathname.replace(/^\//, '');
    // Page réellement en cours au moment du clic (peut différer de la landing page
    // si le visiteur a navigué avant d'acheter) : sert de cancel_url pour ne pas
    // renvoyer tout le monde vers formations.html en cas d'abandon du paiement.
    corps.pageActuelle = adresseRetourPaiement();
    corps.deviceType = typeAppareil();
    corps.emplacement = emplacementClic(btnEl);
    preparerRetour(corps, btnEl);
    corps.viewport = Math.max(document.documentElement.clientWidth || 0, window.innerWidth || 0)
      + 'x' + Math.max(document.documentElement.clientHeight || 0, window.innerHeight || 0);
    corps.internalTest = estTestInterne();
    if (!corps.internalTest) corps.essaiDol = lireStockage('sessionStorage', 'tjd_dol_vu');
    var boutonPack = !bumpActif && !corps.echeances && produitId.startsWith('pack-') ? btnEl : null;
    ajouterCodePromo(corps, btnEl.getAttribute('data-tjd-code'), boutonPack, reprise);
    var referrerSession = lireStockage('sessionStorage', 'tjd_referrer');
    if (referrerSession) corps.referrer = referrerSession;
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (cle) {
      var val = lireStockage('sessionStorage', 'tjd_' + cle);
      if (val) corps[cle] = val;
    });
    ajouterAttributionPublication(corps);
    ajouterRecuComportement(corps);
    corps = preparerTentative(corps, idx);

    lancerPaiement();

    function mesurerCarteFin(action) {
      if (corps.emplacement === 'fin-article' && !estTestInterne()) {
        window.tjdMesurerCarteFin?.(action, produitId);
      }
    }

    function lancerPaiement() {
      // Mesure du funnel : le clic Acheter, avant même la redirection Stripe,
      // pour pouvoir calculer un taux de clic par page et un taux d'abandon vers le paiement.
      try {
        if (!estTestInterne() && typeof window.gtag === 'function') {
          gtag('event', 'begin_checkout', {
            items: [{ item_id: produitId }],
            page_path: window.location.pathname
          });
        }
      } catch (_) {}
      try {
        if (!estTestInterne() && window._paq) {
          window._paq.push(['trackEvent', 'Ecommerce', 'ClicAcheter', produitId]);
          window._paq.push(['trackEvent', 'Ecommerce', 'ClicAcheterEmplacement', emplacementClic(btnEl) + ' | ' + produitId]);
        }
      } catch (_) {}

      mesurerCarteFin('Clic');
      btnEl.disabled = true;
      btnEl.textContent = 'Chargement…';
      demanderPaiement(corps, btnEl, TEXTES_ORIGINAUX[idx])
        .then(function (d) {
          if (d.url) {
            try {
              if (!estTestInterne() && lireStockage('localStorage', 'tjd_consent') === 'granted' && typeof window.fbq === 'function') {
                fbq('track', 'InitiateCheckout', { content_ids: [produitId], content_type: 'product' });
              }
            } catch (_) {}
            mesurerCheckout('CheckoutCree', produitId);
            mesurerCarteFin('CheckoutCree');
            delete TENTATIVES_PAIEMENT[idx];
            ouvrirPaiement(d.url, corps.pageActuelle, corps);
          }
          else {
            throw creerErreurCheckout('URL Stripe absente', 'reponse_incomplete', 200);
          }
        })
        .catch(function (erreur) {
          mesurerCarteFin('CheckoutErreur');
          mesurerCheckout('CheckoutErreur', produitId, {
            type: erreur && erreur.tjdType ? erreur.tjdType : 'reseau',
            statut: erreur && Number.isInteger(erreur.tjdStatut) ? erreur.tjdStatut : 0,
            nom: erreur && erreur.name ? String(erreur.name).slice(0, 40) : 'inconnu'
          });
          messagePaiement(btnEl, erreur, function (prixCentimes) {
            tjdAcheter(produitId, btnEl, reprendreSansCadeau(corps, prixCentimes));
          });
          btnEl.disabled = false;
          if (btnEl.tjdActualiserAchatBarre) btnEl.tjdActualiserAchatBarre();
          else btnEl.textContent = TEXTES_ORIGINAUX[idx] || 'Acheter';
        });
    }
  }

  window.tjdAcheter = tjdAcheter;
  window.tjdEstTestInterne = estTestInterne;
  window.tjdTypeAppareil = typeAppareil;
  window.tjdMesurerCheckout = mesurerCheckout;

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-tjd-produit]');
    if (!btn) return;
    var produitId = btn.getAttribute('data-tjd-produit');
    if (!produitId) return;
    e.preventDefault();
    tjdAcheter(produitId, btn);
  });

  // Total dynamique de l'order bump : le libellé du bouton reflète le prix réel
  // dès que la case est cochée, au lieu de garder un prix fixe qui ne correspond
  // plus à ce qui sera réellement facturé sur Stripe.
  function euroVersCentimes(txt) {
    var m = txt && txt.match(/([\d]+)[,.]?(\d{0,2})\s*€/);
    if (!m) return null;
    return parseInt(m[1], 10) * 100 + parseInt((m[2] || '0').padEnd(2, '0'), 10);
  }
  function centimesVersEuro(c) {
    return (c / 100).toFixed(2).replace('.', ',') + ' €';
  }
  function initTotauxBump() {
    document.querySelectorAll('[data-tjd-bump-checkbox]').forEach(function (btn) {
      var checkboxId = btn.getAttribute('data-tjd-bump-checkbox');
      var checkbox = checkboxId ? document.getElementById(checkboxId) : null;
      if (!checkbox) return;
      var label = checkbox.closest('label');
      var prixBumpCentimes = euroVersCentimes(label ? texteSansAffichageRemise(label) : '');
      var texteBase = texteSansAffichageRemise(btn);
      var prixBaseCentimes = euroVersCentimes(texteBase);
      if (prixBumpCentimes == null || prixBaseCentimes == null) return;
      var prefixe = texteBase.replace(/[\d]+[,.]?\d{0,2}\s*€\s*$/, '').replace(/[·\-–:]\s*$/, '').trim();
      checkbox.addEventListener('change', function () {
        var total = prixBaseCentimes + (checkbox.checked ? prixBumpCentimes : 0);
        btn.textContent = prefixe + ' · ' + centimesVersEuro(total).replace(' ', '\u00a0');
      });
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTotauxBump);
  } else {
    initTotauxBump();
  }

  // Réassurance sous chaque bouton d'achat principal (pas les boutons compacts en liste,
  // ni celui de la modale d'aperçu) : garantie et paiement Stripe.
  // Le remboursement ne s'applique qu'à l'achat à l'unité : jamais aux packs, ni aux
  // cours complets ou flashcards/QCM, qui restent sur l'ancien design sans cette ligne.
  var TEXTE_REASSURANCE = 'Satisfait ou remboursé sous 7 jours · Paiement sécurisé par Stripe';
  function initReassurance() {
    document.querySelectorAll('.btn--full[data-tjd-produit]').forEach(function (btn) {
      if (btn.id === 'apercuCta') return;
      var produitId = btn.getAttribute('data-tjd-produit') || '';
      if (produitId.indexOf('cours-fiche-') === 0 || produitId.indexOf('flashcards-qcm-') === 0 || produitId.indexOf('pack-') === 0) return;
      var parent = btn.parentElement;
      if (!parent || parent.querySelector('.tjd-reassurance')) return;
      var suivant = btn.nextElementSibling;
      if (suivant && /pdf complet par email/i.test(suivant.textContent || '')) suivant.remove();
      if (btn.closest('[data-tjd-sans-reassurance]')) return;
      var p = document.createElement('p');
      p.className = 'tjd-reassurance';
      p.textContent = TEXTE_REASSURANCE;
      btn.insertAdjacentElement('afterend', p);
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initReassurance);
  } else {
    initReassurance();
  }

  // La garantie s’affiche une fois par bloc d’achat, sauf si les 7 jours y sont déjà annoncés.
  // Le stage et Portalis en sont exclus, comme la barre d'achat collante (trop
  // étroite) et la modale d'aperçu. Style injecté ici pour ne pas toucher style.css.
  var TEXTE_GARANTIE = 'Satisfait ou remboursé sous 7 jours. ';
  var LIEN_GARANTIE = '/faq.html#remboursement';
  var SELECTEUR_BLOC_ACHAT = '[data-tjd-bloc-achat], .product__body, .conversion-offer__choices, .article-produit-inline, .article-pack, .card';

  function produitAvecGarantie(produitId) {
    return !!produitId && produitId !== 'stage-methode' && produitId.indexOf('portalis') !== 0;
  }

  function injecterStyleGarantie() {
    if (document.getElementById('tjdGarantieStyle')) return;
    var style = document.createElement('style');
    style.id = 'tjdGarantieStyle';
    style.textContent =
      '.tjd-garantie{display:flex;align-items:flex-start;gap:6px;margin:10px 0 0;' +
      'font-size:.8rem;line-height:1.45;opacity:.8;text-align:left}' +
      '.tjd-garantie--centre{justify-content:center;text-align:center}' +
      '.tjd-garantie svg{flex:0 0 auto;margin-top:2px}' +
      '.tjd-garantie a{color:inherit;text-decoration:underline;text-underline-offset:2px;white-space:nowrap}' +
      '.tjd-garantie a:hover{opacity:1}';
    document.head.appendChild(style);
  }

  function creerLigneGarantie() {
    var p = document.createElement('p');
    p.className = 'tjd-garantie';
    p.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>' +
      '<span></span>';
    var texte = p.querySelector('span');
    texte.appendChild(document.createTextNode(TEXTE_GARANTIE));
    var lien = document.createElement('a');
    lien.href = LIEN_GARANTIE;
    lien.textContent = 'Lire les conditions';
    texte.appendChild(lien);
    return p;
  }

  function initGarantie() {
    if (/(^|\/)(portalis|stage-methode|merci-stage)[^/]*\.html$/.test(window.location.pathname)) return;
    // Les styles sont lus pour tous les blocs avant la première insertion. Sinon le navigateur
    // recalcule la page entière à chaque carte, ce qui retarde l'affichage du catalogue.
    var insertions = [];
    document.querySelectorAll('[data-tjd-produit]').forEach(function (btn) {
      if (!produitAvecGarantie(btn.getAttribute('data-tjd-produit'))) return;
      if (btn.id === 'apercuCta' || btn.closest('.sticky-cta-bar, [data-tjd-sans-garantie], #tjdPanierBackdrop')) return;
      var bloc = btn.closest(SELECTEUR_BLOC_ACHAT) || btn.parentElement;
      if (!bloc || bloc.getAttribute('data-tjd-garantie') === '1' || bloc.querySelector('.tjd-reassurance')) return;
      var apres = bloc.classList.contains('conversion-offer__choices');
      var note = apres && bloc.parentElement?.querySelector(':scope > .conversion-offer__note');
      if (note && /satisfait\s+ou\s+remboursé\s+(?:sous|dure)\s+7\s+jours/i.test(note.textContent)) return;
      bloc.setAttribute('data-tjd-garantie', '1');
      // Les choix en ligne (boutons côte à côte) reçoivent la mention juste après la
      // rangée. Les cartes la reçoivent tout en bas, sous le dernier bouton.
      // L'encart d'article est une rangée flex (vignette, texte, boutons) : la mention
      // va sous le texte, sinon elle devient une 4e colonne et écrase le texte.
      var corpsEncart = bloc.classList.contains('article-produit-inline')
        ? bloc.querySelector('.article-produit-inline__body') : null;
      if (corpsEncart) bloc = corpsEncart;
      var conteneur = apres ? bloc.parentElement : bloc;
      var centre = false;
      try { centre = !!conteneur && window.getComputedStyle(conteneur).textAlign === 'center'; } catch (_) {}
      insertions.push({ bloc: bloc, apres: apres, centre: centre });
    });
    if (!insertions.length) return;
    injecterStyleGarantie();
    insertions.forEach(function (insertion) {
      var ligne = creerLigneGarantie();
      if (insertion.centre) ligne.classList.add('tjd-garantie--centre');
      if (insertion.apres) insertion.bloc.insertAdjacentElement('afterend', ligne);
      else insertion.bloc.appendChild(ligne);
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGarantie);
  } else {
    initGarantie();
  }

  // ===== PANIER MULTI-PRODUITS (chantier 5.12, ajouté le 21/09/2026) =====
  // Reste séparé du flux "Acheter" ci-dessus, qui continue de créer une session
  // Stripe immédiate à 1 (ou 2 avec bump) produit, sans aucun changement de
  // comportement. Le panier est une deuxième voie, pour l'élève qui veut
  // plusieurs matières choisies sur plusieurs pages en un seul paiement.
  var CLE_PANIER = 'tjd_panier';
  var panierSansConservation = false;
  var inclusionsPanier = null;
  var chargementInclusionsPanier = null;
  var generationPanier = 0;
  var retraitsPanier = [];
  var indisponiblesPanier = new Set();

  if (window.addEventListener) window.addEventListener('storage', function (evenement) {
    if (evenement.key !== CLE_PANIER && evenement.key !== null) return;
    retraitsPanier = [];
    generationPanier++;
    indisponiblesPanier.clear();
    panierRafraichir();
  });

  function panierPaiementBloque(liste) {
    return !liste.length || liste.some(function (article) { return indisponiblesPanier.has(article.id); });
  }

  function panierValeurCatalogue(champ, id) {
    var donnees = inclusionsPanier && inclusionsPanier[champ];
    return donnees && Object.prototype.hasOwnProperty.call(donnees, id) ? donnees[id] : undefined;
  }

  function panierArticleCatalogue(article) {
    var nom = panierValeurCatalogue('noms', article.id);
    var prix = panierValeurCatalogue('prix', article.id);
    return Object.assign({}, article, {
      nom: typeof nom === 'string' && nom.trim() ? nom : article.nom,
      prixCentimes: Number.isSafeInteger(prix) && prix >= 0 ? prix : article.prixCentimes
    });
  }

  function panierLire() {
    try {
      var brut = lireStockage('localStorage', CLE_PANIER);
      var liste = brut ? JSON.parse(brut) : [];
      return Array.isArray(liste) ? liste.filter(function (a) {
        return a && typeof a.id === 'string' && typeof a.prixCentimes === 'number';
      }).map(panierArticleCatalogue) : [];
    } catch (_) { return []; }
  }

  function panierEcrire(liste) {
    generationPanier++;
    indisponiblesPanier = new Set(liste.filter(function (article) {
      return indisponiblesPanier.has(article.id);
    }).map(function (article) { return article.id; }));
    panierSansConservation = !ecrireStockage('localStorage', CLE_PANIER, JSON.stringify(liste));
    panierRafraichir();
  }

  function panierAjouter(articles) {
    var liste = panierLire();
    var ids = new Set(liste.map(function (article) { return article.id; }));
    var ajouts = articles.filter(function (article) {
      if (ids.has(article.id)) return false;
      ids.add(article.id);
      return true;
    });
    if (ajouts.length) {
      retraitsPanier = [];
      panierEcrire(liste.concat(ajouts));
    }
    return ajouts;
  }

  function panierRetirer(id) {
    var liste = panierLire();
    var index = liste.findIndex(function (article) { return article.id === id; });
    if (index < 0) return;
    retraitsPanier.push({ article: liste[index], index: index, indisponible: indisponiblesPanier.has(id) });
    liste.splice(index, 1);
    panierEcrire(liste);
  }

  function panierAnnulerRetrait() {
    var cta = document.getElementById('tjdPanierCta');
    if (!retraitsPanier.length || cta.tjdPaiementEnCours) return;
    var retrait = retraitsPanier.pop();
    var liste = panierLire();
    if (!liste.some(function (article) { return article.id === retrait.article.id; })) {
      liste.splice(retrait.index, 0, panierArticleCatalogue(retrait.article));
      if (retrait.indisponible) indisponiblesPanier.add(retrait.article.id);
      panierEcrire(liste);
    }
    panierRendreListe();
    initPanierBoutons();
    var boutons = document.getElementById('tjdPanierListe').querySelectorAll('[data-tjd-panier-retirer]');
    var bouton = Array.from(boutons).find(function (b) { return b.getAttribute('data-tjd-panier-retirer') === retrait.article.id; });
    if (bouton) bouton.focus();
  }

  window.tjdPanierVider = function () {
    retraitsPanier = [];
    generationPanier++;
    indisponiblesPanier.clear();
    try { retirerStockage('localStorage', CLE_PANIER); } catch (_) {}
    panierRafraichir();
  };

  function panierTotalCentimes(liste) {
    return liste.reduce(function (s, a) { return s + (a.prixCentimes || 0); }, 0);
  }

  // Remonte au plus proche titre pertinent (carte catalogue, encart article, page produit
  // seule) plutôt que de dépendre d'un attribut à poser sur chaque bouton du site.
  function nomProduitProche(bouton) {
    var el = bouton;
    for (var i = 0; i < 6 && el && el.parentElement; i++) {
      el = el.parentElement;
      var titre = el.querySelector('.product__title, .conversion-offer__title, .article-produit-inline__title, h3, h2, h1');
      if (titre && titre.textContent && titre.textContent.trim()) return titre.textContent.trim().slice(0, 120);
    }
    var h1 = document.querySelector('h1');
    return h1 && h1.textContent ? h1.textContent.trim().slice(0, 120) : 'Produit Trajectoire Droit';
  }

  var PRODUIT_EXCLU_PANIER = { 'stage-methode': true };

  function panierNomSecours(bouton, produitId, texte) {
    if (produitId.startsWith('pack-partiel-')) {
      var titrePack = bouton.closest('.offre-partiels__panneau')?.querySelector('.offre-partiels__titre');
      var nomPack = bouton.getAttribute('aria-label') || '';
      if (titrePack && !produitId.startsWith('pack-partiel-l3-')) nomPack = titrePack.textContent;
      var cartePack = bouton.closest('.partiels-carte');
      var matieres = cartePack?.querySelector('h2, h3')?.textContent.trim();
      if (matieres) nomPack = 'Pack Partiel ' + produitId.split('-')[2].toUpperCase() + ', ' + matieres.charAt(0).toLowerCase() + matieres.slice(1);
      if (nomPack.includes(',')) return nomPack.trim().replace(/^Acheter le /, '').split(' · ')[0].replace(/(L[123]),/, '$1 S1,');
    }
    var libelle = texte.replace(/[·\-–:]?\s*\d+(?:[,.]\d{1,2})?\s*€\s*$/, '').replace(/^\s*Acheter\s*/i, '').trim();
    var carte = bouton.closest('.card--product');
    var titre = carte && carte.querySelector('.product__title');
    if (titre && titre.textContent.trim()) {
      var nom = titre.textContent.trim();
      libelle = libelle && !nom.toLowerCase().includes(libelle.toLowerCase()) ? libelle + ' · ' + nom : nom;
    }
    if (!libelle) libelle = nomProduitProche(bouton);
    var semestre = produitId.match(/-s([12])$/);
    if (semestre && !new RegExp('(?:^|\\W)(?:S|semestre\\s*)' + semestre[1] + '(?:$|\\W)', 'i').test(libelle)) {
      libelle += ' · S' + semestre[1];
    }
    return libelle;
  }

  function panierChoix(lien) {
    var articles = [{ id: lien.dataset.produitId, nom: lien.dataset.nom, prixCentimes: Number(lien.dataset.prix) }];
    var complement = lien.tjdComplement;
    if (complement && complement.caseComplement.checked) articles.push(complement.article);
    return articles.map(panierArticleCatalogue);
  }

  function panierSyncLien(lien) {
    var ids = new Set(panierLire().map(function (article) { return article.id; }));
    var dansPanier = panierChoix(lien).every(function (article) { return ids.has(article.id); });
    lien.disabled = dansPanier;
    lien.innerHTML = dansPanier
      ? 'Déjà dans ton panier ✓'
      : '+ <span class="tjd-panier-lien__full">Ajouter au panier</span><span class="tjd-panier-lien__short">Panier</span>';
  }

  function initPanierBoutons() {
    document.querySelectorAll('[data-tjd-produit]').forEach(function (bouton) {
      var produitId = bouton.getAttribute('data-tjd-produit');
      var echeances = bouton.getAttribute('data-tjd-echeances');
      if (!produitId || PRODUIT_EXCLU_PANIER[produitId] || echeances === '2' || echeances === '3') return;
      var parent = bouton.parentElement;
      if (!parent) return;
      var existant = parent.querySelector('[data-tjd-panier-lien="' + produitId + '"]');
      // Le lien existe déjà (ex. après un retrait depuis le tiroir) : on resynchronise juste
      // son état au lieu de le sauter, sinon "Ajouté ✓" reste affiché pour un produit retiré.
      if (existant) { panierSyncLien(existant); return; }
      var texte = texteSansAffichageRemise(bouton);
      var prixCentimes = euroVersCentimes(texte);
      if (prixCentimes == null) return;
      var nom = panierNomSecours(bouton, produitId, texte);
      var complement = complementPour(bouton, produitId);
      var lien = document.createElement('button');
      lien.type = 'button';
      lien.className = 'tjd-panier-lien';
      lien.setAttribute('data-tjd-panier-lien', produitId);
      lien.dataset.produitId = produitId;
      lien.dataset.nom = nom;
      lien.dataset.prix = String(prixCentimes);
      if (complement) {
        var etiquette = complement.caseComplement.closest('label');
        var texteComplement = etiquette ? texteSansAffichageRemise(etiquette) : '';
        lien.tjdComplement = {
          caseComplement: complement.caseComplement,
          article: {
            id: complement.id,
            nom: texteComplement.replace(/^\s*Ajouter\s+(?:aussi\s+)?/i, '').split(/\s*\(\+/)[0].trim(),
            prixCentimes: euroVersCentimes(texteComplement)
          }
        };
        complement.caseComplement.addEventListener('change', function () { panierSyncLien(lien); });
      }
      panierSyncLien(lien);
      bouton.insertAdjacentElement('afterend', lien);
    });
  }

  function panierPrixInconnu(article) {
    return !Number.isSafeInteger(article.prixCentimes) || article.prixCentimes < 0;
  }

  document.addEventListener('click', async function (e) {
    var lien = e.target.closest('[data-tjd-panier-lien]');
    if (!lien) return;
    e.preventDefault();
    var articles = panierChoix(lien);
    if (articles.some(panierPrixInconnu)) {
      await panierChargerInclusions();
      articles = articles.map(panierArticleCatalogue);
      if (articles.some(panierPrixInconnu)) {
        lien.textContent = 'Prix indisponible. Réessayer';
        return;
      }
    }
    var ajouts = panierAjouter(articles);
    if (!ajouts.length) return;
    document.querySelectorAll('[data-tjd-panier-lien]').forEach(panierSyncLien);
    lien.textContent = 'Ajouté ✓';
    panierOuvrirBadgeUnInstant();
    panierChargerInclusions();
    if (!estTestInterne() && typeof window.gtag === 'function') {
      gtag('event', 'add_to_cart', { items: ajouts.map(function (article) { return { item_id: article.id }; }), page_path: window.location.pathname });
    }
    if (!estTestInterne() && window._paq) {
      ajouts.forEach(function (article) { window._paq.push(['trackEvent', 'Ecommerce', 'AjoutPanier', article.id]); });
    }
  });

  // ---- Interface du panier (badge flottant + tiroir), injectée en JS pur : aucune page
  // HTML à modifier, exactement le même principe que la bulle de assets/js/chatbot.js. ----
  var panierUIPrete = false;
  var panierBadgeTimer = null;

  function panierInjecterCSS() {
    var style = document.createElement('style');
    style.textContent =
      '.tjd-panier-lien{display:block;margin-top:8px;background:none;border:none;padding:0;' +
      'font-family:var(--font-body,inherit);font-size:.8rem;color:var(--muted,#5B6B84);text-decoration:underline;' +
      'cursor:pointer;text-align:inherit}' +
      '.tjd-panier-lien:hover{color:var(--navy,#1A2851)}' +
      '.tjd-panier-lien:disabled{cursor:default;text-decoration:none;color:var(--emerald,#257952)}' +
      '.tjd-panier-fab{position:fixed;left:20px;bottom:20px;z-index:9997;display:inline-flex;align-items:center;' +
      'gap:8px;background:var(--navy,#1A2851);color:#fff;border:none;border-radius:999px;padding:13px 20px;' +
      'cursor:pointer;font-family:var(--font-body,inherit);font-weight:600;font-size:.9rem;' +
      'box-shadow:0 8px 24px rgba(15,26,53,.3);opacity:0;pointer-events:none;transform:translateY(10px);' +
      'transition:opacity .25s ease,transform .25s ease}' +
      '.tjd-panier-fab.tjd-panier-fab--visible{opacity:1;pointer-events:auto;transform:translateY(0)}' +
      '.tjd-panier-fab__badge{background:#AEC8F5;color:#1A2851;border-radius:999px;' +
      'min-width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;' +
      'font-size:.75rem;font-weight:700;padding:0 5px}' +
      'body:has(#tjdPanierBackdrop.open) .tjd-fab{opacity:0!important;pointer-events:none!important}' +
      '#tjdPanierBackdrop{position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,.6);display:none;' +
      'align-items:center;justify-content:center;padding:16px}' +
      '#tjdPanierBackdrop.open{display:flex}' +
      '.tjd-panier-panel{background:var(--white,#fff);border-radius:var(--r-xl,24px);padding:28px;' +
      'max-width:460px;width:100%;max-height:min(640px,85vh);display:flex;flex-direction:column;' +
      'box-shadow:0 24px 60px rgba(15,26,53,.32);position:relative;font-family:var(--font-body,inherit)}' +
      '.tjd-panier-panel__close{position:absolute;top:14px;right:14px;background:none;border:none;' +
      'font-size:1.4rem;color:var(--muted,#5B6B84);cursor:pointer;padding:6px 10px}' +
      '.tjd-panier-panel__titre{font-family:var(--font-display,serif);font-size:1.4rem;color:var(--navy,#1A2851);' +
      'margin:0 0 16px}' +
      '.tjd-panier-liste-cadre{position:relative;display:flex;flex-direction:column;flex:1;min-height:0;margin-bottom:16px}' +
      '.tjd-panier-liste{overflow-y:auto;flex:1;min-height:0}' +
      '.tjd-panier-item{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px;' +
      'padding:10px 0;border-bottom:1px solid var(--border,#E2E8F0)}' +
      '.tjd-panier-item__nom{min-width:0;overflow-wrap:anywhere;font-size:.92rem;color:var(--ink,#0F172A)}' +
      '.tjd-panier-item__prix{font-weight:700;color:var(--navy,#1A2851);white-space:nowrap}' +
      '.tjd-panier-item__retirer,#tjdPanierAnnuler{background:none;border:0;color:inherit;cursor:pointer;text-decoration:underline;' +
      'font:inherit;font-size:.85rem;min-height:44px;padding:4px 8px}' +
      '.tjd-panier-retrait{font-size:.85rem;line-height:1.3;overflow-wrap:anywhere;color:var(--ink,#0F172A)}' +
      '.tjd-panier-item__retirer:focus-visible{outline-offset:-2px}' +
      '@media(max-width:420px){.tjd-panier-panel{padding:20px}.tjd-panier-item{grid-template-columns:minmax(0,1fr) auto;gap:3px 8px}' +
      '.tjd-panier-item__nom{grid-area:1/1}.tjd-panier-item__prix{grid-area:2/1}' +
      '.tjd-panier-item__retirer{grid-area:1/2/span 2}}' +
      '.tjd-panier-indisponible{font-size:.85rem;margin:6px 0 10px;color:var(--ink,#0F172A)}' +
      '.tjd-panier-vide{color:var(--muted,#5B6B84);font-size:.92rem;text-align:center;padding:24px 0}' +
      '.tjd-panier-total{display:flex;justify-content:space-between;align-items:center;' +
      'font-family:var(--font-display,serif);font-size:1.15rem;color:var(--navy,#1A2851);' +
      'padding-top:14px;border-top:2px solid var(--border-strong,#CBD5E1);margin-bottom:16px}' +
      '.tjd-panier-total[hidden]{display:none}' +
      '.tjd-panier-cta{width:100%;padding:14px;border-radius:var(--r-md,12px);border:none;' +
      'background:var(--navy,#1A2851);color:#fff;font-weight:700;font-size:1rem;cursor:pointer}' +
      '.tjd-panier-cta:disabled{opacity:.6;cursor:default}' +
      '.tjd-panier-note{font-size:.78rem;color:var(--muted,#5B6B84);text-align:center;margin-top:10px}' +
      '.tjd-panier-liste-cadre.a-suivre::after{content:"";position:absolute;inset:auto 0 0;height:14px;' +
      'background:linear-gradient(transparent,var(--border-strong,#CBD5E1));pointer-events:none}' +
      '@media(max-width:420px) and (max-height:700px){' +
      '.tjd-panier-panel{padding:16px;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px)}' +
      '.tjd-panier-panel__titre{line-height:1.25;margin-bottom:10px;padding-right:38px}' +
      '.tjd-panier-panel__close{top:8px;right:8px}' +
      '.tjd-panier-liste-cadre{margin-bottom:10px}' +
      '.tjd-panier-item{padding:5px 0;gap:2px 8px;line-height:1.3}' +
      '.tjd-panier-total{padding-top:9px;margin-bottom:10px}' +
      '.tjd-panier-note{line-height:1.35;margin:8px 0 0}}';
    document.head.appendChild(style);
  }

  function panierInjecterMarkup() {
    var fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'tjd-panier-fab';
    fab.id = 'tjdPanierFab';
    fab.setAttribute('aria-label', 'Ouvrir le panier');
    fab.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>' +
      '<span>Panier</span><span class="tjd-panier-fab__badge" id="tjdPanierBadge">0</span>';
    document.body.appendChild(fab);

    // Le bouton panier se posait sur la barre d'achat collante et masquait son texte
    // (audit mobile du 15/10/2026) : il se cale au-dessus d'elle quand elle est affichée.
    var barreCollante = document.querySelector('.sticky-cta-bar, .sticky-cta');
    if (barreCollante) {
      var panierCaler = function () {
        var visible = getComputedStyle(barreCollante).display !== 'none';
        fab.style.bottom = visible ? (barreCollante.getBoundingClientRect().height + 12) + 'px' : '';
      };
      panierCaler();
      window.addEventListener('resize', panierCaler);
      if (typeof ResizeObserver === 'function') new ResizeObserver(panierCaler).observe(barreCollante);
    }

    var backdrop = document.createElement('div');
    backdrop.id = 'tjdPanierBackdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'tjdPanierTitre');
    backdrop.setAttribute('tabindex', '-1');
    backdrop.innerHTML =
      '<div class="tjd-panier-panel">' +
        '<button type="button" class="tjd-panier-panel__close" data-tjd-panier-fermer aria-label="Fermer le panier">✕</button>' +
        '<h2 class="tjd-panier-panel__titre" id="tjdPanierTitre">Ton panier</h2>' +
        '<div class="tjd-panier-liste-cadre"><div class="tjd-panier-liste" id="tjdPanierListe"></div></div>' +
        '<div class="tjd-panier-retrait"><span id="tjdPanierRetrait" role="status"></span>' +
        '<button type="button" id="tjdPanierAnnuler" hidden>Annuler le retrait</button></div>' +
        '<div class="tjd-panier-total" id="tjdPanierTotal" hidden><span>Total</span><span id="tjdPanierTotalMontant"></span></div>' +
        '<button type="button" class="tjd-panier-cta" id="tjdPanierCta">Passer au paiement</button>' +
        '<button type="button" class="tjd-panier-cta" id="tjdPanierContinuer" aria-describedby="tjdPanierEtatVide" data-tjd-panier-fermer hidden>Continuer les achats</button>' +
        '<p class="tjd-panier-note" id="tjdPanierEnvoi">Les liens d’accès arrivent par email après le paiement.</p>' +
        '<p class="tjd-panier-note" id="tjdPanierTemporaire" hidden>Ce panier reste disponible tant que tu gardes cette page ouverte.</p>' +
      '</div>';
    document.body.appendChild(backdrop);

    var dialogueCommun = null, overflowAvant = '', voisins = [];
    var retourEnCours = false, pageAvantPanier;
    var fermerBouton = backdrop.querySelector('[data-tjd-panier-fermer]');
    var continuerBouton = document.getElementById('tjdPanierContinuer');
    var listePanier = document.getElementById('tjdPanierListe');
    if (listePanier) {
      var verifierDefilement = function () { panierIndiquerSuite(listePanier); };
      listePanier.addEventListener('scroll', verifierDefilement, { passive: true });
      if (typeof ResizeObserver === 'function') new ResizeObserver(verifierDefilement).observe(listePanier);
    }

    function cibleRetourPanier() {
      if (fab.tabIndex !== -1) return fab;
      var ajoutVisible = Array.prototype.find.call(document.querySelectorAll('[data-tjd-panier-lien]:not(:disabled)'), function (bouton) {
        var rect = bouton.getBoundingClientRect();
        return rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
      });
      if (ajoutVisible) return ajoutVisible;
      var contenu = document.querySelector('main, [role="main"]');
      if (contenu && !contenu.hasAttribute('tabindex')) contenu.tabIndex = -1;
      return contenu;
    }
    function restaurerFocusPanier() {
      var cible = cibleRetourPanier();
      if (cible && cible.isConnected) cible.focus({ preventScroll: true });
    }
    function controles() {
      return Array.prototype.filter.call(backdrop.querySelectorAll('button, a[href], [tabindex]'), function (element) {
        return !element.disabled && element.getAttribute('tabindex') !== '-1' && element.getClientRects().length > 0;
      });
    }
    function ouvrirPanneau() {
      if (backdrop.classList.contains('open')) return;
      pageAvantPanier = { url: window.location.href, x: window.scrollX, y: window.scrollY };
      panierRendreListe();
      dialogueCommun = window.tjdDialogues && typeof window.tjdDialogues.ouvrir === 'function' && typeof window.tjdDialogues.fermer === 'function' ? window.tjdDialogues : null;
      var premier = continuerBouton.hidden ? fermerBouton : continuerBouton;
      if (dialogueCommun) {
        dialogueCommun.ouvrir(backdrop, premier, cibleRetourPanier, { preventScroll: true }, fermer);
        panierIndiquerSuite(listePanier);
        return;
      }
      overflowAvant = document.body.style.overflow;
      voisins = [];
      Array.prototype.forEach.call(document.body.children, function (element) {
        if (element === backdrop || element.contains(backdrop)) return;
        voisins.push({ element: element, inert: element.inert, cache: element.getAttribute('aria-hidden') });
        element.inert = true; element.setAttribute('aria-hidden', 'true');
      });
      backdrop.classList.add('open');
      document.body.style.overflow = 'hidden';
      (premier || backdrop).focus();
      panierIndiquerSuite(listePanier);
    }
    function fermerPanneau() {
      if (!backdrop.classList.contains('open')) return;
      if (dialogueCommun) { dialogueCommun.fermer(backdrop); return; }
      backdrop.classList.remove('open');
      voisins.forEach(function (voisin) {
        voisin.element.inert = voisin.inert;
        if (voisin.cache === null) voisin.element.removeAttribute('aria-hidden');
        else voisin.element.setAttribute('aria-hidden', voisin.cache);
      });
      voisins = [];
      document.body.style.overflow = overflowAvant;
      restaurerFocusPanier();
    }
    function panierDansHistorique() {
      return window.history?.state?.tjdPanier === true;
    }
    function ouvrir() {
      if (retourEnCours || backdrop.classList.contains('open')) return;
      if (!panierDansHistorique()) {
        try { window.history?.pushState({ ...window.history.state, tjdPanier: true }, ''); } catch (_) {}
      }
      ouvrirPanneau();
    }
    function fermer() {
      if (retourEnCours || !backdrop.classList.contains('open')) return;
      if (panierDansHistorique()) {
        retourEnCours = true;
        window.history.back();
      } else {
        fermerPanneau();
      }
    }
    window.addEventListener('popstate', function () {
      retourEnCours = false;
      if (panierDansHistorique()) {
        ouvrirPanneau();
      } else if (backdrop.classList.contains('open')) {
        var page = pageAvantPanier;
        fermerPanneau();
        // Le navigateur peut remonter jusqu'à l'ancre après l'événement popstate.
        window.setTimeout(function () {
          if (page === pageAvantPanier && window.location.href === page.url) {
            window.scrollTo({ left: page.x, top: page.y, behavior: 'instant' });
            restaurerFocusPanier();
          }
        }, 0);
      }
    });
    if (panierDansHistorique()) ouvrirPanneau();

    fab.addEventListener('click', ouvrir);
    backdrop.addEventListener('click', function (e) {
      if (e.target === backdrop || e.target.closest('[data-tjd-panier-fermer]')) fermer();
    });
    document.addEventListener('keydown', function (e) {
      if (!backdrop.classList.contains('open') || dialogueCommun) return;
      if (e.key === 'Escape') { e.preventDefault(); fermer(); }
      else if (e.key === 'Tab') {
        var liste = controles(), premier = liste[0], dernier = liste[liste.length - 1];
        if (!premier) { e.preventDefault(); backdrop.focus(); }
        else if (e.shiftKey && (document.activeElement === premier || !backdrop.contains(document.activeElement))) { e.preventDefault(); dernier.focus(); }
        else if (!e.shiftKey && (document.activeElement === dernier || !backdrop.contains(document.activeElement))) { e.preventDefault(); premier.focus(); }
      }
    });
    document.addEventListener('focusin', function (e) {
      if (backdrop.classList.contains('open') && !dialogueCommun && !backdrop.contains(e.target)) (controles()[0] || backdrop).focus();
    });
    document.getElementById('tjdPanierAnnuler').addEventListener('click', panierAnnulerRetrait);
    document.getElementById('tjdPanierCta').addEventListener('click', panierCheckout);
  }

  function panierEchapperHTML(texte) {
    return String(texte).replace(/[&<>"']/g, function (caractere) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[caractere];
    });
  }

  function panierActiverRetraits(conteneur, cta) {
    conteneur.querySelectorAll('[data-tjd-panier-retirer]').forEach(function (btn, index) {
      btn.disabled = !!cta.tjdPaiementEnCours;
      btn.addEventListener('click', function () {
        if (btn.disabled || cta.tjdPaiementEnCours) return;
        var avaitFocus = document.activeElement === btn;
        var indisponible = btn.hasAttribute('data-tjd-panier-retrait-indisponible');
        panierRetirer(btn.getAttribute('data-tjd-panier-retirer'));
        panierRendreListe();
        initPanierBoutons(); // réactive le lien d’ajout du produit retiré s’il est visible
        var continuerBouton = document.getElementById('tjdPanierContinuer');
        if (continuerBouton && !continuerBouton.hidden) continuerBouton.focus({ preventScroll: true });
        else if (indisponible) panierFocusApresIndisponibilite(cta);
        else if (avaitFocus) {
          var retraits = Array.from(conteneur.querySelectorAll('[data-tjd-panier-retirer]'));
          var cible = retraits.slice(index).find(function (bouton) { return !bouton.disabled; })
            || retraits.slice(0, index).reverse().find(function (bouton) { return !bouton.disabled; });
          if (cible) {
            cible.focus({ preventScroll: true });
            cible.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
          }
        }
      });
    });
  }

  function panierFocusApresIndisponibilite(cta) {
    var panneau = document.getElementById('tjdPanierBackdrop');
    if (!panneau?.classList?.contains('open')) return;
    var retirer = panneau.querySelector('[data-tjd-panier-retrait-indisponible]');
    var cible = retirer || (!cta.disabled ? cta : panneau.querySelector('[data-tjd-panier-fermer]'));
    if (cible) cible.focus();
  }

  function panierIndiquerSuite(conteneur) {
    if (!conteneur?.parentElement) return;
    var reste = conteneur.scrollHeight - conteneur.clientHeight - conteneur.scrollTop;
    conteneur.parentElement.classList.toggle('a-suivre', conteneur.clientHeight > 0 && reste > 2);
  }

  function panierActualiserCatalogue(liste) {
    var conteneur = document.getElementById('tjdPanierListe');
    if (!conteneur) return;
    var articles = new Map(liste.map(function (article) { return [article.id, article]; }));
    var lignes = conteneur.querySelectorAll('[data-tjd-panier-produit]');
    lignes.forEach(function (ligne) {
      var article = articles.get(ligne.getAttribute('data-tjd-panier-produit'));
      if (!article) return;
      var titre = ligne.querySelector('.tjd-panier-item__nom');
      var retirer = ligne.querySelector('.tjd-panier-item__retirer');
      var prix = ligne.querySelector('.tjd-panier-item__prix');
      var nom = article.nom || article.id;
      if (titre && titre.textContent !== nom) titre.textContent = nom;
      if (retirer) retirer.setAttribute('aria-label', 'Retirer du panier ' + nom);
      var montant = centimesVersEuro(article.prixCentimes);
      if (prix && texteSansAffichageRemise(prix) !== montant) prix.textContent = montant;
    });
    var total = document.getElementById('tjdPanierTotalMontant');
    var montantTotal = centimesVersEuro(panierTotalCentimes(liste));
    if (lignes.length && total && texteSansAffichageRemise(total) !== montantTotal) total.textContent = montantTotal;
    panierIndiquerSuite(conteneur);
  }

  function panierChargerInclusions() {
    if (inclusionsPanier) return Promise.resolve();
    if (chargementInclusionsPanier) return chargementInclusionsPanier;
    chargementInclusionsPanier = Promise.resolve().then(function () {
      return fetch('/assets/panier-inclusions.json', { cache: 'no-store', credentials: 'omit' });
    }).then(function (reponse) {
      return reponse.ok ? reponse.json() : null;
    }).then(function (donnees) {
      if (!donnees || !donnees.inclusions || typeof donnees.inclusions !== 'object'
        || !donnees.noms || typeof donnees.noms !== 'object') return;
      inclusionsPanier = donnees;
      var liste = panierLire();
      panierActualiserCatalogue(liste);
    }).catch(function () {
      // Le panier et le paiement restent disponibles si les inclusions ne chargent pas.
    }).finally(function () {
      chargementInclusionsPanier = null;
    });
    return chargementInclusionsPanier;
  }

  function panierRendreListe() {
    var liste = panierLire();
    var precisionConservation = document.getElementById('tjdPanierTemporaire');
    if (precisionConservation) precisionConservation.hidden = !liste.length || !panierSansConservation;
    var conteneur = document.getElementById('tjdPanierListe');
    var totalBloc = document.getElementById('tjdPanierTotal');
    var cta = document.getElementById('tjdPanierCta');
    var continuerBouton = document.getElementById('tjdPanierContinuer');
    var noteEnvoi = document.getElementById('tjdPanierEnvoi');
    if (!conteneur) return;
    var annuler = document.getElementById('tjdPanierAnnuler');
    var annonce = document.getElementById('tjdPanierRetrait');
    var retrait = retraitsPanier[retraitsPanier.length - 1];
    if (annuler) {
      annuler.hidden = !retrait;
      annuler.disabled = !!cta.tjdPaiementEnCours;
    }
    if (annonce) {
      var message = retrait ? 'Support retiré · ' + (retrait.article.nom || retrait.article.id) + '.' : '';
      if (annonce.textContent !== message) annonce.textContent = message;
    }
    var nombre = liste.length;
    var vide = nombre === 0;
    var titrePanier = document.getElementById('tjdPanierTitre');
    if (titrePanier) {
      var titre = vide ? 'Ton panier' : 'Panier · ' + nombre + (nombre === 1 ? ' support' : ' supports');
      if (titrePanier.textContent !== titre) titrePanier.textContent = titre;
    }
    if (continuerBouton) continuerBouton.hidden = !vide;
    if (noteEnvoi) noteEnvoi.hidden = vide;
    cta.hidden = vide;
    if (vide) {
      conteneur.innerHTML = '<p class="tjd-panier-vide" id="tjdPanierEtatVide">Ton panier est vide.</p>';
      totalBloc.hidden = true;
      cta.disabled = true;
      panierIndiquerSuite(conteneur);
      return;
    }
    conteneur.innerHTML = liste.map(function (a, index) {
      var id = panierEchapperHTML(a.id);
      var nom = panierEchapperHTML(a.nom || a.id);
      var indisponible = indisponiblesPanier.has(a.id);
      var refAlerte = 'tjdPanierIndisponible' + index;
      var description = indisponible ? ' data-tjd-panier-retrait-indisponible aria-describedby="' + refAlerte + '"' : '';
      return '<div><div class="tjd-panier-item" data-tjd-panier-produit="' + id +
        '"><span class="tjd-panier-item__nom">' + nom + '</span>' +
        '<span class="tjd-panier-item__prix" data-tjd-prix-ligne="' + id + '">' + centimesVersEuro(a.prixCentimes) + '</span>' +
        '<button type="button" class="tjd-panier-item__retirer" data-tjd-panier-retirer="' + id + '" aria-label="Retirer du panier ' + nom + '"' + description + '>Retirer</button></div>' +
        (indisponible ? '<p class="tjd-panier-indisponible" id="' + refAlerte + '">Cet article est indisponible. Il faut le retirer pour passer au paiement.</p>' : '') +
        '</div>';
    }).join('');
    document.getElementById('tjdPanierTotalMontant').textContent = centimesVersEuro(panierTotalCentimes(liste));
    totalBloc.hidden = false;
    cta.disabled = !!cta.tjdPaiementEnCours || panierPaiementBloque(liste);
    panierActiverRetraits(conteneur, cta);
    panierIndiquerSuite(conteneur);
    panierChargerInclusions();
  }

  function panierRafraichir() {
    var badge = document.getElementById('tjdPanierBadge');
    var fab = document.getElementById('tjdPanierFab');
    if (!badge || !fab) return;
    var n = panierLire().length;
    badge.textContent = String(n);
    fab.tabIndex = n > 0 ? 0 : -1;
    fab.classList.toggle('tjd-panier-fab--visible', n > 0);
    if (document.getElementById('tjdPanierBackdrop').classList.contains('open')) panierRendreListe();
  }

  function panierOuvrirBadgeUnInstant() {
    var fab = document.getElementById('tjdPanierFab');
    if (!fab) return;
    fab.classList.add('tjd-panier-fab--pulse');
    clearTimeout(panierBadgeTimer);
    panierBadgeTimer = setTimeout(function () { fab.classList.remove('tjd-panier-fab--pulse'); }, 600);
  }

  function panierCheckout() {
    var bouton = document.getElementById('tjdPanierCta');
    if (bouton.disabled || bouton.tjdPaiementEnCours) return;
    var liste = panierLire();
    if (panierPaiementBloque(liste)) return;
    panierLancerPaiement(liste);
  }

  function panierDesactiverRetraits(desactiver) {
    var annuler = document.getElementById('tjdPanierAnnuler');
    if (annuler) annuler.disabled = desactiver;
    var conteneur = document.getElementById('tjdPanierListe');
    if (!conteneur || !conteneur.querySelectorAll) return;
    conteneur.querySelectorAll('[data-tjd-panier-retirer]').forEach(function (bouton) {
      bouton.disabled = desactiver;
    });
  }

  function panierLancerPaiement(liste, reprise) {
    var cta = document.getElementById('tjdPanierCta');
    var texteOriginal = cta.textContent;
    var generation = generationPanier;
    cta.disabled = true;
    cta.textContent = 'Chargement…';
    panierDesactiverRetraits(true);

    var corps = { produitIds: liste.map(function (a) { return a.id; }) };
    preparerRetour(corps);
    corps.attemptId = creerAttemptId();
    corps.attemptCreatedAt = Math.floor(Date.now() / 1000);
    if (lireStockage('localStorage', 'tjd_consent') === 'granted') {
      var fbp = lireCookie('_fbp');
      var fbc = lireCookie('_fbc');
      if (fbp) corps.fbp = fbp;
      if (fbc) corps.fbc = fbc;
      corps.consentMarketing = true;
    }
    corps.landingPage = lireStockage('sessionStorage', 'tjd_landing_page') || window.location.pathname.replace(/^\//, '');
    corps.pageActuelle = adresseRetourPaiement();
    corps.deviceType = typeAppareil();
    corps.viewport = Math.max(document.documentElement.clientWidth || 0, window.innerWidth || 0)
      + 'x' + Math.max(document.documentElement.clientHeight || 0, window.innerHeight || 0);
    corps.internalTest = estTestInterne();
    if (!corps.internalTest) corps.essaiDol = lireStockage('sessionStorage', 'tjd_dol_vu');
    var totalPack = liste.length === 1 && liste[0].id.startsWith('pack-')
      ? document.getElementById('tjdPanierTotalMontant') : null;
    ajouterCodePromo(corps, null, totalPack, reprise);
    var referrerSession = lireStockage('sessionStorage', 'tjd_referrer');
    if (referrerSession) corps.referrer = referrerSession;
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (cle) {
      var val = lireStockage('sessionStorage', 'tjd_' + cle);
      if (val) corps[cle] = val;
    });
    ajouterAttributionPublication(corps);

    try {
      if (!estTestInterne() && typeof window.gtag === 'function') {
        gtag('event', 'begin_checkout', {
          items: liste.map(function (a) { return { item_id: a.id }; }),
          page_path: window.location.pathname
        });
      }
    } catch (_) {}
    try {
      if (!estTestInterne() && window._paq) {
        window._paq.push(['trackEvent', 'Ecommerce', 'ClicAcheterPanier', liste.map(function (a) { return a.id; }).join('+')]);
      }
    } catch (_) {}

    ajouterRecuComportement(corps);
    corps = preparerTentative(corps, 'panier');
    function panierToujoursCourant() {
      var courant = panierLire();
      return generation === generationPanier && courant.length === corps.produitIds.length
        && courant.every(function (article, index) { return article.id === corps.produitIds[index]; });
    }
    function restaurerPanier() {
      cta.textContent = texteOriginal;
      panierRendreListe();
    }
    demanderPaiement(corps, cta, texteOriginal)
      .then(function (d) {
        if (!panierToujoursCourant()) { restaurerPanier(); return; }
        if (!d.url) throw creerErreurCheckout('URL Stripe absente', 'reponse_incomplete', 200);
        try {
          if (!estTestInterne() && lireStockage('localStorage', 'tjd_consent') === 'granted' && typeof window.fbq === 'function') {
            fbq('track', 'InitiateCheckout', { content_ids: liste.map(function (a) { return a.id; }), content_type: 'product' });
          }
        } catch (_) {}
        mesurerCheckout('CheckoutCree', 'panier');
        delete TENTATIVES_PAIEMENT.panier;
        ouvrirPaiement(d.url, corps.pageActuelle, corps);
      })
      .catch(function (erreur) {
        if (!panierToujoursCourant()) { restaurerPanier(); return; }
        mesurerCheckout('CheckoutErreur', 'panier', {
          type: erreur && erreur.tjdType ? erreur.tjdType : 'reseau',
          statut: erreur && Number.isInteger(erreur.tjdStatut) ? erreur.tjdStatut : 0
        });
        if (erreur && erreur.tjdIndisponibles) {
          indisponiblesPanier = new Set(erreur.tjdIndisponibles.filter(function (id) {
            return corps.produitIds.includes(id);
          }));
          if (indisponiblesPanier.size) {
            restaurerPanier();
            panierFocusApresIndisponibilite(cta);
            return;
          }
        }
        messagePaiement(cta, erreur, function (prixCentimes) {
          if (cta.disabled || cta.tjdPaiementEnCours || !panierToujoursCourant()) return false;
          panierLancerPaiement(liste, reprendreSansCadeau(corps, prixCentimes));
        });
        cta.disabled = false;
        cta.textContent = texteOriginal;
        panierDesactiverRetraits(false);
      });
  }

  function initPanier() {
    if (panierUIPrete) return;
    panierUIPrete = true;
    panierInjecterCSS();
    panierInjecterMarkup();
    panierRafraichir();
    initPanierBoutons();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPanier);
  } else {
    initPanier();
  }

  // Avec defer, une première image peut apparaître avant que le script
  // des onglets ait rendu le duo L3 sélectionnable.
  if (retourStripe) {
    function reprendreApresChargement() { window.requestAnimationFrame(retrouverOffre); }
    if (document.readyState === 'complete') reprendreApresChargement();
    else document.addEventListener('DOMContentLoaded', reprendreApresChargement, { once: true });
  }

  function initAchatsBarresAvecComplement() {
    var offres = Array.from(document.querySelectorAll('main [data-tjd-produit][data-tjd-bump-checkbox]'));
    if (!offres.length) return;
    document.querySelectorAll('.sticky-cta-bar [data-tjd-produit], .sticky-cta [data-tjd-produit]').forEach(function (bouton) {
      var produitId = bouton.getAttribute('data-tjd-produit');
      var correspondances = offres.filter(function (offre) {
        return offre.getAttribute('data-tjd-produit') === produitId;
      });
      if (correspondances.length !== 1 || bouton.hasAttribute('data-tjd-bump-checkbox')) return;
      var offre = correspondances[0];
      var complement = complementPour(offre, produitId);
      if (!complement) return;
      var label = complement.caseComplement.closest('label');
      var titreComplement = label && label.querySelector('strong');
      var texteInitial = texteSansAffichageRemise(bouton);
      var prixFiche = euroVersCentimes(texteInitial);
      var texteComplement = label && texteSansAffichageRemise(label);
      var prixComplement = euroVersCentimes(texteComplement);
      if (!titreComplement || prixFiche == null || prixComplement == null) return;

      var nomComplement = titreComplement.textContent.trim().replace(/^Semestre ([12]).*$/i, 'S$1');
      var nomAccessible = texteComplement.trim().replace(/^Ajouter aussi\s+/i, '').split(/\s*\(\+/)[0];
      var semestre = produitId.match(/-s([12])$/);
      var deuxSemestres = semestre && /^S[12]$/.test(nomComplement) && nomComplement !== 'S' + semestre[1];
      var libelleAvecComplement = deuxSemestres ? 'S1 + S2' : 'Fiche et ' + nomComplement;
      var etiquetteAvecComplement = deuxSemestres
        ? 'Acheter les fiches S1 et S2'
        : 'Acheter la fiche complète et ' + nomAccessible;
      var etiquetteInitiale = bouton.getAttribute('aria-label');
      var barre = bouton.closest('.sticky-cta-bar, .sticky-cta');
      var titre = barre.querySelector('.sticky-cta-bar__text strong');
      if (titre) {
        titre.textContent = texteSansAffichageRemise(titre).replace(/\s*·\s*[\d]+[,.]?\d{0,2}\s*€\s*$/, '');
      }

      // Le paiement direct reprend la case du bouton principal. Les liens panier gardent leur choix existant.
      bouton.tjdOffreAvecComplement = offre;
      bouton.tjdActualiserAchatBarre = function () {
        if (bouton.tjdPaiementEnCours) return;
        var avecComplement = complement.caseComplement.checked;
        var prix = centimesVersEuro(prixFiche + prixComplement).replace(' ', '\u00a0');
        bouton.textContent = avecComplement ? libelleAvecComplement + ' · ' + prix : texteInitial;
        if (avecComplement) bouton.setAttribute('aria-label', etiquetteAvecComplement + ' · ' + prix);
        else if (etiquetteInitiale) bouton.setAttribute('aria-label', etiquetteInitiale);
        else bouton.removeAttribute('aria-label');
      };
      complement.caseComplement.addEventListener('change', function () {
        var message = bouton.parentNode.querySelector('.tjd-checkout-message');
        if (message) message.remove();
        bouton.tjdActualiserAchatBarre();
      });
      bouton.tjdActualiserAchatBarre();
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAchatsBarresAvecComplement);
  } else {
    initAchatsBarresAvecComplement();
  }
})();
