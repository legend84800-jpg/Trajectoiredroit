/* =========================================================
   TrajectoireDroit — main.js
   Initialisations communes à toutes les pages.
   ========================================================= */

/* ----- ATTRIBUTION : landing page, referrer et UTM -----
   Capturés à la première page vue de la session, pour que chaque vente et
   chaque lead puissent être reliés à la page et à la source qui les ont
   amenés (voir achat.js et api/create-checkout.js pour la suite).
   sessionStorage meurt avec l'onglet : une arrivée avec UTM est donc aussi
   gardée 30 jours en localStorage (dernier contact gagne), puis recopiée en
   sessionStorage à la première page d'une session suivante sans UTM, pour
   qu'un achat différé reste attribué au réseau qui a amené le visiteur. */
(function () {
  var CLES_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];
  var CLE_LOCALE = 'tjd_attribution';
  var DUREE_MAX = 30 * 24 * 60 * 60 * 1000;

  function lire(nom, cle) {
    try { return window[nom].getItem(cle); } catch (e) { return null; }
  }
  function ecrire(nom, cle, val) {
    try {
      if (val) window[nom].setItem(cle, val);
      else window[nom].removeItem(cle);
    } catch (e) {}
  }
  function remplirSession(contact) {
    ecrire('sessionStorage', 'tjd_landing_page', contact.landing_page || '/');
    ecrire('sessionStorage', 'tjd_referrer', contact.referrer || '');
    CLES_UTM.forEach(function (cle) {
      ecrire('sessionStorage', 'tjd_' + cle, contact[cle] || '');
    });
  }

  var params;
  try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
  var contact = {
    landing_page: window.location.pathname.replace(/^\//, '') || '/',
    referrer: (document.referrer || '').slice(0, 200)
  };
  var porteUtm = false;
  CLES_UTM.forEach(function (cle) {
    var val = params.get(cle);
    if (val) { contact[cle] = val.slice(0, 100); porteUtm = true; }
  });

  // Arrivée avec UTM : nouveau contact, il remplace l'ancien dans l'onglet
  // comme dans la mémoire de 30 jours.
  if (porteUtm) {
    remplirSession(contact);
    contact.ts = Date.now();
    try { ecrire('localStorage', CLE_LOCALE, JSON.stringify(contact)); } catch (e) {}
    return;
  }

  if (lire('sessionStorage', 'tjd_landing_page')) return;

  // Nouvelle session sans UTM : on reprend le dernier contact UTM s'il date
  // de moins de 30 jours, sinon on garde la page et le referrer du moment.
  var memorise = null;
  try { memorise = JSON.parse(lire('localStorage', CLE_LOCALE) || 'null'); } catch (e) {}
  if (memorise && typeof memorise.ts === 'number' && Date.now() - memorise.ts < DUREE_MAX) {
    remplirSession(memorise);
    return;
  }
  remplirSession(contact);
})();

/* ----- SKIP LINK (accessibilité clavier) -----
   Injecté en JS car le site n'a pas de gabarit HTML partagé : chaque
   page reçoit le lien sans qu'il faille éditer 75 fichiers un par un. */
(function () {
  var main = document.querySelector('main');
  if (!main) return;
  if (!main.id) main.id = 'main-content';
  var skip = document.createElement('a');
  skip.className = 'skip-link';
  skip.href = '#' + main.id;
  skip.textContent = 'Aller au contenu';
  document.body.insertBefore(skip, document.body.firstChild);
})();

/* Fenêtres superposées. Le clavier reste dans la fenêtre ouverte, puis revient
   au bouton qui l'a ouverte. Les aperçus agrandis conservent leur fenêtre parente. */
window.tjdDialogues = (function () {
  var pile = [];
  function controles(noeud) {
    return Array.prototype.filter.call(noeud.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'), function (el) {
      return !el.disabled && el.getAttribute('tabindex') !== '-1' && !el.hidden && el.getClientRects().length > 0;
    });
  }
  function ouvrir(noeud, premier, declencheur, optionsRetour, fermerSurEchap) {
    if (pile.some(function (etat) { return etat.noeud === noeud; })) return;
    var etat = { noeud: noeud, retour: declencheur || document.activeElement, overflow: document.body.style.overflow, inert: noeud.inert, cache: noeud.getAttribute('aria-hidden'), voisins: [], optionsRetour: optionsRetour, fermerSurEchap: fermerSurEchap };
    noeud.inert = false; noeud.removeAttribute('aria-hidden');
    Array.prototype.forEach.call(document.body.children, function (voisin) {
      if (voisin === noeud || voisin.contains(noeud)) return;
      etat.voisins.push({ noeud: voisin, inert: voisin.inert, cache: voisin.getAttribute('aria-hidden') });
      voisin.inert = true;
      voisin.setAttribute('aria-hidden', 'true');
    });
    pile.push(etat);
    noeud.classList.add('open');
    document.body.style.overflow = 'hidden';
    (premier || controles(noeud)[0] || noeud).focus();
    document.dispatchEvent(new CustomEvent('tjd:dialogue'));
  }
  function fermer(noeud) {
    var position = pile.findIndex(function (etat) { return etat.noeud === noeud; });
    if (position < 0) return;
    while (pile.length > position) {
      var etat = pile.pop();
      etat.noeud.classList.remove('open');
      etat.noeud.inert = etat.inert;
      if (etat.cache === null) etat.noeud.removeAttribute('aria-hidden');
      else etat.noeud.setAttribute('aria-hidden', etat.cache);
      etat.voisins.forEach(function (voisin) {
        voisin.noeud.inert = voisin.inert;
        if (voisin.cache === null) voisin.noeud.removeAttribute('aria-hidden');
        else voisin.noeud.setAttribute('aria-hidden', voisin.cache);
      });
      document.body.style.overflow = etat.overflow;
      var retour = typeof etat.retour === 'function' ? etat.retour() : etat.retour;
      if (retour && retour.isConnected) retour.focus(etat.optionsRetour);
    }
    document.dispatchEvent(new CustomEvent('tjd:dialogue'));
  }
  document.addEventListener('keydown', function (e) {
    var etat = pile[pile.length - 1];
    if (!etat) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (etat.fermerSurEchap) etat.fermerSurEchap();
      else fermer(etat.noeud);
    } else if (e.key === 'Tab') {
      var liste = controles(etat.noeud);
      var premier = liste[0], dernier = liste[liste.length - 1];
      if (!premier) { e.preventDefault(); etat.noeud.focus(); return; }
      if (e.shiftKey && (document.activeElement === premier || !etat.noeud.contains(document.activeElement))) {
        e.preventDefault(); dernier.focus();
      } else if (!e.shiftKey && (document.activeElement === dernier || !etat.noeud.contains(document.activeElement))) {
        e.preventDefault(); premier.focus();
      }
    }
  });
  document.addEventListener('focusin', function (e) {
    var etat = pile[pile.length - 1];
    if (etat && !etat.noeud.contains(e.target)) (controles(etat.noeud)[0] || etat.noeud).focus();
  });
  return { ouvrir: ouvrir, fermer: fermer, estOuvert: function () { return pile.length > 0; } };
})();

/* ----- RECHERCHE SITE-WIDE -----
   Le moteur et son index se chargent seulement à la première recherche. */
