(() => {
  const ranking = document.getElementById('classement-chatgpt');
  if (!ranking) return;

  const choices = [...ranking.querySelectorAll('[data-ranking-choice]')];
  const tests = [...ranking.querySelectorAll('[data-ranking-test]')];
  const captures = [...ranking.querySelectorAll('[data-ranking-capture]')];
  const group = ranking.querySelector('.chatgpt-ranking__choices');
  const dialog = ranking.querySelector('dialog');
  const heading = dialog.querySelector('strong');
  const original = dialog.querySelector('[data-ranking-original]');
  const position = dialog.querySelector('[data-ranking-position]');
  const reader = dialog.querySelector('.chatgpt-ranking__reader');
  const image = reader.querySelector('img');
  let current = 0;

  function updateReader() {
    const capture = captures[current];
    image.src = capture.href;
    image.alt = capture.querySelector('img').alt;
    heading.textContent = capture.dataset.rankingCapture;
    position.textContent = `${current + 1} / ${captures.length}`;
    original.href = capture.href;
    reader.scrollTop = 0;
  }

  function select(index) {
    current = (index + captures.length) % captures.length;
    captures.forEach((capture, i) => {
      const active = i === current;
      capture.hidden = !active;
      tests[i].hidden = !active;
      choices[i].setAttribute('aria-pressed', String(active));
    });
    if (dialog.open) updateReader();
  }

  choices.forEach((button, index) => {
    button.addEventListener('click', () => select(index));
  });

  function direction(event) {
    if (event.key === 'ArrowLeft') return -1;
    if (event.key === 'ArrowRight') return 1;
    return 0;
  }

  group.addEventListener('keydown', event => {
    const step = direction(event);
    if (!step) return;
    event.preventDefault();
    select(current + step);
    choices[current].focus();
  });

  if (typeof dialog.showModal === 'function') {
    captures.forEach(capture => {
      capture.addEventListener('click', event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        updateReader();
        dialog.showModal();
      });
    });
    dialog.querySelectorAll('[data-ranking-step]').forEach(button => {
      button.addEventListener('click', () => select(current + Number(button.dataset.rankingStep)));
    });
    dialog.addEventListener('keydown', event => {
      const step = direction(event);
      if (!step) return;
      event.preventDefault();
      select(current + step);
    });
    dialog.addEventListener('close', () => captures[current].focus({ preventScroll: true }));
  }

  // Au début de la page, laisser les trois choix et le lien de zoom accessibles.
  const phone = window.matchMedia('(max-width: 600px)');
  function placeChat() {
    const style = document.documentElement.style;
    if (!phone.matches || window.scrollY > 0) {
      style.removeProperty('--home-chat-offset');
      return;
    }
    const rightEdge = window.innerWidth - 54;
    const rows = [];
    for (const element of document.querySelectorAll(
      '.hero__intro a, .chatgpt-ranking__title, [data-ranking-test]:not([hidden]), .chatgpt-ranking__choices, .chatgpt-ranking__zoom'
    )) {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = element.matches('a, .chatgpt-ranking__choices') ? element.getClientRects() : range.getClientRects();
      for (const rect of rects) {
        if (rect.right > rightEdge) rows.push(rect);
      }
    }
    let offset = 7;
    for (const row of rows.sort((a, b) => b.bottom - a.bottom)) {
      const bottom = window.innerHeight - offset;
      if (row.bottom > bottom - 48 && row.top < bottom + 4) {
        offset = window.innerHeight - row.top + 4;
      }
    }
    style.setProperty('--home-chat-offset', Math.ceil(offset) + 'px');
  }

  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(placeChat);
    observer.observe(ranking);
    observer.observe(document.querySelector('.hero__intro'));
    const banner = document.getElementById('urgencyReserve');
    if (banner) observer.observe(banner);
  }
  window.addEventListener('resize', placeChat);
  let atTop = window.scrollY === 0;
  window.addEventListener('scroll', () => {
    if (atTop === (window.scrollY === 0)) return;
    atTop = !atTop;
    placeChat();
  }, { passive: true });

  select(0);
  group.hidden = false;
})();
