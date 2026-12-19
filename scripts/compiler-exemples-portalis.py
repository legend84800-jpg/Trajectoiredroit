"""Extraire des exemples courts de mise en forme depuis les compilations TJD."""
from pathlib import Path
import re, json, gzip, hashlib, os, sys
import fitz

root=Path(sys.argv[1])
out=Path(sys.argv[2])
os.umask(0o077)
items=[]
def garder(ex,texte,page):
    if not 20<=len(texte)<=750 or re.search(r'@|https?:|trajectoiredroit|[0-9]{2}[-‑][0-9]{2}\.?[0-9]{3}|\ufffd|[<>]',texte,re.I):return
    items.append(dict(ex=ex,texte=texte,source=f.stem,page=page))
for ex,famille,glob in [
    ('commentaire','commentaires-arrets','compilation*.pdf'),
    ('dissertation','dissertations-corriges','dissertation-*.pdf'),
    ('cas','cas-pratiques-corriges','compilation*.pdf'),
    ('fiche','fiches-arrets','fiche*.pdf'),
    ('fiche-complete','Fiches compl*','Fiche_complete*.pdf')]:
    for f in sorted(root.glob(famille+'/**/'+glob)):
        if re.search('plan|archive|ancien|brouillon|backup|test|unitaires',str(f.relative_to(root)),re.I):continue
        with fitz.open(f) as pdf:
            if ex=='dissertation':
                for niv,titre,page in pdf.get_toc():
                    if niv==1:garder('sujets',titre,page)
            plan=[]
            for i,page in enumerate(pdf,1):
                blocs=[' '.join(b[4].split()) for b in page.get_text('blocks')]
                if ex in ['commentaire','dissertation','fiche-complete']:
                    ts=[b for b in blocs if re.match(r'^(?:I{1,2}|[AB])\. \D',b) and 9<len(b)<165]
                    if ex=='fiche-complete':
                        for k,b in enumerate(ts[:-1]):
                            if b.startswith('I. ') and ts[k+1].startswith('A. '):
                                garder(ex,'\n'.join(ts[k:k+2]),i)
                        for b in blocs:
                            if 130<len(b)<365 and re.match('^(?:Par exemple|En effet|Ainsi,|Lorsque |Selon )',b) and b.endswith('.'):
                                garder('fiche-detaillee',b,i);break
                    else:
                        for b in ts:
                            if b.startswith('I. '):
                                plan=[]
                                debut=i
                            if b.split('.')[0]!=['I','A','B','II','A','B'][len(plan)]:
                                plan=[]
                                continue
                            plan.append(b)
                            if len(plan)==6:
                                garder(ex,'\n'.join(plan),debut)
                                plan=[]
                else:
                    for b in blocs:
                        if len(b)>=510:
                            phrases=re.split(r'(?<=[.!?]) (?=[A-ZÉÀ])',b)
                            b=phrases[0] if len(phrases)>1 else b
                        if 70<len(b)<510 and b.startswith(("En l'espèce,","En l’espèce,")) and b.endswith('.') and not re.search('Page [0-9]',b):
                            garder(ex,b,i);break
items=list({(i['ex'],i['texte']):i for i in items}.values())
data=gzip.compress(json.dumps(items,ensure_ascii=False).encode(),mtime=0)
out.write_bytes(data)
from collections import Counter
print(Counter(i['ex'] for i in items),len(set(i['source'] for i in items)),len(data),hashlib.sha256(data).hexdigest())
