const fs = require('node:fs');
const path = require('node:path');

// L'accueil et le catalogue attendaient de sept à neuf feuilles de style avant de s'afficher.
// À la publication, les règles dont la page a besoin sont écrites dans la page, puis les feuilles complètes arrivent sans bloquer l'affichage.
const PAGES = new Set(['index.html', 'formations.html']);
const ETATS = /^(?:is|has|js|no)-|^(?:js|visible|active|open|in-view|sr-only)$/;
// Éléments que main.js, achat.js et catalogue-semestres.js ajoutent dès le chargement, absents du HTML de départ.
const AJOUTS = /^(?:skip-link|appear|fiches-direct|apercu-.+|fiches-mobile|search-trigger|tjd-panier-.+|tjd-garantie.*|catalogue-(?:semestres|annees).*)$/;

function decouper(css) {
  const blocs = [];
  let debut = 0;
  let profondeur = 0;
  let ouverture = -1;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '\\') { i++; continue; }
    if (c === '"' || c === "'") {
      for (i++; i < css.length && css[i] !== c; i++) if (css[i] === '\\') i++;
    } else if (c === '{') {
      if (profondeur++ === 0) ouverture = i;
    } else if (c === '}') {
      if (--profondeur < 0) throw new Error('Une accolade est en trop dans une feuille de style.');
      if (profondeur === 0) {
        blocs.push({ entete: css.slice(debut, ouverture).trim(), corps: css.slice(ouverture + 1, i) });
        debut = i + 1;
      }
    } else if (c === ';' && profondeur === 0) {
      blocs.push({ entete: css.slice(debut, i).trim(), corps: null });
      debut = i + 1;
    }
  }
  if (profondeur) throw new Error('Une accolade manque dans une feuille de style.');
  return blocs;
}

function separerSelecteurs(entete) {
  const liste = [];
  let debut = 0;
  let niveau = 0;
  for (let i = 0; i < entete.length; i++) {
    if ('(['.includes(entete[i])) niveau++;
    else if (')]'.includes(entete[i])) niveau--;
    else if (entete[i] === ',' && !niveau) { liste.push(entete.slice(debut, i)); debut = i + 1; }
  }
  return liste.concat(entete.slice(debut)).map(s => s.trim());
}

function selecteurUtile(selecteur, noms) {
  // Une classe citée dans :not() ou :is() ne dit pas que la page la contient.
  let simple = selecteur.replace(/\[[^\]]*\]/g, '');
  for (let avant = ''; avant !== simple;) { avant = simple; simple = simple.replace(/\([^()]*\)/g, ''); }
  return [...simple.matchAll(/([.#])((?:[\w-]|[^\x00-\x7f]|\\.)+)/g)].every(([, type, brut]) => {
    const nom = brut.replace(/\\/g, '');
    return noms.has(type + nom) || (type === '.' && (ETATS.test(nom) || AJOUTS.test(nom)));
  });
}

function filtrer(css, noms) {
  return decouper(css).map(({ entete, corps }) => {
    if (corps === null) return entete.startsWith('@charset') ? '' : entete + ';';
    if (/^@(?:media|supports|layer|container)\b/.test(entete)) {
      const interieur = filtrer(corps, noms);
      return interieur ? entete + '{' + interieur + '}' : '';
    }
    if (entete.startsWith('@')) return entete + '{' + corps + '}';
    const gardes = separerSelecteurs(entete).filter(s => selecteurUtile(s, noms));
    return gardes.length ? gardes.join(',') + '{' + corps + '}' : '';
  }).join('');
}

function comprimer(css) {
  return css.split(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/).map((morceau, i) => i % 2 ? morceau
    : morceau.replace(/\s+/g, ' ').replace(/ ?([{};,]) ?/g, '$1').replace(/;}/g, '}')).join('');
}

function integrerCssAccueil(html, racine) {
  const noms = new Set();
  for (const [, , valeur] of html.matchAll(/\sclass=(["'])(.*?)\1/gs)) for (const c of valeur.split(/\s+/)) noms.add('.' + c);
  for (const [, , valeur] of html.matchAll(/\sid=(["'])(.*?)\1/g)) noms.add('#' + valeur);

  const finEntete = html.indexOf('</head>');
  const feuilles = [];
  const entete = html.slice(0, finEntete).replace(/[ \t]*<link rel="stylesheet" href="\/?(assets\/[^"?]+\.css)(\?[^"]*)?">\n?|[ \t]*<style>([\s\S]*?)<\/style>\n?/g,
    (balise, fichier, version, style) => {
      feuilles.push(fichier ? { fichier, lien: '/' + fichier + (version || '') } : { style });
      return '';
    });
  if (!feuilles.some(f => f.fichier === 'assets/style.css')) return html;

  const integre = feuilles.map(({ fichier, style }) => {
    let css = (fichier ? fs.readFileSync(path.join(racine, fichier), 'utf8') : style).replace(/\/\*[\s\S]*?\*\//g, '');
    if (fichier) {
      css = css.replace(/url\(\s*(["']?)(?!["']?(?:data:|https?:|\/|#))([^"')]+)\1\s*\)/g,
        (_, q, cible) => 'url(' + q + '/' + path.posix.join(path.posix.dirname(fichier), cible) + q + ')');
    }
    return comprimer(filtrer(css, noms));
  }).join('\n');
  if (integre.includes('</')) throw new Error('Une balise fermante est présente dans le CSS intégré.');

  // L'ordre d'origine est conservé, styles de la page compris, pour que la cascade donne le même rendu.
  const completes = feuilles.map(({ lien, style }) => lien
    ? '  <link rel="stylesheet" data-css-suite="' + lien + '" media="print" onload="this.media=\'all\'">\n'
    : '  <style>' + style + '</style>\n').join('');
  const secours = '  <noscript>' + feuilles.filter(f => f.lien).map(f => '<link rel="stylesheet" href="' + f.lien + '">').join('') + '</noscript>\n';
  // Les feuilles complètes partent après l'affichage, pour laisser le réseau au titre et à l'image principale.
  const suite = "  <script>document.addEventListener('DOMContentLoaded',function(){requestAnimationFrame(function(){setTimeout(function(){"
    + "document.querySelectorAll('link[data-css-suite]').forEach(function(l){l.href=l.dataset.cssSuite})})})})</script>\n";
  return entete + '  <style data-css-accueil>' + integre + '</style>\n' + completes + suite + secours + html.slice(finEntete);
}

module.exports = { PAGES, integrerCssAccueil, filtrer, comprimer };
