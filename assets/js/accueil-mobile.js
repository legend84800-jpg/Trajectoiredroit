/* Accueil sur téléphone */
(() => {
  const mobile = matchMedia('(max-width: 600px)');
  // Ouvrir les formats uniquement dans le menu de l'accueil sur téléphone.
  const menu = document.getElementById('mobileNav');
  const burger = document.getElementById('burgerBtn');
  const formats = menu?.querySelector('.mobile-nav__format')?.closest('details');
  if (formats && burger) {
    const openFormats = () => {
      if (menu.classList.contains('open')) formats.open = mobile.matches;
    };
    new MutationObserver(openFormats).observe(menu, { attributes: true, attributeFilter: ['hidden'] });
    mobile.addEventListener('change', openFormats);
    document.querySelector('.site-header__cta')?.addEventListener('click', event => {
      if (event.target.closest('.search-trigger') && menu.classList.contains('open')) burger.click();
    }, true);
  }

  // Garder intacte la barre de saison et reprendre le lien de l'offre consultée.
  const bar = document.getElementById('stickyCta');
  const offers = [...document.querySelectorAll('#formules article')].map(card => ({
    card,
    title: card.querySelector('.pricing__name'),
    price: card.querySelector('.pricing__price'),
    link: card.querySelector('a.btn')
  })).filter(offer => offer.title && offer.price && offer.link).reverse();
  if (bar && offers.length) {
    const summary = document.createElement('div');
    summary.className = 'sticky-cta-bar__text offre-mobile';
    const title = document.createElement('strong');
    const price = document.createElement('small');
    summary.append(title, price);
    const link = document.createElement('a');
    link.className = 'btn btn--primary offre-mobile';
    let currentOffer;
    let frame;
    function refreshOffer() {
      frame = null;
      const height = window.innerHeight;
      // Si deux cartes se croisent, privilégier celle dont le titre vient d'apparaître.
      const offer = mobile.matches && offers.find(({card, title}) =>
        title.getBoundingClientRect().top < height - 135 && card.getBoundingClientRect().bottom > 0
      );
      const bottom = offer && offer.link.getBoundingClientRect().bottom;
      const duplicate = !!offer && bottom <= height - 4;
      bar.classList.toggle('offre-deja-visible', duplicate);
      if (offer === currentOffer) return;
      currentOffer = offer;
      bar.classList.toggle('offre-active', !!offer);
      if (!offer) {
        summary.remove();
        link.remove();
        return;
      }
      title.textContent = offer.title.textContent;
      const discount = offer.price.querySelector('.tjd-prix-remise > strong');
      price.textContent = discount
        ? [offer.price.querySelector('small')?.textContent, discount.textContent].filter(Boolean).join(' ')
        : offer.price.textContent.trim();
      link.textContent = offer.link.textContent;
      link.href = offer.link.href;
      bar.append(summary, link);
    }
    function schedule() {
      if (frame == null) frame = requestAnimationFrame(refreshOffer);
    }
    function watchOffers() {
      if (mobile.matches) window.addEventListener('scroll', schedule, { passive: true });
      else window.removeEventListener('scroll', schedule);
      schedule();
    }
    const prices = new MutationObserver(() => { currentOffer = undefined; schedule(); });
    for (const {price} of offers) prices.observe(price, { childList: true, subtree: true, characterData: true });
    if ('ResizeObserver' in window) {
      const layout = new ResizeObserver(schedule);
      layout.observe(document.querySelector('main'));
    }
    window.addEventListener('resize', schedule);
    window.addEventListener('pageshow', schedule);
    mobile.addEventListener('change', watchOffers);
    watchOffers();
  }

  const filter = document.querySelector('.filtre-annee');
  if (filter) {
    const buttons = [...filter.querySelectorAll('button')];
    const subjects = [...document.querySelectorAll('.guides-matieres a small')];
    function selectYear(selected) {
      buttons.forEach(button => button.setAttribute('aria-pressed', String(button === selected)));
      subjects.forEach(label => {
        label.closest('a').hidden = !!selected && label.textContent.trim() !== selected.textContent;
      });
    }
    buttons.forEach(button => button.addEventListener('click', () => {
      selectYear(button.getAttribute('aria-pressed') === 'true' ? null : button);
    }));
    function adaptFilter() {
      filter.hidden = !mobile.matches;
      if (!mobile.matches) selectYear(null);
    }
    mobile.addEventListener('change', adaptFilter);
    adaptFilter();
  }

  const track = document.getElementById('apercu-produit-pages');
  const reader = document.getElementById('lecture-dol');
  if (!track || !reader || typeof reader.showModal !== 'function') return;

  const slides = [...track.querySelectorAll('.product-carousel__slide')];
  if (!slides.length) return;
  const images = slides.map(slide => slide.querySelector('img'));
  if (images.some(image => !image)) return;
  const text = reader.querySelector('.lecture-texte');
  const status = reader.querySelector('[role="status"]');
  const prev = reader.querySelector('[data-prev]');
  const next = reader.querySelector('[data-next]');
  const sizes = reader.querySelector('.lecture-taille');
  const smaller = sizes.querySelector('[data-smaller]');
  const larger = sizes.querySelector('[data-larger]');
  const steps = [1, 1.125, 1.3125, 1.5, 1.75];
  let size = 1;
  function resize(step) {
    // Retrouver le même passage après le retour à la ligne.
    const height = text.scrollHeight - text.clientHeight;
    const position = height > 0 ? text.scrollTop / height : 0;
    size = Math.max(0, Math.min(steps.length - 1, size + step));
    text.style.fontSize = steps[size] + 'rem';
    text.scrollTop = position * (text.scrollHeight - text.clientHeight);
    smaller.disabled = size === 0;
    larger.disabled = size === steps.length - 1;
  }
  smaller.addEventListener('click', () => resize(-1));
  larger.addEventListener('click', () => resize(1));

  let current = 0;
  let pages;
  let pending;

  // Les citations restent liées aux trois captures publiques, dans leur ordre.
  function renderPage(page, index) {
    if (page.image !== images[index].getAttribute('src').split('/').pop()) {
      throw new Error('Image différente de la transcription');
    }
    const section = document.createElement('div');
    section.className = 'lecture-page';
    for (const paragraph of page.paragraphes) {
      const line = document.createElement(paragraph.type === 'titre' ? 'h2' : 'p');
      if (paragraph.type === 'exemple') line.className = 'exemple';
      for (const [value, ...marks] of paragraph.texte) {
        let segment = document.createTextNode(value);
        for (const mark of marks.reverse()) {
          const tag = ['strong', 'b', 'u'].includes(mark) ? mark : 'span';
          const wrapper = document.createElement(tag);
          if (tag === 'span') wrapper.className = mark;
          wrapper.append(segment);
          segment = wrapper;
        }
        line.append(segment);
      }
      section.append(line);
    }
    return section;
  }

  function loadPages() {
    if (pending || pages) return;
    pending = fetch(text.dataset.source)
      .then(response => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      })
      .then(data => {
        if (data.length !== slides.length) throw new Error('Nombre de pages différent');
        pages = data.map(renderPage);
        sizes.hidden = false;
        if (reader.open) show(current);
      })
      .catch(() => {
        // Si la transcription est indisponible, garder les images et le zoom natif.
        pending = null;
      });
  }

  if ('IntersectionObserver' in window) {
    const preload = new IntersectionObserver(entries => {
      if (!mobile.matches || !entries.some(entry => entry.isIntersecting)) return;
      preload.disconnect();
      loadPages();
    }, { rootMargin: '400px' });
    preload.observe(track);
  }

  function show(index) {
    if (index < 0 || index >= slides.length) return;
    current = index;
    text.replaceChildren(pages ? pages[index] : images[index].cloneNode());
    text.scrollTop = 0;
    status.textContent = (index + 1) + ' sur ' + slides.length;
    prev.disabled = index === 0;
    next.disabled = index === slides.length - 1;
    if (reader.open) text.focus({ preventScroll: true });
  }

  function open(index) {
    if (!mobile.matches || reader.open) return;
    loadPages();
    show(index);
    reader.showModal();
    text.focus({ preventScroll: true });
  }

  // Garder le même ordre pour la lecture, le clavier et le toucher.
  const controls = track.parentElement.querySelector('.product-carousel__controls');
  if ('IntersectionObserver' in window) {
    const visibility = new IntersectionObserver(([entry]) => {
      track.classList.toggle('lecture-visible', entry.isIntersecting);
    });
    visibility.observe(track);
  }

  function adapt() {
    if (controls) {
      if (mobile.matches) track.before(controls);
      else track.after(controls);
    }
    if (!mobile.matches && reader.open) reader.close();
    slides.forEach(slide => {
      if (mobile.matches) {
        slide.setAttribute('role', 'button');
        slide.setAttribute('aria-haspopup', 'dialog');
        slide.setAttribute('aria-label', reader.dataset.action + ' · ' + slide.querySelector('img').alt);
        slide.tabIndex = 0;
      } else {
        for (const name of ['role', 'aria-haspopup', 'aria-label', 'tabindex']) slide.removeAttribute(name);
      }
    });
  }

  slides.forEach((slide, index) => {
    slide.addEventListener('click', () => open(index));
    slide.addEventListener('keydown', event => {
      if (mobile.matches && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        open(index);
      }
    });
  });
  prev.addEventListener('click', () => show(current - 1));
  next.addEventListener('click', () => show(current + 1));
  reader.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      show(current + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  reader.addEventListener('close', () => {
    track.scrollTo({ left: current * slides[0].getBoundingClientRect().width, behavior: 'instant' });
    (mobile.matches ? slides[current] : track).focus({ preventScroll: true });
  });
  mobile.addEventListener('change', adapt);
  adapt();
})();
