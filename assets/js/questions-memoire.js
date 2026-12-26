(() => {
  for (const bloc of document.querySelectorAll('[data-questions-memoire]')) {
    const bouton = bloc.querySelector('[data-afficher-reponses]');
    const reponses = bloc.querySelectorAll('details');
    if (!bouton || !reponses.length) continue;
    bouton.addEventListener('click', () => {
      for (const reponse of reponses) reponse.open = true;
    });
    bouton.hidden = false;
  }
})();
