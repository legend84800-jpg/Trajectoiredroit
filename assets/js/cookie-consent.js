(function () {
  "use strict";

  var LEGACY_KEY = "tjd_consent";
  var STORAGE_KEY = "tjd_consent_v2";
  var STORAGE_VERSION = 2;
  var BANNER_SEEN_KEY = "tjd_consent_banner_seen";
  var META_PIXEL_ID = "1736839687358457";
  // Second pixel, portefeuille Meta de Trajectoire Droit LLC (compte publicitaire en dollars, 18/11/2026).
  // fbq("track") envoie chaque évènement aux deux pixels initialisés.
  var META_PIXEL_ID_LLC = "1619806393510868";
  var activePreferences = null;
  var purchaseLinkAllowed = false;
  var lastFocusedElement = null;
  var behaviorScript = null;
  var dismissOnScroll = null;
  // Un choix est redemandé après six mois, durée recommandée par la CNIL.
  var CONSENT_MAX_AGE_MS = 183 * 24 * 60 * 60 * 1000;
  // Vrai dès que la page courante a été mesurée par GA4 avec cookies.
  var analyticsPageViewSent = false;

  function safeGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      // Le choix reste applique pendant la visite si le stockage local est bloque.
    }
  }

  function readPreferences() {
    var stored = safeGet(STORAGE_KEY);

    if (stored) {
      try {
        var parsed = JSON.parse(stored);
        if (
          parsed &&
          parsed.version === STORAGE_VERSION &&
          typeof parsed.analytics === "boolean" &&
          typeof parsed.advertising === "boolean"
        ) {
          var savedAt = Date.parse(parsed.updatedAt);
          if (!isNaN(savedAt) && Date.now() - savedAt > CONSENT_MAX_AGE_MS) return null;
          return {
            analytics: parsed.analytics,
            advertising: parsed.advertising,
            behavior: parsed.behavior === true,
            behaviorPurchaseVersion: parsed.behaviorPurchaseVersion === 3 ? 3 : 0,
          };
        }
      } catch (error) {
        // Une ancienne valeur illisible est remplacee au prochain choix.
      }
    }

    var legacy = safeGet(LEGACY_KEY);
    if (legacy === "granted") {
      return { analytics: true, advertising: true, behavior: false };
    }
    if (legacy === "denied") {
      return { analytics: false, advertising: false, behavior: false };
    }
    return null;
  }

  function behaviorPageAllowed() {
    try {
      var address = new URL(window.location.href);
      if (address.protocol !== "https:" || !/^(www\.)?trajectoiredroit\.com$/.test(address.hostname)) return false;
      if (address.searchParams.has("atelier_test") || address.searchParams.get("tjd_test") === "1") return false;
      if (address.searchParams.get("tjd_test") !== "0" &&
          (window.tjdTestInterne || safeGet("tjd_internal_test") === "1")) return false;
      var pathname = decodeURIComponent(address.pathname);
      return !/^\/(?:portalis|mon-compte|connexion|merci(?:-[^/]*)?|donner-mon-avis|complements)(?:\.html)?\/?$/i.test(pathname) &&
        !/^\/(?:api|members|learn)(?:\/|$)/i.test(pathname);
    } catch (error) {
      return false;
    }
  }

  function syncBehavior() {
    var allowed = activePreferences && activePreferences.behavior && behaviorPageAllowed();
    var tracker = window.AtelierComportement;
    if (!allowed) {
      if (tracker && typeof tracker.stop === "function") {
        try { tracker.stop(); } catch (error) {}
      }
      return;
    }
    if (tracker && typeof tracker.start === "function") {
      try {
        var starting = tracker.start();
        if (starting && typeof starting.catch === "function") starting.catch(function () {});
      } catch (error) {}
      return;
    }
    if (behaviorScript) return;
    var script = document.createElement("script");
    behaviorScript = script;
    script.src = "/comportement/tracker.js";
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.onload = function () {
      // Le choix peut avoir changé pendant le téléchargement du script.
      if (window.AtelierComportement && typeof window.AtelierComportement.start === "function") {
        syncBehavior();
      } else {
        behaviorScript = null;
        script.remove();
      }
    };
    script.onerror = function () {
      behaviorScript = null;
      script.remove();
    };
    (document.head || document.body).appendChild(script);
  }

  function loadMetaPixel() {
    if (window.fbq) {
      window.fbq("consent", "grant");
      return;
    }

    !function(f,b,e,v,n,t,s)
    {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};
    if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
    n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t,s)}(window, document,'script',
    'https://connect.facebook.net/en_US/fbevents.js');
    window.fbq("consent", "grant");
    window.fbq("init", META_PIXEL_ID);
    window.fbq("init", META_PIXEL_ID_LLC);
    window.fbq("track", "PageView");
  }

  function applyPreferences(preferences) {
    purchaseLinkAllowed = preferences.behavior === true && preferences.behaviorPurchaseVersion === 3;
    activePreferences = {
      analytics: Boolean(preferences.analytics),
      advertising: Boolean(preferences.advertising),
      behavior: preferences.behavior === true,
    };

    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        analytics_storage: activePreferences.analytics ? "granted" : "denied",
        ad_storage: activePreferences.advertising ? "granted" : "denied",
        ad_user_data: activePreferences.advertising ? "granted" : "denied",
        ad_personalization: activePreferences.advertising ? "granted" : "denied",
      });
      // La page vue avant l'accord est partie sans cookie et GA4 ne la compte pas.
      // On la renvoie une seule fois quand la mesure devient autorisée sur cette page.
      if (activePreferences.analytics && !analyticsPageViewSent && !window.tjdTestInterne) {
        window.gtag("event", "page_view");
      }
    }
    analyticsPageViewSent = activePreferences.analytics;

    if (activePreferences.advertising) {
      loadMetaPixel();
    } else if (window.fbq) {
      window.fbq("consent", "revoke");
    }
    window.dispatchEvent(new CustomEvent("tjd:consent", {
      detail: { preferences: {
        analytics: activePreferences.analytics,
        advertising: activePreferences.advertising,
        behavior: activePreferences.behavior,
      } },
    }));
    syncBehavior();
  }

  function savePreferences(preferences) {
    var normalized = {
      version: STORAGE_VERSION,
      analytics: Boolean(preferences.analytics),
      advertising: Boolean(preferences.advertising),
      behavior: preferences.behavior === true,
      updatedAt: new Date().toISOString(),
      behaviorPurchaseVersion: 3,
    };

    safeSet(STORAGE_KEY, JSON.stringify(normalized));
    // Les evenements Meta existants du site lisent encore cette cle.
    safeSet(LEGACY_KEY, normalized.advertising ? "granted" : "denied");
    applyPreferences(normalized);
  }

  function closeBanner() {
    if (dismissOnScroll) {
      window.removeEventListener("scroll", dismissOnScroll);
      dismissOnScroll = null;
    }
    var banner = document.querySelector(".cookie-banner");
    if (!banner) return;
    banner.classList.remove("cookie-banner--visible");
    setTimeout(function () { banner.remove(); }, 250);
  }

  function setSwitchState(button, enabled) {
    button.setAttribute("aria-checked", enabled ? "true" : "false");
    button.classList.toggle("cookie-switch--active", enabled);
  }

  function createPreferencesDialog() {
    var existing = document.querySelector(".cookie-preferences");
    if (existing) return existing;

    var dialog = document.createElement("dialog");
    dialog.className = "cookie-preferences";
    dialog.setAttribute("aria-labelledby", "cookiePreferencesTitle");
    dialog.innerHTML =
      '<div class="cookie-preferences__panel">' +
        '<div class="cookie-preferences__header">' +
          '<div>' +
            '<p class="cookie-preferences__eyebrow">Tes données, ton choix</p>' +
            '<h2 id="cookiePreferencesTitle">Modifier mes préférences</h2>' +
          '</div>' +
          '<button type="button" class="cookie-preferences__close" data-cookie-close aria-label="Fermer les préférences">&times;</button>' +
        '</div>' +
        '<p class="cookie-preferences__intro">Tu peux choisir les services autorisés sur ce navigateur. Les cookies essentiels restent actifs pour assurer le fonctionnement du site.</p>' +
        '<p class="cookie-preferences__intro" role="status" data-cookie-confirmation hidden>Ton choix est enregistré.</p>' +
        '<div class="cookie-preferences__list">' +
          '<div class="cookie-preference">' +
            '<div class="cookie-preference__copy">' +
              '<h3>Cookies essentiels</h3>' +
              '<p>Ils mémorisent tes réglages et sécurisent les fonctions indispensables du site.</p>' +
            '</div>' +
            '<span class="cookie-preference__required">Toujours actifs</span>' +
          '</div>' +
          '<div class="cookie-preference">' +
            '<div class="cookie-preference__copy">' +
              '<h3>Mesure des visites et des clics</h3>' +
              '<p>Google Analytics nous aide à comprendre les pages consultées et la manière dont le site est utilisé.</p>' +
            '</div>' +
            '<button type="button" class="cookie-switch" role="switch" aria-checked="false" data-cookie-switch="analytics" aria-label="Autoriser la mesure des visites et des clics"><span aria-hidden="true"></span></button>' +
          '</div>' +
          '<div class="cookie-preference">' +
            '<div class="cookie-preference__copy">' +
              '<h3>Relecture de navigation masquée</h3>' +
              '<p>Atelier Comportement enregistre tes clics et le défilement des pages pour repérer les difficultés de navigation. Il peut aussi relier cette visite à son achat confirmé par Stripe avec une référence temporaire. Les textes saisis sont masqués, et les espaces privés sont exclus.</p>' +
            '</div>' +
            '<button type="button" class="cookie-switch" role="switch" aria-checked="false" data-cookie-switch="behavior" aria-label="Autoriser la relecture de navigation masquée"><span aria-hidden="true"></span></button>' +
          '</div>' +
          '<div class="cookie-preference">' +
            '<div class="cookie-preference__copy">' +
              '<h3>Publicité personnalisée</h3>' +
              '<p>Le pixel Meta mesure nos campagnes et permet d’adapter les publicités qui te sont présentées.</p>' +
            '</div>' +
            '<button type="button" class="cookie-switch" role="switch" aria-checked="false" data-cookie-switch="advertising" aria-label="Autoriser le pixel Meta"><span aria-hidden="true"></span></button>' +
          '</div>' +
        '</div>' +
        '<p class="cookie-preferences__notice">Matomo produit aussi des statistiques anonymes sans déposer de cookie. <a href="confidentialite.html#cookies">Détails dans la politique de confidentialité</a>.</p>' +
        '<div class="cookie-preferences__actions">' +
          '<button type="button" class="btn btn--secondary btn--sm" data-cookie-essential>Seulement les cookies essentiels</button>' +
          '<button type="button" class="btn btn--primary btn--sm" data-cookie-save>Enregistrer mes choix</button>' +
        '</div>' +
      '</div>';

    dialog.querySelectorAll("[data-cookie-switch]").forEach(function (button) {
      button.addEventListener("click", function () {
        setSwitchState(button, button.getAttribute("aria-checked") !== "true");
      });
    });

    dialog.querySelector("[data-cookie-close]").addEventListener("click", function () {
      dialog.close();
    });

    dialog.querySelector("[data-cookie-essential]").addEventListener("click", function () {
      savePreferences({ analytics: false, advertising: false, behavior: false });
      dialog.close();
      closeBanner();
    });

    dialog.querySelector("[data-cookie-save]").addEventListener("click", function () {
      savePreferences({
        analytics: dialog.querySelector('[data-cookie-switch="analytics"]').getAttribute("aria-checked") === "true",
        advertising: dialog.querySelector('[data-cookie-switch="advertising"]').getAttribute("aria-checked") === "true",
        behavior: dialog.querySelector('[data-cookie-switch="behavior"]').getAttribute("aria-checked") === "true",
      });
      dialog.close();
      closeBanner();
    });

    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });

    dialog.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && dialog.hasAttribute("data-cookie-compact")) dialog.close();
    });

    dialog.addEventListener("close", function () {
      if (lastFocusedElement && typeof lastFocusedElement.focus === "function") {
        lastFocusedElement.focus();
      }
    });

    document.body.appendChild(dialog);
    return dialog;
  }

  function openPreferences(trigger, compact) {
    var dialog = createPreferencesDialog();
    if (dialog.open) return;
    dialog.toggleAttribute("data-cookie-compact", compact === true);
    dialog.querySelector("[data-cookie-confirmation]").hidden = compact !== true;
    var preferences = activePreferences || readPreferences() || {
      analytics: false,
      advertising: false,
      behavior: false,
    };

    setSwitchState(dialog.querySelector('[data-cookie-switch="analytics"]'), preferences.analytics);
    setSwitchState(dialog.querySelector('[data-cookie-switch="advertising"]'), preferences.advertising);
    setSwitchState(dialog.querySelector('[data-cookie-switch="behavior"]'), preferences.behavior);
    lastFocusedElement = compact ? null : trigger || document.activeElement;

    if (compact && typeof dialog.show === "function") {
      dialog.show();
    } else if (!compact && typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    dialog.querySelector("[data-cookie-close]").focus();
  }

  function addManageLink() {
    if (document.querySelector("[data-cookie-manage]")) return;
    var privacyLink = document.querySelector('footer a[href$="confidentialite.html"]');
    if (!privacyLink) return;

    var manageLink = document.createElement("a");
    manageLink.href = "#gestion-cookies";
    manageLink.textContent = "Je choisis mes cookies";
    manageLink.setAttribute("data-cookie-manage", "");
    manageLink.addEventListener("click", function (event) {
      event.preventDefault();
      openPreferences(manageLink);
    });
    privacyLink.insertAdjacentElement("afterend", manageLink);
  }

  function createBanner() {
    var banner = document.createElement("section");
    banner.className = "cookie-banner";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", "Cookies de mesure d’audience");
    banner.setAttribute("aria-describedby", "cookieBannerDescription");
    banner.innerHTML =
      '<p class="cookie-banner__text cookie-banner__heading"><strong>Cookies de mesure d’audience</strong><a href="/confidentialite.html#cookies">Détails</a></p>' +
      '<p class="cookie-banner__text" id="cookieBannerDescription">Ces cookies mesurent les visites et les clics.</p>' +
      '<div class="cookie-banner__actions">' +
        '<button type="button" class="btn cookie-choice" data-cookie-accept>J’accepte</button>' +
        '<button type="button" class="btn cookie-choice" data-cookie-refuse>Je refuse</button>' +
        '<button type="button" class="btn cookie-choice" data-cookie-preferences>Je choisis</button>' +
      '</div>';

    document.body.appendChild(banner);

    banner.querySelector("[data-cookie-accept]").addEventListener("click", function () {
      savePreferences({ analytics: true, advertising: false, behavior: false });
      closeBanner();
    });

    banner.querySelector("[data-cookie-refuse]").addEventListener("click", function () {
      savePreferences({ analytics: false, advertising: false, behavior: false });
      closeBanner();
    });

    banner.querySelector("[data-cookie-preferences]").addEventListener("click", function () {
      savePreferences({ analytics: false, advertising: false, behavior: false });
      closeBanner();
      openPreferences(null, true);
    });

    setTimeout(function () {
      requestAnimationFrame(function () {
        if (!banner.isConnected || activePreferences) return;
        try {
          window.sessionStorage.setItem(BANNER_SEEN_KEY, "1");
        } catch (error) {
          // Le bandeau reste utilisable si le stockage de session est indisponible.
        }
        banner.classList.add("cookie-banner--visible");
        var scrollAtDisplay = window.scrollY;
        dismissOnScroll = function () {
          var dialog = document.querySelector(".cookie-preferences");
          if (Math.abs(window.scrollY - scrollAtDisplay) < 120 ||
              banner.contains(document.activeElement) || (dialog && dialog.open)) return;
          closeBanner();
        };
        window.addEventListener("scroll", dismissOnScroll, { passive: true });
      });
    }, 900);
  }

  window.tjdCookieConsent = {
    allowsPurchaseLink: function () { return purchaseLinkAllowed && activePreferences?.behavior === true; },
    getPreferences: function () {
      var preferences = activePreferences || readPreferences();
      return preferences ? {
        analytics: preferences.analytics,
        advertising: preferences.advertising,
        behavior: preferences.behavior,
      } : null;
    },
    openPreferences: function () {
      openPreferences(document.activeElement);
    },
  };

  var storedPreferences = readPreferences();
  // Le bloc tjd-consent-default du <head> a déjà appliqué ce choix avant la première page vue.
  analyticsPageViewSent = Boolean(storedPreferences && storedPreferences.analytics);
  if (storedPreferences) applyPreferences(storedPreferences);

  window.addEventListener("storage", function (event) {
    if (event.key === STORAGE_KEY || event.key === LEGACY_KEY || event.key === null) {
      applyPreferences(readPreferences() || { analytics: false, advertising: false, behavior: false });
    }
  });

  document.addEventListener("DOMContentLoaded", function () {
    var compactStyles = document.createElement("link");
    compactStyles.rel = "stylesheet";
    compactStyles.href = "/assets/css/cookie-compact.css?v=601ce3df";
    document.head.appendChild(compactStyles);
    addManageLink();
    if (storedPreferences) return;
    try {
      if (window.sessionStorage.getItem(BANNER_SEEN_KEY)) return;
    } catch (error) {
      // Le bandeau reste utilisable si le stockage de session est indisponible.
    }
    createBanner();
  });
})();
