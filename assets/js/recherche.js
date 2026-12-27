/* ----- RECHERCHE SITE-WIDE -----
   L'index provient des pages publiques du site. Il se charge à la première
   ouverture de la recherche, indépendamment du chargement des autres fonctions. */
(function () {
  var index = null, chargement = null;
  function normalize(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ');
  }
  // Le sommaire contient uniquement les intitulés de fiches.
  var titresParPlan = new WeakMap();
  function termes(texte) {
    return (normalize(texte).match(/[\p{L}\p{N}]+/gu) || []).filter(function (mot) {
      return !/^(?:d|du|de|des|l|la|le|les|un|une|et|en|sur|pour|avec|au|aux|a)$/.test(mot);
    });
  }
  function chapitre(item, theme, exactSeulement) {
    var plan = item.qcm;
    if (!plan || !Array.isArray(plan.fiches)) return 0;
    var titre = termes(item.t);
    if (!titresParPlan.has(plan)) titresParPlan.set(plan, plan.fiches.map(termes));
    var titres = titresParPlan.get(plan);
    var exact = titres.findIndex(function (motsTitre) { return motsTitre.join(' ') === theme.join(' '); });
    if (exact >= 0) return exact + 1;

    // Une matière peut précéder la notion, par exemple « QCM contrats L2 dol ».
    var notion = theme.filter(function (mot) { return !titre.includes(mot); });
    if (exactSeulement) {
      if (!notion.length) return 0;
      return titres.findIndex(function (motsTitre) { return motsTitre.join(' ') === notion.join(' '); }) + 1;
    }
    if (!notion.length || !notion.some(function (mot) { return mot.length >= 3; })) return 0;
    return titres.findIndex(function (motsTitre) {
      return notion.every(function (mot) { return motsTitre.includes(mot); });
    }) + 1;
  }

  function reperesSaisis(texte) {
    var compact = texte.replace(/\b(l[123])(s[1-6])\b/gi, '$1 $2');
    var annee = compact.match(/\b(?:licence|l)[\s.-]*([123])\b/i);
    var semestre = compact.match(/\b(?:semestre|s)[\s.-]*([3-6])\b/i);
    if (!semestre) return null;
    var numero = Number(semestre[1]);
    var niveau = Math.ceil(numero / 2);
    return { numero: numero, niveau: niveau, annee: annee && Number(annee[1]), texte: compact,
      conflit: Boolean(annee && Number(annee[1]) !== niveau) };
  }

  function suggestion(pages, texte) {
    if (texte.length > 160 || /\b(?:arr[êe]ts?|cassation|jurisprudence)\b/i.test(texte)) return null;
    var matieres = new Map();
    pages.forEach(function (item) {
      if (!item.u.includes('#') || !/ · L[123]/.test(item.t)) return;
      (item.t.split(' · ')[0].match(/\p{L}{4,}/gu) || []).forEach(function (mot) {
        matieres.set(normalize(mot), mot.toLowerCase());
      });
    });
    var candidats = new Set();
    for (var match of texte.matchAll(/[\p{L}\p{N}]+/gu)) {
      var mot = normalize(match[0]);
      if (mot.length < 4 || /\d/.test(mot) || matieres.has(mot)) continue;
      for (var i = 0; i < mot.length - 1; i++) {
        var corrige = matieres.get(mot.slice(0, i) + mot[i + 1] + mot[i] + mot.slice(i + 2));
        if (!corrige) continue;
        var suite = texte.slice(0, match.index) + corrige + texte.slice(match.index + match[0].length);
        if (rechercher(pages, suite).length) candidats.add(suite);
        if (candidats.size > 1) return null;
      }
    }
    return candidats.size === 1 ? Array.from(candidats)[0] : null;
  }

  function rechercher(pages, query) {
    var requete = normalize(query).trim();
    if (!requete) return [];
    if (reperesSaisis(requete)?.conflit) return [];
    var mots = requete.split(/\s+/);
    var referenceArret = requete.match(/^fiches?\s+(?:(?:d|de l)\s+)?arrets?\s+(.+)$/);
    var motsArret = referenceArret ? referenceArret[1].replace(/^sur\s+/, '').match(/[\p{L}\p{N}]+/gu) : null;
    var demandeGuide = /\bguides?\b/.test(requete);
    var requeteCarte = requete
      .replace(/\bl([123])s([1-6])\b/g, 'l$1 s$2')
      .replace(/\b(?:licence|l)[\s.-]*([123])\b/g, 'l$1')
      .replace(/\b(?:semestre|s)[\s.-]*([1-6])\b/g, function (_, semestre) {
        var numero = Number(semestre);
        if (numero <= 2) return 's' + semestre;
        return 'l' + Math.ceil(numero / 2) + ' s' + (1 + (numero - 1) % 2);
      });
    var motsGuide = demandeGuide ? (requeteCarte.match(/[\p{L}\p{N}]+/gu) || []).filter(function (mot) {
      return !/^(?:d|de|du|des|l|le|la|les|en)$/.test(mot);
    }) : [];
    var matiereGuide = motsGuide.filter(function (mot) {
      return !/^(?:guides?|gratuits?)$/.test(mot);
    });
    var variantes = { qcms: 'qcm', flashcard: 'flashcards', fiches: 'fiche', completes: 'complete' };
    var motsCarte = (requeteCarte.match(/[\p{L}\p{N}]+/gu) || []).map(function (mot) { return Object.hasOwn(variantes, mot) ? variantes[mot] : mot; });
    var formatFichesArret = /\bfiches?\s+(?:(?:d|de l)\s+)?arrets?\b/;
    var demandeFichesArret = formatFichesArret.test(requete);
    var motsFichesArret = demandeFichesArret ? (requeteCarte.replace(formatFichesArret, ' ').match(/[\p{L}\p{N}]+/gu) || []).filter(function (mot) {
      return !/^(?:d|de|du|des|l|le|la|les|en|pour|sur|pdf)$/.test(mot);
    }) : [];
    var demandeCitations = /\bcitations?\b/.test(requete);
    var ancreCitations = '/revisions.html#citations';
    var motsCitations = demandeCitations ? motsCarte.filter(function (mot) {
      return !/^(?:fiche|citations?|d|de|du|des|l|le|la|les|en|pour|sur|pdf)$/.test(mot);
    }) : [];
    var sectionCitationsIndexee = demandeCitations && pages.some(function (item) { return item.u === ancreCitations; });
    var casPratiques = /\bcas\s+pratiques\b/.test(requete) || (/\bcas\s+pratique\b/.test(requete) && /\bs[12]\b/.test(requeteCarte));
    var demandeCommentaires = /\bcommentaires?\b/.test(requete);
    var demandeDissertations = /\bdissertations?\b/.test(requete);
    var motsCorriges = motsCarte.filter(function (mot) {
      return !/^(?:commentaires?|dissertations?|corriges?|arrets?|d|de|du|des|l|le|la|les|en|pour|sur|pdf)$/.test(mot);
    });
    var formatCherche = demandeCitations ? 'Fiches de citations'
      : /\b(?:flashcards?|qcms?)\b/.test(requete) ? 'Flashcards + QCM'
      : demandeFichesArret ? 'Fiches d’arrêt'
      : /\bfiches?\b/.test(requete) ? 'Fiche complète'
      : /\bmajeures?\b/.test(requete) ? 'Majeures préparées'
      : demandeCommentaires ? 'Commentaires d’arrêt corrigés'
      : demandeDissertations ? 'Dissertations corrigées'
      : casPratiques ? 'Cas pratiques corrigés' : '';
    var resultats = pages.map(function (item) {
      if (item.u === ancreCitations) {
        return demandeCitations && !motsCitations.length ? { item: item, score: 0, priorite: -2 } : null;
      }
      if (sectionCitationsIndexee && item.u === '/revisions.html') return null;
      var citation = item.c === 'Fiches de citations';
      if (citation && (!demandeCitations || !motsCitations.length)) return null;
      var ficheArret = item.c === 'Fiches d’arrêt';
      if (ficheArret && (!demandeFichesArret || !motsFichesArret.length)) return null;
      var commentaire = item.c === 'Commentaires d’arrêt corrigés';
      var dissertation = item.c === 'Dissertations corrigées';
      if (commentaire && (!demandeCommentaires || !motsCorriges.length)) return null;
      if (dissertation && (!demandeDissertations || !motsCorriges.length)) return null;
      var avecAncre = item.u.indexOf('#') !== -1;
      var sectionGuide = item.g === true && avecAncre;
      var guide = demandeGuide && (sectionGuide || (matiereGuide.length && typeof item.g === 'string'));
      if (sectionGuide && !guide) return null;
      var arret = motsArret && item.c === 'Arrêt expliqué';
      var carte = avecAncre && !sectionGuide;
      var motsCherches = citation ? motsCitations : ficheArret ? motsFichesArret : commentaire || dissertation ? motsCorriges
        : guide ? motsGuide : arret ? motsArret : carte || item.libres ? motsCarte : mots;
      var titre = normalize(item.t), contenu = titre + ' ' + normalize(item.k) + ' ' + normalize(item.c);
      var intituleGuide = guide && !sectionGuide ? normalize(item.g) : '';
      if (intituleGuide) contenu += ' guide gratuit guides gratuits ' + intituleGuide;
      var reperes = carte ? titre.match(/\b(?:l[123]|s[12])\b/g) || [] : [];
      if (!motsCherches.length || !motsCherches.every(function (mot) {
        if (carte && /^(?:l[123]|s[12])$/.test(mot)) return reperes.indexOf(mot) !== -1;
        return contenu.indexOf(mot) !== -1;
      })) return null;
      var score = motsCherches.reduce(function (total, mot) { return total + (titre.indexOf(mot) !== -1 ? 10 : 1); }, 0);
      if (titre.indexOf(carte ? motsCarte.join(' ') : requete) !== -1) score += 20;
      if (intituleGuide && matiereGuide.every(function (mot) { return intituleGuide.indexOf(mot) !== -1; })) score += 20;
      // Une demande de format précis favorise sa carte. Les guides passent d'abord pour une matière seule.
      var nouveauSupport = item.c === 'Majeures préparées' || item.c === 'Cas pratiques corrigés';
      var priorite = sectionGuide ? -2 : guide || arret ? -1 : !carte ? 0 : item.c === formatCherche ? -1 : nouveauSupport ? 2 : 1;
      return { item: item, score: score, priorite: priorite };
    }).filter(Boolean).sort(function (a, b) { return a.priorite - b.priorite || b.score - a.score || a.item.t.localeCompare(b.item.t, 'fr'); })
      .map(function (resultat) { return resultat.item; });
    if (formatCherche !== 'Flashcards + QCM' || /\bgratuite?s?\b/.test(requete)) return resultats;
    // Une matière existante sans édition pour l'année demandée ne doit pas
    // basculer vers un autre cours qui emploie simplement un de ses mots.
    var sujet = motsCarte.filter(function (mot) {
      return !/^(?:l[123]|s[12]|qcm|flashcards|fiche|anki|pdf|corriges?|d|du|de|des|l|la|le|les|un|une|et|en|sur|pour|avec|au|aux|a)$/.test(mot);
    });
    if (!sujet.length) return resultats;
    if (resultats.length) {
      return resultats.map(function (item) {
        var numero = chapitre(item, sujet, true);
        return numero ? Object.assign({}, item, { numero: numero }) : item;
      });
    }
    if (pages.some(function (item) {
      if (!item.qcm) return false;
      var matiere = termes(item.t);
      return sujet.every(function (mot) { return matiere.includes(mot); });
    })) return [];
    return pages.flatMap(function (item) {
      if (!item.qcm) return [];
      var matiere = termes(item.t);
      if (motsCarte.some(function (mot) { return /^(l[123]|s[12])$/.test(mot) && !matiere.includes(mot); })) return [];
      var numero = chapitre(item, sujet, false);
      return numero ? [Object.assign({}, item, { numero: numero })] : [];
    });
  }
  window.tjdRechercherPages = rechercher;
  function charger() {
    if (index) return Promise.resolve(index);
    if (chargement) return chargement;
    chargement = fetch('/assets/data/search-index.json', { cache: 'no-cache' })
      .then(function (reponse) { if (!reponse.ok) throw new Error('Index indisponible'); return reponse.json(); })
      .then(function (pages) {
        if (!Array.isArray(pages)) throw new Error('Index invalide');
        index = pages.filter(function (item) {
          if (!item || typeof item.t !== 'string' || typeof item.u !== 'string') return false;
          return /^\/(?:[a-z0-9][a-z0-9_-]*\.html)?$/.test(item.u)
            || (item.g === true && (item.u === '/contrats-speciaux-l3.html#programme'
              || item.u === '/ressources-gratuites.html#guides-gratuits'))
            || /^\/revisions\.html#(?:citations(?:-[a-z0-9]+)*|fiche-arret-[a-z0-9]+(?:-[a-z0-9]+)*)$/.test(item.u)
            || /^\/flashcards-qcm\.html#flashcards-qcm-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.u)
            || /^\/formations\.html#(?:cours-)?fiche-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.u)
            || /^\/corriges\.html#(?:commentaire-arret|dissertation)-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.u)
            || /^\/majeures-preparees\.html\?niveau=l[123]#maj-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.u)
            || /^\/cas-pratiques-corriges\.html\?matiere=cas-pratique-[a-z0-9]+(?:-[a-z0-9]+)*#recueils-cas-pratiques$/.test(item.u);
        });
        chargement = null;
        return index;
      }).catch(function (erreur) { chargement = null; throw erreur; });
    return chargement;
  }
  function buildUI() {
    var overlay = document.createElement('div');
    overlay.className = 'search-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Recherche');
    overlay.setAttribute('tabindex', '-1');
    overlay.innerHTML = '<div class="search-panel"><div class="search-panel__head">' +
      '<input type="search" class="search-panel__input" placeholder="Cherche une matière ou un arrêt…" aria-label="Rechercher" aria-controls="searchResults" autocomplete="off">' +
      '<button type="button" class="search-panel__close" aria-label="Fermer la recherche">✕</button></div>' +
      '<p class="search-panel__status" role="status" aria-live="polite"></p>' +
      '<div class="search-panel__results" id="searchResults"></div></div>';
    document.body.appendChild(overlay);
    var input = overlay.querySelector('.search-panel__input');
    var results = overlay.querySelector('#searchResults');
    var status = overlay.querySelector('.search-panel__status');
    var closeBtn = overlay.querySelector('.search-panel__close');
    var taille = 20, nombreAffiche = taille, filtre = '', total = 0;
    var commandes = document.createElement('div');
    commandes.className = 'search-panel__actions';
    results.before(commandes);
    function ajouter(parent, tag, classe, texte) {
      var noeud = document.createElement(tag);
      noeud.className = classe;
      noeud.textContent = texte;
      parent.appendChild(noeud);
      return noeud;
    }
    function bouton(parent, classe, texte, action) {
      var b = ajouter(parent, 'button', classe, texte);
      b.type = 'button';
      b.addEventListener('click', action);
      return b;
    }
    function nouvelleRecherche(requete) {
      input.value = requete.trim().replace(/\s+/g, ' ');
      filtre = '';
      nombreAffiche = taille;
      input.focus();
      render();
    }
    function clarifier(r) {
      status.textContent = 'Le semestre ' + r.numero + ' correspond à la L' + r.niveau + '.';
      bouton(commandes, 'search-choice', 'Garder la L' + r.annee, function () {
        nouvelleRecherche(r.texte.replace(/\b(?:semestre|s)[\s.-]*[3-6]\b/i, ''));
      });
      bouton(commandes, 'search-choice', 'Garder le semestre ' + r.numero + ' de L' + r.niveau, function () {
        nouvelleRecherche(r.texte.replace(/\b(?:licence|l)[\s.-]*[123]\b/i, 'L' + r.niveau));
      });
    }
    function niveaux(item) {
      return Array.from(new Set((item.t + ' ' + item.k).toUpperCase().match(/\bL[123]\b/g) || []));
    }
    function filtrer(liste) {
      var choix = ['L1', 'L2', 'L3'].filter(function (annee) {
        return liste.some(function (item) { return niveaux(item).includes(annee); });
      });
      if (liste.length <= taille || choix.length < 2) { filtre = ''; return liste; }
      function choisir(valeur) {
        filtre = valeur;
        nombreAffiche = taille;
        render();
        var actif = commandes.querySelector('button');
        if (actif) actif.focus();
      }
      if (filtre) {
        bouton(commandes, 'search-choice', 'Retirer le filtre ' + filtre, function () { choisir(''); });
        return liste.filter(function (item) { return niveaux(item).includes(filtre); });
      }
      choix.forEach(function (annee) {
        var b = bouton(commandes, 'search-choice', annee, function () { choisir(annee); });
        b.setAttribute('aria-label', 'Filtrer par année, ' + annee);
      });
      return liste;
    }
    function ligne(item, homonyme, comparer) {
      var lien = ajouter(results, 'a', 'search-result', '');
      lien.href = item.u;
      ajouter(lien, 'span', 'search-result__cat', item.c);
      var corps = ajouter(lien, 'span', 'search-result__body', '');
      ajouter(corps, 'span', 'search-result__title', item.libres ? item.t.split(' corrigé')[0].replace(/^QCM d/, 'D').replace(/ L2$/, ' · L2') : item.t);
      function detail(texte) { ajouter(corps, 'span', 'search-result__detail', texte); }
      if (item.libres) {
        detail(item.libres + ' questions gratuites sur cette page');
        if (item.serie) detail(item.serie.questions + ' questions à ' + (item.serie.centimes / 100).toFixed(2).replace('.', ',') + ' €');
      }
      var plan = item.qcm;
      if (!plan) return;
      function fiche(no) { return 'Fiche ' + no + '. ' + plan.fiches[no - 1]; }
      if (homonyme) {
        detail(plan.questions + ' questions · ' + plan.fiches.length + ' fiches');
        var numero = plan.exemples[0];
        if (numero !== item.numero) detail(fiche(numero));
      } else if (comparer && !item.numero) {
        detail(plan.exemples.map(function (no) { return plan.fiches[no - 1]; }).join(' · '));
      }
      if (item.numero) detail(fiche(item.numero));
    }
    function render() {
      if (!index) return;
      results.replaceChildren();
      commandes.replaceChildren();
      results.scrollTop = 0;
      total = 0;
      var texte = input.value.trim();
      status.classList.toggle('search-panel__example', !texte);
      if (!texte) {
        status.textContent = 'Exemple pour un exercice · ';
        ajouter(status, 'strong', '', 'QCM contrats L2');
        return;
      }
      var r = reperesSaisis(texte);
      if (r && r.conflit) { clarifier(r); return; }
      var liste = filtrer(rechercher(index, texte));
      total = liste.length;
      if (!total) {
        var correction = suggestion(index, texte);
        status.textContent = correction ? 'Aucun résultat.' : 'Aucun résultat. Essaie le nom de la matière ou de l’arrêt.';
        if (correction) bouton(commandes, 'search-choice', 'Chercher « ' + correction + ' »', function () { nouvelleRecherche(correction); });
        return;
      }
      var reste = total - nombreAffiche;
      status.textContent = reste > 0 ? nombreAffiche + ' résultats sur ' + total + '.' : total + (total > 1 ? ' résultats.' : ' résultat.');
      if (r) status.textContent += ' S' + r.numero + ' de licence = ' + (r.numero % 2 ? '1er' : '2e') + ' semestre de L' + r.niveau + '.';
      // Conserver le classement. Un titre par groupe seulement si les années sont déjà contiguës.
      var groupes = liste.map(function (item) {
        var annees = niveaux(item);
        return annees.length === 1 ? annees[0] : '';
      });
      var blocs = groupes.filter(function (annee, i) { return annee !== groupes[i - 1]; });
      var grouper = total <= taille && blocs.length > 1 && !blocs.includes('') && new Set(blocs).size === blocs.length;
      var titres = new Map();
      liste.forEach(function (item) { titres.set(item.t, (titres.get(item.t) || 0) + 1); });
      var comparer = !grouper && total <= 8 && liste.filter(function (item) { return item.qcm; }).length > 1;
      liste.slice(0, nombreAffiche).forEach(function (item, i) {
        if (grouper && groupes[i] !== groupes[i - 1]) ajouter(results, 'h3', 'search-year', 'Licence ' + groupes[i].slice(1));
        ligne(item, titres.get(item.t) > 1, comparer);
      });
      if (reste > 0) {
        var suite = reste > taille ? 'les ' + taille + ' résultats suivants' : reste === 1 ? 'le dernier résultat' : 'les ' + reste + ' derniers résultats';
        bouton(results, 'search-panel__more search-choice', 'Afficher ' + suite, function () {
          var suivant = nombreAffiche;
          nombreAffiche += taille;
          render();
          var nouveau = results.querySelectorAll('a')[suivant];
          if (nouveau) nouveau.focus();
        });
      }
    }
    function lancer(retour) {
      commandes.replaceChildren();
      results.replaceChildren();
      total = 0;
      status.classList.remove('search-panel__example');
      status.textContent = index ? '' : 'Chargement de la recherche…';
      charger().then(function () {
        if (!overlay.classList.contains('open')) return;
        render();
        if (!retour || !retour.lien || input.value !== retour.requete) return;
        var cible = Array.from(results.querySelectorAll('a')).find(function (lien) { return lien.href === retour.lien; });
        if (!cible) {
          status.textContent += ' Le lien consulté ne figure plus dans cette liste.';
          input.focus();
          return;
        }
        cible.focus({ preventScroll: true });
        cible.scrollIntoView({ block: 'center' });
      }, function () {
        if (!overlay.classList.contains('open')) return;
        status.textContent = 'La recherche est indisponible pour le moment. Tu peux ouvrir le catalogue ou le blog.';
        commandes.replaceChildren();
        results.replaceChildren();
        bouton(commandes, 'search-choice', 'Réessayer la recherche', function () { input.focus(); lancer(retour); });
        ajouter(results, 'a', 'search-result', 'Ouvrir le catalogue').href = '/formations.html';
        ajouter(results, 'a', 'search-result', 'Ouvrir le blog').href = '/blog.html';
      });
    }

    // L'état suit seulement l'entrée d'historique depuis laquelle le résultat a été ouvert.
    function enregistrerEtat(etat) {
      try { window.history.replaceState(etat, ''); } catch (_) {}
    }
    function prendreRechercheDeRetour() {
      var etat = window.history.state;
      var retour = etat?.tjdRechercheRetour;
      if (!retour || retour.adresse !== window.location.href) return null;
      var reste = { ...etat };
      delete reste.tjdRechercheRetour;
      enregistrerEtat(reste);
      return retour;
    }
    function declencheurVisible() {
      return Array.from(document.querySelectorAll('.search-trigger, #burgerBtn')).find(function (bouton) {
        return bouton.getClientRects().length > 0;
      });
    }
    function open(reprendre) {
      var retour = reprendre === true ? prendreRechercheDeRetour() : null;
      if (reprendre === true && !retour) return;
      input.value = retour ? retour.requete : '';
      filtre = retour ? retour.filtre || '' : '';
      nombreAffiche = retour ? retour.nombreAffiche : taille;
      window.tjdDialogues.ouvrir(overlay, input, retour ? declencheurVisible : document.activeElement, { preventScroll: true });
      lancer(retour);
    }
    function close() { window.tjdDialogues.fermer(overlay); }
    closeBtn.addEventListener('click', close);
    results.addEventListener('click', function (e) {
      var lien = e.target.closest('a.search-result');
      if (!lien || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      var memeOrigine = lien.origin === window.location.origin;
      var memePage = memeOrigine && lien.pathname === window.location.pathname;
      // Une fiche masquée par un filtre doit redevenir visible même si son ancre est déjà active.
      var rouvrirFiche = memePage && lien.pathname === '/formations.html' && lien.hash && lien.hash === window.location.hash;
      if (!e.defaultPrevented && memeOrigine && !rouvrirFiche && lien.href !== window.location.href && input.value.trim() && index) {
        enregistrerEtat({ ...window.history.state, tjdRechercheRetour: {
          adresse: window.location.href, requete: input.value, nombreAffiche: nombreAffiche, filtre: filtre, lien: lien.href
        } });
      }
      close();
      if (!memePage || !lien.hash) return;
      if (rouvrirFiche) {
        e.preventDefault();
        window.dispatchEvent(new Event('hashchange'));
      }
      if (lien.search !== window.location.search) return;
      if (lien.pathname === '/cas-pratiques-corriges.html') {
        var matiere = new URLSearchParams(lien.search).get('matiere');
        var choix = document.getElementById('choixRecueil');
        if (choix && choix.value !== matiere && Array.prototype.some.call(choix.options, function (option) { return option.value === matiere; })) {
          choix.value = matiere;
          choix.dispatchEvent(new Event('change'));
        }
      }
      if (lien.pathname === '/majeures-preparees.html') {
        var cible = document.getElementById(lien.hash.slice(1));
        var filtreMajeures = document.querySelector('#grille-majeures input[type="search"]');
        if (cible && cible.hidden && filtreMajeures) {
          filtreMajeures.value = '';
          filtreMajeures.dispatchEvent(new Event('input'));
        }
      }
    });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    window.tjdOuvrirRecherche = open;
    window.addEventListener('popstate', function () { open(true); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) open(true); });
    input.addEventListener('input', function () { filtre = ''; nombreAffiche = taille; render(); });
    input.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (total === 1) results.querySelector('a.search-result').click();
      else if (total > 1) {
        var invitation = /\b(?:qcms?|flashcards?)\b/i.test(input.value) ? ' Choisis ta série.' : ' Choisis un résultat.';
        if (!status.textContent.endsWith(invitation)) status.textContent += invitation;
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildUI);
  else buildUI();
})();
