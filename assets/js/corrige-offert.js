/* Cas pratique corrigé offert contre un email (lot C du chantier conversion, 10/10/2026).
   Remplit chaque [data-tjd-corrige-offert] avec un formulaire compact. data-matiere
   présélectionne la matière (id cas-pratique-* de api/_produits.js). Le formulaire poste
   { email, source, matiere } vers /api/lead, qui inscrit le contact dans Brevo et envoie
   le PDF par email. Autonome, sans dépendance, styles injectés une seule fois.
   Textes passés par redaction-julien le 10/10/2026. */
(function () {
  'use strict';

  var MATIERES = [
    ['Licence 1', [
      ['cas-pratique-intro-droit-l1', 'Introduction au droit L1 S1'],
      ['cas-pratique-personnes-l1', 'Droit des personnes L1'],
      ['cas-pratique-famille-l1-s2', 'Droit de la famille L1 S2']
    ]],
    ['Licence 2', [
      ['cas-pratique-da-l2-s1', 'Droit administratif L2 S1'],
      ['cas-pratique-da-l2-s2', 'Droit administratif L2 S2'],
      ['cas-pratique-contrats-l2-s1', 'Droit des contrats L2 S1'],
      ['cas-pratique-obligations-l2-s2', 'Droit des obligations L2 S2'],
      ['cas-pratique-penal-l2-s1', 'Droit pénal L2 S1'],
      ['cas-pratique-penal-general-l1', 'Droit pénal général L2'],
      ['cas-pratique-biens-l2', 'Droit des biens L2']
    ]],
    ['Licence 3', [
      ['cas-pratique-commercial-l3-s1', 'Droit commercial L3 S1'],
      ['cas-pratique-commercial-l3-s2', 'Droit commercial L3 S2'],
      ['cas-pratique-contrats-speciaux-l3', 'Contrats spéciaux L3, toute l’année'],
      ['cas-pratique-contrats-speciaux-l3-s2', 'Contrats spéciaux L3 S2'],
      ['cas-pratique-societes-l3', 'Droit des sociétés L3 S1'],
      ['cas-pratique-societes-l3-s2', 'Droit des sociétés L3 S2'],
      ['cas-pratique-travail-l3', 'Droit du travail L3 S1'],
      ['cas-pratique-travail-l3-s2', 'Droit du travail L3 S2'],
      ['cas-pratique-procedure-penale-l3', 'Procédure pénale L3']
    ]]
  ];

  var TEXTES = {
    titre: 'Un cas pratique corrigé offert, en PDF',
    intro: 'Tu choisis ta matière, et tu reçois par email l’énoncé d’un cas pratique et le début de son corrigé.',
    matiere: 'Matière',
    choisir: 'Choisis ta matière',
    email: 'Ton email',
    bouton: 'Recevoir le corrigé',
    envoi: 'Envoi…',
    rgpd: 'En validant, tu reçois ce corrigé et les emails de Trajectoire Droit.',
    rgpdLien: 'Politique de confidentialité',
    succesTitre: 'C’est envoyé.',
    titreCorrige: 'Ton corrigé « {titre} » est envoyé.',
    titreRenvoye: 'Ton corrigé « {titre} » est renvoyé.',
    renvoyer: 'Renvoyer le corrigé déjà reçu',
    succes: 'Le PDF part à l’adresse {email}. Si tu ne le vois pas d’ici quelques minutes, il se trouve sans doute dans les spams ou dans l’onglet Promotions.',
    erreur: 'L’envoi n’a pas fonctionné. Vérifie ton adresse email, puis réessaie dans quelques secondes.'
  };

  var CSS = [
    '.tjd-co{box-sizing:border-box;max-width:640px;margin:24px auto;padding:20px 18px;background:var(--gold-bg,#F2F5FB);border:1px solid var(--box-line,#C9D3EA);border-radius:var(--r-md,12px);font-family:inherit;color:var(--ink,#0F172A)}',
    '.tjd-co *{box-sizing:border-box}',
    '.tjd-co__titre{margin:0 0 6px;font-size:1.15rem;line-height:1.3;font-weight:700;color:var(--navy,#1A2851)}',
    '.tjd-co__intro{margin:0 0 14px;font-size:.95rem;line-height:1.5;color:var(--body,#475569)}',
    '.tjd-co__intro strong{color:var(--navy,#1A2851);font-weight:700}',
    '.tjd-co__form{display:grid;gap:10px;margin:0}',
    '.tjd-co__label{display:block;margin:0 0 4px;font-size:.8rem;font-weight:600;color:var(--navy,#1A2851)}',
    '.tjd-co__champ{display:block;width:100%;min-height:44px;padding:10px 12px;font:inherit;font-size:16px;color:var(--ink,#0F172A);background:#fff;border:1px solid var(--border-strong,#CBD5E1);border-radius:var(--r-sm,8px)}',
    '.tjd-co__champ:focus{outline:2px solid var(--navy,#1A2851);outline-offset:1px;border-color:var(--navy,#1A2851)}',
    '.tjd-co__bouton{display:block;width:100%;min-height:46px;padding:12px 16px;font:inherit;font-size:1rem;font-weight:700;color:#fff;background:var(--navy,#1A2851);border:0;border-radius:var(--r-sm,8px);cursor:pointer}',
    '.tjd-co .tjd-co__bouton:hover{background:var(--navy-deep,#0F1A35);color:#fff}',
    '.tjd-co__bouton[disabled]{opacity:.7;cursor:wait}',
    '.tjd-co__rgpd{margin:2px 0 0;font-size:.75rem;line-height:1.45;color:var(--muted,#5B6B84)}',
    '.tjd-co__rgpd a{color:inherit;text-decoration:underline}',
    '.tjd-co__piege{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}',
    '.tjd-co__statut{margin:0;font-size:.9rem;line-height:1.5}',
    '.tjd-co__statut--erreur{color:#B42318}',
    '.tjd-co__statut .tjd-co__renvoi{margin-top:10px;white-space:normal}',
    '.tjd-co__statut--renvoi{color:var(--body,#475569);font-size:.95rem}',
    '.tjd-co__succes{padding:4px 0}',
    '.tjd-co__succes strong{display:block;margin-bottom:4px;font-size:1.05rem;color:var(--emerald,#257952)}',
    '.tjd-co__succes p{margin:0;font-size:.95rem;line-height:1.5;color:var(--body,#475569)}',
    '.tjd-co .tjd-co__gmail{display:flex;align-items:center;justify-content:center;gap:10px;background:white;border:1px solid #b6c7de;border-radius:9px;color:#174e86;text-decoration:none;font-size:16px;font-weight:700;margin-top:15px;padding:13px;text-align:center}',
    '.tjd-co .tjd-co__gmail:hover,.tjd-co .tjd-co__gmail:focus-visible{text-decoration:underline;border-color:#174e86}',
    '.tjd-co .tjd-co__gmail-note{font-size:14px;margin:8px 0 0}',
    '.tjd-co__succes{overflow-wrap:anywhere}',
    '.tjd-gmail{background:white;border:1px solid #cbd9eb;border-radius:12px;margin:16px 0 12px;font:16px/1.5 var(--font-body,Arial,sans-serif);color:#243750;text-align:left}',
    '.tjd-gmail summary{display:flex;align-items:center;gap:10px;padding:14px;min-height:48px;font-weight:700;color:#162f58;cursor:pointer;line-height:1.35;list-style:none}',
    '.tjd-gmail summary::-webkit-details-marker{display:none}',
    '.tjd-gmail summary:after{content:"";flex:none;width:8px;height:8px;border-right:2px solid;border-bottom:2px solid;transform:rotate(45deg);margin:0 4px 4px auto}',
    '.tjd-gmail[open] summary:after{transform:rotate(225deg);margin-bottom:-4px}',
    '.tjd-gmail .tg-choix{display:flex;padding:3px;margin:0 12px;background:#edf2fa;border-radius:10px}',
    '.tjd-gmail .tg-choix button{flex:1;min-width:0;padding:5px 1px;min-height:44px;background:transparent;border:0;border-radius:8px;color:#405474;font:inherit;font-size:15px;font-weight:600;cursor:pointer}',
    '.tjd-gmail button[aria-pressed="true"]{background:#1a2851;color:white}',
    '.tjd-gmail ol{padding:0 15px;margin:18px 0;list-style:none;counter-reset:aide}',
    '.tjd-gmail ol[hidden]{display:none}',
    '.tjd-gmail ol li{position:relative;counter-increment:aide;margin:0 0 16px;padding:0 0 0 36px;font-size:16px;line-height:1.5;color:#253950}',
    '.tjd-gmail ol li:before{content:counter(aide);position:absolute;left:0;top:0;width:26px;height:26px;display:grid;place-items:center;background:#dff3eb;color:#00664c;border-radius:50%;font:bold 15px Arial}',
    '.tjd-gmail b{color:#142c51;font-weight:700}',
    '.tjd-gmail .tg-exemple{background:white;border:1px solid #ced9e8;border-radius:11px;margin:12px 0 0 -36px;font:15px Arial;overflow:hidden}',
    '.tg-barre{display:flex;align-items:center;gap:14px;padding:7px 10px 7px 15px;background:#f1f5fa}',
    '.tg-barre svg:first-child{margin-right:auto}',
    '.tg-barre .tg-points{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;color:#005944;background:#d5f5e6;border:2px solid #007454}',
    '.tg-sujet{padding:14px 16px;color:#142c51;font-size:17px}',
    '.tg-ordi{position:relative}',
    '.tg-onglets{display:flex;text-align:center;line-height:40px}',
    '.tg-onglets>*{flex:1}',
    '.tg-onglets b{background:#dff3eb;border:1px dashed #00664c;border-radius:8px}',
    '.tg-onglets span{border-bottom:2px solid #174e86}',
    '.tg-ordi svg{position:absolute;top:42px;left:16%;height:68px}',
    '.tg-fin,.tg-debut{position:absolute;font-weight:bold;color:#00664c;font-size:14px}',
    '.tg-fin{left:27%;top:50px}',
    '.tg-debut{left:64%;top:88px;color:#174e86}',
    '.tg-ligne{margin-top:68px;padding:12px;background:#edf3fc;text-align:center}',
    '.tjd-co{container-type:inline-size}',
    '@media (min-width:600px){.tjd-co{padding:24px 26px}}',
    '@container (min-width:500px){.tjd-co__form{grid-template-columns:1fr 1fr;align-items:end}.tjd-co__ligne--large,.tjd-co__rgpd,.tjd-co__statut{grid-column:1 / -1}}'
  ].join('\n');

  function injecterStyles() {
    if (document.getElementById('tjd-co-styles')) return;
    var style = document.createElement('style');
    style.id = 'tjd-co-styles';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  function estTestInterne() {
    try {
      if (window.tjdTestInterne === true) return true;
      if (typeof window.tjdEstTestInterne === 'function' && window.tjdEstTestInterne()) return true;
      if (new URLSearchParams(window.location.search).get('tjd_test') === '1') return true;
      return localStorage.getItem('tjd_internal_test') === '1';
    } catch (_) {
      return false;
    }
  }

  function el(tag, attrs, texte) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (texte) n.textContent = texte;
    return n;
  }

  var compteur = 0;
  var cataloguePromesse;
  function catalogue() {
    if (!cataloguePromesse) cataloguePromesse = fetch('/api/corriges-offerts')
      .then(function (r) { if (!r.ok) throw new Error('catalogue'); return r.json(); })
      .then(function (d) { return Array.isArray(d.offres) ? d.offres : []; })
      .catch(function () { return []; });
    return cataloguePromesse;
  }

  function montrerSuite(bloc, id) {
    bloc.setAttribute('data-matiere-suite', id);
    catalogue().then(function (offres) {
      if (bloc.getAttribute('data-matiere-suite') !== id) return;
      var offre = offres.find(function (o) { return o.id === id; });
      bloc.innerHTML = '';
      bloc.hidden = !offre;
      if (!offre) return;
      bloc.appendChild(el('h3', { 'class': 'tjd-co__titre' }, 'Pour continuer en ' + offre.matiere));
      bloc.appendChild(el('p', { 'class': 'tjd-co__intro' }, 'Le PDF offert contient l’énoncé d’un cas pratique et le début de son corrigé.'));
      bloc.appendChild(el('p', { 'class': 'tjd-co__intro' }, 'La compilation payante contient ' + offre.cas + ' cas pratiques et ' + offre.partiels + ' sujets de partiel, tous corrigés en entier. Tu y retrouves le cas offert et ' + (offre.cas - 1) + ' autres cas pour t’entraîner sur le reste du programme.'));
      bloc.appendChild(el('a', { href: offre.url, 'class': 'tjd-co__bouton', style: 'text-align:center;text-decoration:none' }, 'Voir la compilation de cas pratiques corrigés · ' + (offre.prix / 100).toFixed(2).replace('.', ',') + ' €'));
    });
  }

  function aideGmail() {
    var aide = el('details', { 'class': 'tjd-gmail' });
    aide.innerHTML = `
      <summary>Le mail est dans Promotions ou Notifications ?</summary>
      <div class="tg-choix">
        <button type="button">Téléphone</button>
        <button type="button">Ordinateur</button>
      </div>
      <ol>
        <li>Dans l’application <b>Gmail</b>, ouvre le mail.</li>
        <li>Tout en haut à droite de l’écran, appuie sur <b>les trois points</b>.
          <div class="tg-exemple" aria-hidden="true">
            <div class="tg-barre"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12H4m7-7-7 7 7 7"/></svg>
            <svg width="64" height="22" viewBox="0 0 64 22" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 3h17v4H3zM5 7v12h13V7m-6 2v6m-3-3 3 3 3-3M44 5h17m-14 0 1 14h9l1-14m-8-3h5"/></svg>
            <span class="tg-points"><svg width="22" height="22" viewBox="0 0 22 22" fill="currentColor"><circle cx="4" cy="11" r="2"/><circle cx="11" cy="11" r="2"/><circle cx="18" cy="11" r="2"/></svg></span></div>
            <div class="tg-sujet">Ton corrigé offert</div>
          </div>
        </li>
        <li>Appuie sur <b>Déplacer vers</b>, puis sur <b>Principale</b>.</li>
      </ol>
      <ol>
        <li>Sur ton ordinateur, ouvre Gmail et retrouve le mail dans Promotions ou Notifications.</li>
        <li>Place ta souris sur le titre de le mail. Appuie sur le bouton gauche de ta souris et garde-le enfoncé.</li>
        <li>Sans lâcher ce bouton, fais glisser le mail jusqu’à l’onglet <b>Principale</b>, en haut de ta boîte de réception.
          <div class="tg-exemple tg-ordi" aria-hidden="true">
            <div class="tg-onglets"><b>Principale</b><span>Promotions</span></div>
            <span class="tg-fin">Relâche ici</span>
            <svg width="46%" height="68" viewBox="0 0 160 68" preserveAspectRatio="none"><path d="M154 66 Q150 41 80 38 T7 7" stroke="#007459" stroke-dasharray="5 3" stroke-width="2.5" fill="none"/><path d="M0 12 7 0 15 12Z" fill="#007459"/></svg>
            <div class="tg-debut">Appuie ici</div>
            <div class="tg-ligne">Julien　<b>Ton corrigé offert</b></div>
          </div>
        </li>
        <li>Quand ta souris est sur <b>Principale</b>, relâche le bouton.</li>
        <li>Si Gmail te propose de faire la même chose pour les prochains mails de TrajectoireDroit, clique sur <b>Oui</b>.</li>
      </ol>`;
    var choix = aide.querySelectorAll('button');
    var listes = aide.querySelectorAll('ol');
    function afficher(index) {
      choix.forEach(function (bouton, i) {
        bouton.setAttribute('aria-pressed', String(i === index));
        listes[i].hidden = i !== index;
      });
    }
    choix.forEach(function (bouton, i) {
      bouton.addEventListener('click', function () { afficher(i); });
    });
    if (/Android/i.test(navigator.userAgent)) aide.querySelector('.tg-points svg').style.transform = 'rotate(90deg)';
    afficher(window.matchMedia('(pointer: coarse), (max-width: 700px)').matches ? 0 : 1);
    return aide;
  }

  function confirmationGmail(bloc, email) {
    if (!/@(?:gmail|googlemail)\.com$/i.test(email)) return false;
    injecterStyles();
    var recherche = 'from:contact@trajectoiredroit.com subject:"Ton corrigé offert"';
    var lien = el('a', {
      'class': 'tjd-co__gmail',
      href: 'https://mail.google.com/mail/u/0/#search/' + encodeURIComponent(recherche),
      target: '_blank', rel: 'noopener noreferrer'
    });
    lien.innerHTML = '<svg aria-hidden="true" width="22" height="20" viewBox="0 0 24 20"><path fill="none" stroke="currentColor" stroke-width="1.9" d="M2 3h20v14H2z M2 4l10 7 10-7"/></svg>';
    lien.appendChild(document.createTextNode('Retrouver le corrigé dans Gmail'));
    bloc.appendChild(el('p', null, 'Le PDF part à l’adresse ' + email + '.'));
    bloc.appendChild(lien);
    bloc.appendChild(el('p', { 'class': 'tjd-co__gmail-note' }, 'Si tu as plusieurs comptes Gmail, ouvre celui qui correspond à l’adresse que tu as indiquée pour recevoir le corrigé.'));
    bloc.appendChild(el('p', { 'class': 'tjd-co__gmail-note' }, 'Si tu ne trouves pas le mail, vérifie aussi tes spams.'));
    bloc.appendChild(aideGmail());
    return true;
  }

  function monter(bloc) {
    if (bloc.hasAttribute('data-exercice')) return;
    if (bloc.getAttribute('data-tjd-co-pret') === '1') return;
    bloc.setAttribute('data-tjd-co-pret', '1');
    compteur += 1;
    var uid = 'tjd-co-' + compteur;
    var preselection = bloc.getAttribute('data-matiere') || '';
    if (!preselection) {
      try { preselection = new URLSearchParams(window.location.search).get('matiere') || ''; } catch (_) {}
    }
    var sourcePage = bloc.getAttribute('data-source')
      || ('corrige-offert-' + (window.location.pathname.split('/').pop().replace('.html', '') || 'accueil'));

    var carte = el('div', { 'class': 'tjd-co' });
    carte.appendChild(el('p', { 'class': 'tjd-co__titre' }, TEXTES.titre));
    carte.appendChild(el('p', { 'class': 'tjd-co__intro' }, TEXTES.intro));

    var form = el('form', { 'class': 'tjd-co__form', novalidate: 'novalidate' });

    var ligneMatiere = el('div', { 'class': 'tjd-co__ligne' });
    ligneMatiere.appendChild(el('label', { 'class': 'tjd-co__label', 'for': uid + '-matiere' }, TEXTES.matiere));
    var select = el('select', { 'class': 'tjd-co__champ', id: uid + '-matiere', name: 'matiere', required: 'required' });
    var vide = el('option', { value: '' }, TEXTES.choisir);
    select.appendChild(vide);
    var trouvee = false;
    MATIERES.forEach(function (groupe) {
      var og = el('optgroup', { label: groupe[0] });
      groupe[1].forEach(function (m) {
        var opt = el('option', { value: m[0] }, m[1]);
        if (m[0] === preselection) { opt.selected = true; trouvee = true; }
        og.appendChild(opt);
      });
      select.appendChild(og);
    });
    if (!trouvee) vide.selected = true;
    ligneMatiere.appendChild(select);
    form.appendChild(ligneMatiere);

    var ligneEmail = el('div', { 'class': 'tjd-co__ligne' });
    ligneEmail.appendChild(el('label', { 'class': 'tjd-co__label', 'for': uid + '-email' }, TEXTES.email));
    var input = el('input', {
      'class': 'tjd-co__champ', id: uid + '-email', type: 'email', name: 'email',
      required: 'required', autocomplete: 'email', inputmode: 'email', placeholder: 'ton@email.com'
    });
    ligneEmail.appendChild(input);
    form.appendChild(ligneEmail);

    var piege = el('div', { 'class': 'tjd-co__piege', 'aria-hidden': 'true' });
    var champPiege = el('input', { type: 'text', name: 'site', tabindex: '-1', autocomplete: 'off' });
    piege.appendChild(champPiege);
    form.appendChild(piege);

    var ligneBouton = el('div', { 'class': 'tjd-co__ligne tjd-co__ligne--large' });
    var bouton = el('button', { 'class': 'tjd-co__bouton', type: 'submit' }, TEXTES.bouton);
    ligneBouton.appendChild(bouton);
    form.appendChild(ligneBouton);

    var rgpd = el('p', { 'class': 'tjd-co__rgpd' }, TEXTES.rgpd + ' ');
    rgpd.appendChild(el('a', { href: '/confidentialite.html' }, TEXTES.rgpdLien));
    rgpd.appendChild(document.createTextNode('.'));
    form.appendChild(rgpd);

    var statut = el('p', { 'class': 'tjd-co__statut', role: 'status', 'aria-live': 'polite' });
    var domaineConfirme = '';
    form.appendChild(statut);

    carte.appendChild(form);
    var suite = el('section', { 'class': 'tjd-co__suite', style: 'margin-top:22px;padding-top:18px;border-top:1px solid var(--box-line,#C9D3EA)' });
    suite.hidden = true;
    carte.appendChild(suite);
    select.addEventListener('change', function () { montrerSuite(suite, select.value); });
    if (trouvee) montrerSuite(suite, select.value);
    bloc.innerHTML = '';
    bloc.appendChild(carte);

    input.addEventListener('input', function () { statut.textContent = ''; });
    select.addEventListener('change', function () { statut.textContent = ''; });

    function envoyer(corps) {
      if (bouton.disabled) return;
      statut.textContent = '';
      statut.className = 'tjd-co__statut';
      bouton.disabled = true;
      bouton.textContent = TEXTES.envoi;

      fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corps)
      }).then(function (reponse) {
        return reponse.json().catch(function () { return {}; }).then(function (donnees) {
          if (!reponse.ok) {
            var e = new Error('lead');
            e.suggestion = donnees.suggestion;
            e.messageLead = (reponse.status === 429 || reponse.status === 403 || reponse.status === 409) && donnees.error;
            e.renvoiPossible = reponse.status === 403 && donnees.renvoiPossible === true;
            throw e;
          }
          return donnees;
        });
      }).then(function (donnees) {
        if (!donnees.renvoye && !estTestInterne() && window._paq && typeof window._paq.push === 'function') {
          window._paq.push(['trackEvent', 'lead', 'corrige-offert', corps.matiere]);
        }
        var succes = el('div', { 'class': 'tjd-co__succes', role: 'status', 'aria-live': 'polite' });
        var titre = donnees.titreCorrige
          ? (donnees.renvoye ? TEXTES.titreRenvoye : TEXTES.titreCorrige).replace('{titre}', donnees.titreCorrige)
          : TEXTES.succesTitre;
        succes.appendChild(el('strong', null, titre));
        if (!confirmationGmail(succes, corps.email)) {
          succes.appendChild(el('p', null, TEXTES.succes.replace('{email}', corps.email)));
        }
        if (donnees.suiteCorrige) succes.appendChild(el('a', {
          href: donnees.suiteCorrige.url, 'class': 'tjd-co__bouton',
          style: 'margin-top:10px;text-align:center;text-decoration:none'
        }, donnees.suiteCorrige.texte));
        if (donnees.renvoye) suite.remove();
        form.replaceWith(succes);
      }).catch(function (erreur) {
        bouton.disabled = false;
        bouton.textContent = TEXTES.bouton;
        statut.className = 'tjd-co__statut tjd-co__statut--erreur';
        statut.textContent = erreur.messageLead || TEXTES.erreur;
        if (erreur.renvoiPossible && corps.email === input.value.trim() && corps.matiere === select.value) {
          statut.className = 'tjd-co__statut tjd-co__statut--renvoi';
          var renvoi = el('button', { type: 'button', 'class': 'tjd-co__bouton tjd-co__renvoi' }, TEXTES.renvoyer);
          renvoi.addEventListener('click', function () {
            envoyer(Object.assign({}, corps, { renvoyerCorrige: true }));
          });
          statut.appendChild(renvoi);
        }
        if (erreur.suggestion) {
          statut.textContent = 'Le domaine de ton adresse ressemble à une faute de frappe. Tu peux choisir l’adresse à utiliser. ';
          var corriger = el('button', {type:'button'}, 'Utiliser '+erreur.suggestion), garder = el('button', {type:'button'}, 'Garder cette adresse');
          corriger.addEventListener('click', function(){input.value=erreur.suggestion;domaineConfirme='';form.requestSubmit();});
          garder.addEventListener('click', function(){domaineConfirme=input.value.trim().toLowerCase();form.requestSubmit();});
          statut.appendChild(corriger);statut.appendChild(garder);
        }
      });
    }

    form.addEventListener('submit', function (evenement) {
      evenement.preventDefault();
      if (!select.value) { select.focus(); select.reportValidity && select.reportValidity(); return; }
      if (!input.value || !input.checkValidity()) { input.focus(); input.reportValidity && input.reportValidity(); return; }
      var email = input.value.trim();
      envoyer({ email: email, source: sourcePage, matiere: select.value, site: champPiege.value, confirmerDomaine: domaineConfirme === email });
    });
  }

  function demarrer() {
    var blocs = document.querySelectorAll('[data-tjd-corrige-offert]');
    if (!blocs.length) return;
    injecterStyles();
    Array.prototype.forEach.call(blocs, monter);
  }

  window.tjdCorrigeOffert = { confirmationGmail: confirmationGmail, monter: function (bloc) { injecterStyles(); monter(bloc); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
  else demarrer();
})();

// Empreinte renouvelée le 15/11/2026.
