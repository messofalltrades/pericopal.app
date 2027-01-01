#!/usr/bin/env python3
"""Builds the parallel-passages pages: parallels/<slug>/{index.html,data.json}.

Cross references are OpenBible.info's (CC BY), with nothing added or ranked by hand.
No Bible text is stored here; the page asks the Worker for ESV text when it opens.

  curl -LO https://a.openbible.info/data/cross-references.zip && unzip cross-references.zip
  python3 tools/build_parallels.py cross_references.txt            # every line of tools/readings.txt
"""
import html, json, os, re, sys
from collections import defaultdict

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

def slug(ref):
    return re.sub(r"[^a-z0-9]+", "-", ref.replace("–", "-").lower()).strip("-")

def load(path):
    out = defaultdict(list)
    for line in open(path, encoding="utf8").read().split("\n")[1:]:
        f = line.split("\t")
        if len(f) < 2: continue
        ends = f[1].split("-")
        out[vid(f[0])].append((vid(ends[0]), vid(ends[-1])))
    return out

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self' https://pericopal-esv.joelwerner10.workers.dev; base-uri 'none'; form-action 'none'">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:site_name" content="Pericopal">
<meta property="og:url" content="https://pericopal.app/parallels/{slug}/">
<meta property="og:image" content="https://pericopal.app/avatar.png">
<meta name="theme-color" content="">
<script src="/theme.js?v=1"></script>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link href="https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,400&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/design.css?v=4">
<link rel="stylesheet" href="/parallels/parallels.css?v=4">
<script src="/parallels/parallels.js?v=4" defer></script>
</head>
<body>
<div id="app">
<header><a class="mark" href="/" aria-label="Pericopal"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M0 50 C0 .7 .7 0 50 0 S100 .7 100 50 99.3 100 50 100 0 99.3 0 50 Z" fill="#f3efe6" stroke="#ddd6c8" stroke-width="1.2"/><path d="M40 23.5 H55 A13.5 13.5 0 0 1 55 50.5 H40" fill="none" stroke="#2f4a8a" stroke-width="11"/><polygon points="34.25,19.25 43.75,19.25 43.75,82 39,76.5 34.25,82" fill="#c9a23a" stroke="#2f4a8a" stroke-width="2.5"/></svg></a><h1><span id="head">{ref}</span><span id="sub">Parallel passages</span></h1><button type="button" class="icon" id="share" aria-label="Share"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.5M8 7.5l4-4 4 4M8.5 10.5h-3v10h13v-10h-3"/></svg></button></header>
<main id="map"><p class="status">Loading…</p></main>
<footer id="foot"></footer>
<section id="panel" aria-live="polite" hidden></section>
</div>
<dialog id="sheet"></dialog>
<noscript><p>This page needs JavaScript.</p></noscript>
</body>
</html>
"""

def main(xref):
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
        title = html.escape(f"Parallel passages: {name} · Pericopal")
        desc = html.escape(f"See which passages connect to each verse of {name}. Cross references from OpenBible.info.")
        open(os.path.join(d, "index.html"), "w", encoding="utf8").write(PAGE.format(title=title, desc=desc, slug=s, ref=html.escape(name)))
        index[ref] = s
    json.dump(index, open(os.path.join(OUT, "index.json"), "w"), ensure_ascii=False, indent=0)
    print(len(index), "readings")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "cross_references.txt")
