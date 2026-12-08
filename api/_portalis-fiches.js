const FORMATS = ['fiche-detaillee', 'fiche-complete'];

const PLAN_FICHE = [
  'Suis le plan du skill pour le corps de la fiche. Ouvre avec un titre Markdown de niveau 1. Donne à chaque grande partie un titre de niveau 2 qui commence par I., II., III. Sous chaque partie, donne à chaque sous-partie un titre de niveau 3 qui commence par A., B., C. Les lettres repartent de A. sous chaque partie. Le nombre de sous-parties suit le contenu. Chaque sous-partie contient son développement.',
  'Si tu développes plusieurs chapitres, écris d’abord leurs titres de niveau 2 au format Chapitre 1. Titre et décale de la même manière les titres I. et A. d’un niveau. Le sommaire éventuel reprend les repères du développement.',
  'Quand une sous-partie contient une série d’intertitres, donne-leur le niveau suivant et les repères 1), 2), 3). Pour les listes de conditions dans le texte, écris 1., 2., 3., puis a., b., c. en retrait et i., ii., iii. au retrait suivant. Une précision sous un chiffre romain commence par ▪ et descend encore d’un niveau. Chaque série reprend sous son parent. Mets en gras l’intitulé de chaque condition et annonce le nombre de conditions lorsqu’elles sont cumulatives.',
].join('\n\n');

const CHIFFRES_ROMAINS = [['M',1000],['CM',900],['D',500],['CD',400],['C',100],['XC',90],['L',50],['XL',40],['X',10],['IX',9],['V',5],['IV',4],['I',1]];

function romain(nombre) {
  let resultat = '';
  for (const [signe, valeur] of CHIFFRES_ROMAINS) {
    resultat += signe.repeat(Math.floor(nombre / valeur));
    nombre %= valeur;
  }
  return resultat;
}

function verifierPlanFiche(texte) {
  let titre = false;
  let chapitre = null;
  let partie = 0;
  let lettres = 0;
  let intertitres = 0;
  let contenu = false;
  let sources = false;

  function verifierDeveloppement() {
    if (partie && !lettres) return 'Développe chaque partie I., II., III. sous des titres A., B., C.';
    if (lettres && !contenu) return 'Ajoute le développement sous chaque titre lettré.';
    return '';
  }

  for (const ligne of texte.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*(?:\x60{3,}|~{3,})/.test(ligne)) return 'Affiche les titres et le texte dans la fiche.';
    const titreLigne = ligne.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*$/);
    if (!titreLigne) {
      if (lettres && /[\p{L}\p{N}]/u.test(ligne)) contenu = true;
      continue;
    }
    const niveau = titreLigne[1].length;
    const libelle = titreLigne[2];
    if (!titre) {
      if (niveau !== 1) return 'Ouvre la fiche par un titre de niveau 1.';
      titre = true;
      continue;
    }
    if (sources) return 'Place la liste des références à la fin de la fiche, après les parties développées.';

    const nouveauChapitre = niveau === 2 && libelle.match(/^Chapitre\s+([1-9]\d*)[.:\s]+\S/i);
    if (nouveauChapitre) {
      const probleme = verifierDeveloppement();
      if (probleme) return probleme;
      const numero = Number(nouveauChapitre[1]);
      if (chapitre !== null && (numero !== chapitre + 1 || !partie))
        return 'Développe les chapitres dans leur ordre, avec leurs parties et sous-parties.';
      if (chapitre === null && partie) return 'Place le titre du chapitre au-dessus de ses parties.';
      chapitre = numero;
      partie = lettres = intertitres = 0;
      continue;
    }

    if (niveau === 2 && /^(?:Sources|Références)(?: consultées)?$/i.test(libelle)) {
      const probleme = verifierDeveloppement();
      if (probleme) return probleme;
      if (!partie) return 'Place les références après le développement de la fiche.';
      sources = true;
      continue;
    }

    const niveauPartie = chapitre === null ? 2 : 3;
    if (niveau === niveauPartie) {
      const probleme = verifierDeveloppement();
      if (probleme) return probleme;
      const attendu = romain(partie + 1) + '. ';
      if (!libelle.startsWith(attendu)) return 'Le titre de cette partie doit commencer par ' + attendu.trim();
      partie++;
      lettres = intertitres = 0;
    } else if (niveau === niveauPartie + 1 && partie) {
      if (lettres && !contenu) return 'Ajoute le développement sous chaque titre lettré.';
      const attendu = String.fromCharCode(65 + lettres) + '. ';
      if (!libelle.startsWith(attendu)) return 'Le titre de cette sous-partie doit commencer par ' + attendu.trim();
      lettres++;
      intertitres = 0;
      contenu = false;
    } else if (niveau === niveauPartie + 2 && lettres) {
      const attendu = (intertitres + 1) + ') ';
      if (!libelle.startsWith(attendu)) return 'Numérote les intertitres 1), 2), 3) sous leur titre lettré.';
      intertitres++;
    } else {
      return 'Respecte les niveaux du plan du skill. Place I. au-dessus de A. et A. au-dessus de 1).';
    }
  }

  return partie ? verifierDeveloppement() : 'Développe le cours sous une partie I. et ses sous-parties A., B., C.';
}

module.exports = {FORMATS, PLAN_FICHE, verifierPlanFiche};
