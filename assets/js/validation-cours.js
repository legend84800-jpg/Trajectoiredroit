export const limite = 4000;

// Le formulaire et le serveur comptent les mêmes points de code, même après un collage.
export function texteCours(valeur) {
  return String(valeur ?? '').replace(/\r\n?/g, '\n').normalize('NFC');
}

export function longueur(texte) {
  return Array.from(texteCours(texte)).length;
}

export function adresseCorrecte(valeur) {
  const adresse = String(valeur ?? '').trim();
  const [local, domaine] = adresse.split('@');
  return adresse.length <= 200 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[^@\s]+$/i.test(adresse)
    && local.length <= 64 && !/^\.|\.$|\.\./.test(local)
    && domaine.includes('.') && domaine.split('.').every(partie =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(partie));
}

export function erreurCours(data) {
  const numero = String(data.whatsapp ?? '').trim();
  if (data.canal === 'whatsapp') {
    if (!numero || numero.length > 50 || !/^\+?[0-9 ().\u00a0-]+$/.test(numero)) return 'whatsapp';
  } else if (!adresseCorrecte(data.email)) {
    return 'email';
  }
  if (longueur(data.message) > limite) return 'message';
  return null;
}
