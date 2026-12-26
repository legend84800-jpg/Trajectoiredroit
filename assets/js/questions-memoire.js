(() => {
  for (const bloc of document.querySelectorAll('[data-questions-memoire]')) {
    const afficher = bloc.querySelector('[data-afficher-reponses]');
    const masquer = bloc.querySelector('[data-masquer-reponses]');
    const reponses = bloc.querySelectorAll('details:not(.aide-cours)');
    if (!afficher || !masquer || !reponses.length) continue;
    afficher.addEventListener('click', () => {
      for (const reponse of reponses) reponse.open = true;
    });
    masquer.addEventListener('click', () => {
      for (const volet of bloc.querySelectorAll('details')) volet.open = false;
    });
    afficher.hidden = masquer.hidden = false;
  }
})();