(function () {
  var chargement = null;
  function initialiser() {
    var host = document.querySelector('.site-header__cta');
    if (!host) return;
    var trigger = document.createElement('button');
    trigger.type = 'button'; trigger.className = 'search-trigger';
    trigger.setAttribute('aria-label', 'Rechercher sur le site');
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>';
    host.insertBefore(trigger, host.firstChild);
    function ouvrir(reprendre) {
      if (window.tjdOuvrirRecherche) { window.tjdOuvrirRecherche(reprendre === true); return; }
      if (chargement) return;
      trigger.setAttribute('aria-busy', 'true');
      chargement = document.createElement('script');
      chargement.src = '/assets/js/recherche.js?v=052f53ac';
      chargement.onload = function () {
        trigger.removeAttribute('aria-busy');
        var erreur = document.querySelector('.search-load-error'); if (erreur) erreur.remove();
        if (window.tjdOuvrirRecherche) window.tjdOuvrirRecherche(reprendre === true);
      };
      chargement.onerror = function () {
        trigger.removeAttribute('aria-busy'); chargement.remove(); chargement = null;
        var ancien = document.querySelector('.search-load-error');
        if (ancien) ancien.remove();
        var message = document.createElement('p'); message.className = 'search-load-error'; message.setAttribute('role', 'status');
        message.appendChild(document.createTextNode('La recherche est indisponible. '));
        var lien = document.createElement('a'); lien.href = '/formations.html'; lien.textContent = 'Ouvrir le catalogue';
        message.appendChild(lien); host.appendChild(message);
      };
      document.body.appendChild(chargement);
    }
    trigger.addEventListener('click', ouvrir);
    document.addEventListener('keydown', function (e) {
      var actif = document.activeElement;
      var tag = actif && actif.tagName;
      if ((e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) && !window.tjdDialogues.estOuvert() && tag !== 'INPUT' && tag !== 'TEXTAREA' && !(actif && actif.isContentEditable)) {
        e.preventDefault();
        var rechercheMobile = document.querySelector('#mobileNav.open [data-mobile-search]');
        if (rechercheMobile) rechercheMobile.click();
        else ouvrir();
      }
    });
    if (window.history.state?.tjdRechercheRetour && window.performance.getEntriesByType('navigation')[0]?.type === 'back_forward') {
      ouvrir(true);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialiser);
  else initialiser();
})();

/* ----- APERÇU PDF (modale) -----
   Injecté une seule fois pour la galerie [data-apercu] ou un lien [data-apercu-direct].
   Le CTA de la modale
   porte data-tjd-produit : achat.js gère déjà le clic globalement, pas besoin de le refaire ici. */
(function () {
  function init() {
    var triggers = document.querySelectorAll('[data-apercu]');
    function liensDirects() { return document.querySelectorAll('a[data-apercu-direct]'); }
    if (!triggers.length && !liensDirects().length && !document.querySelector('[data-apercus-dynamiques]')) return;
    if (document.getElementById('apercuModal')) return;

    var modal = document.createElement('div');
    modal.className = 'apercu-backdrop';
    modal.id = 'apercuModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'apercuTitle apercuSub');
    modal.setAttribute('tabindex', '-1');
    modal.innerHTML =
      '<div class="apercu-panel">' +
      '<div class="apercu-head">' +
      '<div><h3 id="apercuTitle"></h3><p id="apercuSub" hidden></p></div>' +
      '<button class="apercu-close" data-apercu-close aria-label="Fermer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 5L19 19"/><path d="M19 5L5 19"/></svg></button>' +
      '</div>' +
      '<div class="apercu-imgs-cadre">' +
      '<div class="apercu-imgs" id="apercuImgs"></div>' +
      '<p class="apercu-chargement" role="status" hidden>Chargement de l’aperçu…</p>' +
      '</div>' +
      '<p class="sr-only" id="apercuEtat" role="status"></p>' +
      '<p class="apercu-hint apercu-hint--attente"><span>Tu peux agrandir chaque page.</span></p>' +
      '<div class="apercu-foot">' +
      '<span class="price" id="apercuPrice"></span>' +
      '<a class="btn btn--primary" id="apercuCta" href="#" target="_blank" rel="noopener">Acheter le PDF</a>' +
      '</div>' +
      '</div>';
    document.body.appendChild(modal);

    /* La visionneuse ajuste d’abord la page à la largeur du téléphone. */
    var viewer = document.createElement('div');
    viewer.className = 'apercu-zoom';
    viewer.setAttribute('role', 'dialog');
    viewer.setAttribute('aria-modal', 'true');
    viewer.setAttribute('aria-label', 'Aperçu de la page');
    viewer.setAttribute('tabindex', '-1');
    viewer.innerHTML =
      '<button type="button" class="apercu-zoom__close" aria-label="Fermer l’agrandissement"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5L19 19"/><path d="M19 5L5 19"/></svg></button>' +
      '<button type="button" class="apercu-zoom__toggle" aria-controls="apercuZoomPage">Agrandir</button>' +
      '<div class="apercu-zoom__scroll" id="apercuZoomPage" tabindex="0" role="region" aria-label="Page affichée"><img alt=""></div>' +
      '<p class="apercu-zoom__hint">Fais défiler l’image pour lire toute la page.</p>' +
      '<div class="apercu-zoom__navigation" hidden>' +
        '<button type="button" class="apercu-zoom__precedente" aria-label="Page précédente" aria-controls="apercuZoomPage"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>Précédente</button>' +
        '<span class="apercu-zoom__compteur" role="status"></span>' +
        '<button type="button" class="apercu-zoom__suivante" aria-label="Page suivante" aria-controls="apercuZoomPage">Suivante<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>' +
      '</div>' +
      '<div class="apercu-zoom__achat" hidden data-emplacement="apercu-agrandi"><a class="btn btn--primary" href="#"></a></div>';
    document.body.appendChild(viewer);
    var viewerImg = viewer.querySelector('img');
    var viewerScroll = viewer.querySelector('.apercu-zoom__scroll');
    var viewerToggle = viewer.querySelector('.apercu-zoom__toggle');
    var viewerClose = viewer.querySelector('.apercu-zoom__close');
    var viewerNav = viewer.querySelector('.apercu-zoom__navigation');
    var viewerPrevious = viewer.querySelector('.apercu-zoom__precedente');
    var viewerNext = viewer.querySelector('.apercu-zoom__suivante');
    var viewerStatus = viewer.querySelector('.apercu-zoom__compteur');
    var viewerAchat = viewer.querySelector('.apercu-zoom__achat');
    var viewerCta = viewerAchat.querySelector('a');
    var imgsBox = document.getElementById('apercuImgs');
    var etatApercu = document.getElementById('apercuEtat');
    var chargementApercu = modal.querySelector('.apercu-chargement');
    var aideApercu = modal.querySelector('.apercu-hint');
    var pagesViewer = [];
    var positionViewer = 0;
    var typeVisionneuse = 'direct';
    var offreGalerie = null;
    var defilementAvantApercuDirect = null;
    var groupes = new Map();
    triggers.forEach(function (bouton) {
      var nom = bouton.getAttribute('data-apercu-groupe');
      var vignette = nom && bouton.querySelector('img');
      if (!vignette) return;
      if (!groupes.has(nom)) groupes.set(nom, []);
      groupes.get(nom).push(vignette);
    });
    var tentativesApercu = 0;
    var retourEnCours = false;

    function etatHistorique() { return window.history.state?.tjdApercu; }
    function ajouterHistorique(etat) {
      try { window.history.pushState({ ...window.history.state, tjdApercu: etat }, ''); } catch (_) {}
    }
    function demanderRetour(noeud, type) {
      if (retourEnCours) return;
      if (etatHistorique()?.type !== type) {
        window.tjdDialogues.fermer(noeud);
        return;
      }
      retourEnCours = true;
      window.history.back();
    }

    function reglerZoom(agrandi) {
      viewer.classList.toggle('apercu-zoom--agrandi', agrandi);
      viewerToggle.textContent = agrandi ? 'Voir la page entière' : 'Agrandir';
    }
    function afficherImage(src, alt, detail) {
      viewerImg.src = src;
      viewerImg.alt = alt;
      viewer.classList.toggle('apercu-zoom--detail', detail);
      viewerScroll.scrollTop = 0;
      viewerScroll.scrollLeft = 0;
    }
    function afficherPage(position) {
      var im = pagesViewer[position];
      if (!im) return;
      positionViewer = position;
      if (im.hidden) {
        closeViewer();
        return;
      }
      afficherImage(im.src, im.alt, im.getAttribute('data-detail') === '1');
      viewerPrevious.setAttribute('aria-disabled', position === 0);
      viewerNext.setAttribute('aria-disabled', position === pagesViewer.length - 1);
      viewerStatus.textContent = viewerNav.hidden ? '' : 'Page ' + (position + 1) + ' sur ' + pagesViewer.length;
      var etat = etatHistorique();
      if ((etat?.type === 'zoom' || etat?.type === 'groupe' || etat?.type === 'cas') && etat.page !== position) {
        try {
          window.history.replaceState({ ...window.history.state, tjdApercu: { ...etat, page: position } }, '');
        } catch (_) {}
      }
    }
    function reglerAchatZoom(offre) {
      var visible = !!offre && reglerAchatApercu(viewerCta, offre);
      viewerAchat.hidden = !visible;
      viewer.classList.toggle('apercu-zoom--achat', visible);
      if (!visible) {
        viewerCta.removeAttribute('data-tjd-produit');
        viewerCta.textContent = '';
      }
    }
    function ouvrirVisionneuse(pages, position, retourFocus, type, offre) {
      if (!pages[position]) return;
      pagesViewer = pages;
      typeVisionneuse = type;
      viewerNav.hidden = pagesViewer.length < 2;
      viewer.classList.toggle('apercu-zoom--plusieurs', !viewerNav.hidden);
      reglerAchatZoom(offre);
      reglerZoom(false);
      window.tjdDialogues.ouvrir(viewer, viewerClose, retourFocus, undefined, closeViewer);
      afficherPage(position);
    }
    function ouvrirExtraitsCas(bouton, position) {
      var pages = JSON.parse(offreGalerie.getAttribute('data-extraits-cas')).map(function (src, i) {
        var image = new Image();
        image.alt = offreGalerie.getAttribute('data-apercu-title') + ', extrait ' + (i + 1);
        image.src = src;
        return image;
      });
      ouvrirVisionneuse(pages, position, bouton, 'cas', offreGalerie);
    }
    function ouvrirBrouillon(bouton) {
      var im = new Image();
      im.alt = 'Le brouillon et le plan du premier sujet';
      im.src = bouton.getAttribute('data-brouillon');
      ouvrirVisionneuse([im], 0, bouton, 'brouillon', offreGalerie);
      function montrerPlan() {
        if (typeVisionneuse !== 'brouillon' || viewerImg.src !== im.src) return;
        viewerScroll.scrollTop = viewerImg.offsetHeight * Number(bouton.getAttribute('data-position'));
      }
      if (viewerImg.complete) montrerPlan();
      else viewerImg.addEventListener('load', montrerPlan, { once: true });
    }
    function openViewer(im, bouton) {
      var pages = Array.from(imgsBox.querySelectorAll('.apercu-page img'));
      ouvrirVisionneuse(pages, pages.indexOf(im), function () {
        var cible = pagesViewer[positionViewer]?.parentElement;
        if (cible && !cible.disabled) return cible;
        return bouton.disabled ? modal.querySelector('.apercu-close') : bouton;
      }, 'zoom', offreGalerie);
    }
    function ouvrirApercuDirect(lien) {
      typeVisionneuse = 'direct';
      pagesViewer = [];
      viewerNav.hidden = true;
      viewer.classList.remove('apercu-zoom--plusieurs');
      reglerAchatZoom(null);
      reglerZoom(false);
      var matiere = document.getElementById(lien.getAttribute('aria-describedby'));
      var alt = lien.querySelector('img')?.alt || lien.getAttribute('data-apercu-alt') ||
        'Extrait de la fiche complète' + (matiere ? ' · ' + matiere.textContent.trim() : '');
      defilementAvantApercuDirect = { adresse: window.location.href, gauche: window.scrollX, haut: window.scrollY };
      window.tjdDialogues.ouvrir(viewer, viewerClose, lien, { preventScroll: true }, closeViewer);
      afficherImage(lien.href, alt, false);
    }
    function closeViewer() {
      demanderRetour(viewer, typeVisionneuse);
    }
    viewerClose.addEventListener('click', closeViewer);
    viewerToggle.addEventListener('click', function () {
      var position = viewerScroll.scrollTop / viewerImg.offsetWidth;
      reglerZoom(!viewer.classList.contains('apercu-zoom--agrandi'));
      viewerScroll.scrollLeft = 0;
      viewerScroll.scrollTop = position * viewerImg.offsetWidth;
    });
    viewerPrevious.addEventListener('click', function () { afficherPage(positionViewer - 1); });
    viewerNext.addEventListener('click', function () { afficherPage(positionViewer + 1); });
    viewer.addEventListener('keydown', function (e) {
      if (viewerNav.hidden || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target === viewerScroll && viewerScroll.scrollWidth > viewerScroll.clientWidth) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      afficherPage(positionViewer + (e.key === 'ArrowLeft' ? -1 : 1));
    });

    function reglerAchatApercu(cta, btn) {
      var price = btn.getAttribute('data-apercu-price') || '';
      var ctaVal = btn.getAttribute('data-apercu-cta') || '#';
      if (ctaVal && !ctaVal.startsWith('http')) {
        cta.href = '#';
        cta.setAttribute('data-tjd-produit', ctaVal);
      } else {
        cta.href = ctaVal;
        cta.removeAttribute('data-tjd-produit');
      }
      var libelles = {
        'cas-pratique-': 'les cas pratiques corrigés',
        'coma-': 'le commentaire d’arrêt corrigé',
        'commentaire-arret-': 'les commentaires d’arrêt corrigés',
        'dissertation-': 'les dissertations corrigées',
        'fiche-arret-': 'les fiches d’arrêt',
        'fiche-': 'la fiche complète',
        'cours-fiche-': 'la fiche complète',
        'cours-images-': 'le cours en images',
        'citations-': 'la fiche de citations',
        'maj-': 'les majeures préparées'
      };
      var format = Object.keys(libelles).find(function (prefixe) { return ctaVal.startsWith(prefixe); });
      var niveau = format === 'maj-' ? btn.getAttribute('data-apercu-niveau') : '';
      var detail = (niveau || '') + (price ? ' · ' + price : '');
      if (niveau) detail = detail.replace(/ /g, '\u00a0');
      var libelle = btn.getAttribute('data-apercu-libelle-achat') || libelles[format] || 'le PDF';
      cta.textContent = 'Acheter ' + libelle + (niveau ? ' ' : '') + detail;
      return Boolean(price) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(ctaVal);
    }
    function open(btn) {
      offreGalerie = btn;
      modal.classList.toggle('apercu-backdrop--avec-plan', btn.parentElement?.classList.contains('apercu-choix-plan') ?? false);
      var idPlan = btn.getAttribute('data-apercu-plan');
      var modelePlan = idPlan && document.getElementById(idPlan)?.content;
      var imgs;
      try { imgs = JSON.parse(btn.getAttribute('data-apercu') || '[]'); } catch (e) { imgs = []; }
      var legendes;
      try { legendes = JSON.parse(btn.getAttribute('data-apercu-legendes') || '[]'); } catch (_) { legendes = []; }
      if (!Array.isArray(legendes)) legendes = [];
      var titre = btn.getAttribute('data-apercu-title') || 'Aperçu';
      var liste = btn.getAttribute('data-titre-liste');
      /* La matière reste seule en grand. L’année, le semestre et le format passent
         sur une petite ligne dessous, pour rester lisibles sur un téléphone. */
      var morceaux = titre.split(' · ');
      if (morceaux.length === 1) {
        var annee = titre.match(/^(.+?) (L[123](?: .*)?)$/);
        if (annee) morceaux = [annee[1], annee[2]];
      }
      var details = morceaux.slice(1);
      if (modelePlan) details.push(liste || 'Plan');
      var complement = btn.getAttribute('data-apercu-sub')?.trim();
      document.getElementById('apercuTitle').textContent = morceaux[0];
      var sousTitre = document.getElementById('apercuSub');
      sousTitre.textContent = [details.join(' · '), complement].filter(Boolean).join('\n');
      sousTitre.hidden = !sousTitre.textContent;
      document.getElementById('apercuPrice').textContent = btn.getAttribute('data-apercu-price') || '';
      reglerAchatApercu(document.getElementById('apercuCta'), btn);
      imgsBox.innerHTML = '';
      if (modelePlan) {
        imgsBox.appendChild(modelePlan.cloneNode(true));
        if (btn.getAttribute('data-extraits-cas')) {
          var accesCas = document.createElement('button');
          accesCas.type = 'button';
          accesCas.className = 'apercu-plan__brouillon';
          accesCas.setAttribute('aria-haspopup', 'dialog');
          accesCas.setAttribute('data-lire-cas', '');
          accesCas.textContent = 'Lire les extraits du cas 1';
          imgsBox.querySelector('.apercu-plan__sujet').appendChild(accesCas);
        }
        imgsBox.setAttribute('tabindex', '0');
        imgsBox.setAttribute('role', 'region');
        imgsBox.setAttribute('aria-labelledby', 'apercuTitle');
      } else {
        imgsBox.removeAttribute('tabindex');
        imgsBox.removeAttribute('role');
        imgsBox.removeAttribute('aria-labelledby');
      }
      etatApercu.textContent = '';
      chargementApercu.hidden = imgs.length === 0;
      aideApercu.hidden = Boolean(modelePlan);
      aideApercu.classList.add('apercu-hint--attente');
      var pagesEnAttente = imgs.length;
      function terminerAttente(bouton, imageChargee) {
        if (bouton.disabled) {
          bouton.disabled = false;
          pagesEnAttente--;
        }
        if (imageChargee) aideApercu.classList.remove('apercu-hint--attente');
        if (imageChargee || !pagesEnAttente) chargementApercu.hidden = true;
      }
      imgs.forEach(function (src, position) {
        var im = document.createElement('img');
        var detail = /-zoom\.(jpg|webp|png)$/.test(src);
        var numero = position + 1;
        var legende = typeof legendes[position] === 'string' ? legendes[position].trim() : '';
        var texteAction = document.createElement('span');
        texteAction.hidden = true;
        im.loading = position === 0 ? 'eager' : 'lazy';
        im.alt = legende || (detail ? 'Gros plan sur une page' : 'Extrait ' + numero + ' du document');
        if (detail) im.setAttribute('data-detail', '1');
        var bouton = document.createElement('button'); bouton.type = 'button'; bouton.className = 'apercu-page';
        bouton.disabled = true;
        var nomExtrait = 'l’extrait ' + numero + (legende ? ' · ' + legende : '');
        var nomAgrandir = 'Agrandir ' + nomExtrait;
        bouton.setAttribute('aria-label', nomAgrandir);

        im.addEventListener('error', function () {
          if (!bouton.isConnected) return;
          im.hidden = true;
          texteAction.hidden = false;
          texteAction.textContent = 'Réessayer';
          bouton.classList.add('apercu-page--indisponible');
          bouton.removeAttribute('aria-disabled');
          bouton.setAttribute('aria-label', 'Réessayer de charger ' + nomExtrait);
          etatApercu.textContent = 'Impossible de charger l’extrait ' + numero + '.';
          terminerAttente(bouton, false);
        });
        im.addEventListener('load', function () {
          if (!bouton.isConnected) return;
          if (im.hidden) {
            var defilement = imgsBox.scrollTop;
            im.hidden = false;
            texteAction.hidden = true;
            bouton.classList.remove('apercu-page--indisponible');
            bouton.removeAttribute('aria-disabled');
            bouton.setAttribute('aria-label', nomAgrandir);
            imgsBox.scrollTop = defilement;
            etatApercu.textContent = 'L’extrait ' + numero + ' est chargé.';
          }
          terminerAttente(bouton, true);
        });
        bouton.addEventListener('click', function (e) {
          if (retourEnCours || bouton.disabled) return;
          if (!im.hidden) {
            var etat = etatHistorique();
            if (etat?.type === 'apercu') ajouterHistorique({ type: 'zoom', index: etat.index, page: position });
            openViewer(im, bouton);
            try { if (window.gtag) gtag('event', 'apercu_zoom', { image: src.split('/').pop() }); } catch (_) {}
            return;
          }
          e.stopPropagation();
          if (bouton.getAttribute('aria-disabled') === 'true') return;
          bouton.setAttribute('aria-disabled', 'true');
          bouton.removeAttribute('aria-label');
          texteAction.textContent = 'Chargement…';
          var url = new URL(src, document.baseURI);
          url.searchParams.append('tjd-apercu-retry', Date.now() + '-' + (++tentativesApercu));
          im.loading = 'eager';
          im.src = url.href;
        });
        bouton.appendChild(im);
        bouton.appendChild(texteAction);
        if (legende) {
          var texteLegende = document.createElement('span');
          texteLegende.className = 'apercu-page__legende';
          texteLegende.textContent = legende;
          bouton.appendChild(texteLegende);
        }
        imgsBox.appendChild(bouton);
        im.src = src;
      });
      imgsBox.scrollTop = 0;
      window.tjdDialogues.ouvrir(modal, modal.querySelector('.apercu-close'), btn, { preventScroll: true }, close);
    }
    function close() { demanderRetour(modal, 'apercu'); }
    function afficherHistorique() {
      retourEnCours = false;
      var etat = etatHistorique();
      if (etat?.type !== typeVisionneuse) {
        var defilementRetour = !etat && typeVisionneuse === 'direct' && viewer.classList.contains('open')
          ? defilementAvantApercuDirect : null;
        window.tjdDialogues.fermer(viewer);
        defilementAvantApercuDirect = null;
        if (defilementRetour && defilementRetour.adresse === window.location.href) {
          window.scrollTo({ left: defilementRetour.gauche, top: defilementRetour.haut, behavior: 'instant' });
        }
      }

      var bouton = ['apercu', 'zoom', 'brouillon', 'cas'].includes(etat?.type) ? triggers[etat.index] : null;
      if (!bouton) window.tjdDialogues.fermer(modal);
      else if (!modal.classList.contains('open')) open(bouton);

      if (viewer.classList.contains('open')) return;
      if (etat?.type === 'zoom') {
        var image = imgsBox.querySelectorAll('.apercu-page img')[etat.page];
        if (image) openViewer(image, image.parentElement);
        else demanderRetour(viewer, 'zoom');
      } else if (etat?.type === 'cas') {
        var cas = imgsBox.querySelector('[data-lire-cas]');
        if (cas) ouvrirExtraitsCas(cas, etat.page);
      } else if (etat?.type === 'brouillon') {
        var acces = imgsBox.querySelector('[data-brouillon]');
        if (acces) ouvrirBrouillon(acces);
      } else if (etat?.type === 'direct') {
        var lien = liensDirects()[etat.index];
        if (lien) ouvrirApercuDirect(lien);
      } else if (etat?.type === 'groupe' && triggers[etat.index]) {
        var declencheur = triggers[etat.index];
        var groupe = groupes.get(declencheur.getAttribute('data-apercu-groupe'));
        if (groupe) ouvrirVisionneuse(groupe, etat.page, declencheur, 'groupe', declencheur);
      }
    }
    triggers.forEach(function (bouton, index) {
      bouton.addEventListener('click', function () {
        if (retourEnCours || modal.classList.contains('open') || viewer.classList.contains('open')) return;
        var groupe = groupes.get(bouton.getAttribute('data-apercu-groupe'));
        var page = groupe ? groupe.indexOf(bouton.querySelector('img')) : -1;
        if (page >= 0) {
          ajouterHistorique({ type: 'groupe', index: index, page: page });
          ouvrirVisionneuse(groupe, page, bouton, 'groupe', bouton);
        } else {
          ajouterHistorique({ type: 'apercu', index: index });
          open(bouton);
        }
        try {
          if (window.gtag && !bouton.getAttribute('data-apercu-plan')) {
            gtag('event', 'apercu_open', { matiere: bouton.getAttribute('data-apercu-title') || '' });
          }
        } catch (_) {}
      });
    });
    liensDirects().forEach(function (lien) { lien.setAttribute('aria-haspopup', 'dialog'); });
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var lien = e.target.closest('a[data-apercu-direct]');
      if (!lien) return;
      e.preventDefault();
      if (retourEnCours || viewer.classList.contains('open')) return;
      ajouterHistorique({ type: 'direct', index: Array.from(liensDirects()).indexOf(lien) });
      ouvrirApercuDirect(lien);
      try { if (window.gtag) gtag('event', 'apercu_zoom', { image: lien.pathname.split('/').pop() }); } catch (_) {}
    });
    modal.addEventListener('click', function (e) {
      var lienCorrige = e.target.closest('a[data-debut-corrige]');
      if (lienCorrige && lienCorrige.pathname === window.location.pathname &&
          !e.button && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        var introduction = document.getElementById('introduction');
        if (introduction) {
          e.preventDefault();
          var etatPage = { ...window.history.state };
          delete etatPage.tjdApercu;
          window.history.replaceState(etatPage, '', '#introduction');
          window.tjdDialogues.fermer(modal);
          introduction.setAttribute('tabindex', '-1');
          introduction.focus({ preventScroll: true });
          introduction.scrollIntoView();
          return;
        }
      }
      var cas = e.target.closest('[data-lire-cas]');
      if (cas && !retourEnCours && !viewer.classList.contains('open')) {
        ajouterHistorique({ type: 'cas', index: Array.from(triggers).indexOf(offreGalerie), page: 0 });
        ouvrirExtraitsCas(cas, 0);
        return;
      }
      var acces = e.target.closest('[data-brouillon]');
      if (acces && !retourEnCours && !viewer.classList.contains('open')) {
        ajouterHistorique({ type: 'brouillon', index: Array.from(triggers).indexOf(offreGalerie) });
        ouvrirBrouillon(acces);
        return;
      }
      if (e.target === modal || e.target.closest('[data-apercu-close]')) close();
    });
    window.addEventListener('popstate', function () {
      // Le navigateur restaure d’abord le défilement de l’entrée.
      window.setTimeout(afficherHistorique, 0);
    });
    afficherHistorique();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/* Sur téléphone, la barre basse laisse la place aux choix déjà visibles.
   Sa hauteur réelle réserve l'espace nécessaire lorsque les textes reviennent à la ligne. */
(function () {
  function initialiser() {
    var barres = Array.prototype.slice.call(document.querySelectorAll('.sticky-cta-bar, .sticky-cta'));
    if (!barres.length) return;
    var media = window.matchMedia('(max-width: 768px)');
    var visibles = new Set();
    // Devant la carte de fin d'article, la barre s'efface aussi sur ordinateur,
    // car elle vend souvent un autre PDF que la carte (27/12/2026).
    var carteFin = document.querySelector('[data-emplacement="fin-article"]');
    var attente = false;
    function actualiser() {
      attente = false;
      var suspendre = visibles.has(carteFin) || media.matches && (visibles.size > 0 || window.tjdDialogues.estOuvert() ||
        !!document.querySelector('#mobileNav.open, #tjdPanierBackdrop.open, #exitModal.open'));
      var hauteur = 0;
      barres.forEach(function (barre) {
        if (barre.classList.contains('tjd-sticky-suspended') !== suspendre) barre.classList.toggle('tjd-sticky-suspended', suspendre);
        if (getComputedStyle(barre).display !== 'none') hauteur = Math.max(hauteur, barre.getBoundingClientRect().height);
      });
      var valeur = Math.ceil(hauteur) + 'px';
      if (document.documentElement.style.getPropertyValue('--tjd-sticky-height') !== valeur) document.documentElement.style.setProperty('--tjd-sticky-height', valeur);
    }
    function programmer() {
      if (attente) return;
      attente = true;
      (window.requestAnimationFrame || function (fn) { setTimeout(fn, 16); })(actualiser);
    }
    var observation = typeof IntersectionObserver === 'function' ? new IntersectionObserver(function (entrees) {
      entrees.forEach(function (entree) {
        if (entree.isIntersecting && (entree.target === bandeau || entree.target === carteFin || entree.intersectionRatio >= 0.5)) visibles.add(entree.target); else visibles.delete(entree.target);
      });
      programmer();
    }, { threshold: [0, 0.5] }) : null;
    var bandeau = null;
    function observerBandeau() {
      var nouveau = document.getElementById('urgencyBanner');
      if (nouveau === bandeau) return;
      if (bandeau) { if (observation) observation.unobserve(bandeau); visibles.delete(bandeau); }
      bandeau = nouveau;
      if (bandeau && observation) observation.observe(bandeau);
      programmer();
    }
    if (observation) {
      document.querySelectorAll('main [data-tjd-produit], .site-footer').forEach(function (element) {
        if (!element.closest('.sticky-cta-bar, .sticky-cta')) observation.observe(element);
      });
      if (carteFin) observation.observe(carteFin);
      observerBandeau();
    }
    if (typeof ResizeObserver === 'function') {
      var tailles = new ResizeObserver(programmer);
      barres.forEach(function (barre) { tailles.observe(barre); });
    }
    if (typeof MutationObserver === 'function') new MutationObserver(function (mutations) {
      if (mutations.some(function (mutation) {
        return mutation.target === document.body || (mutation.target.matches && mutation.target.matches('#mobileNav, #urgencyBanner, #tjdPanierBackdrop, #exitModal'));
      })) { observerBandeau(); programmer(); }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    document.addEventListener('tjd:dialogue', programmer);
    window.addEventListener('tjd:consent', programmer);
    window.addEventListener('resize', programmer, { passive: true });
    if (media.addEventListener) media.addEventListener('change', programmer);
    actualiser();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialiser);
  else initialiser();
})();

/* Les fiches empilées sur téléphone reprennent les titres des colonnes du tableau. */
(function () {
  function initialiser() {
    document.querySelectorAll('main .article-table-scroll table, main table[data-tableau-lecture], main table.table-arrets, main table.table-sujets-mobile').forEach(function (table) {
      if (!table.tHead || table.tHead.rows.length !== 1) return;
      var entetes = Array.from(table.tHead.rows[0].cells);
      var titres = entetes.map(function (cellule) {
        return cellule.textContent.trim().replace(/\s+/g, ' ');
      });
      if (titres.length < 2 || titres.slice(1).some(function (titre) { return !titre; })) return;
      var cellules = Array.from(table.querySelectorAll('tbody td'));
      if (!cellules.length || cellules.some(function (cellule) {
        return cellule.rowSpan !== 1 || cellule.cellIndex + cellule.colSpan > titres.length;
      })) return;
      cellules.forEach(function (cellule) {
        if (cellule.getAttribute('role') === 'rowheader' || cellule.colSpan > 1) return;
        var titre = titres[cellule.cellIndex];
        if (!titre) return;
        cellule.dataset.label = titre;
        var reference = entetes[cellule.cellIndex].querySelector('.reference-texte, .reference-arret');
        if (reference) cellule.dataset.referenceLibelle = reference.className;
      });
      if (!table.matches('.table-arrets, .table-sujets-mobile')) {
        table.setAttribute('data-libelles-mobiles', '');
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialiser);
  else initialiser();
})();

/* Le rapport Matomo regroupe les événements par article, emplacement et produit.
   Pour les affichages, compter les visites distinctes, y compris après un retour sur la page. */
(function () {
  var produitsVus = new Set();
  window.tjdMesurerCarteFin = function (action, produit) {
    if (!produit || window.tjdTestInterne || !window._paq) return;
    var page = window.location.pathname;
    var nom = page + ' | fin-article | ' + produit;
    try {
      // Un clic sur le bouton prouve aussi que le lecteur l'a vu.
      if (!produitsVus.has(produit)) {
        window._paq.push(['trackContentImpression', 'fin-article', produit, page]);
        window._paq.push(['trackEvent', 'CarteFinArticle', 'Affichage', nom]);
        produitsVus.add(produit);
      }
      if (action !== 'Affichage') window._paq.push(['trackEvent', 'CarteFinArticle', action, nom]);
    } catch (_) {
      // Une panne de la mesure doit laisser le paiement disponible.
    }
  };

  function initialiser() {
    if (typeof IntersectionObserver !== 'function') return;
    var boutons = document.querySelectorAll('[data-emplacement="fin-article"] [data-tjd-produit]');
    if (!boutons.length) return;
    var observation = new IntersectionObserver(function (entrees) {
      entrees.forEach(function (entree) {
        if (!entree.isIntersecting || entree.intersectionRatio < 0.5) return;
        window.tjdMesurerCarteFin('Affichage', entree.target.getAttribute('data-tjd-produit'));
        observation.unobserve(entree.target);
      });
    }, { threshold: 0.5 });
    boutons.forEach(function (bouton) { observation.observe(bouton); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialiser);
  else initialiser();
})();

/* ----- DARK MODE -----
   Le script anti-flash dans <head> applique déjà le thème au plus tôt.
   Ce bloc gère le bouton toggle une fois le DOM prêt.                   */
(function () {
  var THEME_KEY = 'tjd-theme';
  var html = document.documentElement;

  function currentTheme() {
    return html.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    if (theme === 'dark') {
      html.setAttribute('data-theme', 'dark');
    } else {
      html.removeAttribute('data-theme');
    }
    localStorage.setItem(THEME_KEY, theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0F1A2E' : '#1A2851');
    // Swap logo header : logo-tjd.svg (fond clair) ↔ logo-tjd-light.svg (fond sombre)
    var headerLogo = document.querySelector('.site-header .logo__img');
    if (headerLogo) {
      var src = headerLogo.getAttribute('src') || '';
      if (theme === 'dark' && src.indexOf('logo-tjd-light.svg') === -1) {
        headerLogo.setAttribute('src', src.replace('logo-tjd.svg', 'logo-tjd-light.svg'));
      } else if (theme !== 'dark') {
        headerLogo.setAttribute('src', src.replace('logo-tjd-light.svg', 'logo-tjd.svg'));
      }
    }
  }

  function setIcon(btn) {
    if (!btn) return;
    var dark = currentTheme() === 'dark';
    btn.setAttribute('aria-label', dark ? 'Mode clair' : 'Mode sombre');
    /* soleil en dark, lune en light */
    btn.innerHTML = dark
      ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.getElementById('themeToggle');
    if (btn) {
      setIcon(btn);
      btn.addEventListener('click', function () {
        applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
        setIcon(btn);
      });
    }
    // Synchronise le logo header avec le thème initial (lu depuis localStorage par l'anti-flash script)
    var headerLogo = document.querySelector('.site-header .logo__img');
    if (headerLogo && currentTheme() === 'dark') {
      var src = headerLogo.getAttribute('src') || '';
      if (src.indexOf('logo-tjd-light.svg') === -1) {
        headerLogo.setAttribute('src', src.replace('logo-tjd.svg', 'logo-tjd-light.svg'));
      }
    }
  });
})();

(function () {
  'use strict';

  // ----- 1. Année dynamique dans le footer -----
  var year = document.getElementById('footerYear');
  if (year) year.textContent = new Date().getFullYear();

  // ----- 2. Fade-in au scroll -----
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add('appear');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    document.querySelectorAll('.fade-in').forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll('.fade-in').forEach(function (el) { el.classList.add('appear'); });
  }

  // ----- 3. Burger menu mobile -----
  var burger = document.getElementById('burgerBtn');
  var mobileNav = document.getElementById('mobileNav');
  var BURGER_ICON = '<svg class="nav-icon" aria-hidden="true"><use href="assets/nav-icons.svg#icon-menu"/></svg>';
  var CLOSE_ICON = '<svg class="nav-icon" aria-hidden="true"><use href="assets/nav-icons.svg#icon-close"/></svg>';
  if (burger && mobileNav) {
    var mediaMenuMobile = window.matchMedia('(max-width: 1080px)');
    var libelleOuvrirMenu = burger.getAttribute('aria-label') || 'Ouvrir le menu';
    var defilementAvantMenu = '';
    var retourMenu = burger;
    var lienFiches = document.querySelector('.primary-nav .has-megamenu > .nav-item__link');
    var accesDirect = document.querySelector('.site-header__cta a[href*="formations.html"]');
    var premierFormat = mobileNav.querySelector('.mobile-nav__format');
    var formats = premierFormat && premierFormat.closest('details');
    var boutonFiches;

    // Le lien « Voir les fiches » mène au catalogue. Sur les pages avec
    // « Mon compte », le bouton Fiches ouvre directement la liste des formats.
    if (lienFiches && accesDirect) {
      // Le catalogue réécrit l’adresse du lien quand l’étudiant change d’année.
      accesDirect.classList.add('fiches-direct');
      var livre = lienFiches.querySelector('.nav-icon');
      if (livre) accesDirect.prepend(livre.cloneNode(true));
    } else if (lienFiches && formats) {
      boutonFiches = document.createElement('button');
      boutonFiches.type = 'button';
      boutonFiches.className = 'fiches-mobile';
      boutonFiches.setAttribute('aria-controls', mobileNav.id);
      boutonFiches.setAttribute('aria-expanded', 'false');
      boutonFiches.append(...lienFiches.cloneNode(true).childNodes);
      lienFiches.closest('nav').after(boutonFiches);
      boutonFiches.addEventListener('click', function () { basculerMenuMobile(boutonFiches); });
    }

    function reglerMenuMobile(ouvert) {
      if (mobileNav.classList.contains('open') === ouvert) return;
      mobileNav.classList.toggle('open', ouvert);
      mobileNav.hidden = !ouvert;
      burger.setAttribute('aria-expanded', String(ouvert));
      if (boutonFiches) boutonFiches.setAttribute('aria-expanded', String(ouvert));
      burger.setAttribute('aria-label', ouvert ? 'Fermer le menu' : libelleOuvrirMenu);
      burger.innerHTML = ouvert ? CLOSE_ICON : BURGER_ICON;
      if (ouvert) {
        defilementAvantMenu = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        mobileNav.querySelectorAll('details.mobile-nav__group[open]').forEach(function (rubrique) {
          rubrique.open = false;
        });
        // Le bandeau d'urgence peut décaler l'en-tête quand la page est en haut.
        var headerEl = document.querySelector('.site-header');
        if (headerEl) mobileNav.style.top = headerEl.getBoundingClientRect().bottom + 'px';
        mobileNav.scrollTop = 0;
        if (retourMenu === boutonFiches) {
          formats.open = true;
          formats.querySelector('summary').focus({ preventScroll: true });
        }
      } else {
        document.body.style.overflow = defilementAvantMenu;
      }
    }
    function basculerMenuMobile(declencheur) {
      if (mediaMenuMobile.matches && !window.tjdDialogues.estOuvert()) {
        retourMenu = declencheur;
        reglerMenuMobile(!mobileNav.classList.contains('open'));
      }
    }
    burger.addEventListener('click', function () { basculerMenuMobile(burger); });
    mobileNav.addEventListener('click', function (evenement) {
      if (evenement.target.closest('a[href]')) reglerMenuMobile(false);
    });
    function fermerMenuSurOrdinateur() {
      if (!mediaMenuMobile.matches) reglerMenuMobile(false);
    }
    if (typeof mediaMenuMobile.addEventListener === 'function') {
      mediaMenuMobile.addEventListener('change', fermerMenuSurOrdinateur);
    } else if (typeof mediaMenuMobile.addListener === 'function') {
      mediaMenuMobile.addListener(fermerMenuSurOrdinateur);
    }
    document.addEventListener('keydown', function (evenement) {
      if (evenement.defaultPrevented || !mobileNav.classList.contains('open') || window.tjdDialogues.estOuvert()) return;
      if (evenement.key === 'Escape') {
        evenement.preventDefault();
        reglerMenuMobile(false);
        retourMenu.focus({ preventScroll: true });
      } else if (evenement.key === 'Tab') {
        var controles = (boutonFiches ? [boutonFiches, burger] : [burger]).concat(Array.prototype.filter.call(
          mobileNav.querySelectorAll('a[href], button, summary, input, select, textarea, [tabindex]'),
          function (element) {
            return !element.disabled && element.tabIndex >= 0 && element.getClientRects().length > 0
              && getComputedStyle(element).visibility === 'visible';
          }
        ));
        var position = controles.indexOf(document.activeElement);
        if (position < 0 && evenement.shiftKey) position = 0;
        var pas = evenement.shiftKey ? -1 : 1;
        evenement.preventDefault();
        controles[(position + pas + controles.length) % controles.length].focus();
      }
    });
    // Recherche + thème masqués du header sous 1080px faute de place (voir style.css) :
    // les 2 actions rapides du menu mobile relaient les boutons desktop existants,
    // recherchés au clic (pas à l'init) pour ne pas dépendre de leur ordre de création.
    var mobileSearchBtn = mobileNav.querySelector('[data-mobile-search]');
    if (mobileSearchBtn) {
      mobileSearchBtn.addEventListener('click', function () {
        reglerMenuMobile(false);
        burger.focus({ preventScroll: true });
        var trigger = document.querySelector('.search-trigger');
        if (trigger) trigger.click();
      });
    }
    var mobileThemeBtn = mobileNav.querySelector('[data-mobile-theme]');
    if (mobileThemeBtn) {
      var mobileThemeLabel = mobileThemeBtn.querySelector('[data-mobile-theme-label]');
      var syncMobileThemeLabel = function () {
        if (mobileThemeLabel) {
          mobileThemeLabel.textContent = document.documentElement.getAttribute('data-theme') === 'dark' ? 'Mode clair' : 'Mode sombre';
        }
      };
      syncMobileThemeLabel();
      mobileThemeBtn.addEventListener('click', function () {
        var toggle = document.getElementById('themeToggle');
        if (toggle) toggle.click();
        syncMobileThemeLabel();
      });
    }
  }

  // ----- 4. Bascule saisonnière : bandeau, zone haute de l'accueil, bouton collant -----
  // Tout le contenu vient d'un seul fichier, assets/data/saison.json. La routine qui
  // le mettait à jour est abandonnée (décision de Julien du 28/12/2026), et les pages
  // ne réservent plus de place au bandeau. Le fichier ne sert plus qu'à une offre datée. Règle de sécurité : si le fichier manque, est mal
  // formé ou si sa période est terminée (date "fin" passée), rien ne change et
  // chaque page garde exactement son affichage codé en dur. Le compte à rebours
  // n'apparaît que si le fichier donne une vraie échéance ("compte_a_rebours_fin"),
  // jamais un faux compte à rebours qui repart à chaque visite.
  // Le fichier peut aussi porter une liste "periodes" écrite à l'avance : la page
  // affiche celle dont les dates (debut, fin) contiennent le jour, pour que la
  // bascule tombe à minuit et pas à l'heure où la routine tourne.
  // Les clics du bandeau et du bouton collant partent dans Matomo (catégorie
  // "saison", libellé = id de la période) pour mesurer ce que la période rapporte.
  (function () {
    if (!window.fetch || !window.JSON) return;
    var chemin = window.location.pathname;
    var page = chemin.split('/').pop() || 'index.html';
    var estAccueil = chemin === '/' || chemin === '/index.html';
    var nomPage = page.replace(/\.html$/, '');

    function pageDans(liste) {
      if (!liste || !liste.length) return false;
      for (var i = 0; i < liste.length; i++) {
        var cible = String(liste[i]).replace(/\.html$/, '');
        if (cible === 'accueil' || cible === 'index') { if (estAccueil) return true; }
        else if (cible.slice(-1) === '*') { if (nomPage.indexOf(cible.slice(0, -1)) === 0) return true; }
        else if (cible === nomPage) return true;
      }
      return false;
    }
    function texte(v) { return typeof v === 'string' && v.trim() ? v.trim() : null; }
    function lienSur(v) {
      var l = texte(v);
      return l && !/^\s*javascript:/i.test(l) ? l : null;
    }
    function el(tag, classe, contenu) {
      var n = document.createElement(tag);
      if (classe) n.className = classe;
      if (contenu) n.textContent = contenu;
      return n;
    }
    function lireSession(cle) { try { return sessionStorage.getItem(cle); } catch (e) { return null; } }
    function ecrireSession(cle) { try { sessionStorage.setItem(cle, '1'); } catch (e) {} }
    function suivreClic(lien, action, idPeriode) {
      lien.addEventListener('click', function () {
        if (window._paq) window._paq.push(['trackEvent', 'saison', action, idPeriode]);
      });
    }

    function bandeau(b, idPeriode, offrePartiels) {
      var header = document.querySelector('.site-header');
      var lien = b && lienSur(b.lien);
      var fort = b && texte(b.etiquette_forte);
      if (!header || !lien || !fort || b.actif === false) return;
      if (pageDans(b.masquer_sur)) return;
      // Liste blanche facultative : si elle existe, le bandeau ne sort que sur ces pages
      // (depuis le 01/10/2026, accueil et pages méthode, pour laisser les pages de vente à la fiche).
      if (b.afficher_sur && b.afficher_sur.length && !pageDans(b.afficher_sur)) return;
      var cleFerme = 'saisonBandeauFerme:' + idPeriode;
      if (lireSession(cleFerme)) return;

      var echeance = texte(b.compte_a_rebours_fin) ? new Date(b.compte_a_rebours_fin).getTime() : NaN;
      var avecDecompte = !isNaN(echeance) && echeance > Date.now();

      var banner = el('div', offrePartiels ? 'urgency-banner urgency-banner--partiels' : 'urgency-banner');
      banner.id = 'urgencyBanner';
      if (b.theme === 'noel') banner.classList.add('urgency-banner--noel');
      if (offrePartiels && nomPage === 'formations' && document.getElementById('a-l-unite')) {
        banner.classList.add('urgency-banner--sur-catalogue');
        lien = '#a-l-unite';
      }
      var a = el('a', 'urgency-banner__link');
      a.href = lien;
      suivreClic(a, 'clic-bandeau', idPeriode);
      if (offrePartiels) {
        a.appendChild(el('span', 'urgency-banner__reduction', '−' + offrePartiels.taux + '\u00a0%'));
      } else {
        var dot = el('span', 'urgency-banner__dot');
        dot.setAttribute('aria-hidden', 'true');
        a.appendChild(dot);
      }
      var label = el('span', 'urgency-banner__label');
      label.appendChild(el('span', 'urgency-banner__label-strong', fort));
      if (texte(b.etiquette)) {
        label.appendChild(offrePartiels ? el('span', 'urgency-banner__scope', b.etiquette) : document.createTextNode(b.etiquette));
      }
      a.appendChild(label);
      if (texte(b.puce)) a.appendChild(el('span', 'urgency-banner__chip', b.puce));
      var countdown = null;
      if (avecDecompte) {
        var groupe = el('span', 'urgency-banner__countdown-group');
        groupe.appendChild(el('span', 'urgency-banner__countdown-label', texte(b.compte_a_rebours_libelle) || 'Ferme dans'));
        countdown = el('span', 'urgency-banner__countdown');
        groupe.appendChild(countdown);
        a.appendChild(groupe);
      }
      var cta = el('span', 'urgency-banner__cta', (texte(b.bouton) || 'En savoir plus') + ' ');
      var fleche = el('span', 'urgency-banner__cta-arrow', '→');
      fleche.setAttribute('aria-hidden', 'true');
      cta.appendChild(fleche);
      a.appendChild(cta);
      banner.appendChild(a);
      var fermer = el('button', 'urgency-banner__close', '✕');
      fermer.type = 'button';
      fermer.setAttribute('aria-label', 'Fermer ce message');
      banner.appendChild(fermer);
      header.parentNode.insertBefore(banner, header);

      // Le bandeau s'insère après coup et décale tout le contenu vers le bas.
      // Si la page vient d'atterrir sur une ancre (ex : #fiches depuis un
      // article de blog), on recale une fois, sans animation, sur la cible réelle.
      if (window.location.hash) {
        var ancre = document.getElementById(window.location.hash.slice(1));
        if (ancre) {
          var root = document.documentElement;
          var scrollCssAvant = root.style.scrollBehavior;
          root.style.scrollBehavior = 'auto';
          ancre.scrollIntoView({ behavior: 'auto', block: 'start' });
          root.style.scrollBehavior = scrollCssAvant;
        }
      }

      var minuteur = null;
      if (countdown) {
        var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
        var seg = function (n, unit) { return '<span class="urgency-banner__countdown-seg">' + n + '<small>' + unit + '</small></span>'; };
        var sep = '<span class="urgency-banner__countdown-sep">:</span>';
        var maj = function () {
          var diff = echeance - Date.now();
          if (diff <= 0) { clearInterval(minuteur); banner.remove(); return; }
          var d = Math.floor(diff / 86400000);
          var h = Math.floor((diff / 3600000) % 24);
          var m = Math.floor((diff / 60000) % 60);
          var s = Math.floor((diff / 1000) % 60);
          if (offrePartiels) {
            var duree = echeance - Date.parse(offrePartiels.debut);
            banner.style.setProperty('--temps-restant', 100 * diff / duree + '%');
            countdown.innerHTML = seg(pad(d * 24 + h), 'h') + sep + seg(pad(m), 'min') + sep + seg(pad(s), 's');
          } else {
            countdown.innerHTML = seg(d, 'j') + sep + seg(pad(h), 'h') + sep + seg(pad(m), 'min') + sep + seg(pad(s), 's');
          }
        };
        maj();
        minuteur = setInterval(maj, 1000);
      }
      fermer.addEventListener('click', function () {
        if (minuteur) clearInterval(minuteur);
        banner.remove();
        ecrireSession(cleFerme);
      });
    }

    function zoneAccueil(h) {
      if (!estAccueil || !h) return;
      var titre = document.querySelector('[data-saison="hero-titre"]');
      if (titre && texte(h.titre)) titre.textContent = h.titre;

      var annonce = document.querySelector('[data-saison="hero-annonce"]');
      if (annonce && texte(h.annonce_texte)) {
        // Une seule ligne sous le titre : icône calendrier, phrase courte, puis le lien principal.
        annonce.textContent = '';
        var ligne = el('p', 'hero__saison-ligne');
        ligne.insertAdjacentHTML('beforeend', '<svg class="hero__saison-icone" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>');
        ligne.appendChild(el('span', null, h.annonce_texte + ' '));
        var liens = (h.annonce_liens || []).filter(function (l) { return l && texte(l.libelle) && lienSur(l.lien); });
        liens.forEach(function (l, i) {
          if (i > 0) ligne.appendChild(document.createTextNode(' '));
          var la = el('a', 'hero__saison-lien', l.libelle + ' →');
          la.href = l.lien;
          ligne.appendChild(la);
        });
        annonce.appendChild(ligne);
        annonce.hidden = false;
      }

      var bouton = document.querySelector('[data-saison="hero-bouton"]');
      if (bouton && h.bouton && texte(h.bouton.libelle) && lienSur(h.bouton.lien)) {
        bouton.textContent = h.bouton.libelle;
        bouton.href = h.bouton.lien;
      }
      var sous = document.querySelector('[data-saison="hero-texte"]');
      if (sous && texte(h.texte_sous_bouton)) sous.textContent = h.texte_sous_bouton;
      // Les mentions propres aux PDF n'ont pas de sens quand l'accueil pousse le stage en direct.
      var reassurance = document.querySelector('[data-saison="hero-reassurance"]');
      if (reassurance && h.masquer_reassurance_pdf === true) reassurance.hidden = true;
    }

    function boutonCollant(c, idPeriode) {
      if (!c || !pageDans(c.pages)) return;
      var barre = document.getElementById('stickyCta');
      if (!barre || !texte(c.titre) || !texte(c.libelle) || !lienSur(c.lien)) return;
      var fort = barre.querySelector('.sticky-cta-bar__text strong');
      var petit = barre.querySelector('.sticky-cta-bar__text small');
      var lien = barre.querySelector('a.btn');
      if (!fort || !lien) return;
      fort.textContent = c.titre;
      if (petit && texte(c.sous_titre)) petit.textContent = c.sous_titre;
      lien.textContent = c.libelle;
      lien.href = c.lien;
      suivreClic(lien, 'clic-bouton-collant', idPeriode);
    }

    var donneesSaison = window.tjdDonneesSaison || fetch('/assets/data/saison.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('saison ' + r.status); return r.json(); });
    donneesSaison.then(function (s) {
        if (!s) return;
        // Une période vaut si elle a un id et une fin pas encore passée, et que son
        // début (facultatif) est atteint. Aucune période en cours : affichage par défaut.
        function enCours(p) {
          if (!p || !texte(p.id) || !texte(p.fin)) return false;
          var fin = new Date(p.fin + 'T23:59:59').getTime();
          var debut = texte(p.debut) ? new Date(p.debut + 'T00:00:00').getTime() : 0;
          var maintenant = Date.now();
          return !isNaN(fin) && !isNaN(debut) && maintenant >= debut && maintenant <= fin;
        }
        var choix = null;
        if (s.periodes && s.periodes.length) {
          for (var i = 0; i < s.periodes.length; i++) {
            var p = s.periodes[i];
            if (p && enCours(p.periode)) { choix = p; break; }
          }
        } else if (enCours(s.periode)) {
          choix = s;
        }
        var offre = s.offre_partiels;
        var maintenant = Date.now();
        var offreActive = offre && Date.parse(offre.debut) <= maintenant && maintenant < Date.parse(offre.fin);
        if (offreActive) {
          try {
            var bandeauOffre = Object.assign({}, offre.bandeau, { compte_a_rebours_fin: offre.fin });
            bandeau(bandeauOffre, offre.id, offre);
          } catch (e) {}
        }
        if (!choix) return;
        var id = choix.periode.id;
        if (!offreActive) {
          try { bandeau(choix.bandeau, id); } catch (e) {}
        }
        try { zoneAccueil(choix.accueil); } catch (e) {}
        try { boutonCollant(choix.bouton_collant, id); } catch (e) {}
      })
      .catch(function () {});
  })();

  // ----- 5. Exit-intent modal (desktop + mobile, 1× par session, après engagement) -----
  // Conditions cumulées avant déclenchement :
  //   - pas déjà vu cette session
  //   - >= 30 secondes sur la page
  //   - >= 25% scrollé (preuve d'engagement)
  //   - desktop : souris quitte par le haut OU 60 secondes sans interaction
  //   - mobile (pas de mouseleave) : remontée rapide vers le haut (signal d'abandon,
  //     on referme l'onglet ou revient en arrière) OU 60 secondes sans interaction
  var modal = document.getElementById('exitModal');
  // F5 (audit CTA du 15/11/2026) : sur les pages sans fenêtre de sortie qui portent
  // une capture d'email (PDF de la page offert, ou plan du commentaire offert), une
  // fenêtre rappelle ce PDF précis et mène au formulaire. La cible est relue au moment
  // de l'affichage, car pdf-offert.js retire sa carte pour la variante B du test A/B.
  var sortieType = modal ? 'guide' : null;
  var sortieDynamique = false;
  function cibleSortie() {
    var pdf = document.querySelector('[data-tjd-pdf-offert]');
    if (pdf) return { el: pdf, type: 'pdf-offert', texte: 'Tu peux recevoir gratuitement ' + minusculeInitiale(pdf.getAttribute('data-titre') || 'le PDF de cette page') + ', par email.' };
    var plan = document.getElementById('plan-offert');
    if (plan) return { el: plan, type: 'plan-offert', texte: 'Tu peux recevoir gratuitement le plan détaillé du commentaire de ' + (plan.getAttribute('data-arret') || 'cet arrêt') + ', par email.' };
    return null;
  }
  function minusculeInitiale(t) { return t.charAt(0).toLowerCase() + t.slice(1); }
  function mesurerSortie(action) {
    try {
      if (!window.tjdTestInterne && window._paq && typeof window._paq.push === 'function') {
        window._paq.push(['trackEvent', 'Lead', action, sortieType || 'inconnu']);
      }
    } catch (_) {}
  }
  // Fenêtre de sortie coupée le 08/12/2026 (décision de Julien) : 80 à 135
  // affichages par jour pour 1 à 2 clics, et sur téléphone elle masque la page
  // pendant la lecture. Repasser SORTIE_ACTIVE à true pour la rétablir.
  var SORTIE_ACTIVE = false;
  if (SORTIE_ACTIVE && !modal && cibleSortie()) {
    sortieType = 'capture-page';
    sortieDynamique = true;
    modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'exitModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'exitModalTitle');
    modal.innerHTML = '<div class="modal"><button class="modal__close" data-close-modal aria-label="Fermer">✕</button>' +
      '<h2 id="exitModalTitle" style="margin-top:16px">Avant de partir…</h2>' +
      '<p class="lead" id="exitModalTexte" style="margin-bottom:24px"></p>' +
      '<button type="button" class="btn btn--primary btn--lg btn--full" id="exitModalAller">Recevoir le PDF</button>' +
      '<p class="text-muted" style="font-size:.82rem; margin-top:14px">Désinscription en 1 clic · Aucune carte bancaire</p></div>';
    document.body.appendChild(modal);
    modal.querySelector('#exitModalAller').addEventListener('click', function () {
      var cible = cibleSortie();
      modal.classList.remove('open');
      mesurerSortie('exit-intent-clic');
      if (!cible) return;
      cible.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(function () {
        var champ = cible.el.querySelector('input[type="email"]');
        if (champ) champ.focus({ preventScroll: true });
      }, 600);
    });
  }
  var exitShown = false;
  if (modal) {
    try { exitShown = Boolean(sessionStorage.getItem('exitShown')); } catch (_) {}
  }
  if (SORTIE_ACTIVE && modal && !exitShown) {
    var triggered = false;
    var pageLoadedAt = Date.now();
    var minTimeMs = 15000;   // 15 s minimum (abaissé le 21/09/2026, C5 : 77% de rebond et 92s de session moyenne empêchaient le seuil de 30s de s'armer pour la majorité du trafic)
    var minScroll = 0.15;    // 15 % de la page (même raison que ci-dessus)
    var estMobile = !window.matchMedia('(min-width: 768px)').matches;

    function hasEngaged() {
      var elapsed = Date.now() - pageLoadedAt;
      if (elapsed < minTimeMs) return false;
      // Vague 4.10 : jamais deux sollicitations en même temps. Le cookie-banner
      // (z-index 900) passe au-dessus de la modale exit-intent (z-index 100) et
      // la rendait confuse si les deux étaient visibles ensemble.
      var banner = document.querySelector('.cookie-banner');
      if (banner && banner.classList.contains('cookie-banner--visible')) return false;
      // Chantier 5.12 (panier) : même logique, jamais l'exit-intent par-dessus le panier ouvert.
      var panierOuvert = document.getElementById('tjdPanierBackdrop');
      if (panierOuvert && panierOuvert.classList.contains('open')) return false;
      var scrollRatio = (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight;
      return scrollRatio >= minScroll;
    }

    function fireModal() {
      if (triggered) return;
      if (sortieDynamique) {
        var cible = cibleSortie();
        if (!cible) return;
        sortieType = cible.type;
        document.getElementById('exitModalTexte').textContent = cible.texte;
      }
      triggered = true;
      modal.classList.add('open');
      mesurerSortie('exit-intent-affiche');
      try { sessionStorage.setItem('exitShown', '1'); } catch (_) {}
    }

    function onMouseLeave(e) {
      if (e.clientY <= 0 && hasEngaged()) fireModal();
    }

    if (estMobile) {
      // Pas de mouseleave sur tactile : une remontée rapide et ample vers le haut
      // de l'écran est le signal le plus proche d'une intention de quitter la page.
      var dernierScrollY = window.scrollY;
      window.addEventListener('scroll', function () {
        var delta = dernierScrollY - window.scrollY;
        dernierScrollY = window.scrollY;
        if (delta > 150 && hasEngaged()) fireModal();
      }, { passive: true });
    } else {
      document.addEventListener('mouseleave', onMouseLeave);
    }

    // Fallback commun desktop/mobile : si le visiteur reste 60 sec sans déclencher
    // le signal ci-dessus, on affiche quand même la modale (page de lecture longue).
    setTimeout(function () {
      if (!triggered && hasEngaged()) fireModal();
    }, 60000);

    modal.addEventListener('click', function (e) {
      if (e.target === modal || e.target.hasAttribute('data-close-modal')) {
        modal.classList.remove('open');
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') modal.classList.remove('open');
    });
  }

  // ----- 7b. Mega-menu / dropdown accessibilité -----
  var navItems = document.querySelectorAll('.primary-nav .has-dropdown');
  function fermerRubriques(sauf) {
    navItems.forEach(function (item) {
      if (item === sauf) return;
      clearTimeout(item._closeTimer);
      item.classList.remove('open');
      // Échap doit aussi fermer le panneau quand le pointeur ou le focus reste dessus.
      item.classList.toggle('replie', item.matches(':hover, :focus-within'));
      var link = item.querySelector('.nav-item__link');
      if (link) link.setAttribute('aria-expanded', 'false');
    });
  }
  navItems.forEach(function (item) {
    var link = item.querySelector('.nav-item__link');
    if (!link) return;
    function ouvrirRubrique() {
      fermerRubriques(item);
      clearTimeout(item._closeTimer);
      item.classList.remove('replie');
      item.classList.add('open');
      link.setAttribute('aria-expanded', 'true');
    }
    link.addEventListener('click', function (e) {
      if (!window.matchMedia('(hover: hover)').matches && !item.classList.contains('open')) {
        e.preventDefault();
        ouvrirRubrique();
      }
    });
    // Sur desktop : sync aria-expanded au hover, avec un délai avant fermeture
    // (hover-intent). Sans ce délai, un mouvement de souris en diagonale vers
    // un élément éloigné du menu (ex. le pilier L3, le plus à droite) peut
    // sortir un instant de la zone survolée et fermer le menu avant le clic.
    item.addEventListener('mouseenter', function () {
      if (window.matchMedia('(hover: hover)').matches) ouvrirRubrique();
    });
    item.addEventListener('mouseleave', function () {
      if (item.contains(document.activeElement)) return;
      item._closeTimer = setTimeout(function () {
        item.classList.remove('open');
        link.setAttribute('aria-expanded', 'false');
      }, 300);
    });
    item.addEventListener('focusin', function (e) {
      if (e.target.matches(':focus-visible')) ouvrirRubrique();
    });
    item.addEventListener('focusout', function (e) {
      if (item.contains(e.relatedTarget) || item.matches(':hover')) return;
      item.classList.remove('open');
      link.setAttribute('aria-expanded', 'false');
    });
  });

  // Le méga-menu reste dans l'écran sur les largeurs de 1 080 à 1 180 px
  // (15/11/2026). Sans ce recalage, sa partie droite sortait de l'écran
  // et la page défilait de côté alors que le menu était fermé.
  function recalerMegamenus() {
    var marge = 16;
    var largeur = document.documentElement.clientWidth;
    document.querySelectorAll('.primary-nav .megamenu').forEach(function (menu) {
      menu.style.maxWidth = (largeur - 2 * marge) + 'px';
      menu.style.setProperty('--mm-decalage', '0px');
      var r = menu.getBoundingClientRect();
      if (!r.width) return;
      var decalage = 0;
      if (r.right > largeur - marge) decalage = largeur - marge - r.right;
      if (r.left + decalage < marge) decalage = marge - r.left;
      menu.style.setProperty('--mm-decalage', Math.round(decalage) + 'px');
    });
  }
  recalerMegamenus();
  window.addEventListener('resize', recalerMegamenus);
  window.addEventListener('load', recalerMegamenus);

  document.addEventListener('click', function (e) {
    if (!e.target.closest('.has-dropdown')) fermerRubriques();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    var active = document.activeElement.closest('.primary-nav .has-dropdown.open');
    if (active) active.querySelector('.nav-item__link').focus({ preventScroll: true });
    fermerRubriques();
  });

  // ----- 8. Compteurs animés (count-up) -----
  if ('IntersectionObserver' in window) {
    var counterIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var el = e.target;
        var target = parseFloat(el.getAttribute('data-count-to'));
        if (isNaN(target)) return;
        var suffix = el.getAttribute('data-count-suffix') || '';
        var prefix = el.getAttribute('data-count-prefix') || '';
        var duration = 1400;
        var start = 0;
        var startTime = null;
        function tick(ts) {
          if (!startTime) startTime = ts;
          var p = Math.min(1, (ts - startTime) / duration);
          // ease-out cubic
          var eased = 1 - Math.pow(1 - p, 3);
          var v = start + (target - start) * eased;
          // formatage : entier si target est entier, sinon 1 décimale
          var displayed = Number.isInteger(target) ? Math.round(v) : v.toFixed(1);
          // séparateur milliers à la française
          if (Number.isInteger(target) && target >= 1000) {
            displayed = String(displayed).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
          }
          el.textContent = prefix + displayed + suffix;
          if (p < 1) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
        counterIo.unobserve(el);
      });
    }, { threshold: 0.4 });
    document.querySelectorAll('[data-count-to]').forEach(function (el) { counterIo.observe(el); });
  }

  // ----- 6. Filtres catalogue (chips + recherche texte) -----
  var filtersRoot = document.querySelector('[data-filters]');
  if (filtersRoot) {
    var grid = document.querySelector('[data-filter-grid]');
    var state = { niveau: 'tous', matiere: 'tous', recherche: '' };

    function appliquerFiltres() {
      if (!grid) return;
      grid.querySelectorAll('[data-niveau]').forEach(function (card) {
        var matchN = state.niveau === 'tous' || card.getAttribute('data-niveau').split(',').indexOf(state.niveau) !== -1;
        var matchM = state.matiere === 'tous' || card.getAttribute('data-matiere').split(',').indexOf(state.matiere) !== -1;
        var matchR = !state.recherche || card.textContent.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').indexOf(state.recherche) !== -1;
        card.hidden = !(matchN && matchM && matchR);
      });
    }
    // Exposée pour que le filtre de recherche texte (filtre-recherche.js) partage le même état
    // que les chips, plutôt que d'écraser leur résultat en manipulant `hidden` séparément.
    window.tjdAppliquerFiltreRecherche = function (terme) {
      state.recherche = terme;
      appliquerFiltres();
    };

    filtersRoot.querySelectorAll('.filter-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var group = chip.getAttribute('data-group');
        var value = chip.getAttribute('data-value');
        state[group] = value;
        // Toggle active in same group
        filtersRoot.querySelectorAll('.filter-chip[data-group="' + group + '"]').forEach(function (c) {
          c.classList.toggle('active', c === chip);
        });
        appliquerFiltres();
      });
    });

    // Ancres #cours-l1 / #cours-l2 / #cours-l3 (méga-menu "Fiches" du header) :
    // le lien pointe vers formations.html#cours-lX, mais aucun élément ne porte
    // cet id. On active donc le filtre niveau correspondant et on scrolle
    // jusqu'au catalogue, comme si le chip L1/L2/L3 avait été cliqué à la main.
    var niveauDepuisHash = { 'cours-l1': 'L1', 'cours-l2': 'L2', 'cours-l3': 'L3' };
    function appliquerNiveauDepuisHash() {
      var niveau = niveauDepuisHash[window.location.hash.replace('#', '')];
      if (!niveau) return;
      var chip = filtersRoot.querySelector('.filter-chip[data-group="niveau"][data-value="' + niveau + '"]');
      if (!chip) return;
      chip.click();
      var cible = document.getElementById('a-l-unite');
      if (cible) cible.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    appliquerNiveauDepuisHash();
    window.addEventListener('hashchange', appliquerNiveauDepuisHash);
  }

  // ----- 7. Savings calculator (Hassle Premium) -----
  var calc = document.querySelector('[data-calc]');
  if (calc) {
    var slider = calc.querySelector('input[type=range]');
    var hoursOut = calc.querySelector('[data-calc-hours]');
    var moneyOut = calc.querySelector('[data-calc-money]');
    var update = function () {
      var arrets = parseInt(slider.value, 10);
      var saved = arrets * 1.5; // 1h30 économisé par arrêt en moyenne
      var money = arrets * 6;   // 6€/arrêt valeur équivalente cours particulier
      if (hoursOut) hoursOut.textContent = saved.toFixed(0) + ' h';
      if (moneyOut) moneyOut.textContent = money + ' €';
    };
    if (slider) {
      slider.addEventListener('input', update);
      update();
    }
  }

  // ----- 9. Newsletter : inscription envoyée vers Brevo -----
  // Intercepte les formulaires dont l'action pointe vers Brevo (sibforms.com) et
  // poste l'email vers /api/lead (même origine que le site), qui appelle Brevo
  // côté serveur. Corrige le 12/07/2026 : l'ancien code postait en direct vers
  // sibforms.com depuis le navigateur (fetch cross-origin), un flux qu'un
  // bloqueur de pub interrompt silencieusement (domaine de marketing email),
  // et la moindre erreur réseau ou réponse non-JSON tombait dans le .catch()
  // qui redirigeait quand même vers merci.html : le visiteur voyait un succès
  // même quand rien n'était jamais arrivé jusqu'à Brevo. Passer par notre propre
  // domaine élimine le blocage et permet de distinguer un vrai échec.
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.action || form.action.indexOf('sibforms.com') === -1) return;
    e.preventDefault();
    var emailInput = form.querySelector('input[type="email"], input[name="email"], input[name="EMAIL"]');
    var email = emailInput ? emailInput.value.trim() : '';
    if (!email) { if (emailInput) emailInput.focus(); return; }
    var btn = form.querySelector('button[type="submit"], button:not([type])');
    if (btn) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = 'Inscription…'; }
    // Source par page (au lieu d'un "newsletter-site" identique partout), pour
    // savoir dans Brevo quelle page capture vraiment des leads.
    var pageActuelle = window.location.pathname.split('/').pop().replace('.html', '') || 'accueil';
    function trackLead() {
      // L'inscription est déjà enregistrée. Une mesure refusée conserve donc
      // la confirmation et le téléchargement prévus pour le visiteur.
      try {
        if (localStorage.getItem('tjd_consent') === 'granted' && typeof window.fbq === 'function') fbq('track', 'Lead');
      } catch (_) {}
      try { if (typeof window.gtag === 'function') gtag('event', 'generate_lead', { source: pageActuelle }); } catch (_) {}
      try { if (window._paq) window._paq.push(['trackEvent', 'Lead', 'Inscription', pageActuelle]); } catch (_) {}
    }
    function echec() {
      if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.label || 'S’inscrire'; }
      alert('Ton inscription n’a pas pu être enregistrée. Réessaie dans un instant, ou écris directement à contact@trajectoiredroit.com.');
    }
    fetch('/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, source: 'newsletter-' + pageActuelle })
    })
      .then(function (r) {
        if (!r.ok) { echec(); return; }
        trackLead();
        window.location.href = '/merci.html';
      })
      .catch(echec);
  }, true);

})();

