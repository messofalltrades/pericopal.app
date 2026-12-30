// Parallel passages: the reading's verses on the left, the books they connect to on the right.
// The connections are OpenBible.info's (data.json, built by tools/build_parallels.py). The ESV
// text comes from the Worker in esv-worker/ and is kept only in memory. AI tools must add ?sample
// to the address: Crossway's terms bar them from reading the text.

const ESV_URL = "https://pericopal-esv.joelwerner10.workers.dev";
const SAMPLE = new URLSearchParams(location.search).has("sample");
const LIMIT = 20, SMALLEST = 5; // verses: longer readings open zoomed out, in stretches of this many
const BOOKS = "Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|");
const OPENBIBLE = "https://www.openbible.info/labs/cross-references/";

const $ = id => document.getElementById(id);
const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter(k => k !== null && k !== undefined));
  return n;
};
const link = (href, text) => { const a = el("a", null, text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; };
const chapter = id => Math.floor(id / 1000) % 1000, verse = id => id % 1000, bookOf = id => Math.floor(id / 1000000) - 1;
const oneName = o => o === 18 ? "Psalm" : BOOKS[o];
const refName = (a, z) => `${oneName(bookOf(a))} ${chapter(a)}:${verse(a)}` +
  (a === z ? "" : chapter(a) === chapter(z) ? `–${verse(z)}` : `–${chapter(z)}:${verse(z)}`);
const tint = o => o < 39 ? "var(--blue)" : "var(--gold)";
const said = n => `${n} passage${n === 1 ? "" : "s"}`;
const distinct = list => new Set(list.map(l => `${l.a}-${l.z}`)).size;

let data, links, text = [], stretches = null, many = false;
const state = { zoom: null, verse: null, book: null };

const label = i => many ? `${chapter(data.v[i])}:${verse(data.v[i])}` : `${verse(data.v[i])}`;
const range = (i, j) => i === j ? label(i) : chapter(data.v[i]) === chapter(data.v[j]) ? `${label(i)}–${verse(data.v[j])}` : `${label(i)}–${label(j)}`;

async function get(query) {
  const r = await fetch(`${ESV_URL}/p/${location.pathname.split("/")[2]}${query}`, { signal: AbortSignal.timeout(20000) });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error || "The text can't be loaded right now.");
  return body;
}

// Cut at each chapter and section heading, join short pieces to a neighbor, and split long ones
// at the paragraph break nearest the middle.
function cut(marks) {
  const n = data.v.length, out = [];
  for (let i = 0; i < n; i++)
    if (!i || marks[i]?.section || chapter(data.v[i]) !== chapter(data.v[i - 1])) out.push([i, i]);
    else out[out.length - 1][1] = i;
  const size = s => s[1] - s[0] + 1, same = (a, b) => chapter(data.v[a[1]]) === chapter(data.v[b[0]]);
  for (let k = 0; out.length > 1 && k < out.length;) {
    if (size(out[k]) >= SMALLEST) { k++; continue; }
    const before = out[k - 1], after = out[k + 1];
    const score = (s, joined) => s ? size(s) + (joined ? 0 : 1000) : Infinity;
    const left = score(before, before && same(before, out[k])), right = score(after, after && same(out[k], after));
    const at = left <= right ? k - 1 : k;
    out.splice(at, 2, [out[at][0], out[at + 1][1]]);
    k = at;
  }
  for (let k = 0; k < out.length;) {
    const [a, z] = out[k];
    if (z - a + 1 <= LIMIT) { k++; continue; }
    const middle = (a + z + 1) / 2;
    let at = null;
    for (let i = a + SMALLEST; i <= z - SMALLEST + 1; i++)
      if (marks[i]?.paragraph && (at === null || Math.abs(i - middle) < Math.abs(at - middle))) at = i;
    at ??= Math.round(middle);
    out.splice(k, 1, [a, at - 1], [at, z]);
  }
  return out;
}

