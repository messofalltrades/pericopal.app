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
const spot = id => [30, 56, 62, 63, 64].includes(bookOf(id)) ? `${verse(id)}` : `${chapter(id)}:${verse(id)}`; // Jude 20, not Jude 1:20
const refName = (a, z) => `${oneName(bookOf(a))} ${spot(a)}` +
  (a === z ? "" : chapter(a) === chapter(z) ? `–${verse(z)}` : `–${chapter(z)}:${verse(z)}`);
const tint = o => o < 39 ? "var(--blue)" : "var(--gold)";
const said = n => `${n} passage${n === 1 ? "" : "s"}`;
const distinct = list => new Set(list.map(l => `${l.a}-${l.z}`)).size;

let data, links, text = [], stretches = null, many = false, failed = false;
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

const NS = "http://www.w3.org/2000/svg";
const shape = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };

function draw() {
  const map = $("map"), W = map.clientWidth, H = map.clientHeight;
  const zoomable = data.v.length > LIMIT, out = zoomable && state.zoom === null;
  const [first, last] = zoomable && !out ? stretches[state.zoom] : [0, data.v.length - 1];
  const here = links.filter(l => l.i >= first && l.i <= last);
  const picked = state.verse !== null || state.book !== null;
  const mine = l => (state.verse !== null && l.i === state.verse) || (state.book !== null && l.o === state.book);
  const found = here.filter(mine);
  const clear = () => { state.verse = state.book = null; };

  // Left: the verses, or zoomed out, stretches of them, each as tall as the verses it holds.
  const nodes = (out ? stretches : Array.from({ length: last - first + 1 }, (_, k) => [first + k, first + k]))
    .map(([a, z], key) => ({ key, a, z, name: range(a, z), links: here.filter(l => l.i >= a && l.i <= z) }));
  const total = last - first + 1, space = out ? 6 : Math.min(8, (H / total) * .25), unit = (H - space * (nodes.length - 1)) / total;
  let y = 0;
  for (const n of nodes) { n.h = (n.z - n.a + 1) * unit; n.y = y; y += n.h + space; }
  const nodeSize = out ? 12 : 14, side = 20 - 4 + Math.max(...nodes.map(n => n.name.length)) * nodeSize * .612 + 8 + 4;

  // Right: every book, in Bible order, with a space between the testaments.
  const ids = [...new Set(here.map(l => l.o))].sort((a, b) => a - b);
  const gap = ids.some(o => o < 39) && ids.some(o => o >= 39) ? 14 : 0;
  const row = Math.min(30, (H - gap) / Math.max(ids.length, 1)), size = row < 10 ? 9 : row < 11.5 ? 10 : row < 14 ? 11 : row < 18 ? 12 : 14;
  const top = (H - gap - row * ids.length) / 2;
  const books = ids.map((o, j) => ({ o, y: top + (j + .5) * row + (o >= 39 ? gap : 0), links: here.filter(l => l.o === o) }));
  const wide = Math.max(...ids.map(o => BOOKS[o].length)) * size * .612 + 8 + 16;

  // One thread for each cross reference. They leave a verse, and reach a book, side by side in
  // the order of where they're going, so they cross as little as possible.
  const ends = new Map(here.map(l => [l, {}]));
  const spread = (list, at, room, each, key) => {
    const step = Math.min(each, room / Math.max(list.length, 1));
    list.forEach((l, k) => { ends.get(l)[key] = at + (k - (list.length - 1) / 2) * step; });
  };
  for (const n of nodes) spread(n.links.sort((p, q) => p.o - q.o || p.a - q.a), n.y + n.h / 2, n.h - 4, out ? 9 : 5, "from");
  for (const b of books) spread([...b.links].sort((p, q) => p.i - q.i || p.a - q.a), b.y, row * .62, 2.5, "to");
  const svg = shape("svg", { width: W, height: H, "aria-hidden": "true" });
  for (const n of nodes) svg.append(shape("rect", { x: side, y: n.y, width: 3, height: n.h,
    style: `fill:${n.links.length ? "var(--blue)" : "var(--line)"};opacity:${picked && !n.links.some(mine) ? .3 : 1}` }));
  const x1 = side + 3, x2 = W - wide, bend = (x2 - x1) * .5;
  const thin = out ? Math.max(.6, Math.min(1.1, 420 / here.length)) : 1.4;
  for (const l of [...here].sort((p, q) => mine(p) - mine(q))) {
    const { from, to } = ends.get(l), hit = mine(l);
    svg.append(shape("path", { class: "thread", d: `M${x1} ${from.toFixed(1)}C${x1 + bend} ${from.toFixed(1)} ${x2 - bend} ${to.toFixed(1)} ${x2} ${to.toFixed(1)}`,
      style: `stroke:${tint(l.o)};stroke-width:${hit ? Math.max(thin, 1.4) : thin};stroke-opacity:${picked ? (hit ? 1 : .1) : out ? .6 : .85}` }));
  }

  const button = (kind, name, on, near, box, px, act) => {
    const b = el("button", `${kind}${on ? " on" : near ? " near" : ""}`, el("span", null, name));
    b.type = "button";
    Object.assign(b.style, { top: `${box.y}px`, height: `${box.h}px`, width: `${box.w}px`, fontSize: `${px}px` });
    b.setAttribute("aria-pressed", String(on));
    b.dataset.key = `${kind} ${name}`;
    b.addEventListener("click", () => { act(); draw(); });
    return b;
  };
  const left = nodes.map(n => {
    const on = !out && state.verse === n.a;
    const b = button("node", n.name, on, !on && n.links.some(mine), { y: n.y - space / 2, h: n.h + space, w: side }, nodeSize,
      () => { clear(); if (out) state.zoom = n.key; else if (!on) state.verse = n.a; });
    b.style.paddingRight = "4px";
    b.disabled = !n.links.length;
    return b;
  });
  const right = books.map(({ o, y, links }) => {
    const on = state.book === o;
    const b = button("book", BOOKS[o], on, !on && links.some(mine), { y: y - row / 2, h: row, w: wide }, on ? Math.max(size, 14) : size,
      () => { clear(); if (!on) state.book = o; });
    b.style.paddingLeft = "4px";
    const over = state.book === null || on ? null : books.find(x => x.o === state.book);
    if (over && Math.abs(over.y - y) < 11 + size * .4) b.classList.add("under");
    b.setAttribute("aria-label", `${BOOKS[o]}, ${said(distinct(links))}`);
    return b;
  });
  const focus = document.activeElement?.dataset?.key;
  map.classList.toggle("picking", picked);
  map.replaceChildren(svg, ...left, ...right);
  if (focus) [...map.querySelectorAll("button")].find(b => b.dataset.key === focus)?.focus();

  const inside = zoomable && !out;
  $("head").textContent = inside ? `${oneName(bookOf(data.v[first]))} ${many ? range(first, last) : `${chapter(data.v[first])}:${range(first, last)}`}` : data.ref;
  if (inside) {
    const back = el("button", null, `Back to ${data.ref}`);
    back.type = "button";
    back.addEventListener("click", () => { state.zoom = null; clear(); draw(); });
    $("sub").replaceChildren(back);
  } else $("sub").textContent = failed ? "The reading's text didn't load" : `Parallel passages in ${ids.length} book${ids.length === 1 ? "" : "s"}`;

  if (!picked) {
    $("foot").replaceChildren(el("p", null, out ? "Tap some verses or a book." : "Tap a verse or a book.",
      el("small", null, "Cross references from ", link(OPENBIBLE, "OpenBible.info"), ". Blue is Old Testament, gold is New.")));
  } else {
    const read = el("button", "read", `Read ${said(distinct(found))}` + (state.book !== null ? ` in ${BOOKS[state.book]}` : ""));
    const drop = el("button", "quiet", "Clear");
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
  const title = at !== null ? refName(data.v[at], data.v[at]) : BOOKS[book];
  const close = el("button", "icon"), x = shape("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });
  x.append(shape("path", { d: "M6 6l12 12M18 6L6 18" }));
  close.append(x);
  close.type = "button";
  close.setAttribute("aria-label", "Close");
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
    const most = Math.max(...found.map(l => found.filter(x => x.i === l.i).length)), step = Math.min(5, 40 / most), inset = 52 + (most - 1) * step;
    for (const i of [...new Set(found.map(l => l.i))].sort((a, b) => a - b)) {
      const items = found.filter(l => l.i === i).sort((a, b) => a.a - b.a);
      const own = el("div", "own", at === null ? el("h3", null, refName(data.v[i], data.v[i])) : null);
      if (text[i]) own.append(words(el("p"), text[i], false));
      // The threads run down the margin side by side. The nearest passage takes the one on the
      // right, so none of them cross.
      const lane = k => inset - 32 - k * step;
      const group = el("div", "group", ...items.map((l, k) => {
        const name = refName(l.a, l.z), raw = texts.get(`${l.a}-${l.z}`);
        const quote = raw === undefined ? el("p", "kept", "Not shown here, to stay within Crossway's limits. Tap the reference to read it.") : words(el("p"), raw, l.a !== l.z);
        const art = el("article", "item", el("h4", null, link(`https://www.esv.org/${encodeURIComponent(name.replace("–", "-"))}/`, name)), quote);
        const rest = items.slice(k + 1);
        art.style.setProperty("--in", `${inset}px`);
        const reach = inset - lane(k) - 8, turn = shape("svg", { width: reach, height: 34, "aria-hidden": "true", style: `left:${lane(k)}px;stroke:${tint(l.o)}` });
        turn.append(shape("path", { d: `M.75 0V18Q.75 32 14.75 32H${reach}` }));
        art.prepend(turn);
        art.style.background = rest.map((r, j) => `linear-gradient(${tint(r.o)}, ${tint(r.o)}) ${lane(k + 1 + j)}px 0 / 1.5px 100% no-repeat`).join(", ") || "none";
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
  let marks = [];
  try {
    const got = SAMPLE ? { verses: data.v.map((_, i) => ({ text: "This is sample text standing in for a verse of the reading.", section: i % 9 === 0, paragraph: i % 4 === 0 })) } : await get("");
    marks = got.verses;
    text = got.verses.map(v => v.text);
  } catch (e) {
    console.warn(e);
    failed = true;
  }
  if (data.v.length > LIMIT) stretches = cut(marks);
  draw();
  new ResizeObserver(draw).observe($("map"));
}

$("sheet").addEventListener("click", e => { if (e.target === $("sheet")) $("sheet").close(); });
$("share").addEventListener("click", async () => {
  const url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ title: document.title, url });
    else { await navigator.clipboard.writeText(url); $("sub").textContent = "Link copied"; setTimeout(draw, 2000); }
  } catch (e) { console.warn(e); }
});
start().catch(e => { console.warn(e); $("map").replaceChildren(el("p", "status", "This page can't be loaded right now.")); });