// Mesure des clics vers une page de produits (C48, 23/11/2026).
// Les boutons Acheter sont déjà mesurés par achat.js. Ce bloc mesure le pas d'avant,
// le lien d'une page de contenu vers une page qui vend, pour savoir quelle page
// envoie des visiteurs vers les produits. Matomo reste sans cookie, donc sans bandeau.
(function () {
  'use strict';
  var PAGES_PRODUITS = /^(formations|corriges|revisions|majeures-preparees|fiche-arrets|commentaires-arret-corriges|cas-pratiques-corriges|flashcards-qcm|kit-partiels|packs-partiels|top-ventes|podcasts-videos|portalis|droit-des-contrats-en-images|pack-[a-z0-9-]+|(?:introduction-au-droit|droit-constitutionnel|droit-de-la-famille|droit-des-personnes|histoire-des-institutions|histoire-du-droit|relations-internationales|droit-administratif|droit-des-biens|droit-des-contrats|droit-des-obligations|droit-penal-general|droit-penal|responsabilite-civile|contrats-speciaux|droit-commercial|droit-des-societes|droit-du-travail|procedure-penale)-l[123])$/;
  function nomPage(chemin) {
    return (chemin || '').split('/').pop().replace(/\.html$/, '') || 'accueil';
  }
  function emplacement(lien) {
    var porteur = lien.closest('[data-emplacement]');
    if (porteur) return porteur.getAttribute('data-emplacement');
    if (lien.closest('header, .megamenu, .mobile-nav, nav')) return 'menu';
    if (lien.closest('footer')) return 'pied';
    var zone = lien.closest('main') || document.body;
    var rz = zone.getBoundingClientRect();
    var rl = lien.getBoundingClientRect();
    var ratio = (rl.top - rz.top) / Math.max(rz.height, 1);
    return ratio < 0.25 ? 'haut' : (ratio < 0.75 ? 'milieu' : 'bas');
  }
  document.addEventListener('click', function (e) {
    try {
      if (window.tjdTestInterne) return;
      var lien = e.target.closest && e.target.closest('a[href]');
      if (!lien || lien.hasAttribute('data-tjd-produit')) return;
      var adresse = new URL(lien.getAttribute('href'), window.location.href);
      if (adresse.origin !== window.location.origin) return;
      var cible = nomPage(adresse.pathname);
      var source = nomPage(window.location.pathname);
      if (!PAGES_PRODUITS.test(cible) || cible === source) return;
      var ou = emplacement(lien);
      if (window._paq) window._paq.push(['trackEvent', 'Produit', 'ClicVersProduit', source + ' > ' + cible + ' | ' + ou]);
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'clic_vers_produit', { page_source: source, page_cible: cible, emplacement: ou, transport_type: 'beacon' });
      }
    } catch (_) {}
  }, true);
})();

// Empreinte renouvelée le 23/11/2026.

// Mesure des clics vers la chaîne WhatsApp.
(function () {
  'use strict';
  var chemin = window.location.pathname.replace(/\/$/, '').replace(/\.html$/, '');
  var lien = document.querySelector('#canalCard a');

  var page = chemin.split('/').pop() || 'accueil';
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href*="whatsapp.com/channel/"]');
    if (!a || !window._paq || window.tjdTestInterne) return;
    var emplacement = a.getAttribute('data-canal') || (a === lien ? 'carte' : 'autre');
    window._paq.push(['trackEvent', 'Canal', 'Clic', page + ' · ' + emplacement]);
  });
})();
