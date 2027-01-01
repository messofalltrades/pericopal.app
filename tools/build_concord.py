#!/usr/bin/env python3
"""Builds the Book of Concord pages: concord/<slug>/{index.html,data.json}, one for each reading
with a verse the Book of Concord cites. Everything here is found by code, with nothing picked by hand.

  python3 tools/build_concord.py            # every line of tools/readings.txt

tools/triglot.json is the English text of the Concordia Triglotta (1921, public domain), article by
article and paragraph by paragraph, made from github.com/byamabe/Triglotta. bookofconcord.org has
the same text, so each place links to its paragraph there.
No Bible text is stored here; the page asks the Worker for the ESV when it opens.
"""
import json, os, re, shutil
from collections import defaultdict
from urllib.parse import quote
from build_parallels import COUNTS, HERE, NAMES, reading
from guide import slug, write

OUT = os.path.join(HERE, "..", "concord")
VERSION = 1  # of concord.css and concord.js; raise it when either changes
BOOKS = dict(AC="Augsburg Confession", Ap="Apology", SA="Smalcald Articles", Tr="Treatise", SC="Small Catechism",
             LC="Large Catechism", Ep="Epitome", SD="Solid Declaration")
# These few cite a psalm by its Latin verse number. Filed under the verse they quote, which is what
# English Bibles number it: (book, article, paragraph, as printed) -> the verse.
LATIN = {("SA", "III VII", 1, "Ps. 19:13"): 12, ("AC", "XXV", 7, "Psalm 19:13"): 12, ("Ap", "XI", 65, "Ps. 19:13"): 12,
         ("SD", "II", 64, "Ps. 110:4"): 3}

# ---- finding the citations: "Eph. 1:4. 5", "Rom. 3:24ff", "Is. 45:9ff; 54:5; 64:8", "1 John 3, 7"
SHORT = {"Gen": "Genesis", "Ex": "Exodus", "Exod": "Exodus", "Lev": "Leviticus", "Num": "Numbers", "Deut": "Deuteronomy", "Josh": "Joshua",
         "Judg": "Judges", "1 Sam": "1 Samuel", "2 Sam": "2 Samuel", "1 Chron": "1 Chronicles", "2 Chron": "2 Chronicles", "Neh": "Nehemiah",
         "Ps": "Psalm", "Psalms": "Psalm", "Prov": "Proverbs", "Eccl": "Ecclesiastes", "Eccles": "Ecclesiastes", "Is": "Isaiah", "Isa": "Isaiah",
         "Jer": "Jeremiah", "Lam": "Lamentations", "Ezek": "Ezekiel", "Dan": "Daniel", "Hos": "Hosea", "Mic": "Micah", "Nah": "Nahum",
         "Hab": "Habakkuk", "Zeph": "Zephaniah", "Hag": "Haggai", "Zech": "Zechariah", "Mal": "Malachi", "Matt": "Matthew", "Rom": "Romans",
         "1 Cor": "1 Corinthians", "2 Cor": "2 Corinthians", "Gal": "Galatians", "Eph": "Ephesians", "Phil": "Philippians", "Col": "Colossians",
         "1 Thess": "1 Thessalonians", "2 Thess": "2 Thessalonians", "1 Tim": "1 Timothy", "2 Tim": "2 Timothy", "Tit": "Titus", "Heb": "Hebrews",
         "Jas": "James", "1 Pet": "1 Peter", "2 Pet": "2 Peter", "Rev": "Revelation", **{n: n for n in NAMES}}
BOOK = "|".join(re.escape(k).replace(r"\ ", r"\s?") for k in sorted(SHORT, key=len, reverse=True))
FULL = {k.replace(" ", ""): v for k, v in SHORT.items()}
ONE = r"\d{1,3}(?:\s?ff?\.?)?(?:\s?[-–]\s?\d{1,3})?(?:\s?(?:sq|ff?)\b\.?)?"
LIST = ONE + r"(?:(?:\.\s|,\s?|\s?(?:and|&)\s)(?!\d{1,3}\s?(?::\s?\d|\]))" + ONE + r"(?!\d|\]|:\s?\d))*"  # "1:4. 5: He hath", but not "1:4, 2:5"
CITE = re.compile(r"(?<![A-Za-z])(?P<book>" + BOOK + r")\.?,?\s{0,2}(?P<chapter>\d{1,3})(?![\d\]])\s?[:,]\s?(?P<verses>" + LIST + r")"
                  r"(?P<more>(?:\s?[;,]\s(?:and\s)?\d{1,3}\s?:\s?" + LIST + r")*)")
