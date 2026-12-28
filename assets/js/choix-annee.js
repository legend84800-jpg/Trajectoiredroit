/* Haut de l'accueil : affiche les catégories de documents de l'année choisie. */
(() => {
  const boutons = [...document.querySelectorAll('[data-annee-onglet]')];
  const panneaux = [...document.querySelectorAll('[data-annee-panneau]')];
  if (!boutons.length || !panneaux.length) return;

  function suivre(action, libelle) {
    if (!window.tjdTestInterne && window._paq) window._paq.push(['trackEvent', 'Accueil', action, libelle]);
  }
  function lire(stockage, cle) {
    try { return window[stockage].getItem(cle); } catch (_) { return null; }
  }
  function afficher(annee) {
    if (!panneaux.some(p => p.dataset.anneePanneau === annee)) return;
    boutons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.anneeOnglet === annee)));
    panneaux.forEach(p => { p.hidden = p.dataset.anneePanneau !== annee; });
  }

  // L'étudiant qui a déjà choisi son année ailleurs sur le site la retrouve ici.
  afficher(lire('localStorage', 'tjd_annee_etudiant') || lire('sessionStorage', 'tjd_catalogue_niveau'));

  boutons.forEach(bouton => bouton.addEventListener('click', () => {
    const annee = bouton.dataset.anneeOnglet;
    afficher(annee);
    try { localStorage.setItem('tjd_annee_etudiant', annee); } catch (_) { /* Le choix sert alors pour cette page. */ }
    suivre('Choix année', annee);
  }));
  panneaux.forEach(panneau => panneau.addEventListener('click', evenement => {
    const ligne = evenement.target.closest('a');
    if (ligne) suivre('Clic catégorie', panneau.dataset.anneePanneau + ' · ' + ligne.querySelector('strong').textContent);
  }));

  // Au toucher, le navigateur peut attendre le relâchement avant d'activer :active.
  document.querySelectorAll('.choix-annee__ligne').forEach(ligne => {
    ligne.addEventListener('pointerdown', evenement => {
      if (evenement.pointerType === 'touch') ligne.classList.add('est-appuyee');
    });
    const relacher = () => ligne.classList.remove('est-appuyee');
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => ligne.addEventListener(type, relacher));
  });
})();
