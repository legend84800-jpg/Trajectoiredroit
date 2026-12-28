const { FORMULES, LIMITES } = require('../api/_portalis-config');

const formatEuro = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 0,
});

const prixMensuel = (code) => formatEuro.format(FORMULES[code].prix / 100);

const formules = [
  { code: 'portalis', nom: 'Classique', note: 16 },
  { code: 'classique', nom: 'Expert', note: 18 },
  { code: 'pro', nom: 'Élite', note: 20 },
];

const cartes = formules.map(({ code, nom, note }) => `
          <a class="portalis-article__offre" href="/exodroit.html?formule=${code}#choix" data-tjd-portalis-formule="${code}">
            <span class="portalis-article__offre-entete">
              <strong class="portalis-article__nom">${nom}</strong>
              <span class="portalis-article__prix"><strong>${prixMensuel(code)}</strong> par mois</span>
              <span class="portalis-article__fleche" aria-hidden="true">→</span>
            </span>
            <span class="portalis-article__note">Copie modèle pour viser <strong>${note}/20</strong></span>
          </a>`).join('');

const encart = `
    <section class="portalis-article" id="portalis-article" aria-labelledby="portalis-article-titre" data-emplacement="article-portalis">
      <div class="portalis-article__entete">
        <div>
          <p class="portalis-article__marque">ExoDroit IA</p>
          <h2 id="portalis-article-titre">L’IA qui te permet de viser 20/20 en droit</h2>
          <ul class="portalis-article__usages" role="list">
            <li>Envoie le texte de ton arrêt à ExoDroit IA pour obtenir un <strong>commentaire d’arrêt entièrement rédigé</strong>.</li>
            <li>Elle rédige également <strong>les cas pratiques, les citations et les commentaires de texte</strong>.</li>
            <li>Julien, professeur de droit et ancien major de promotion, a entraîné cette IA <strong>sur plusieurs centaines de copies qu’il a rédigées</strong>.</li>
          </ul>
        </div>
        <img class="portalis-article__robot" src="/assets/portalis-ia-robot-juriste.webp" width="768" height="1152" alt="" loading="lazy" decoding="async">
      </div>
      <div class="portalis-article__offres">${cartes}
      </div>
      <div class="portalis-article__bas">
        <p><strong>${LIMITES.reponses} réponses</strong> par mois dans chaque formule</p>
        <a class="portalis-article__abonnement" href="/exodroit.html?formule=pro#choix" data-tjd-portalis-formule="pro">S’abonner à ExoDroit IA · ${prixMensuel('pro')} par mois</a>
      </div>
    </section>
`;

function encartPortalisArticle(fichier, html) {
  if (!/^(?:arret|decision)-[a-z0-9-]+\.html$/.test(fichier)) return html;
  return html.replace(/<\/main\s*>/i, (fin) => encart + '  ' + fin);
}

module.exports = { encartPortalisArticle };