MORE = re.compile(r"(\d{1,3})\s?:\s?(" + LIST + r")")

def verses(book, chapter, listed):
    """The verse ids a citation names. "f" is the next verse too, and "ff" the next two."""
    b = NAMES.index(book); out = set()
    if not 1 <= chapter <= len(COUNTS[b]): return out
    for part in re.split(r"\.\s|,\s?|\s?(?:and|&)\s", listed):
        n = [int(x) for x in re.findall(r"\d+", part)]
        if not n: continue
        last = n[1] if len(n) > 1 else n[0] + 2 if re.search(r"ff|sq", part) else n[0] + 1 if re.search(r"f\b", part) else n[0]
        out |= {(b + 1) * 1000000 + chapter * 1000 + v for v in range(max(1, n[0]), min(max(n[0], last), COUNTS[b][chapter - 1]) + 1)}
    return out

def citations(text):
    """Every citation in a paragraph: where it starts and ends, and the verses it names."""
    for m in CITE.finditer(text):
        book = FULL[re.sub(r"\s", "", m["book"])]
        yield m.start(), m.end("verses"), verses(book, int(m["chapter"]), m["verses"])
        for x in MORE.finditer(m["more"]):
            yield m.start("more") + x.start(), m.start("more") + x.end(), verses(book, int(x[1]), x[2])

# ---- the passages
ABBREVIATED = re.compile(r"\b(?:Matt|Mark|Luke|John|Acts|Rom|Cor|Gal|Eph|Phil|Col|Thess|Tim|Tit|Pet|Heb|Rev|Ps|Is|Jer|Hos|Gen|Ex|Deut|Art|St|Dr|etc|i\.e|cf|\d)\.$")
def sentences(text):
    """Where each sentence starts and ends."""
    out, a = [], 0
    for m in re.finditer(r"(?:(?<=[.!?])|(?<=[.!?][\])\"”]))\s+(?=[A-Z\[“\"])", text):
        if ABBREVIATED.search(text[a:m.start()]): continue
        out.append((a, m.start())); a = m.end()
    return out + [(a, len(text))]

def excerpt(text, at, most=520):
    """The whole sentences around a citation, up to about this many letters."""
    if len(text) <= most: return 0, len(text)
    s = sentences(text)
    i = j = next(k for k, (a, z) in enumerate(s) if a <= at < z or k == len(s) - 1)
    while True:
        grew = False
        if j + 1 < len(s) and s[j + 1][1] - s[i][0] < most: j += 1; grew = True
        if i and s[j][1] - s[i - 1][0] < most: i -= 1; grew = True
        if not grew: return s[i][0], s[j][1]

