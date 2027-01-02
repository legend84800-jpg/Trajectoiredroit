/* Un lien « ?niveau=l2 » affiche seulement les documents de cette année dans les grilles de la page.
   À charger après catalogue-semestres.js, qui regroupe les éditions d'une même matière. */
(function () {
  var params = new URLSearchParams(window.location.search);
  var annee = (params.get('niveau') || '').toUpperCase();
  if (['L1', 'L2', 'L3'].indexOf(annee) === -1) return;

  // L'accueil ouvre le haut de la page. Le bouton du format mène ensuite à la bonne rubrique.
  var format = params.get('format');
  document.querySelectorAll('.corriges-formats [data-ton-format]').forEach(function (lien) {
    if (lien.dataset.tonFormat === format) lien.classList.replace('btn--outline', 'btn--primary');
  });
  var section = annee.toLowerCase();
  if (document.getElementById(section)) {
    document.querySelectorAll('.catalogue-acces a[href="#l1"], #stickyCta a[href="#l1"]').forEach(function (lien) {
      lien.hash = section;
    });
  }

  function convient(article) {
    return (article.getAttribute('data-niveau') || '').split(',').indexOf(annee) !== -1;
  }
  function filtrer() {
    var retraits = [], barres = [];
    document.querySelectorAll('[data-tjd-cartes-semestres]').forEach(function (grille) {
      var masques = [];
      Array.prototype.forEach.call(grille.children, function (bloc) {
        var articles = bloc.matches('article') ? [bloc] : Array.prototype.slice.call(bloc.querySelectorAll('article[data-niveau]'));
        if (!articles.length) return;
        if (!articles.some(convient)) { masques.push(bloc); return; }
        // Matière vendue pour plusieurs années : on ouvre l'édition de l'année demandée.
        var label = Array.prototype.find.call(bloc.querySelectorAll('.catalogue-annees label'), function (l) { return l.textContent === annee; });
        var radio = label && document.getElementById(label.htmlFor);
        if (radio && !radio.checked) radio.click();
      });
      // Une grille sans document pour cette année reste entière.
      if (!masques.length || masques.length === grille.children.length) return;
      masques.forEach(function (bloc) { bloc.style.display = 'none'; });
      retraits = retraits.concat(masques);
      var barre = document.createElement('p');
      barre.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin:0 0 18px;font-weight:600';
      barre.append('Documents de ' + annee);
      var bouton = document.createElement('button');
      bouton.type = 'button';
      bouton.className = 'btn btn--outline btn--sm';
      bouton.textContent = 'Voir toutes les années';
      bouton.addEventListener('click', function () {
        retraits.forEach(function (bloc) { bloc.style.display = ''; });
        barres.forEach(function (b) { b.remove(); });
        var url = new URL(window.location.href);
        url.searchParams.delete('niveau');
        window.history.replaceState(window.history.state, '', url);
        grille.scrollIntoView({ block: 'start' });
      });
      barre.append(bouton);
      grille.before(barre);
      barres.push(barre);
    });
    var ancre = document.getElementById(window.location.hash.slice(1));
    if (!barres.length || !ancre) return;
    // La page raccourcit après le filtre, puis bouge encore pendant son chargement : on se replace
    // sur la rubrique demandée tant que l'étudiant n'a pas commencé à la parcourir.
    var touche = false;
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(function (type) {
      window.addEventListener(type, function () { touche = true; }, { once: true, passive: true });
    });
    function replacer() { if (!touche) ancre.scrollIntoView({ block: 'start', behavior: 'instant' }); }
    replacer();
    window.addEventListener('load', function () { replacer(); setTimeout(replacer, 400); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', filtrer);
  else filtrer();
})();
