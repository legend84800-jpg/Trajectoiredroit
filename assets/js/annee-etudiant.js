/* Articles de droit pénal général : chaque étudiant achète le PDF qui porte son année (Julien, 24/12/2026).
   La matière s'enseigne en L1, en L2 ou en L3 selon les facultés. La page montre la L2 par défaut.
   L'année vient du choix de l'étudiant, puis du catalogue qu'il a filtré, puis de la page d'où il arrive.
   Doit être chargé avant achat.js, qui lit les produits de la page. */
(function () {
  if (typeof document === 'undefined') return;
  var CLE = 'tjd_annee_etudiant';
  var LIBELLES = { L1: 'L1 S2', L3: 'L3 S1' };
  // Produit de la page : [édition L1, édition L3]. Le contenu est le même, seule l'année change.
  var PRODUITS = {
    'fiche-penal-general-l1': ['fiche-penal-general-l1-s2', 'fiche-penal-general-l3-s1'],
    'cas-pratique-penal-general-l1': ['cas-pratique-penal-general-l1-s2', 'cas-pratique-penal-general-l3-s1'],
    'cas-pratique-penal-l2-s1': ['cas-pratique-penal-l1-s2', 'cas-pratique-penal-l3-s1'],
    'commentaire-arret-penal-l2-s1': ['commentaire-arret-penal-l1-s2', 'commentaire-arret-penal-l3-s1'],
    'fiche-arret-penal': ['fiche-arret-penal-l1-s2', 'fiche-arret-penal-l3-s1'],
    'maj-penal-l2-s1': ['maj-penal-l1-s2-infraction', 'maj-penal-l3-s1-infraction'],
    'maj-penal-l2-s2': ['maj-penal-l1-s2-peines', 'maj-penal-l3-s1-peines'],
    'pack-matiere-penal-general-l1': ['pack-matiere-penal-general-l1-s2', 'pack-matiere-penal-general-l3-s1'],
    'pack-matiere-penal-l2-revision': ['pack-matiere-penal-l1-s2', 'pack-matiere-penal-l3-s1']
  };
  var A = 'assets/apercus/editions-20261223/';
  var APERCUS = {
    'fiche-penal-general-l1-s2': ['77cde1ef2a-p049', '59e0fe85ac-p059'],
    'fiche-penal-general-l3-s1': ['6b205f953e-p049', 'b8a929c396-p059'],
    'cas-pratique-penal-general-l1-s2': ['355407f105-p003', 'a8e2af9143-p004', '55936d48bf-p009'],
    'cas-pratique-penal-general-l3-s1': ['88149d3aa6-p003', 'af9c7514d9-p004', '57578a9aac-p009'],
    'cas-pratique-penal-l1-s2': ['b638a00ba4-p002', 'cda01eaee0-p003', '533c4677a4-p004'],
    'cas-pratique-penal-l3-s1': ['6d3c9f21fe-p002', '73c2ba8b78-p003', '09f857c6af-p004']
  };
  // Couverture de L2 : [celle de L1, celle de L3]. Chaque photo porte l'année et le semestre de l'édition vendue.
  var COUVERTURES = [
    [/covers\/fiche-penal-general-l1\.webp/, 'covers/fiche-penal-general-l1-s2.webp', 'covers/fiche-penal-general-l3-s1.webp'],
    [/exercices-20260923\/cas-pratique-penal-(?:general-l1|general-l2-s1|l2-s1)\.webp/, 'exercices-20260923/cas-pratique-penal-general-l1-s2.webp', 'exercices-20260923/cas-pratique-penal-general-l3-s1.webp'],
    [/exercices-20260923\/commentaire-arret-penal-l2-s1\.webp/, 'exercices-20260923/commentaire-arret-penal-l1-s2.webp', 'exercices-20260923/commentaire-arret-penal-l3-s1.webp'],
    [/majeures\/penal-l2s1-couleur\.webp/, 'majeures/penal-l1s2-infraction-couleur.webp', 'majeures/penal-l3s1-infraction-couleur.webp'],
    [/majeures\/penal-l2s2-couleur\.webp/, 'majeures/penal-l1s2-couleur.webp', 'majeures/penal-l3s1-couleur.webp']
  ];
  var BLOCS = '.conversion-offer__card, .article-produit-inline, .sticky-cta-bar, .card';
  var ANNEE = /(droit pénal(?: général)?(?: corrigé)?(?: ·)?) L2(?:,? (S|semestre )[12])?(?! ?S?\d)/gi;
  var PHRASE = /((?:fiches?|fiche complète) de droit pénal(?: général)?) L2/g;

  var annee = 'L2';
  var origines = [];
  var textesSuivis = [];

  function lire(type, cle) { try { return window[type].getItem(cle); } catch (_) { return null; } }
  function valide(v) { return v === 'L1' || v === 'L2' || v === 'L3' ? v : null; }
  function anneeConnue() {
    var choix = valide(lire('localStorage', CLE)) || valide(lire('sessionStorage', 'tjd_catalogue_niveau'));
    if (choix) return choix;
    try {
      var venue = new URL(document.referrer);
      var niveau = venue.origin === location.origin && (venue.pathname.match(/-l([123])(?=[-.]|$)/) || venue.hash.match(/-l([123])(?=-|$)/));
      return niveau ? 'L' + niveau[1] : 'L2';
    } catch (_) { return 'L2'; }
  }

  function edition(id) { return annee !== 'L2' && PRODUITS[id] ? PRODUITS[id][annee === 'L1' ? 0 : 1] : id; }
  function avecAnnee(texte, motif) {
    if (annee === 'L2') return texte;
    var semestre = LIBELLES[annee].slice(-1);
    return texte.replace(motif || ANNEE, function (_, debut, mot) {
      return debut + ' ' + (mot === 'semestre ' ? annee + ', semestre ' + semestre : LIBELLES[annee]);
    }).replace(/(exercices du S)1/, '$1' + semestre);
  }
  // Garde la valeur d'origine, pour que l'étudiant puisse revenir à la L2.
  function suivre(lireValeur, ecrire, changer) {
    var origine = lireValeur();
    if (origine) origines.push(function () { ecrire(changer(origine)); });
  }
  function suivreAttribut(element, nom, changer) {
    suivre(function () { return element.getAttribute(nom); }, function (v) { element.setAttribute(nom, v); }, changer);
  }
  function suivreTextes(racine, motif) {
    var parcours = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
    var noeud;
    while ((noeud = parcours.nextNode())) (function (n) {
      motif.lastIndex = 0;
      if (textesSuivis.indexOf(n) !== -1 || (!motif.test(n.data) && !/exercices du S1/.test(n.data))) return;
      textesSuivis.push(n);
      suivre(function () { return n.data; }, function (v) { if (n.data !== v) n.data = v; }, function (t) { return avecAnnee(t, motif); });
    })(noeud);
  }

  function preparer(bloc) {
    bloc.querySelectorAll('[data-tjd-produit]').forEach(function (b) { suivreAttribut(b, 'data-tjd-produit', edition); });
    bloc.querySelectorAll('[data-apercu-cta]').forEach(function (b) {
      var id = b.getAttribute('data-apercu-cta');
      suivreAttribut(b, 'data-apercu-cta', edition);
      suivreAttribut(b, 'data-apercu', function (origine) {
        if (origine === '[]') return origine; // bouton qui ouvre seulement la liste des sujets
        var pages = APERCUS[edition(id)];
        return pages ? JSON.stringify(pages.map(function (p) { return A + edition(id) + '/' + p + '.webp'; })) : origine;
      });
    });
    bloc.querySelectorAll('img').forEach(function (img) {
      suivreAttribut(img, 'src', function (src) {
        if (annee === 'L2') return src;
        var fiche = APERCUS[edition('fiche-penal-general-l1')];
        if (/fiche-penal-general-l1\/[^/]*vignette/.test(src)) return A + edition('fiche-penal-general-l1') + '/' + fiche[0] + '.webp';
        return COUVERTURES.reduce(function (s, c) { return s.replace(c[0], c[annee === 'L1' ? 1 : 2]); }, src);
      });
    });
    [bloc].concat(Array.from(bloc.querySelectorAll('[aria-label],[alt],[data-apercu-title]'))).forEach(function (e) {
      ['aria-label', 'alt', 'data-apercu-title'].forEach(function (nom) { suivreAttribut(e, nom, function (t) { return avecAnnee(t); }); });
    });
    suivreTextes(bloc, ANNEE);
  }

  // Les pastilles posées sous le titre par scripts/reperes-produits.js suivent l'année choisie.
  function pastilles(origine) {
    if (annee === 'L2') return origine;
    var semestre = LIBELLES[annee].slice(-1);
    return '<span class="repere repere--' + annee.toLowerCase() + '">' + annee + '</span> ' +
      '<span class="product__periode repere repere--s' + semestre + '">Semestre ' + semestre + '</span>';
  }

  // Les liens « Ajouter au panier » créés par achat.js suivent le bouton d'achat voisin.
  function relierPanier() {
    document.querySelectorAll('.tjd-panier-lien[data-produit-id]').forEach(function (lien) {
      var id = lien.dataset.produitId;
      var principal = Object.keys(PRODUITS).find(function (p) { return p === id || PRODUITS[p].indexOf(id) !== -1; });
      if (!principal) return;
      lien.dataset.produitId = edition(principal);
      lien.setAttribute('data-tjd-panier-lien', edition(principal));
      // Le nom inscrit au panier finit par l'année, « Fiche complète · L3 S1 » par exemple.
      lien.dataset.nom = lien.dataset.nom.replace(/(?: ·)? L[123](?: S[12])?(?= |$)/, '').replace(/ · S[12]$/, '') + ' · ' + (LIBELLES[annee] || 'L2');
      if (lien.disabled && principal && edition(principal) !== id) {
        lien.disabled = false;
        lien.innerHTML = '+ <span class="tjd-panier-lien__full">Ajouter au panier</span><span class="tjd-panier-lien__short">Panier</span>';
      }
    });
  }

  function appliquer(nouvelle) {
    annee = nouvelle;
    origines.forEach(function (o) { o(); });
    relierPanier();
    document.querySelectorAll('.annee-etudiant button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.value === annee));
    });
  }

  function choisir(e) {
    var bouton = e.target.closest('button');
    if (!bouton) return;
    try { localStorage.setItem(CLE, bouton.value); } catch (_) { /* Le choix vaut alors pour cette page. */ }
    appliquer(bouton.value);
    if (window._paq) window._paq.push(['trackEvent', 'Offre', 'AnneeChoisie', bouton.value]);
  }
  function selecteur() {
    var s = document.createElement('div');
    s.className = 'annee-etudiant';
    s.setAttribute('role', 'group');
    s.setAttribute('aria-label', 'Ton année');
    s.innerHTML = '<span>Tu es en</span>' + ['L1', 'L2', 'L3'].map(function (n) {
      return '<button type="button" value="' + n + '" aria-pressed="false">' + n + '</button>';
    }).join('');
    s.addEventListener('click', choisir);
    return s;
  }

  var blocs = [];
  document.querySelectorAll('[data-tjd-produit]').forEach(function (bouton) {
    var bloc = PRODUITS[bouton.getAttribute('data-tjd-produit')] && bouton.closest(BLOCS);
    if (bloc && blocs.indexOf(bloc) === -1) blocs.push(bloc);
  });
  if (!blocs.length) return;

  var style = document.createElement('style');
  style.textContent = '.annee-etudiant{display:flex;align-items:center;gap:6px;margin:0 0 12px;font-size:.86rem;color:var(--navy);font-weight:650}' +
    '.annee-etudiant span{margin-right:2px;white-space:nowrap}' +
    '.annee-etudiant button{min-width:44px;min-height:36px;padding:4px 10px;border:1px solid var(--blue-200,#bfdbfe);border-radius:9px;background:#fff;color:var(--navy);font:inherit;cursor:pointer}' +
    '.annee-etudiant button[aria-pressed="true"]{background:var(--navy);border-color:var(--navy);color:#fff}' +
    '.article-produit-inline .annee-etudiant{margin:8px 0 0}' +
    '.sticky-cta-bar .annee-etudiant{margin:0 0 0 auto}' +
    '.sticky-cta-bar__text .annee-etudiant{margin:6px 0 0}' +
    '@media(max-width:640px){.article-produit-inline .annee-etudiant{justify-content:center}}' +
    '@media(max-width:540px){.sticky-cta-bar .annee-etudiant{gap:4px}.sticky-cta-bar .annee-etudiant span,.sticky-cta-bar__text:has(.annee-etudiant) small{display:none}.sticky-cta-bar .annee-etudiant button{min-width:40px;min-height:32px;padding:2px 6px}}';
  document.head.appendChild(style);

  blocs.forEach(function (bloc) {
    preparer(bloc);
    var choix = bloc.querySelector('.conversion-offer__choices');
    var texte = bloc.querySelector('.article-produit-inline__body, .sticky-cta-bar__text');
    var achat = bloc.querySelector('[data-tjd-produit]');
    if (texte) texte.appendChild(selecteur());
    else (choix || achat).before(selecteur());
  });
  document.querySelectorAll('.reperes').forEach(function (r) {
    var offre = r.closest('.article-produit-inline, .conversion-offer, .card');
    if (!offre || r.textContent.trim().slice(0, 2) !== 'L2' || !blocs.some(function (b) { return offre.contains(b); })) return;
    suivre(function () { return r.innerHTML; }, function (v) { r.innerHTML = v; }, pastilles);
  });
  // L'étiquette, le titre et l'encadré final suivent la même année.
  // Une phrase qui présente une page de cours de L2 reste telle quelle, puisque cette page est bien celle de la L2.
  document.querySelectorAll('.post-meta__cat, .eyebrow, h1, .text-center h2, .text-center p.lead, .text-center .btn').forEach(function (e) {
    var encadre = e.closest('.text-center');
    if (!e.closest(BLOCS) && !(encadre && /Ma page de droit/.test(encadre.textContent))) suivreTextes(e, ANNEE);
  });
  document.querySelectorAll('p.lead, main p a').forEach(function (e) {
    if (!e.closest(BLOCS) && e.textContent.match(PHRASE)) suivreTextes(e, PHRASE);
  });
  document.querySelectorAll('a[href^="droit-penal-general-l2.html"], a[href^="droit-penal-l2.html"]').forEach(function (a) {
    var texte = a.textContent.trim();
    var carte = /fiches? de droit pénal/i.test(texte) ? ['formations.html#', 'fiche-penal-general-l1']
      : /^Voir droit pénal/.test(texte) ? ['corriges.html#', 'cas-pratique-penal-general-l1'] : null;
    if (a.closest(BLOCS) || !carte) return;
    suivreAttribut(a, 'href', function (href) { return annee === 'L2' ? href : carte[0] + edition(carte[1]); });
  });
  appliquer(anneeConnue());
  window.addEventListener('load', relierPanier);
})();
