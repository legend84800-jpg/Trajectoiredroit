  (function(){
    var SUPABASE_URL = "https://ksqkhktcdgwrmzfcfjoe.supabase.co";
    var SUPABASE_ANON_KEY = "sb_publishable_Ahl2DDtcburQJZl1h2NHZQ_5eKh-isk";

    var cleSession = "sb-ksqkhktcdgwrmzfcfjoe-auth-token";
    var clePreference = "tjd-compte-rester-connecte";
    var stockageMemoire = {};
    function lireStockage(type, cle){
      try { return window[type].getItem(cle); } catch (_) { return null; }
    }
    function retirerStockage(type, cle){
      try { window[type].removeItem(cle); } catch (_) {}
    }
    var connexionConservee = lireStockage("localStorage", clePreference) === "1";
    // Une ancienne session enregistrée automatiquement ne vaut pas un choix.
    if (!connexionConservee) retirerStockage("localStorage", cleSession);
    var stockageCompte = {
      getItem: function(cle){
        return stockageMemoire[cle]
          || lireStockage(connexionConservee ? "localStorage" : "sessionStorage", cle) || null;
      },
      setItem: function(cle, valeur){
        try {
          window[connexionConservee ? "localStorage" : "sessionStorage"].setItem(cle, valeur);
          delete stockageMemoire[cle];
        } catch (_) { stockageMemoire[cle] = valeur; }
        retirerStockage(connexionConservee ? "sessionStorage" : "localStorage", cle);
      },
      removeItem: function(cle){
        delete stockageMemoire[cle];
        retirerStockage("sessionStorage", cle);
        retirerStockage("localStorage", cle);
      }
    };
    function choisirPersistence(conserver){
      var valeur = stockageCompte.getItem(cleSession);
      connexionConservee = conserver;
      if (conserver){
        try { window.localStorage.setItem(clePreference, "1"); } catch (_) {}
      } else retirerStockage("localStorage", clePreference);
      if (valeur) stockageCompte.setItem(cleSession, valeur);
    }
    var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { storageKey: cleSession, storage: stockageCompte, persistSession: true }
    });

    var etatChargement = document.getElementById("etatChargement");
    var etatConnexion  = document.getElementById("etatConnexion");
    var etatConnecte   = document.getElementById("etatConnecte");

    var connexionForm    = document.getElementById("connexionForm");
    var connexionEmail   = document.getElementById("connexionEmail");
    var retour = new URLSearchParams(window.location.search);
    if (retour.get("retour") === "portalis" && !retour.has("session_id")) {
      var nomsFormules = {portalis:"Classique", classique:"Expert", pro:"Élite"};
      var formule = retour.get("formule");
      var nom = Object.hasOwn(nomsFormules, formule) ? nomsFormules[formule] : "";
      document.getElementById("compteIntroduction").textContent = nom ? "ExoDroit IA · " + nom : "ExoDroit IA";
      document.getElementById("connexionIntroduction").textContent = nom
        ? "Tu reçois un code à 8 chiffres par email. Recopie-le ici pour te connecter ou créer ton compte. Tu pourras ensuite enregistrer ta carte chez Stripe."
        : "Saisis l’adresse email de ton compte ExoDroit IA. Tu recevras un code à 8 chiffres pour te connecter.";
      document.getElementById("connexionLibelle").textContent = "Adresse email";
    }
    var connexionSubmit  = document.getElementById("connexionSubmit");
    var connexionError   = document.getElementById("connexionError");
    var connexionSuccess = document.getElementById("connexionSuccess");
    var resterConnecte   = document.getElementById("resterConnecte");
    var codeForm         = document.getElementById("codeForm");
    var connexionCode    = document.getElementById("connexionCode");
    var codeSubmit       = document.getElementById("codeSubmit");
    var codeDestinataire = document.getElementById("codeDestinataire");
    var renvoyerCode     = document.getElementById("renvoyerCode");
    var changerEmail     = document.getElementById("changerEmail");
    var libelleRenvoi = renvoyerCode.textContent;
    var minuteurRenvoi = null;
    var emailEnAttente = "";
    var conserverEnAttente = false;
    var prochainEnvoi = 0;
    var generationConnexion = 0;
    var deconnexionEnCours = false;
    resterConnecte.checked = false;

    var compteEmail       = document.getElementById("compteEmail");
    var deconnexionBtn    = document.getElementById("deconnexionBtn");
    var achatsListe        = document.getElementById("achatsListe");
    var achatsVide         = document.getElementById("achatsVide");
    var achatsReessayer    = document.getElementById("achatsReessayer");
    var achatsAide         = document.getElementById("achatsAide");
    var achatsManquant     = document.getElementById("achatsManquant");
    var achatsChangerAdresse = document.getElementById("achatsChangerAdresse");
    var generationSession = 0;
    var achatsOutils       = document.getElementById("achatsOutils");
    var achatsRecherche    = document.getElementById("achatsRecherche");
    var achatsProduit      = document.getElementById("achatsProduit");
    var achatsSemestre     = document.getElementById("achatsSemestre");
    var achatsReinitialiser = document.getElementById("achatsReinitialiser");
    var achatsElargir      = document.getElementById("achatsElargir");
    var achatsResultat     = document.getElementById("achatsResultat");
    var achatsCourants = [];
    var essaisVus = new Set();
    var observateurEssais = null;
    var filtresSuggeres = null;
    var relancerAchats = null;
    var titulaireVerifie = null;
    var lecteursSuspendus = null;
    var jetonAchats = null;
    var pdfAffiches = [];
    var pdfEnCours = null;
    var relancerPdf = null;
    var messageChargementAchats = "Chargement des documents…";
    var messageErreurAchats = "Le chargement de tes documents a échoué.";

    function lecteursAchats(){
      return Array.from(achatsListe.querySelectorAll?.("audio, video") || []);
    }

    function masquerAidesAchats(){
      if (achatsAide) achatsAide.hidden = true;
      if (achatsManquant) {
        achatsManquant.hidden = true;
        achatsManquant.open = false;
      }
    }

    function effacerAchats(){
      lecteursAchats().forEach(function(lecteur){
        lecteur.pause();
        lecteur.replaceChildren();
        lecteur.load();
      });
      achatsListe.innerHTML = "";
      achatsCourants = [];
      observateurEssais?.disconnect();
      essaisVus.clear();
      filtresSuggeres = null;
      lecteursSuspendus = null;
      jetonAchats = null;
      pdfAffiches = [];
      pdfEnCours = null;
      relancerPdf = null;
      if (achatsOutils) achatsOutils.hidden = true;
      if (achatsRecherche) achatsRecherche.value = "";
      if (achatsProduit) { achatsProduit.innerHTML = ""; achatsProduit.value = ""; }
      if (achatsSemestre) { achatsSemestre.innerHTML = ""; achatsSemestre.value = ""; }
      if (achatsResultat) achatsResultat.textContent = "";
      achatsVide.textContent = "";
      achatsVide.style.display = "none";
      masquerAidesAchats();
      if (achatsElargir) achatsElargir.hidden = true;
      relancerAchats = null;
      if (achatsReessayer) {
        achatsReessayer.hidden = true;
        achatsReessayer.disabled = false;
      }
      var boite = document.getElementById("complementsBox");
      if (boite) boite.hidden = true;
      var casContrats = document.getElementById("casContrats");
      if (casContrats) casContrats.hidden = true;
      afficherParrainage(null);
    }

    function afficherEtat(id){
      [etatChargement, etatConnexion, etatConnecte].forEach(function(el){ el.classList.remove("is-active"); });
      document.getElementById(id).classList.add("is-active");
    }

    function texteRecherche(valeur){
      return String(valeur || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    }
    function echapperFiltre(valeur){
      return String(valeur).replace(/[&<>"']/g, function(c){
        return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c];
      });
    }
    function semestresExplicites(produit, fichier){
      var texte = texteRecherche([produit.id, produit.nom, fichier && fichier.nom, fichier && fichier.groupe].join(" "));
      var semestres = [];
      var motif = /(?:^|[^a-z0-9])s(?:emestre)?[ _-]*([12])(?=$|[^0-9])/g;
      var trouve;
      while ((trouve = motif.exec(texte)) !== null) {
        if (semestres.indexOf(trouve[1]) === -1) semestres.push(trouve[1]);
      }
      return semestres;
    }
    function preparerFiltresAchats(){
      if (!achatsOutils) return;
      var noms = [];
      var semestres = [];
      var sansSemestre = false;
      var nombreRessources = 0;
      achatsCourants.forEach(function(achat){
        (achat.produits || []).forEach(function(produit){
          if (produit.nom && noms.indexOf(produit.nom) === -1) noms.push(produit.nom);
          var fichiers = produit.fichiers && produit.fichiers.length ? produit.fichiers : [null];
          nombreRessources += fichiers.length;
          fichiers.forEach(function(fichier){
            if (fichier && fichier.groupe && noms.indexOf(fichier.groupe) === -1) noms.push(fichier.groupe);
            var explicites = semestresExplicites(produit, fichier);
            if (!explicites.length) sansSemestre = true;
            explicites.forEach(function(semestre){ if (semestres.indexOf(semestre) === -1) semestres.push(semestre); });
          });
        });
      });
      noms.sort(function(a,b){ return a.localeCompare(b,"fr"); });
      if (achatsProduit) achatsProduit.innerHTML = '<option value="">Tous les produits et matières</option>' + noms.map(function(nom){
        return '<option value="' + echapperFiltre(nom) + '">' + echapperFiltre(nom) + '</option>';
      }).join("");
      if (achatsSemestre) achatsSemestre.innerHTML = '<option value="">Tous les semestres</option>' + semestres.sort().map(function(semestre){
        return '<option value="' + semestre + '">Semestre ' + semestre + '</option>';
      }).join("") + (sansSemestre ? '<option value="non-precise">Sans semestre indiqué</option>' : "");
      achatsOutils.hidden = nombreRessources < 2;
    }
    function afficherAchatsFiltres(){
      var outilsMasques = achatsOutils && achatsOutils.hidden;
      var mots = texteRecherche(!outilsMasques && achatsRecherche && achatsRecherche.value)
        .replace(/\bs(?:emestre)?[ _-]*([12])\b/g, "s$1").trim().split(/\s+/).filter(Boolean);
      var choixProduit = !outilsMasques && achatsProduit && achatsProduit.value || "";
      var choixSemestre = !outilsMasques && achatsSemestre && achatsSemestre.value || "";
      var chercherAutresFiltres = achatsElargir && mots.length && (choixProduit || choixSemestre);
      var autreSemestre = false, autreProduit = false, autresProduitEtSemestre = false;
      var nombreFichiers = 0;
      var achats = achatsCourants.reduce(function(resultat, achat){
        var produits = (achat.produits || []).reduce(function(liste, produit){
          function correspond(fichier){
            var bonProduit = !choixProduit || choixProduit === produit.nom || !!fichier && choixProduit === fichier.groupe;
            if (!bonProduit && !chercherAutresFiltres) return false;
            var semestres = semestresExplicites(produit, fichier);
            var bonSemestre = !choixSemestre || (choixSemestre === "non-precise"
              ? !semestres.length : semestres.indexOf(choixSemestre) !== -1);
            if (!bonSemestre && !chercherAutresFiltres) return false;
            var texte = texteRecherche([produit.id, produit.nom, fichier && fichier.nom, fichier && fichier.groupe].join(" "));
            var bonsMots = mots.every(function(mot){
              return /^s[12]$/.test(mot) ? semestres.indexOf(mot.slice(1)) !== -1 : texte.indexOf(mot) !== -1;
            });
            if (!bonsMots) return false;
            if (bonProduit && bonSemestre) return true;
            if (bonProduit) autreSemestre = true;
            else if (bonSemestre) autreProduit = true;
            else autresProduitEtSemestre = true;
            return false;
          }
          var fichiers = (produit.fichiers || []).filter(correspond);
          nombreFichiers += fichiers.length;
          if (fichiers.length || (!(produit.fichiers || []).length && correspond(null))) {
            liste.push(Object.assign({}, produit, { fichiers: fichiers }));
          }
          return liste;
        }, []);
        if (produits.length) resultat.push(Object.assign({}, achat, { produits: produits }));
        return resultat;
      }, []);
      filtresSuggeres = null;
      if (!achats.length && chercherAutresFiltres) {
        if (autreSemestre) {
          filtresSuggeres = { semestre: true, libelle: "Voir les résultats dans tous les semestres" };
        } else if (autreProduit) {
          filtresSuggeres = { produit: true, libelle: "Voir les résultats dans toutes les matières" };
        } else if (autresProduitEtSemestre) {
          filtresSuggeres = { produit: true, semestre: true, libelle: "Voir les résultats dans tous mes achats" };
        }
      }
      if (achatsResultat) achatsResultat.textContent = !outilsMasques && achatsCourants.length
        ? achats.length + (achats.length === 1 ? " achat affiché sur " : " achats affichés sur ") + achatsCourants.length
        : "";
      afficherAchats(achats, nombreFichiers === 1 && (outilsMasques || mots.length > 0));
    }
    [achatsRecherche, achatsProduit, achatsSemestre].forEach(function(champ){
      if (champ) champ.addEventListener(champ === achatsRecherche ? "input" : "change", afficherAchatsFiltres);
    });
    if (achatsReinitialiser) achatsReinitialiser.addEventListener("click", function(){
      if (achatsRecherche) achatsRecherche.value = "";
      if (achatsProduit) achatsProduit.value = "";
      if (achatsSemestre) achatsSemestre.value = "";
      afficherAchatsFiltres();
    });
    achatsElargir?.addEventListener("click", function(){
      if (achatsElargir.hidden || !filtresSuggeres || !jetonAchats) return;
      if (filtresSuggeres.produit && achatsProduit) achatsProduit.value = "";
      if (filtresSuggeres.semestre && achatsSemestre) achatsSemestre.value = "";
      afficherAchatsFiltres();
      achatsListe.focus();
    });

    // Compléments et code de 15 % (14/10/2026) : le code est aussi mémorisé dans ce
    // navigateur, pour s'appliquer tout seul au paiement suivant (voir achat.js).
    var LIBELLES_RAISON = {
      "pack": "Le pack de la matière",
      "meme-matiere": "Même matière",
      "autre-matiere": "Même format, autre matière",
      "semestre-suivant": "Semestre suivant"
    };
    function afficherComplements(suggestions, remise, essaiCasContrats){
      var boite = document.getElementById("complementsBox");
      var liste = document.getElementById("complementsListe");
      if (!boite || !liste) return;
      var casContrats = document.getElementById("casContrats");
      if (casContrats) casContrats.hidden = true;
      boite.hidden = !suggestions?.length;
      if (boite.hidden && !essaiCasContrats) return;
      function euros(c){ return (c / 100).toFixed(2).replace(".", ",") + " €"; }
      function echapper(t){ return String(t).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]; }); }
      var pct = remise && remise.pourcentage ? remise.pourcentage : 0;
      function prixAffiche(centimes){
        if (!pct) return euros(centimes);
        return "<s style=\"opacity:.7; font-weight:400\">" + euros(centimes) + "</s> " + euros(Math.round(centimes * (100 - pct) / 100));
      }
      document.getElementById("compteRemise").hidden = !remise?.code;
      if (remise && remise.code){
        try { localStorage.setItem("tjd_code_promo", JSON.stringify({ code: remise.code, expire: remise.expireLe * 1000 })); } catch (_) {}
        document.getElementById("compteRemiseCode").textContent = remise.code;
        document.getElementById("compteRemiseDate").textContent = remise.dateFin || "";
      }
      if (casContrats && essaiCasContrats?.groupe === "avec"){
        var bouton = casContrats.querySelector("button");
        if (remise?.code) bouton.setAttribute("data-tjd-code", remise.code);
        else bouton.removeAttribute("data-tjd-code");
        document.getElementById("casContratsPrix").innerHTML = "· " + prixAffiche(essaiCasContrats.prix);
        casContrats.hidden = false;
      }
      if (boite.hidden) return;
      liste.innerHTML = suggestions.map(function(s){
        var prix = prixAffiche(s.prix);
        var libelle = LIBELLES_RAISON[s.raison] || "";
        var codeBouton = remise && remise.code ? " data-tjd-code=\"" + echapper(remise.code) + "\"" : "";
        return "<div style=\"display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; padding:12px 0; border-top:1px solid var(--blue-100)\">" +
          "<span style=\"flex:1 1 100%; font-size:.92rem\">" + (libelle ? "<span style=\"display:block; font-size:.75rem; text-transform:uppercase; letter-spacing:.04em; color:var(--muted)\">" + libelle + "</span>" : "") + echapper(s.nom) + (s.explication ? "<span style=\"display:block; margin-top:4px; font-size:.86rem; line-height:1.5; color:var(--muted)\">" + echapper(s.explication) + "</span>" : "") + "</span>" +
          "<button type=\"button\" class=\"btn btn--primary btn--sm\" style=\"white-space:nowrap\" data-tjd-produit=\"" + echapper(s.id) + "\"" + codeBouton + ">Acheter · " + prix + "</button>" +
          (s.extrait ? "<a class=\"apercu-link\" href=\"" + echapper(s.extrait.url) + "\" data-apercu-direct aria-haspopup=\"dialog\" target=\"_blank\" rel=\"noopener\" data-apercu-alt=\"" + echapper(s.nom) + "\">" + echapper(s.extrait.libelle) + "</a>" : "") +
        "</div>";
      }).join("");
    }

    // Déduction du premier achat sur le pack de la matière (test A4, 10/12/2026).
    // Étendue à tous les packs matière le 13/12/2026 : le serveur envoie le nom court du pack.
    function afficherDeduction(deductions){
      var boite = document.getElementById("deductionBox");
      if (!boite) return;
      var offre = deductions && deductions[0];
      if (!offre || !offre.nomCourt){ boite.hidden = true; return; }
      function euros(c){ return (c / 100).toFixed(2).replace(".", ",") + " €"; }
      function minuscule(t){ return t ? t.charAt(0).toLowerCase() + t.slice(1) : ""; }
      var nomPack = offre.nomCourt;
      var produits = (offre.produitsDeduits || []).map(minuscule).join(" et ");
      document.getElementById("deductionTitre").textContent = "Ton prix pour " + nomPack;
      document.getElementById("deductionTexte").textContent = "Tu as déjà payé " + euros(offre.deduction) + " pour " + produits + ". Ce montant est déduit du prix du pack, donc tu paies " + euros(offre.prixFinal) + " au lieu de " + euros(offre.prixPack) + ".";
      // Le droit constitutionnel est la seule matière dont le pack n'a pas de majeures.
      var majeures = document.getElementById("deductionMajeures");
      if (majeures) majeures.hidden = offre.packId === "pack-matiere-constit-l1";
      var bouton = document.getElementById("deductionBouton");
      var message = document.getElementById("deductionMessage");
      bouton.textContent = "Prendre le pack · " + euros(offre.prixFinal);
      bouton.disabled = false;
      message.textContent = "";
      bouton.onclick = async function(){
        if (!jetonAchats) return;
        bouton.disabled = true;
        message.textContent = "";
        try {
          var r = await fetch("/api/create-checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ produitId: offre.packId, deductionPack: true, accessToken: jetonAchats, pageActuelle: "mon-compte.html", emplacement: "mon-compte-deduction" })
          });
          var d = await r.json().catch(function(){ return {}; });
          if (!r.ok || !d.url) throw new Error(d.code || "paiement");
          window.location.href = d.url;
        } catch (e){
          bouton.disabled = false;
          message.textContent = "Le paiement est momentanément indisponible. Tu peux réessayer.";
        }
      };
      boite.hidden = false;
    }

    // Passage du S1 au S2 (B2, 10/12/2026) : le même format dans les matières du semestre 2.
    function afficherSuiteSemestre(suite, remise){
      var boite = document.getElementById("suiteSemestreBox");
      if (!boite) return;
      if (!suite || !suite.produits || !suite.produits.length){ boite.hidden = true; return; }
      var plusieurs = suite.produits.length > 1;
      document.getElementById("suiteSemestreTexte").textContent = "Tu as acheté " + suite.depuis + ". Tu peux continuer dans le même format avec " + (plusieurs ? "les matières" : "cette matière") + " de ton semestre 2.";
      var liste = document.getElementById("suiteSemestreListe");
      liste.textContent = "";
      suite.produits.forEach(function(p){
        var ligne = document.createElement("div");
        ligne.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 0; border-top:1px solid var(--blue-100)";
        var nom = document.createElement("span");
        nom.style.fontWeight = "600";
        nom.textContent = p.matiere;
        var bouton = document.createElement("button");
        bouton.type = "button";
        bouton.className = "btn btn--primary btn--sm";
        bouton.style.whiteSpace = "nowrap";
        bouton.textContent = "Acheter · " + (p.prix / 100).toFixed(2).replace(".", ",") + " €";
        bouton.setAttribute("aria-label", bouton.textContent + ", " + p.matiere);
        bouton.setAttribute("data-tjd-produit", p.id);
        bouton.setAttribute("data-emplacement", "mon-compte-suite-s2");
        if (remise && remise.code) bouton.setAttribute("data-tjd-code", remise.code);
        ligne.append(nom, bouton);
        liste.appendChild(ligne);
      });
      boite.hidden = false;
    }

    var parrainageBouton = document.getElementById("parrainageCopier");
    var parrainageLien = document.getElementById("parrainageLien");
    var parrainageStatut = document.getElementById("parrainageStatut");
    var parrainageCopieManuelle = document.getElementById("parrainageCopieManuelle");
    var libelleCopieParrainage = parrainageBouton && parrainageBouton.textContent;

    if (parrainageBouton) parrainageBouton.addEventListener("click", async function(){
      var lien = parrainageLien.value;
      if (!lien) return;
      var generation = generationSession;
      var copie = false;
      try {
        if (window.navigator.clipboard) {
          await window.navigator.clipboard.writeText(lien);
          copie = true;
        }
      } catch (_) {}
      if (generation !== generationSession || parrainageLien.value !== lien) return;
      parrainageCopieManuelle.hidden = copie;
      parrainageBouton.textContent = copie ? "Lien copié" : libelleCopieParrainage;
      parrainageStatut.textContent = copie ? "Lien copié" : "";
      if (!copie) {
        parrainageLien.focus();
        parrainageLien.select();
      }
    });

    function afficherParrainage(parrainage){
      var boite = document.getElementById("parrainageBox");
      if (!boite || !parrainageBouton) return;
      var liste = document.getElementById("parrainageBons");
      boite.hidden = true;
      parrainageLien.value = "";
      parrainageCopieManuelle.hidden = true;
      parrainageBouton.textContent = libelleCopieParrainage;
      parrainageStatut.textContent = "";
      liste.replaceChildren();
      if (!parrainage || !/^PARRAIN[A-Z0-9]{3,32}$/.test(parrainage.code)) return;
      parrainageLien.value = "https://trajectoiredroit.com/?code=" + encodeURIComponent(parrainage.code);
      var bons = Array.isArray(parrainage.bons) ? parrainage.bons : [];
      bons.filter(function(code){ return /^BON[A-F0-9]{20}$/.test(code); }).forEach(function(code){
        var element = document.createElement("li");
        var utilisation = document.createElement("a");
        utilisation.href = "/formations.html?code=" + encodeURIComponent(code);
        utilisation.textContent = "Utiliser mon bon de 10 €";
        element.appendChild(utilisation);
        liste.appendChild(element);
      });
      document.getElementById("parrainageSolde").textContent = liste.children.length * 10 + " € en bons d’achat disponibles";
      boite.hidden = false;
    }

    // Accès à vie en self-service : régénère des liens de téléchargement signés
    // à la demande (15 min) plutôt que de dépendre du lien 48h envoyé par email.
    async function demanderAchats(accessToken, generation){
      var rep = await fetch("/api/mes-telechargements", {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accessToken: accessToken })
      });
      if (generation !== generationSession) return null;
      if (rep.status === 401){
        actualiserSession(null);
        connexionError.textContent = "Ta session a expiré. Tu peux demander un nouveau code de connexion.";
        connexionError.style.display = "block";
        return null;
      }
      if (!rep.ok) throw new Error("Achats indisponibles");
      var data = await rep.json();
      if (generation !== generationSession) return null;
      if (!Array.isArray(data?.achats)) throw new Error("Réponse des achats invalide");
      return data;
    }

    async function chargerAchats(accessToken, generation, reprise){
      if (generation !== generationSession) return;
      relancerAchats = null;
      masquerAidesAchats();
      if (achatsElargir) achatsElargir.hidden = true;
      if (achatsReessayer) achatsReessayer.disabled = true;
      achatsVide.textContent = messageChargementAchats;
      achatsVide.style.display = "block";
      var data;
      try {
        data = await demanderAchats(accessToken, generation);
        if (!data || generation !== generationSession) return;
      } catch (e){
        if (generation !== generationSession) return;
        effacerAchats();
        afficherEtat("etatConnecte");
        achatsVide.textContent = messageErreurAchats;
        achatsVide.style.display = "block";
        if (achatsReessayer) {
          relancerAchats = function(){ return chargerAchats(accessToken, generation); };
          achatsReessayer.hidden = false;
          achatsReessayer.disabled = false;
        }
        return;
      }
      var achatsConserves = reprise && actualiserLiensAchats(data.achats);
      if (reprise && !achatsConserves) effacerAchats();
      lecteursSuspendus = null;
      if (achatsReessayer) {
        achatsReessayer.hidden = true;
        achatsReessayer.disabled = false;
      }
      jetonAchats = accessToken;
      afficherComplements(data.suggestions, data.remise, data.essaiCasContrats);
      afficherDeduction(data && data.deductions);
      afficherSuiteSemestre(data && data.suiteSemestre, data && data.remise);
      afficherParrainage(data && data.parrainage);
      if (achatsConserves) {
        afficherEtatDesAchats(!achatsListe.innerHTML);
      } else {
        achatsCourants = data.achats;
        preparerFiltresAchats();
        afficherAchatsFiltres();
      }
      afficherEtat("etatConnecte");
      if (data.essaiCasContrats && !essaisVus.has("cas-contrats")){
        mesurerEssai("CasContratsCompte", data.essaiCasContrats.groupe);
        essaisVus.add("cas-contrats");
      }
      if (achatsConserves) {
        lecteursAchats().forEach(function(lecteur){
          restaurerLecteur(lecteur, reprise.indexOf(lecteur) !== -1, generation);
        });
      }
    }

    achatsReessayer?.addEventListener("click", function(){
      if (relancerPdf) return relancerPdf();
      if (relancerAchats) return relancerAchats();
    });

    function referenceDocument(commande, produit, fichier){
      if (!produit.id) return null;
      var url;
      try {
        url = new URL(fichier.url);
      } catch (_) {
        return null;
      }
      if (url.origin !== "https://trajectoiredroit.com" || url.pathname !== "/api/telecharger"
          || url.username || url.password || url.hash) return null;
      var parametres = url.searchParams;
      var index = parametres.get("b");
      var expiration = parametres.get("exp");
      if (parametres.get("id") !== produit.id
          || (parametres.get("sid") || "") !== (commande.sessionId || "")
          || !/^\d+$/.test(index) || !/^\d{1,12}$/.test(expiration)
          || !/^[a-f0-9]{64}$/.test(parametres.get("sig"))) return null;
      return {
        // Le même libellé peut apparaître pour plusieurs commandes, produits ou fichiers.
        identite: JSON.stringify([commande.sessionId || "", commande.date, produit.id, index, fichier.groupe, fichier.nom, fichier.type, fichier.format]),
        fichier: fichier,
        expiration: Number(expiration)
      };
    }

    function referenceTelechargement(commande, produit, fichier){
      if (fichier.type !== "pdf" || (fichier.format && fichier.format !== "apkg")) return null;
      return referenceDocument(commande, produit, fichier);
    }

    function decrireAchats(achats, documents){
      return JSON.stringify(achats.map(function(commande){
        var produits = commande.produits.map(function(produit){
          var fichiers = produit.fichiers.map(function(fichier){
            var document = referenceDocument(commande, produit, fichier);
            if (!document) throw new Error("Document non reconnu");
            documents.push(document);
            return [document.identite, fichier.essaiMajeure];
          });
          return [produit.id, produit.nom, fichiers];
        });
        return [commande.sessionId, commande.date, produits];
      }));
    }

    function actualiserLiensAchats(nouveauxAchats){
      var precedents = [];
      var nouveaux = [];
      try {
        if (decrireAchats(achatsCourants, precedents) !== decrireAchats(nouveauxAchats, nouveaux)) return false;
      } catch (_) {
        return false;
      }
      var nouveauxLiens = new Map(precedents.map(function(reference, index){
        return [reference.fichier.url, nouveaux[index]];
      }));
      achatsListe.querySelectorAll?.("a[href], source[src]").forEach(function(element){
        var attribut = element.tagName === "SOURCE" ? "src" : "href";
        var nouveau = nouveauxLiens.get(element.getAttribute(attribut));
        if (nouveau) element.setAttribute(attribut, nouveau.fichier.url);
      });
      pdfAffiches.forEach(function(reference){
        reference.expiration = nouveauxLiens.get(reference.fichier.url).expiration;
      });
      precedents.forEach(function(reference, index){
        reference.fichier.url = nouveaux[index].fichier.url;
      });
      return true;
    }

    function restaurerLecteur(lecteur, reprendre, generation){
      function reprendreLecture(){
        // Un navigateur peut demander un nouveau geste. La position reste en place.
        if (reprendre && lecteur.isConnected) lecteur.play().catch(function(){});
      }
      var expiration = new URLSearchParams(lecteur.currentSrc?.split("?")[1]).get("exp");
      var source = expiration && lecteur.querySelector("source[src]");
      if (source && source.src !== lecteur.currentSrc && Number(expiration) <= Date.now() / 1000) {
        var position = lecteur.currentTime;
        var vitesse = lecteur.playbackRate;
        lecteur.addEventListener("loadedmetadata", function(){
          if (generation !== generationSession || !lecteur.isConnected) return;
          lecteur.currentTime = Number.isFinite(lecteur.duration) ? Math.min(position, lecteur.duration) : position;
          lecteur.playbackRate = vitesse;
          reprendreLecture();
        }, { once: true });
        lecteur.load();
      } else {
        reprendreLecture();
      }
    }

    function afficherEtatDesAchats(listeVide){
      var aideDisponible = listeVide && jetonAchats && !pdfEnCours && !relancerPdf;
      var proposerFiltres = aideDisponible && filtresSuggeres;
      if (achatsElargir) {
        achatsElargir.hidden = !proposerFiltres;
        achatsElargir.textContent = proposerFiltres ? filtresSuggeres.libelle : "";
      }
      achatsVide.textContent = pdfEnCours ? messageChargementAchats
        : relancerPdf ? messageErreurAchats
        : proposerFiltres ? "Aucun achat ne correspond à ces filtres."
        : achatsCourants.length
          ? "Aucun achat ne correspond à ces filtres. Tu peux les effacer pour tout retrouver."
          : "Aucun achat associé à cette adresse. Pour retrouver un achat, il faut utiliser l’adresse indiquée sur le reçu. Si c’est un cadeau, connecte-toi avec l’adresse à laquelle il a été envoyé.";
      achatsVide.style.display = listeVide || pdfEnCours || relancerPdf ? "block" : "none";
      if (achatsAide) achatsAide.hidden = !aideDisponible || achatsCourants.length > 0;
      if (achatsManquant) {
        achatsManquant.hidden = !aideDisponible || !achatsCourants.length || !!proposerFiltres
          || !texteRecherche(achatsRecherche?.value).trim();
        if (achatsManquant.hidden) achatsManquant.open = false;
      }
    }

    async function renouvelerPdf(demande, generation){
      if (generation !== generationSession || !jetonAchats || pdfEnCours) return;
      pdfEnCours = demande;
      if (achatsReessayer) achatsReessayer.disabled = true;
      afficherEtatDesAchats(!achatsListe.innerHTML);
      try {
        var data = await demanderAchats(jetonAchats, generation);
        if (!data || generation !== generationSession) return;
        var correspondances = new Map();
        data.achats.forEach(function(commande){
          commande.produits.forEach(function(produit){
            (produit.fichiers || []).forEach(function(fichier){
              var reference = referenceTelechargement(commande, produit, fichier);
              if (reference && reference.identite === demande.identite
                  && reference.expiration > demande.expiration && reference.expiration > Date.now() / 1000) {
                correspondances.set(fichier.url, reference.expiration);
              }
            });
          });
        });
        if (correspondances.size !== 1) throw new Error("Réponse du téléchargement invalide");
        var [nouveauLien, expiration] = correspondances.entries().next().value;
        window.location.assign(nouveauLien);
        demande.fichier.url = nouveauLien;
        pdfAffiches.forEach(function(reference, index){
          if (reference.identite !== demande.identite) return;
          reference.fichier.url = nouveauLien;
          reference.expiration = expiration;
          var lien = achatsListe.querySelector('a[data-pdf-compte="' + index + '"]');
          if (lien) lien.href = nouveauLien;
        });
        relancerPdf = null;
      } catch (_) {
        if (generation !== generationSession) return;
        relancerPdf = function(){ return renouvelerPdf(demande, generation); };
      } finally {
        if (generation === generationSession) {
          pdfEnCours = null;
          if (achatsReessayer) {
            achatsReessayer.hidden = !relancerPdf;
            achatsReessayer.disabled = false;
          }
          afficherEtatDesAchats(!achatsListe.innerHTML);
        }
      }
    }

    function mesurerEssai(action, recueil){
      if (!window.tjdTestInterne && window._paq) {
        window._paq.push(["trackEvent", "Mon compte", action, recueil]);
      }
    }

    function observerEssais(){
      if (window.tjdTestInterne || !window.IntersectionObserver) return;
      observateurEssais = new window.IntersectionObserver(function(entrees, observateur){
        entrees.forEach(function(entree){
          if (!entree.isIntersecting || !achatsListe.contains(entree.target)) return;
          var recueil = entree.target.dataset.essaiMajeure;
          if (!essaisVus.has(recueil)) mesurerEssai("AffichageMajeure", recueil);
          essaisVus.add(recueil);
          observateur.unobserve(entree.target);
        });
      });
      achatsListe.querySelectorAll("[data-essai-majeure]").forEach(function(essai){
        observateurEssais.observe(essai);
      });
    }

    achatsListe.addEventListener("click", function(evenement){
      var essai = evenement.target.closest?.("a[data-action-majeure]");
      if (essai?.dataset.actionMajeure && achatsListe.contains(essai)) {
        mesurerEssai(essai.dataset.actionMajeure, essai.closest("[data-essai-majeure]").dataset.essaiMajeure);
        return;
      }
      var lien = evenement.target.closest?.("a[data-pdf-compte]");
      if (!lien || !achatsListe.contains(lien) || evenement.defaultPrevented
          || evenement.ctrlKey || evenement.metaKey || evenement.shiftKey || evenement.altKey) return;
      var demande = pdfAffiches[Number(lien.dataset.pdfCompte)];
      if (demande && jetonAchats && !pdfEnCours
          && demande.expiration > Date.now() / 1000 + 15) return;
      evenement.preventDefault();
      if (demande) return renouvelerPdf(demande, generationSession);
    });

    function afficherAchats(achats, ouvrirVolet){
      observateurEssais?.disconnect();
      pdfAffiches = [];
      afficherEtatDesAchats(!achats.length);
      if (!achats.length){
        achatsListe.innerHTML = "";
        return;
      }
      function echapperCompte(valeur){
        return String(valeur).replace(/[&<>"']/g, function(c){
          return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c];
        });
      }
      function rendreEssai(essai){
        var id = essai.recueil;
        if (!/^maj-[a-z0-9-]+$/.test(id) || !Number.isInteger(essai.nombre) || !Number.isInteger(essai.prix)) return "";
        if (!/^\/api\/kit-essai\?matiere=[a-z]+$/.test(essai.url)
          && !/^https:\/\/pub-45b53167be7548aca62650d34a771b47\.r2\.dev\/tjd\/essai\/majeure\/maj-[a-z0-9-]+\/\d+\.pdf$/.test(essai.url)) return "";
        var prix = (essai.prix / 100).toFixed(2).replace(".", ",") + " €";
        var recueil = "majeures-preparees.html?produit=" + id + "#" + id;
        return '<div class="compte-essai" data-essai-majeure="' + id + '">' +
          (essai.situation ? '<p>' + echapperCompte(essai.situation) + '</p>' : '') +
          '<p><strong>' + echapperCompte(essai.question) + '</strong></p>' +
          '<a href="' + echapperCompte(essai.url) + '" data-action-majeure="ClicExtrait" target="_blank" rel="noopener noreferrer">' +
            echapperCompte(essai.extrait) + ' <span>(PDF gratuit)</span></a>' +
          '<a href="' + recueil + '" data-action-majeure="ClicRecueil">Voir les ' + essai.nombre + ' majeures · ' + prix + '</a>' +
        '</div>';
      }
      function rendreFichier(f, commande, produit){
        if (f.type === "video") {
          var rectification = "";
          var parametresReplay = new URLSearchParams(String(f.url).split("?")[1] || "");
          if (parametresReplay.get("id") === "stage-methode-replay-sept2026") {
            var texteRectification = parametresReplay.get("b") === "1"
              ? "À partir de 20 minutes, distingue la preuve illicite, qui contrevient à une règle de droit, de la preuve déloyale, qui dépend du procédé utilisé pour l’obtenir. Dans le divorce, l’article 259-1 du Code civil exclut les preuves obtenues par violence ou fraude. Ainsi, l’agenda arraché pendant une altercation doit être écarté sur ce fondement. La seule atteinte à la vie privée ne permet pas, en revanche, d’écarter les messages sans examiner leur mode d’obtention."
              : parametresReplay.get("b") === "2"
                ? "Dans le passage vers 31 minutes, le président de la République est garant de l’indépendance de l’autorité judiciaire selon l’article 64 de la Constitution. L’article 56 fonde ses nominations au Conseil constitutionnel. De plus, sa qualité de chef des armées, prévue par l’article 15, doit être distinguée du régime de contreseing applicable à chaque acte."
                : "";
            if (texteRectification) {
              rectification = "<div class=\"replay-rectification\" style=\"max-width:480px; padding:12px; margin:8px 0; border-left:3px solid #8b1538; background:#f7f4f2; font-size:14px; line-height:1.6\">" +
                "<strong>Précisions sur le passage filmé</strong><p style=\"margin:6px 0 0\">" + echapperCompte(texteRectification) + "</p></div>";
            }
          }
          return "<div style=\"margin:6px 0\">" +
            "<div style=\"font-size:14px; margin-bottom:4px\">" + echapperCompte(f.nom) + "</div>" +
            "<video controls preload=\"none\" controlsList=\"nodownload noremoteplayback\" disablePictureInPicture oncontextmenu=\"return false\" style=\"width:100%; max-width:480px; border-radius:8px; display:block\">" +
              "<source src=\"" + f.url + "\" type=\"video/mp4\">" +
            "</video>" + rectification +
          "</div>";
        }
        if (f.type === "audio") {
          return "<div style=\"margin:6px 0\">" +
            "<div style=\"font-size:14px; margin-bottom:4px\">" + echapperCompte(f.nom) + "</div>" +
            "<audio controls preload=\"none\" controlsList=\"nodownload\" oncontextmenu=\"return false\" style=\"width:100%; max-width:480px; display:block\">" +
              "<source src=\"" + f.url + "\" type=\"audio/mp4\">" +
            "</audio>" +
          "</div>";
        }
        var reference = referenceTelechargement(commande, produit, f);
        var marquePdf = reference ? ' data-pdf-compte="' + (pdfAffiches.push(reference) - 1) + '"' : "";
        var telechargement = "<a class=\"btn btn--outline btn--sm\" href=\"" + echapperCompte(f.url) + "\"" + marquePdf + " style=\"margin:4px 6px 0 0\">Télécharger " + echapperCompte(f.nom) + "</a>";
        if (f.essaiMajeure) return telechargement + rendreEssai(f.essaiMajeure);
        if (f.format !== "apkg") return telechargement;
        return "<span style=\"display:inline-flex; flex-wrap:wrap; align-items:center\">" +
          telechargement +
          "<a class=\"btn btn--ghost btn--sm\" href=\"flashcards-qcm.html#importer-anki\" style=\"margin:4px 6px 0 0\">Importer les cartes dans Anki</a>" +
          "<a class=\"btn btn--outline btn--sm\" href=\"tutoriel-anki.html\" style=\"margin:4px 6px 0 0\">▶ Tutoriel</a>" +
        "</span>";
      }
      function rendreFichiers(commande, produit){
        var fichiers = produit?.fichiers || [];
        function rendre(f){ return rendreFichier(f, commande, produit); }
        var groupes = [];
        var indexGroupes = Object.create(null);
        fichiers.forEach(function(f){
          if (!f.groupe){ groupes.push({ fichier: f }); return; }
          if (indexGroupes[f.groupe] === undefined){
            indexGroupes[f.groupe] = groupes.length;
            groupes.push({ nom: f.groupe, fichiers: [] });
          }
          groupes[indexGroupes[f.groupe]].fichiers.push(f);
        });
        var liens = groupes.map(function(g){
          if (g.fichier) return rendre(g.fichier);
          return (ouvrirVolet ? "<details open>" : "<details>") + "<summary>" + echapperCompte(g.nom) + "</summary><div class=\"pack-ultra-downloads__files\">" +
            g.fichiers.map(rendre).join("") + "</div></details>";
        }).join("");
        if (fichiers.some(function(f){ return !!f.groupe; })){
          liens = "<div class=\"pack-ultra-downloads\">" + liens + "</div>";
        }
        return liens;
      }
      achatsListe.innerHTML = achats.map(function(a){
        var date = new Date(a.date).toLocaleDateString("fr-FR");
        var debutCommande = "<li style=\"flex-direction:column; align-items:flex-start; gap:8px\">";
        if (a.produits.length > 1){
          var supports = a.produits.map(function(produit){
            var liens = rendreFichiers(a, produit);
            return "<div class=\"achat-produit\"><h3 class=\"achat-produit__titre\">" + echapperCompte(produit.nom) + "</h3>" +
              (liens ? "<div>" + liens + "</div>" : "") + "</div>";
          }).join("");
          return debutCommande +
            "<span class=\"achat-date\">" + date + "</span>" +
            "<div class=\"achat-produits\">" + supports + "</div></li>";
        }
        var produit = a.produits[0];
        var nom = produit ? echapperCompte(produit.nom) : "";
        return debutCommande +
          "<div class=\"compte-row\" style=\"width:100%\"><span>" + nom + "</span><span class=\"achat-date\">" + date + "</span></div>" +
          "<div>" + rendreFichiers(a, produit) + "</div></li>";
      }).join("");
      observerEssais();
    }

    function actualiserSession(session, evenement){
      if (deconnexionEnCours) session = null;
      var generation = ++generationSession;
      var ancienTitulaire = titulaireVerifie;
      var reprise = evenement === "TOKEN_REFRESHED" && session?.access_token && ancienTitulaire
        && (jetonAchats || lecteursSuspendus);
      if (reprise) {
        if (!lecteursSuspendus) {
          lecteursSuspendus = lecteursAchats().filter(function(lecteur){ return !lecteur.paused && !lecteur.ended; });
          lecteursSuspendus.forEach(function(lecteur){ lecteur.pause(); });
        }
        reprise = lecteursSuspendus;
        jetonAchats = null;
        pdfEnCours = null;
        relancerPdf = null;
      } else {
        titulaireVerifie = null;
        compteEmail.textContent = "";
        effacerAchats();
      }
      if (!session || !session.access_token){
        afficherEtat("etatConnexion");
        return;
      }
      afficherEtat("etatChargement");
      masquerAidesAchats();
      // Les appels Auth sont exécutés après le callback onAuthStateChange.
      window.setTimeout(async function(){
        if (generation !== generationSession) return;
        try {
          var verification = await sb.auth.getUser(session.access_token);
          if (generation !== generationSession) return;
          var utilisateur = verification.data && verification.data.user;
          if (verification.error || !utilisateur || !utilisateur.email_confirmed_at
              || utilisateur.is_anonymous === true || !utilisateur.email){
            actualiserSession(null);
            connexionError.textContent = "Ta session doit être vérifiée. Tu peux demander un nouveau code de connexion.";
            connexionError.style.display = "block";
            return;
          }
          if (reprise && (utilisateur.id !== ancienTitulaire.id || utilisateur.email !== ancienTitulaire.email)) {
            effacerAchats();
            reprise = null;
          }
          titulaireVerifie = utilisateur.id ? { id: utilisateur.id, email: utilisateur.email } : null;
          compteEmail.textContent = utilisateur.email;
          fermerFormulaireCode();
          connexionError.style.display = "none";
          connexionSuccess.style.display = "none";
          if (!reprise) afficherEtat("etatConnecte");
          if (retour.get("retour") === "portalis") {
            var gestion = retour.get("gestion");
            if (["resilier", "retractation"].includes(gestion)) {
              window.location.assign("exodroit.html#" + gestion);
              return;
            }
            var carte = retour.get("carte");
            if (/^cs_(live|test)_[a-zA-Z0-9]+$/.test(carte || "")) {
              window.location.assign("exodroit.html?carte=" + encodeURIComponent(carte) + "#choix");
              return;
            }
            var paiement = retour.get("session_id");
            if (/^cs_(live|test)_[a-zA-Z0-9]+$/.test(paiement || "")) {
              window.location.assign("exodroit.html?session_id=" + encodeURIComponent(paiement) + "#espace");
              return;
            }
            var choix = ["portalis", "classique", "pro"].includes(formule)
              ? "?formule=" + encodeURIComponent(formule) : "";
            window.location.assign(choix ? "exodroit.html" + choix + "#choix" : "exodroit.html#espace");
            return;
          }
          await chargerAchats(session.access_token, generation, reprise);
        } catch (e){
          if (generation !== generationSession) return;
          actualiserSession(null);
          connexionError.textContent = "La vérification de ta connexion a échoué. Tu peux réessayer dans un instant.";
          connexionError.style.display = "block";
        }
      }, 0);
    }

    async function verifierSession(){
      var generation = generationSession;
      try {
        var res = await sb.auth.getSession();
        if (generation !== generationSession) return;
        actualiserSession(res.data && res.data.session);
      } catch (e){
        if (generation === generationSession) actualiserSession(null);
      }
    }

    function afficherErreur(message){
      connexionError.textContent = message;
      connexionError.style.display = "block";
    }
    function actualiserRenvoi(){
      if (minuteurRenvoi !== null) window.clearTimeout(minuteurRenvoi);
      minuteurRenvoi = null;
      var restant = codeForm.hidden ? 0 : Math.max(0, prochainEnvoi - Date.now());
      var secondes = Math.ceil(restant / 1000);
      renvoyerCode.disabled = codeForm.hidden || connexionSubmit.disabled || codeSubmit.disabled || secondes > 0;
      renvoyerCode.textContent = secondes ? "Nouveau code dans " + secondes + " s" : libelleRenvoi;
      if (secondes > 0) {
        minuteurRenvoi = window.setTimeout(actualiserRenvoi, restant - (secondes - 1) * 1000);
      }
    }

    function fermerFormulaireCode(){
      ++generationConnexion;
      emailEnAttente = "";
      prochainEnvoi = 0;
      connexionCode.value = "";
      codeForm.hidden = true;
      connexionForm.hidden = false;
      connexionSubmit.disabled = false;
      codeSubmit.disabled = false;
      changerEmail.disabled = false;
      actualiserRenvoi();
    }

    async function envoyerCode(email, conserver){
      if (connexionSubmit.disabled || codeSubmit.disabled) return;
      var generation = ++generationConnexion;
      connexionError.style.display = "none";
      connexionSuccess.style.display = "none";
      connexionSubmit.disabled = true;
      actualiserRenvoi();
      try {
        var res = await sb.auth.signInWithOtp({
          email: email,
          options: { emailRedirectTo: "https://trajectoiredroit.com/mon-compte.html" }
        });
        if (generation !== generationConnexion) return;
        if (res.error) throw res.error;
        emailEnAttente = email;
        conserverEnAttente = conserver;
        prochainEnvoi = Date.now() + 60000;
        codeDestinataire.textContent = email;
        connexionForm.hidden = true;
        codeForm.hidden = false;
        connexionCode.value = "";
        connexionSuccess.style.display = "block";
        connexionCode.focus();
      } catch (e){
        if (generation !== generationConnexion) return;
        afficherErreur("L'envoi du code a échoué. Tu peux réessayer dans une minute.");
      } finally {
        if (generation === generationConnexion) {
          connexionSubmit.disabled = false;
          actualiserRenvoi();
        }
      }
    }

    connexionForm.addEventListener("submit", function(e){
      e.preventDefault();
      return envoyerCode(connexionEmail.value.trim(), resterConnecte.checked);
    });

    function normaliserCode(){
      connexionCode.value = connexionCode.value.replace(/[\s-]/g, "");
      return connexionCode.value;
    }
    connexionCode.addEventListener("input", normaliserCode);

    codeForm.addEventListener("submit", async function(e){
      e.preventDefault();
      if (codeSubmit.disabled) return;
      connexionError.style.display = "none";
      connexionSuccess.style.display = "none";
      var code = normaliserCode();
      if (!emailEnAttente || !/^[0-9]{8}$/.test(code)){
        afficherErreur("Tu dois saisir les huit chiffres du code reçu par email.");
        return;
      }
      var generation = generationConnexion;
      codeSubmit.disabled = true;
      changerEmail.disabled = true;
      actualiserRenvoi();
      choisirPersistence(conserverEnAttente);
      try {
        var res = await sb.auth.verifyOtp({ email: emailEnAttente, token: code, type: "email" });
        if (generation !== generationConnexion) return;
        if (res.error || !res.data || !res.data.session) throw new Error("Code refusé");
        actualiserSession(res.data.session);
      } catch (e){
        if (generation !== generationConnexion) return;
        choisirPersistence(false);
        afficherErreur("Le code est incorrect ou a expiré. Tu peux le vérifier dans ton email ou demander un nouveau code.");
      } finally {
        if (generation === generationConnexion) {
          codeSubmit.disabled = false;
          changerEmail.disabled = false;
          actualiserRenvoi();
        }
      }
    });

    renvoyerCode.addEventListener("click", function(){
      if (!emailEnAttente || renvoyerCode.disabled || Date.now() < prochainEnvoi) return;
      return envoyerCode(emailEnAttente, conserverEnAttente);
    });

    changerEmail.addEventListener("click", function(){
      fermerFormulaireCode();
      connexionError.style.display = "none";
      connexionSuccess.style.display = "none";
      connexionEmail.focus();
    });

    async function seDeconnecter(changerAdresse){
      if (deconnexionEnCours) return;
      deconnexionEnCours = true;
      actualiserSession(null);
      fermerFormulaireCode();
      resterConnecte.checked = false;
      connexionError.style.display = "none";
      connexionSuccess.style.display = "none";
      if (changerAdresse) {
        connexionEmail.value = "";
        codeDestinataire.textContent = "";
        connexionSubmit.disabled = true;
      }
      try {
        var res = await sb.auth.signOut({ scope: "local" });
        if (res.error) throw res.error;
      } catch (e){
        connexionError.textContent = "La déconnexion n'a pas abouti. Tu peux réessayer en rechargeant cette page.";
        connexionError.style.display = "block";
      } finally {
        stockageCompte.removeItem(cleSession);
        choisirPersistence(false);
        deconnexionEnCours = false;
        if (changerAdresse) {
          connexionSubmit.disabled = false;
          connexionEmail.focus();
        }
      }
    }

    deconnexionBtn.addEventListener("click", function(){ return seDeconnecter(false); });
    achatsChangerAdresse?.addEventListener("click", function(){
      if (achatsAide && !achatsAide.hidden) return seDeconnecter(true);
    });

    sb.auth.onAuthStateChange(function(evenement, session){
      actualiserSession(session, evenement);
    });

    verifierSession();
  })();