def place(article, k):
    """One paragraph: how it's cited (as LOGIA does), where it is, its words, and its neighbors'."""
    d, a, n = article["d"], article["a"], article["p"][k][0]
    numbered = isinstance(n, int)
    name = "V (III)" if (d, a) == ("Ap", "V") else a.replace(" ", ", ") if d == "SA" else a
    cite = " ".join(filter(None, ["FC " + d if d in ("Ep", "SD") else d, name])) + ("" if not numbered else f" {n}" if d == "Tr" else f", {n}")
    title = re.sub(r"^Of ", "", article["t"]) if d in ("AC", "Ap", "SA") else article["t"]
    where = BOOKS[d] + " · " + (title[0].upper() + title[1:] if numbered or not n else n.rstrip("?."))
    text = article["p"][k][1]; near = lambda j: article["p"][j] if 0 <= j < len(article["p"]) else None
    after = near(k + 1); rest = ""
    if not re.search(r"[.!?”\"\])]$", text) and after:  # the numbers often fall mid-sentence
        a0, z0 = sentences(after[1])[0]; rest = after[1][a0:z0]
    page = article["u"]
    if (d, n) >= ("Tr", 60) and d == "Tr": page = "power-and-primacy/power-and-jurisdiction-of-bishops/"
    # bookofconcord.org can open at a paragraph in most articles (#sd-xi-0065). It numbers the others in
    # some way not yet found, so those links name the words instead; if that fails, the article opens at its top.
    if d in ("AC", "Ap", "SA", "Ep", "SD") and numbered and a not in ("Preface", "Rule and Norm", "Conclusion", "VII & VIII") and (d, a) != ("Ap", "V"):
        at = f"{d}-{a}-{n:04d}".lower().replace(" ", "-")
    else:
        start = re.search(r"[^\"'’“”‘—\[\]()]{20,70}(?=[\s,.;:])", text)
        at = ":~:text=" + quote(start[0].strip(" ,.;:"), safe="").replace("-", "%2D") if start else ""
    out = dict(cite=cite, where=where, n=n if numbered else "", text=text, url=f"https://bookofconcord.org/{page}" + (f"#{at}" if at else ""))
    if rest: out["rest"] = rest
    if near(k - 1): out["before"] = near(k - 1)
    if after: out["after"] = after
    return out

def find(articles):
    """verse id -> [(which article, which paragraph, [where it's cited])], in the book's order."""
    by = defaultdict(dict)
    for i, a in enumerate(articles):
        for k, (n, text) in enumerate(a["p"]):
            for start, end, ids in citations(text):
                fix = LATIN.get((a["d"], a["a"], n, text[start:end]))
                if fix: ids = {min(ids) // 1000 * 1000 + fix}
                for v in ids: by[v].setdefault((i, k), []).append([start, end])
    return by

MAIN = """<div id="verses" role="group" aria-label="Cited verses"></div>
<main id="pages"><p class="status">Loading…</p></main>"""

def listed(names):
    return names[0] if len(names) == 1 else " and ".join([", ".join(names[:-1]), names[-1]])

def main():
    articles = json.load(open(os.path.join(HERE, "triglot.json"), encoding="utf8"))
    by, index = find(articles), {}
    for ref in filter(None, (l.strip() for l in open(os.path.join(HERE, "readings.txt"), encoding="utf8"))):
        ids, name, folder = reading(ref), ref.replace("-", "–"), os.path.join(OUT, slug(ref))
        cited = [i for i, v in enumerate(ids) if v in by]
        if not cited:
            shutil.rmtree(folder, ignore_errors=True)
            continue
        keys = sorted({k for i in cited for k in by[ids[i]]}); number = {k: j for j, k in enumerate(keys)}
        places = [place(articles[i], k) for i, k in keys]
        found = []
        for i in cited:
            items = []
            for key, marks in sorted(by[ids[i]].items()):
                p = places[number[key]]
                whole = p["text"] + (" " + p["rest"] if "rest" in p else "")
                items.append(dict(p=number[key], x=excerpt(whole, marks[0][0]), m=marks))
            found.append(dict(i=i, at=items))
        os.makedirs(folder, exist_ok=True)
        json.dump(dict(ref=name, v=ids, c=found, p=places), open(os.path.join(folder, "data.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        count = f"{len(keys)} place{'' if len(keys) == 1 else 's'}"
        books = list(dict.fromkeys(BOOKS[articles[i]["d"]] for i, _ in keys))
        write(folder, "concord", VERSION, name, f"In the Book of Concord: {name} · Pericopal", f"Cited in {count}: {listed(['the ' + b if b[-1] != 's' or b[:3] == 'Sma' else b for b in books])}.",
              f"In the Book of Concord · {count}", MAIN)
        index[ref] = slug(ref)
    json.dump(index, open(os.path.join(OUT, "index.json"), "w", encoding="utf8"), ensure_ascii=False, indent=0)
    print(len(index), "readings are cited")

if __name__ == "__main__":
    main()
