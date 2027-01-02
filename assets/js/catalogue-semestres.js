/* Regroupe les deux fiches d'une même matière sans recréer leurs actions.
   Regroupe aussi les éditions d'un même support vendu en L1, en L2 et en L3. */
(function () {
  var SUFFIXE = /\s+(?:\(S([12])\)|S([12]))$/;
  // La consigne sous le titre ne fait pas partie du nom commun aux éditions.
  function nomMatiere(titre) {
    if (!titre.querySelector('.consigne-cas')) return titre.textContent.trim();
    return titre.firstChild.textContent.trim().replace(/\s+L[123]$/, '');
  }

  // Le titre garde son semestre entre parenthèses, même quand la carte porte aussi les boutons de choix.
  function titrer(carte, titre) {
    var consigne = carte.titre.querySelector('.consigne-cas');
    var suffixe = carte.titre.textContent.trim().match(SUFFIXE) || nomMatiere(carte.titre).match(SUFFIXE);
    carte.titre.textContent = titre + (suffixe ? ' (S' + (suffixe[1] || suffixe[2]) + ')' : '');
    if (consigne) carte.titre.append(' ', consigne);
  }

  function creerGroupe(cartes, titre, apresChoix) {
    var groupe = document.createElement('div');
    groupe.className = 'catalogue-semestres';
    cartes[0].article.before(groupe);

    var choix = document.createElement('div');
    choix.className = 'catalogue-semestres__choix';
    choix.setAttribute('role', 'radiogroup');
    choix.setAttribute('aria-label', titre + ' · Semestre');

    var disponibles = new Set();
    var selection = null;
    cartes.forEach(function (carte) {
      titrer(carte, titre);
      groupe.append(carte.article);

      var radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = cartes[0].article.id + '-semestre';
      radio.id = carte.article.id + '-choix-semestre';
      radio.setAttribute('aria-controls', carte.article.id);
      carte.radio = radio;

      var label = document.createElement('label');
      label.htmlFor = radio.id;
      label.textContent = 'S' + carte.semestre;
      label.dataset.choix = label.textContent;
      carte.article.dataset.periode = label.textContent;
      choix.append(radio, label);
      radio.addEventListener('change', function () {
        var garderFocus = choix.contains(document.activeElement);
        afficher(disponibles, carte.article);
        if (garderFocus) radio.focus({ preventScroll: true });
        if (apresChoix) apresChoix(carte.article);
      });
    });

    function afficher(articlesDisponibles, preference) {
      disponibles = articlesDisponibles;
      if (disponibles.has(preference)) selection = preference;
      if (!disponibles.has(selection)) {
        selection = cartes.find(function (carte) { return disponibles.has(carte.article); })?.article || null;
      }
      groupe.hidden = !selection;
      var active = cartes.find(function (carte) { return carte.article === selection; });
      if (active && choix.previousElementSibling !== active.titre) active.titre.after(choix);
      cartes.forEach(function (carte) {
        carte.article.hidden = carte.article !== selection;
        carte.radio.disabled = !disponibles.has(carte.article);
        carte.radio.checked = carte.article === selection;
      });
    }

    var articles = cartes.map(function (carte) { return carte.article; });
    afficher(new Set(articles));
    return {
      element: groupe,
      articles: articles,
      actif: function () { return selection; },
      afficher: afficher
    };
  }

  /* Une matière enseignée en L1, en L2 ou en L3 selon les facultés : l'étudiant choisit son année,
     puis son semestre quand l'année en compte deux. Chaque édition garde son bouton et ses aperçus. */
  function creerGroupeAnnees(cartes, titre, apresChoix) {
    var groupe = document.createElement('div');
    groupe.className = 'catalogue-semestres';
    cartes[0].article.before(groupe);
    var anneeGrille = groupe.parentElement.dataset.grilleAnnee;
    cartes.forEach(function (carte) {
      titrer(carte, titre);
      groupe.append(carte.article);
    });
    var choix = document.createElement('div');
    choix.className = 'catalogue-annees';
    var disponibles = new Set();
    var selection = null;

    function creerRangee(nom, options) {
      var rangee = document.createElement('div');
      rangee.className = 'catalogue-semestres__choix';
      rangee.style.gridTemplateColumns = 'repeat(' + options.length + ', minmax(0, 1fr))';
      rangee.setAttribute('role', 'radiogroup');
      rangee.setAttribute('aria-label', titre + ' · ' + nom);
      options.forEach(function (option) {
        var radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = options[0].cartes[0].article.id + '-' + nom.toLowerCase();
        radio.id = option.cartes[0].article.id + '-choix-' + nom.toLowerCase();
        radio.setAttribute('aria-controls', option.cartes[0].article.id);
        option.radio = radio;
        var label = document.createElement('label');
        label.htmlFor = radio.id;
        label.textContent = option.texte;
        label.dataset.choix = option.texte;
        rangee.append(radio, label);
        radio.addEventListener('change', function () {
          var garderFocus = choix.contains(document.activeElement);
          var carte = option.cartes.find(function (c) { return disponibles.has(c.article); });
          if (!carte) return;
          var grille = groupe.parentElement;
          afficher(disponibles, carte.article);
          if (garderFocus && groupe.parentElement !== grille) groupe.scrollIntoView({ block: 'start' });
          if (garderFocus) radio.focus({ preventScroll: true });
          if (apresChoix) apresChoix(carte.article);
        });
      });
      choix.append(rangee);
      return { element: rangee, options: options };
    }

    // Un recueil « sur lien » (data-catalogue-sur-lien) s'ouvre par son adresse directe, sans bouton de choix.
    function proposee(carte) { return !carte.article.hasAttribute('data-catalogue-sur-lien'); }
    var annees = [];
    cartes.forEach(function (carte) {
      var annee = annees.find(function (a) { return a.texte === carte.niveau; });
      if (!annee) annees.push(annee = { texte: carte.niveau, cartes: [] });
      annee.cartes.push(carte);
    });
    var rangeeAnnees = creerRangee('Annee', annees);
    rangeeAnnees.element.setAttribute('aria-label', titre + ' · Année');
    var rangeesSemestres = annees.filter(function (annee) {
      return annee.cartes.filter(proposee).length > 1;
    }).map(function (annee) {
      var rangee = creerRangee('Semestre', annee.cartes.filter(proposee).map(function (carte) {
        carte.article.dataset.periode = 'S' + carte.semestre;
        return { texte: 'S' + carte.semestre, cartes: [carte] };
      }));
      rangee.element.setAttribute('aria-label', titre + ' ' + annee.texte + ' · Semestre');
      rangee.annee = annee;
      return rangee;
    });

    function afficher(articlesDisponibles, preference) {
      disponibles = articlesDisponibles;
      if (disponibles.has(preference)) selection = preference;
      if (!disponibles.has(selection)) {
        selection = cartes.find(function (carte) { return disponibles.has(carte.article); })?.article || null;
      }
      groupe.hidden = !selection;
      var active = cartes.find(function (carte) { return carte.article === selection; });
      // Sur la page des flashcards, chaque licence a son propre titre et sa propre grille.
      if (active && anneeGrille) {
        var grille = document.querySelector('[data-grille-annee="' + active.niveau + '"]');
        if (grille && groupe.parentElement !== grille) grille.append(groupe);
      }
      if (active && choix.previousElementSibling !== active.titre) active.titre.after(choix);
      cartes.forEach(function (carte) { carte.article.hidden = carte.article !== selection; });
      function actualiser(rangee) {
        var ouvertes = 0;
        rangee.options.forEach(function (option) {
          var ouverte = option.cartes.some(function (carte) { return disponibles.has(carte.article); });
          if (ouverte) ouvertes += 1;
          option.radio.disabled = !ouverte;
          option.radio.checked = option.cartes.includes(active);
        });
        return ouvertes;
      }
      // Quand le catalogue est déjà filtré sur une année, le choix de l'année n'a plus d'objet.
      rangeeAnnees.element.hidden = actualiser(rangeeAnnees) < 2;
      rangeesSemestres.forEach(function (rangee) {
        rangee.element.hidden = actualiser(rangee) < 2 || !rangee.annee.cartes.includes(active);
      });
    }

    var articles = cartes.map(function (carte) { return carte.article; });
    var initiale = cartes.find(function (carte) { return carte.niveau === anneeGrille; });
    afficher(new Set(articles), initiale?.article);
    return {
      element: groupe,
      articles: articles,
      actif: function () { return selection; },
      afficher: afficher
    };
  }

  function initialiser(grille, apresChoix) {
    var paires = new Map();
    grille.querySelectorAll(':scope > article[data-catalogue-paire]').forEach(function (article) {
      var titre = article.querySelector('.product__title');
      if (!titre || !article.id) return;
      var libelle = nomMatiere(titre);
      var suffixe = libelle.match(SUFFIXE);
      var semestre = article.dataset.catalogueSemestre || suffixe?.[1] || suffixe?.[2];
      if (semestre !== '1' && semestre !== '2') return;
      var cle = article.dataset.cataloguePaire;
      if (!paires.has(cle)) paires.set(cle, []);
      paires.get(cle).push({
        article: article,
        titre: titre,
        matiere: suffixe ? libelle.slice(0, suffixe.index) : libelle,
        semestre: semestre
      });
    });

    var groupes = new Map();
    paires.forEach(function (paire) {
      if (paire.length !== 2 || paire[0].matiere !== paire[1].matiere || paire[0].semestre === paire[1].semestre) return;
      paire.sort(function (a, b) { return a.semestre.localeCompare(b.semestre); });
      var groupe = creerGroupe(paire, paire[0].matiere, apresChoix);
      groupe.articles.forEach(function (article) { groupes.set(article, groupe); });
    });

    var editions = new Map();
    grille.querySelectorAll(':scope > article[data-catalogue-annees]').forEach(function (article) {
      var titre = article.querySelector('.product__title');
      if (!titre || !article.id) return;
      var cle = article.dataset.catalogueAnnees;
      if (!editions.has(cle)) editions.set(cle, []);
      editions.get(cle).push({
        article: article, titre: titre,
        niveau: article.getAttribute('data-niveau'), semestre: article.dataset.catalogueSemestre
      });
    });
    editions.forEach(function (cartes) {
      if (cartes.length < 2) return;
      cartes.sort(function (a, b) {
        return a.article.hasAttribute('data-catalogue-sur-lien') - b.article.hasAttribute('data-catalogue-sur-lien')
          || (a.niveau + a.semestre).localeCompare(b.niveau + b.semestre);
      });
      var titre = cartes[0].article.dataset.catalogueTitre || nomMatiere(cartes[0].titre).replace(SUFFIXE, '');
      var groupe = creerGroupeAnnees(cartes, titre, apresChoix);
      groupe.articles.forEach(function (article) { groupes.set(article, groupe); });
    });
    return groupes;
  }

  window.tjdCartesSemestres = initialiser;

  function initialiserHorsCatalogue() {
    var groupes = new Map();
    document.querySelectorAll('[data-tjd-cartes-semestres]').forEach(function (grille) {
      initialiser(grille, function (article) {
        var ancre = document.getElementById(window.location.hash.slice(1));
        if (groupes.get(ancre) === groupes.get(article)) {
          window.history.replaceState(window.history.state, '', '#' + article.id);
        }
      }).forEach(function (groupe, article) { groupes.set(article, groupe); });
    });
    if (!groupes.size) return;
    function ouvrirAncre(produitInitial) {
      var ancre = document.getElementById(window.location.hash.slice(1));
      var article = groupes.has(ancre) ? ancre
        : document.getElementById(produitInitial || '');
      var groupe = groupes.get(article);
      if (!groupe) return;
      groupe.afficher(new Set(groupe.articles), article);
      if (article === ancre) groupe.element.scrollIntoView({ block: 'start' });
    }
    ouvrirAncre(new URLSearchParams(window.location.search).get('produit'));
    window.addEventListener('hashchange', function () { ouvrirAncre(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialiserHorsCatalogue);
  else initialiserHorsCatalogue();
})();