function draw() {
  const map = $("map"), W = map.clientWidth, H = map.clientHeight;
  const zoomable = data.v.length > LIMIT, out = zoomable && state.zoom === null;
  const [first, last] = out ? [0, data.v.length - 1] : zoomable ? stretches[state.zoom] : [0, data.v.length - 1];
  const here = links.filter(l => l.i >= first && l.i <= last);
  const nodes = out ? stretches.map(([a, z], k) => ({ key: k, name: range(a, z) }))
    : Array.from({ length: last - first + 1 }, (_, k) => ({ key: first + k, name: label(first + k) }));
  const keyOf = l => out ? stretches.findIndex(([a, z]) => l.i >= a && l.i <= z) : l.i;
  const books = [...new Set(here.map(l => l.o))].sort((a, b) => a - b);
  const pad = 4, gap = books.some(o => o < 39) && books.some(o => o >= 39) ? 8 : 0;
  const row = Math.min(30, (H - pad * 2 - gap) / Math.max(books.length, 1));
  const size = row < 10 ? 9 : row < 11 ? 10 : row < 14 ? 11 : row < 20 ? 12 : 14;
  const top = pad + (H - pad * 2 - gap - row * books.length) / 2;
  const by = j => top + (j + .5) * row + (books[j] >= 39 ? gap : 0);
  const step = (H - pad * 2) / nodes.length, vy = k => pad + (k + .5) * step;
  const width = out ? 92 : many ? 72 : 54;

  const picked = state.verse !== null || state.book !== null;
  const mine = l => (state.verse !== null && l.i === state.verse) || (state.book !== null && l.o === state.book);
  const found = here.filter(mine);

  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("aria-hidden", "true");
  const pairs = new Map();
  for (const l of here) {
    const k = keyOf(l), id = `${k}-${l.o}`, p = pairs.get(id) || { k, o: l.o, n: 0, hit: false };
    p.n++; p.hit ||= mine(l); pairs.set(id, p);
  }
  const x1 = 6 + width + 2, x2 = W - 140, mid = (x1 + x2) / 2;
  for (const p of [...pairs.values()].sort((a, b) => a.hit - b.hit)) {
    const y1 = vy(nodes.findIndex(x => x.key === p.k)), y2 = by(books.indexOf(p.o)), path = document.createElementNS(NS, "path");
    path.setAttribute("d", `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
    path.style.cssText = `fill:none;stroke:${tint(p.o)};stroke-linecap:round;stroke-width:${out ? .6 + Math.min(p.n, 12) * .45 : 1 + Math.min(p.n, 6) * 1.4};stroke-opacity:${picked ? (p.hit ? 1 : .05) : out ? .4 : .7}`;
    svg.append(path);
  }

  const button = (cls, name, y, h, pressed, act) => {
    const b = el("button", cls, name);
    b.type = "button";
    b.style.top = `${y - h / 2}px`; b.style.height = `${h}px`;
    b.setAttribute("aria-pressed", String(pressed));
    b.dataset.key = `${cls.split(" ")[0]} ${name}`;
    b.addEventListener("click", () => { act(); draw(); });
    return b;
  };
  const clear = () => { state.verse = state.book = null; };
  const verses = nodes.map((x, k) => {
    const on = !out && state.verse === x.key, near = !on && found.some(l => keyOf(l) === x.key);
    const b = button(`node ${out ? "stretch" : "verse"}${on ? " on" : near ? " near" : ""}`, x.name, vy(k), Math.min(out ? 44 : 40, step - 1), on,
      () => { if (out) { state.zoom = x.key; clear(); } else if (on) clear(); else { state.verse = x.key; state.book = null; } });
    b.style.width = `${width}px`;
    return b;
  });
  const names = books.map((o, j) => {
    const on = state.book === o, near = !on && found.some(l => l.o === o);
    const b = button(`book${on ? " on" : near ? " near" : ""}`, BOOKS[o], by(j), row, on,
      () => { if (on) clear(); else { state.book = o; state.verse = null; } });
    b.style.fontSize = `${size}px`;
    b.setAttribute("aria-label", `${BOOKS[o]}, ${said(distinct(here.filter(l => l.o === o)))}`);
    return b;
  });
  const focus = document.activeElement?.dataset?.key;
  map.replaceChildren(svg, ...verses, ...names);
  if (focus) [...map.querySelectorAll("button")].find(b => b.dataset.key === focus)?.focus();

  $("head").textContent = zoomable && state.zoom !== null ? `${oneName(bookOf(data.v[first]))} ${many ? range(first, last) : `${chapter(data.v[first])}:${range(first, last)}`}` : data.ref;
  $("sub").textContent = `Parallel passages · ${books.length} book${books.length === 1 ? "" : "s"}`;
  $("all").hidden = !(zoomable && state.zoom !== null);

  if (!picked) {
    $("foot").replaceChildren(el("p", null, out ? "Tap a stretch to zoom in, or a book." : "Tap a verse or a book.",
      el("br"), el("small", null, "Cross references from ", link(OPENBIBLE, "OpenBible.info"), SAMPLE ? " · sample text" : "")));
  } else {
    const read = el("button", "read", `Read ${said(distinct(found))}` + (state.book !== null ? ` in ${BOOKS[state.book]}` : ""));
    const drop = el("button", "plain", "Clear");
    read.type = drop.type = "button";
    read.addEventListener("click", () => open(found));
    drop.addEventListener("click", () => { clear(); draw(); });
    $("foot").replaceChildren(read, drop);
  }
}

// Crossway's text with its "[41]" verse numbers, or without them for a single verse.
function words(node, raw, numbers) {
  raw.split(/\[(\d+(?::\d+)?)\]\s*/).forEach((x, i) => {
    if (i % 2) { if (numbers) node.append(el("sup", null, `${x}\u00a0`)); } else if (x) node.append(x);
  });
  return node;
}
const sample = (a, z) => ({ passages: [{ a, z, text: "This is sample text standing in for the ESV, about the length of one verse." }], omitted: [] });

async function open(found) {
  const sheet = $("sheet"), book = state.book, at = state.verse;
  const title = at !== null ? `${oneName(bookOf(data.v[at]))} ${chapter(data.v[at])}:${verse(data.v[at])}` : BOOKS[book];
  const close = el("button", null, "Close");
  close.type = "button";
  close.addEventListener("click", () => sheet.close());
  const body = el("div", "scroll", el("p", "status", "Loading…"));
  sheet.replaceChildren(el("div", "top", el("h2", null, title, el("span", null, said(distinct(found)))), close), body);
  sheet.showModal();
  try {
    const stretch = data.v.length > LIMIT && state.zoom !== null ? stretches[state.zoom] : [0, data.v.length - 1];
    const got = SAMPLE ? { passages: found.map(l => sample(l.a, l.z).passages[0]), omitted: [] }
      : await get(at !== null ? `?v=${at}` : `?b=${book}&from=${stretch[0]}&to=${stretch[1]}`);
    const texts = new Map(got.passages.map(p => [`${p.a}-${p.z}`, p.text]));
    body.replaceChildren();
    for (const i of [...new Set(found.map(l => l.i))].sort((a, b) => a - b)) {
      const items = found.filter(l => l.i === i).sort((a, b) => a.a - b.a);
      const own = el("div", "own", at === null ? el("h3", null, `${oneName(bookOf(data.v[i]))} ${chapter(data.v[i])}:${verse(data.v[i])}`) : null);
      if (text[i]) own.append(words(el("p"), text[i], false));
      const dot = el("span", "dot");
      dot.setAttribute("aria-hidden", "true");
      dot.style.setProperty("--c", tint(items[0].o));
      own.append(dot);
      const group = el("div", "group", ...items.map((l, k) => {
        const name = refName(l.a, l.z), raw = texts.get(`${l.a}-${l.z}`);
        const art = el("article", "item", el("h4", null, link(`https://www.esv.org/${encodeURIComponent(name.replace("–", "-"))}/`, name)),
          words(el("p"), raw ?? "Not shown here, to stay within Crossway's limits. Tap the reference to read it.", l.a !== l.z));
        art.style.setProperty("--c", tint(l.o));
        art.style.setProperty("--next", k < items.length - 1 ? tint(items[k + 1].o) : "transparent");
        return art;
      }));
      body.append(el("section", null, own, group));
    }
    const terms = el("a", null, "Copyright");
    terms.href = "/copyright.html";
    body.append(el("p", "credit", "Cross references from ", link(OPENBIBLE, "OpenBible.info"), " (CC BY). ",
      ...(SAMPLE ? ["Sample text, not the ESV."] : ["Scripture quotations are from the ESV® Bible, © Crossway (", link("https://www.esv.org/", "ESV"), "). ", terms, "."])));
    body.scrollTop = 0;
  } catch (e) {
    console.warn(e);
    body.replaceChildren(el("p", "status", e.message || "The text can't be loaded right now."));
  }
}

