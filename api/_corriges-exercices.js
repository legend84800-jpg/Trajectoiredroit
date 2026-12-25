const EXERCICES = require('./_corriges-exercices.json');
const PRODUITS = require('./_produits');
const CODE = 'CORRIGE10';
// Signets des compilations vendues vérifiés le 12 octobre 2026.
const COMPTES = {"commentaire-arret-contrats-speciaux-l3-s2":10,"cas-pratique-contrats-speciaux-l3-s2":19,"commentaire-arret-societes-l3-s2":13,"commentaire-arret-travail-l3-s2":10,"cas-pratique-travail-l3-s2":16,"cas-pratique-societes-l3-s2":16,"commentaire-arret-travail-l3-s1": 10, "commentaire-arret-societes-l3-s1": 17, "commentaire-arret-contrats-speciaux-l3": 10, "commentaire-arret-penal-l2-s1": 10, "commentaire-arret-obligations-l2-s2": 17, "commentaire-arret-contrats-l2-s1": 11, "commentaire-arret-biens-l2": 10, "commentaire-arret-da-l2-s2": 13, "commentaire-arret-da-l2-s1": 10, "commentaire-arret-famille-l1-s2": 10, "commentaire-arret-personnes-l1": 10, "cas-pratique-procedure-penale-l3": 13, "cas-pratique-travail-l3": 15, "cas-pratique-societes-l3": 16, "cas-pratique-contrats-speciaux-l3": 21, "cas-pratique-commercial-l3-s2": 13, "cas-pratique-commercial-l3-s1": 13, "cas-pratique-biens-l2": 13, "cas-pratique-obligations-l2-s2": 13, "cas-pratique-da-l2-s2": 14, "cas-pratique-penal-l2-s1": 17, "cas-pratique-contrats-l2-s1": 13, "cas-pratique-da-l2-s1": 12, "cas-pratique-penal-general-l1": 13, "cas-pratique-famille-l1-s2": 24, "cas-pratique-personnes-l1": 13, "cas-pratique-intro-droit-l1": 14, "dissertation-obligations-l2-s2": 10, "dissertation-hist-institutions-l1": 10, "dissertation-constit-l1-s2": 10, "dissertation-constit-l1-s1": 10, "dissertation-hist-droit-l1": 10, "dissertation-intro-droit-l1": 10};
const euros = n => (n/100).toFixed(2).replace('.',',')+' €';
const urlRecueil = id => 'https://trajectoiredroit.com/corriges.html?produit='+encodeURIComponent(id)+'&code='+CODE+'&utm_source=brevo&utm_medium=email&utm_campaign=corrige-offert&utm_content=recueil-'+encodeURIComponent(id)+'#recueil-selectionne';
// Support de l'exercice offert (03/12/2026), lu par les mails Brevo 85 et 86 de la suite du corrigé
// offert. Une dissertation offerte peut mener à une compilation de cas pratiques, donc le type de la
// compilation ne suffit pas pour écrire « viser plus de 15 sur 20 en dissertation ».
function supportExercice(id, x) {
 if (x.support) return x.support;
 const t=(id+' '+x.titre).toLowerCase();
 const diss=/dissertation/.test(t), cas=/cas[- ]pratique/.test(t), comm=/commentaire/.test(t);
 if (diss && (cas || comm)) return 'à ton partiel';
 if (/commentaire[- ](de[- ])?l?.?article/.test(t)) return 'en commentaire d’article';
 if (/commentaire[- ]de[- ]texte|commentaire-texte/.test(t)) return 'en commentaire de texte';
 if (comm) return 'en commentaire d’arrêt';
 if (diss) return 'en dissertation';
 if (cas) return 'en cas pratique';
 return x.produit.startsWith('dissertation-')?'en dissertation':x.produit.startsWith('commentaire-')?'en commentaire d’arrêt':'en cas pratique';
}
function attributsExercice(id) {
 const x=EXERCICES[id];if(!x||!PRODUITS[x.produit])return null;
 // 03/12/2026 : sans compilation dans la matière (relations internationales), le corrigé renvoie à la fiche
 // complète. La source « corrige-exercice » tient le contact hors de la séquence Brevo des compilations
 // (automatisation 4, condition SOURCE = corrige-offert), sans code de bienvenue (remise-bienvenue.js).
 const compilation=COMPTES[x.produit]!==undefined;
 return {SOURCE:compilation?'corrige-offert':'corrige-exercice',MATIERE:x.produit,CORRIGE_MATIERE:x.titre,CORRIGE_PDF:x.pdf,CORRIGE_RECUEIL:PRODUITS[x.produit].nom,CORRIGE_CAS:compilation?String(COMPTES[x.produit]):'',CORRIGE_PARTIELS:'0',CORRIGE_PRIX:euros(PRODUITS[x.produit].prix),CORRIGE_SUPPORT:supportExercice(id,x)};
}
function recueils(){return Object.keys(COMPTES).map(id=>({id,nom:PRODUITS[id].nom,nombre:COMPTES[id],type:id.startsWith('cas-pratique-')?'cas pratiques et sujets de partiel':id.startsWith('dissertation-')?'dissertations':'commentaires d’arrêt',prix:PRODUITS[id].prix,prixRemise:PRODUITS[id].prix-Math.round(PRODUITS[id].prix*.1),url:urlRecueil(id)}));}
function suggestionEmail(email){const [nom,domaine]=email.split('@');const domaines={'gmai.com':'gmail.com','gmial.com':'gmail.com','gmaill.com':'gmail.com','gmail.con':'gmail.com','gmail.co':'gmail.com','hotmial.com':'hotmail.com','hotmai.com':'hotmail.com','outlok.com':'outlook.com','outllook.com':'outlook.com'};return domaines[domaine]?nom+'@'+domaines[domaine]:'';}
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Lien direct sans code de réduction, depuis le 23/11/2026 (C40).
const urlDirecte = id => id.startsWith('fiche-') ? 'https://trajectoiredroit.com/formations.html?utm_source=brevo&utm_medium=email&utm_campaign=corrige-exercice&utm_content='+encodeURIComponent(id)+'#'+encodeURIComponent(id) : 'https://trajectoiredroit.com/corriges.html?produit='+encodeURIComponent(id)+'&utm_source=brevo&utm_medium=email&utm_campaign=corrige-offert&utm_content=recueil-'+encodeURIComponent(id)+'#recueil-selectionne';
function emailDepuisAttributs(a){
 if(!a)throw new Error('Exercice inconnu');
 const texte=`Tu as demandé le corrigé de « ${a.CORRIGE_MATIERE} ». Le PDF contient ${/\/corrige-offert\//.test(a.CORRIGE_PDF)?'l’énoncé et le début de la correction':'cet exercice et sa correction complète'}.\n\nTu peux le télécharger ici.\n${a.CORRIGE_PDF}\n\nLe mieux est de traiter d’abord le sujet seul, puis de comparer ta réponse avec le corrigé. Tu repères ainsi les arguments que tu avais trouvés et ceux qui te manquaient.\n\n${a.CORRIGE_CAS?`Si tu veux continuer à t’entraîner dans cette matière, la compilation « ${a.CORRIGE_RECUEIL} » réunit ${Number(a.CORRIGE_CAS)+Number(a.CORRIGE_PARTIELS)} exercices corrigés. Elle coûte ${a.CORRIGE_PRIX}. Tu peux ainsi poursuivre ton entraînement sur les autres thèmes de la matière.`:`Pour réviser toute la matière, la « ${a.CORRIGE_RECUEIL} » reprend l’ensemble du cours. Elle coûte ${a.CORRIGE_PRIX}.`} Je te la présente aussi à la dernière page du PDF.\n\n${a.CORRIGE_CAS?'Voir la compilation de corrigés':'Voir la fiche complète'}\n${urlDirecte(a.MATIERE)}\n\nSi tu as une question sur le corrigé, tu peux répondre à cet email. Je lis moi-même les réponses.\n\nJulien`;
 const html='<html lang="fr"><body style="font:16px Arial;line-height:1.6;max-width:580px;margin:30px auto;padding:20px">'+texte.split('\n\n').map(p=>'<p>'+esc(p).replace(/\n/g,'<br>')+'</p>').join('')+'<p><a href="'+esc(a.CORRIGE_PDF)+'">Télécharger le corrigé</a></p><p><a href="'+esc(urlDirecte(a.MATIERE))+'">'+(a.CORRIGE_CAS?'Voir la compilation de corrigés':'Voir la fiche complète')+'</a></p></body></html>';
 return {sujet:'Ton corrigé offert',texte,html};
}
function emailExercice(id){return emailDepuisAttributs(attributsExercice(id));}
module.exports={supportExercice,emailDepuisAttributs,EXERCICES,COMPTES,CODE,euros,urlRecueil,attributsExercice,recueils,suggestionEmail,emailExercice};
