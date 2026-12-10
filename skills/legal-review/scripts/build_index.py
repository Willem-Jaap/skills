#!/usr/bin/env python3
"""Rebuild data/nl-articles.json.gz, the offline list of Dutch law articles.

  build_index.py <lean-dutch-law checkout>

Source: https://github.com/degrootruben/lean-dutch-law, generated from KOOP's
Basiswettenbestand (CC0). Run it after `git pull` there to refresh the snapshot.
The checkout is only read as text; nothing from it is executed.
"""

import gzip
import json
import os
import re
import sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "nl-articles.json.gz")
STR = r'"((?:[^"\\]|\\.)*)"'
REG = re.compile(r"^def r_(BWB[RV]\d+) : Reg := ⟨" + STR + ", " + STR + ", " + STR)
TREE = re.compile(r"^(?:noncomputable )?def r_(BWB[RV]\d+)_t(?:_\d+)* : T Node")
NODE = re.compile('⟨"artikel", ' + STR + r", nat_lit \d+, (true|false)")


def main(repo):
    counts = json.load(open(os.path.join(repo, "results", "counts.json"), encoding="utf-8"))
    snapshot = re.search(r"in force on (\d{4}-\d\d-\d\d)", open(os.path.join(repo, "README.md"), encoding="utf-8").read())
    if not snapshot:
        sys.exit("no snapshot date in README.md")
    data_dir = os.path.join(repo, "NlLaw", "D")
    titles, arts = {}, {}
    for name in sorted(os.listdir(data_dir)):
        if not name.endswith(".lean"):
            continue
        for line in open(os.path.join(data_dir, name), encoding="utf-8"):
            m = REG.match(line)
            if m:
                titles[m.group(1)] = re.sub(r"\\(.)", r"\1", m.group(4))
                continue
            m = TREE.match(line)
            if m:
                law = arts.setdefault(m.group(1), {})
                for nr, live in NODE.findall(line):
                    # The same number can occur twice; one live occurrence is enough.
                    law[nr] = law.get(nr, False) or live == "true"
    laws = {}
    for bwb in sorted(arts):
        live = [n for n, ok in arts[bwb].items() if n and ok]
        gone = [n for n, ok in arts[bwb].items() if n and not ok]
        if live or gone:
            laws[bwb] = [titles.get(bwb, ""), live, gone]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    raw = json.dumps({"snapshot": snapshot.group(1), "laws": laws}, ensure_ascii=False, separators=(",", ":")).encode()
    with open(OUT, "wb") as f, gzip.GzipFile(filename="", mode="wb", fileobj=f, mtime=0) as z:
        z.write(raw)
    print(f"{len(titles)} regulations read, {len(laws)} with articles, snapshot {snapshot.group(1)}, {os.path.getsize(OUT)} bytes")
    print(f"source counts: {json.dumps(counts)[:200]}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