async function start() {
  const r = await fetch("data.json");
  data = await r.json();
  links = data.l.map(([i, o, a, z]) => ({ i, o, a, z }));
  many = new Set(data.v.map(chapter)).size > 1;
  let marks = [], note = null;
  try {
    const got = SAMPLE ? { verses: data.v.map((_, i) => ({ text: "This is sample text standing in for a verse of the reading.", section: i % 9 === 0, paragraph: i % 4 === 0 })) } : await get("");
    marks = got.verses;
    text = got.verses.map(v => v.text);
  } catch (e) {
    console.warn(e);
    note = e;
  }
  if (data.v.length > LIMIT) stretches = cut(marks);
  draw();
  new ResizeObserver(draw).observe($("map"));
  if (note) $("sub").textContent = "The reading's text didn't load";
}

$("all").addEventListener("click", () => { state.zoom = state.verse = state.book = null; draw(); });
$("sheet").addEventListener("click", e => { if (e.target === $("sheet")) $("sheet").close(); });
$("share").addEventListener("click", async () => {
  const url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ title: document.title, url });
    else { await navigator.clipboard.writeText(url); $("share").textContent = "Copied"; setTimeout(() => $("share").textContent = "Share", 2000); }
  } catch (e) { console.warn(e); }
});
start().catch(e => { console.warn(e); $("map").replaceChildren(el("p", "status", "This page can't be loaded right now.")); });
