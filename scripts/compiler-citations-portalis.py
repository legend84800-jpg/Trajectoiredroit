"""python3 scripts/compiler-citations-portalis.py RACINE_CLAUDE ARCHIVE_PRIVEE"""
import ast
import base64
import gzip
import hashlib
import html
import json
import re
import sys
from pathlib import Path
import fitz


def nettoyer(s):
    return html.unescape(re.sub(r'<[^>]+>', '', s)).strip()


def cle(s):
    return re.sub(r'[^a-zA-ZÀ-ÿ0-9]', '', s).lower()


def compiler(racine):
    banque = []
    for pdf in sorted(racine.glob('*/*/*.pdf')):
        with fitz.open(pdf) as doc:
            pages = [cle(page.get_text()) for page in doc]
        debut = len(banque)
        for source in sorted((pdf.parent / 'creation').glob('*.py')):
            for n in ast.parse(source.read_text()).body:
                if not isinstance(n, ast.Assign) or ast.unparse(n.targets[0]) != 'THEMES':
                    continue
                for _, theme, exemples in ast.literal_eval(n.value):
                    for phrase, auteur, oeuvre, _ in exemples:
                        phrase = nettoyer(phrase)
                        if len(cle(phrase)) < 12:
                            continue
                        for numero, page in enumerate(pages, 1):
                            if cle(phrase) in page and cle(auteur) in page:
                                banque.append([theme, phrase, nettoyer(auteur), nettoyer(oeuvre), pdf.stem, numero])
                                break
        print(pdf.name, len(banque) - debut)
    return banque


if __name__ == '__main__':
    cible = Path(sys.argv[2]).resolve()
    assert Path(__file__).resolve().parents[1] not in cible.parents
    banque = compiler(Path(sys.argv[1]) / 'livrables/TJD droit/citations')
    assert banque
    data = gzip.compress(json.dumps(banque, ensure_ascii=False).encode(), mtime=0)
    with cible.open('xb') as f:
        cible.chmod(0o600)
        f.write(base64.b64encode(data))
    print(len(banque), len(data), hashlib.sha256(data).hexdigest())
