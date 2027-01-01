#!/usr/bin/env python3
"""Builds the parallel-passages pages: parallels/<slug>/{index.html,data.json}.

Cross references are OpenBible.info's (CC BY), with nothing added or ranked by hand.
No Bible text is stored here; the page asks the Worker for ESV text when it opens.

  curl -LO https://a.openbible.info/data/cross-references.zip && unzip cross-references.zip
  python3 tools/build_parallels.py cross_references.txt            # every line of tools/readings.txt
  python3 tools/build_parallels.py pages                           # only the pages, not their data
"""
import json, os, re, sys
from collections import defaultdict
from guide import IMAGE, SHARE, slug, write

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "parallels")
ABBR = "Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev".split()
NAMES = ("Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalm|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation").split("|")
COUNTS = json.load(open(os.path.join(HERE, "verse_counts.json")))
ORDER = [(b + 1) * 1000000 + (c + 1) * 1000 + v + 1 for b in range(66) for c, n in enumerate(COUNTS[b]) for v in range(n)]
INDEX = {x: i for i, x in enumerate(ORDER)}

def between(a, z):
    return ORDER[INDEX[a]:INDEX[z] + 1]

def vid(x):
    b, c, v = x.split(".")
    return (ABBR.index(b) + 1) * 1000000 + int(c) * 1000 + int(v)

def reading(ref):
    """A lectionary reference -> its verse ids. Optional verses are included, half verses made whole."""
    text = ref.replace("–", "-").strip()
    name = next((n for n in sorted(NAMES, key=len, reverse=True) if text.startswith(n + " ")), None)
    if not name: raise ValueError(ref)
    b = NAMES.index(name)
    rest = re.sub(r"(\d)[a-d]\b", r"\1", text[len(name):])
    ids, chapter = [], 1 if len(COUNTS[b]) == 1 else None
    make = lambda c, v: (b + 1) * 1000000 + c * 1000 + v
    for token in filter(None, re.split(r"[\s,;()]+", rest)):
        m = re.match(r"^(?:(\d+):)?(?:(\d+)(?:-(?:(\d+):)?(\d+))?)?$", token)
        if not m: raise ValueError(ref)
        c, start, c2, end = m.groups()
        if c: chapter = int(c)
        if not start: continue
        if chapter is None:  # "Psalm 29", "Psalm 1-2"
            for n in range(int(start), int(end or start) + 1):
                ids += between(make(n, 1), make(n, COUNTS[b][n - 1]))
            continue
        last = int(c2 or chapter)
        ids += between(make(chapter, int(start)), make(last, int(end or start)))
        chapter = last
    return sorted(set(ids))

def load(path):
    out = defaultdict(list)
    for line in open(path, encoding="utf8").read().split("\n")[1:]:
        f = line.split("\t")
        if len(f) < 2: continue
        ends = f[1].split("-")
        out[vid(f[0])].append((vid(ends[0]), vid(ends[-1])))
    return out

VERSION = 7  # of parallels.css and parallels.js; raise it when either changes
MAIN = """<main id="map"><p class="status">Loading…</p></main>
<footer id="foot"></footer>
<section id="panel" aria-live="polite" hidden></section>"""

def page(ref):
    name = ref.replace("-", "–")
    write(os.path.join(OUT, slug(ref)), "parallels", VERSION, name, f"Parallel passages: {name} · Pericopal",
          f"See which passages connect to each verse of {name}. Cross references from OpenBible.info.", "Parallel passages", MAIN, IMAGE + SHARE)

def main(xref):
    if xref == "pages":
        for ref in json.load(open(os.path.join(OUT, "index.json"))): page(ref)
        return
    links = load(xref)
    index = {}
    for ref in filter(None, (l.strip() for l in open(os.path.join(HERE, "readings.txt"), encoding="utf8"))):
        ids = reading(ref); own = set(ids); name = ref.replace("-", "–"); s = slug(ref)
        out = []
        for i, v in enumerate(ids):
            for a, z in links.get(v, []):
                if a in own and z in own: continue  # only points elsewhere
                if a not in INDEX or z not in INDEX:
                    continue
                out.append([i, a // 1000000 - 1, a, z, INDEX[z] - INDEX[a] + 1])
        out.sort(key=lambda x: (x[0], x[2], x[3]))
        half = {str(o): sum(COUNTS[o]) // 2 for o in {x[1] for x in out} | {ids[0] // 1000000 - 1}}
        d = os.path.join(OUT, s); os.makedirs(d, exist_ok=True)
        json.dump({"ref": name, "v": ids, "l": out, "half": half}, open(os.path.join(d, "data.json"), "w"), separators=(",", ":"))
        page(ref)
        index[ref] = s
    json.dump(index, open(os.path.join(OUT, "index.json"), "w"), ensure_ascii=False, indent=0)
    print(len(index), "readings")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "cross_references.txt")
