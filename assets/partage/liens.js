(() => {
  'use strict';
  for (const block of document.querySelectorAll('.tjd-partage[data-passage]')) {
    const target = document.getElementById(block.dataset.passage);
    if (!target) continue;
    const button = block.querySelector('button');
    const result = block.querySelector('output');
    const url = new URL(location.pathname, location.origin);
    url.hash = target.id;
    const message = block.dataset.sujet + '\n' + url.href;
    button.hidden = false;
    button.addEventListener('click', async () => {
      button.disabled = true;
      result.replaceChildren();
      try {
        await navigator.clipboard.writeText(message);
        result.textContent = 'Sujet et lien copiés';
      } catch {
        result.textContent = 'Sélectionne le texte ci-dessous pour le copier.';
      } finally {
        button.disabled = false;
      }
      const text = document.createElement('textarea');
      text.readOnly = true;
      text.rows = 4;
      text.value = message;
      text.setAttribute('aria-label', 'Sujet et lien');
      for (const event of ['copy', 'selectstart', 'contextmenu', 'keydown']) {
        text.addEventListener(event, e => e.stopPropagation());
      }
      text.addEventListener('click', () => text.select());
      result.append(text);
    });
  }
})();
