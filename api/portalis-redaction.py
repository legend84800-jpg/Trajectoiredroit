"""Contrôles Rédaction Julien appelés par le serveur Portalis."""
from base64 import b64decode
from functools import lru_cache
from gzip import GzipFile
from hashlib import sha256
from hmac import compare_digest, digest
from http.server import BaseHTTPRequestHandler
from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

MAX_TEXTE = 100_000
MAX_REQUETE = 430_000
MAX_COMPRESSE = 2 * 1024 * 1024
MAX_ARCHIVE = 8 * 1024 * 1024
VALE_URL = "https://github.com/errata-ai/vale/releases/download/v3.15.1/vale_3.15.1_Linux_64-bit.tar.gz"
VALE_SHA = "c024d9c157874fb043d4f24a055d60050d1bb18755251f590593eed5bace1857"
FICHIERS = (
    ".vale.ini",
    ".vale/styles/RedactionJulien/TicsBannis.yml",
    "verificateur_anti_ia.py",
    "anti_ia_patterns.py",
    "verificateur_style_positif.py",
)


def lire_borne(stream, limite):
    data = stream.read(limite + 1)
    if len(data) > limite:
        raise ValueError("taille")
    return data


@lru_cache(maxsize=1)
def binaire_vale():
    if sys.platform != "linux":
        executable = shutil.which("vale")
        if not executable:
            raise RuntimeError("vale")
        return executable

    with urlopen(VALE_URL, timeout=12) as response:
        archive = lire_borne(response, 20 * 1024 * 1024)
    if not compare_digest(sha256(archive).hexdigest(), VALE_SHA):
        raise ValueError("vale_sha")
    with tarfile.open(fileobj=BytesIO(archive), mode="r:gz") as tar:
        membre = tar.getmember("vale")
        if not membre.isfile() or membre.size > 50 * 1024 * 1024:
            raise ValueError("vale_archive")
        with tar.extractfile(membre) as fichier:
            binaire = lire_borne(fichier, 50 * 1024 * 1024)
    executable = Path(tempfile.mkdtemp(prefix="portalis-vale-")) / "vale"
    executable.write_bytes(binaire)
    executable.chmod(0o700)
    return str(executable)


@lru_cache(maxsize=2)
def fichiers_controle(version):
    cle = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/portalis_skills?sha256=eq." + version + "&select=archive"
    request = Request(url, headers={"apikey": cle, "Authorization": "Bearer " + cle})
    with urlopen(request, timeout=12) as response:
        lignes = json.loads(lire_borne(response, 3 * 1024 * 1024))
    archive = b64decode(lignes[0]["archive"], validate=True)
    if len(archive) > MAX_COMPRESSE or not compare_digest(sha256(archive).hexdigest(), version):
        raise ValueError("controle_sha")
    with GzipFile(fileobj=BytesIO(archive)) as fichier:
        paquet = json.loads(lire_borne(fichier, MAX_ARCHIVE))
    fichiers = {}
    for nom in FICHIERS:
        source = paquet["controle"][nom]
        texte = source["texte"].encode("utf-8")
        if not compare_digest(sha256(texte).hexdigest(), source["sha256"]):
            raise ValueError("controle_source")
        fichiers[nom] = texte
    return fichiers


def condenser_alertes_style(rapport):
    try:
        alertes = json.loads(rapport)["reponse.md"]
        return "\n".join(
            json.dumps(alerte, ensure_ascii=False, separators=(",", ":"))
            for alerte in alertes
        )
    except (ValueError, KeyError, TypeError):
        return rapport


def verifier(texte, fichiers, executable):
    with tempfile.TemporaryDirectory(prefix="portalis-redaction-") as dossier:
        racine = Path(dossier)
        for nom, contenu in fichiers.items():
            fichier = racine / nom
            fichier.parent.mkdir(parents=True, exist_ok=True)
            fichier.write_bytes(contenu)
        (racine / "reponse.md").write_text(texte, encoding="utf-8")

        commandes = (
            ("vale", [executable, "reponse.md"]),
            ("anti-ia", [sys.executable, "verificateur_anti_ia.py", "reponse.md"]),
            ("style-positif", [sys.executable, "verificateur_style_positif.py", "reponse.md", "--json"]),
        )
        etapes = []
        echecs = []
        for nom, commande in commandes:
            test = subprocess.run(commande, cwd=dossier, capture_output=True, text=True, timeout=10)
            etapes.append(nom)
            if test.returncode != 0:
                rapport = (test.stdout or test.stderr).replace(dossier + "/", "")
                if nom == "style-positif":
                    rapport = condenser_alertes_style(rapport)
                echecs.append((nom, rapport))
    if echecs:
        taille_rapport = 16000 // len(echecs)
        rapport = "\n\n".join(f"{nom}\n{detail[:taille_rapport]}" for nom, detail in echecs)
        return {"valide": False, "etapes": etapes, "rapport": rapport}
    return {"valide": True, "etapes": etapes}


def signe(cle, instant, contenu):
    message = b"portalis:redaction:v1\n" + instant.encode("ascii") + b"\n" + contenu
    return digest(cle.encode("utf-8"), message, "sha256").hex()


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        instant = self.headers.get("X-Portalis-Instant", "")
        signature = self.headers.get("X-Portalis-Signature", "")
        cle = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        if not cle or not re.fullmatch(r"\d{10}", instant) or abs(int(time.time()) - int(instant)) > 90:
            return self.repondre(401, {"code": "autorisation"})
        try:
            longueur = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.repondre(400, {"code": "taille"})
        if not 0 < longueur <= MAX_REQUETE:
            return self.repondre(400, {"code": "taille"})
        contenu = self.rfile.read(longueur)
        if not re.fullmatch(r"[0-9a-f]{64}", signature) or not compare_digest(signe(cle, instant, contenu), signature):
            return self.repondre(401, {"code": "autorisation"})

        try:
            requete = json.loads(contenu)
            texte, version = requete["texte"], requete["version"]
            if not isinstance(texte, str) or not 20 <= len(texte) <= MAX_TEXTE or not re.fullmatch(r"[0-9a-f]{64}", version):
                return self.repondre(400, {"code": "contenu"})
        except (ValueError, KeyError, TypeError):
            return self.repondre(400, {"code": "contenu"})
        try:
            resultat = verifier(texte, fichiers_controle(version), binaire_vale())
            resultat["sha256"] = sha256(texte.encode("utf-8")).hexdigest()
            return self.repondre(200, resultat)
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError, KeyError, IndexError, TypeError):
            return self.repondre(503, {"code": "verificateurs_indisponibles"})

    def repondre(self, statut, contenu):
        corps = json.dumps(contenu, ensure_ascii=False).encode("utf-8")
        self.send_response(statut)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(corps)
