// Parallel passages: the reading's verses on the left, the books they connect to on the right.
// It opens on the whole map. Tapping or sliding along either side raises a panel with the words.
// The connections are OpenBible.info's (data.json, built by tools/build_parallels.py). The ESV
// text, the header and the small helpers come from guide.js.

const LIMIT = 20, SMALLEST = 5; // verses: longer readings open zoomed out, in stretches of this many
const BOOKS = "Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|");
// The ESV's own abbreviations, without the periods. The panel gives the full name.
const SHORT = "Gen|Ex|Lev|Num|Deut|Josh|Judg|Ruth|1 Sam|2 Sam|1 Kings|2 Kings|1 Chron|2 Chron|Ezra|Neh|Est|Job|Ps|Prov|Eccles|Song|Isa|Jer|Lam|Ezek|Dan|Hos|Joel|Amos|Obad|Jonah|Mic|Nah|Hab|Zeph|Hag|Zech|Mal|Matt|Mark|Luke|John|Acts|Rom|1 Cor|2 Cor|Gal|Eph|Phil|Col|1 Thess|2 Thess|1 Tim|2 Tim|Titus|Philem|Heb|James|1 Pet|2 Pet|1 John|2 John|3 John|Jude|Rev".split("|");
const OPENBIBLE = "https://www.openbible.info/labs/cross-references/";

const bookOf = id => Math.floor(id / 1000000) - 1;
const oneName = o => o === 18 ? "Psalm" : BOOKS[o];
const spot = id => [30, 56, 62, 63, 64].includes(bookOf(id)) ? `${verse(id)}` : `${chapter(id)}:${verse(id)}`; // Jude 20, not Jude 1:20
const refName = (a, z) => `${oneName(bookOf(a))} ${spot(a)}` +
  (a === z ? "" : chapter(a) === chapter(z) ? `–${verse(z)}` : `–${chapter(z)}:${verse(z)}`);
const tint = o => o < 39 ? "var(--blue)" : "var(--gold)";
const said = n => `${n} passage${n === 1 ? "" : "s"}`;
const distinct = list => new Set(list.map(l => `${l.a}-${l.z}`)).size;

let data, links, text = [], stretches = null, many = false, trouble = ""; // trouble: why the reading's words aren't here
const state = { zoom: null, verse: null, book: null };

const label = i => many ? `${chapter(data.v[i])}:${verse(data.v[i])}` : `${verse(data.v[i])}`;
const range = (i, j) => i === j ? label(i) : chapter(data.v[i]) === chapter(data.v[j]) ? `${label(i)}–${verse(data.v[j])}` : `${label(i)}–${label(j)}`;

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

// The map's parts stay put, and only what's in them is redrawn, so a finger sliding along a side
// never loses its place.
const board = { svg: shape("svg", { "aria-hidden": "true" }), verse: el("div", "side left"), book: el("div", "side right") };
const panel = { title: el("h2"), body: el("div", "words"), foot: el("div", "go") };
let rows = { verse: [], book: [] }, order = { verse: [], book: [] }, up = 0, goal = 0, frame = 0, held = null, seen = "";

const zoomedOut = () => data.v.length > LIMIT && state.zoom === null;

// How far up the panel is, from 0 to 1. The map shrinks to make room for it.
function lift(to) {
  up = to;
  $("app").style.setProperty("--up", to);
  $("panel").hidden = !up && !goal;
  $("panel").inert = !goal;
  $("foot").inert = up > 0;
}
function choose(verse, book, still) {
  state.verse = verse;
  state.book = book;
  const to = verse === null && book === null ? 0 : 1;
  if (to !== goal || still) {
    goal = to;
    cancelAnimationFrame(frame);
    if (still || matchMedia("(prefers-reduced-motion: reduce)").matches) lift(to);
    else {
      const from = up, began = performance.now();
      const tick = now => {
        const t = Math.min(1, Math.max(0, (now - began) / 240));
        lift(t < 1 ? from + (to - from) * (1 - (1 - t) ** 3) : to);
        draw();
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      lift(up);
      frame = requestAnimationFrame(tick);
    }
  }
  draw();
}
const pick = (kind, id) => kind === "verse" ? choose(id, null) : choose(null, id);
const zoom = to => { state.zoom = to; choose(null, null); };
function next(d) {
  const kind = state.book !== null ? "book" : "verse", list = order[kind], at = list.indexOf(state[kind]);
  pick(kind, list[(at + d + list.length) % list.length]);
}

// Tapping and sliding are one gesture. It keeps the rows it started with, so the map can shrink
// without changing what the finger is on. Tapping the same thing again lets go of it.
function gesture(kind) {
  const side = board[kind];
  const under = e => { // the row at this height, or the nearest one
    const y = e.clientY - held.top, off = r => Math.max(0, r.y - y, y - r.y - r.h);
    return held.rows.reduce((best, r) => off(r) < off(best) ? r : best).id;
  };
  side.addEventListener("pointerdown", e => {
    if (e.button || !rows[kind].length) return;
    held = { kind, top: side.getBoundingClientRect().top, rows: rows[kind], zooms: kind === "verse" && zoomedOut() };
    try { side.setPointerCapture(e.pointerId); } catch (x) { console.warn(x); }
    held.id = under(e);
    if (held.zooms) return;
    held.again = held.id === state[kind];
    if (!held.again) pick(kind, held.id);
  });
  side.addEventListener("pointermove", e => {
    if (held?.kind !== kind) return;
    const id = under(e);
    if (id === held.id) return;
    held.id = id;
    held.again = false;
    if (!held.zooms) pick(kind, id);
  });
  side.addEventListener("pointerup", () => {
    const h = held;
    held = null;
    if (h?.kind !== kind) return;
    if (h.zooms) zoom(h.id); else if (h.again) choose(null, null);
  });
  side.addEventListener("pointercancel", () => { held = null; });
}

// Names that would overlap move apart just enough, and stay as near as they can to their books.
function spaced(at, each, H) {
  const groups = [];
  at.forEach((y, i) => {
    groups.push({ sum: y - i * each, n: 1 });
    while (groups.length > 1) {
      const b = groups[groups.length - 1], a = groups[groups.length - 2];
      if (a.sum / a.n <= b.sum / b.n) break;
      groups.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  });
  const top = each / 2, most = H - each / 2 - (at.length - 1) * each;
  return groups.flatMap(g => Array(g.n).fill(Math.max(top, Math.min(most, g.sum / g.n)))).map((y, i) => y + i * each);
}

function draw() {
  const map = $("map"), W = map.clientWidth, H = map.clientHeight;
  seen = `${W} ${H}`;
  const zoomable = data.v.length > LIMIT, out = zoomedOut();
  const [first, last] = zoomable && !out ? stretches[state.zoom] : [0, data.v.length - 1];
  const here = links.filter(l => l.i >= first && l.i <= last), all = Math.max(1, here.length);
  const picked = state.verse !== null || state.book !== null;
  const mine = l => (state.verse !== null && l.i === state.verse) || (state.book !== null && l.o === state.book);
  const lit = n => picked && n.links.some(mine);
  map.classList.toggle("picking", picked);

  // Left: the verses, or zoomed out, stretches of them. Every row on both sides is as tall as its
  // share of the threads, so the threads leave and arrive evenly spaced.
  const nodes = (out ? stretches : Array.from({ length: last - first + 1 }, (_, k) => [first + k, first + k]))
    .map(([a, z], k) => ({ id: out ? k : a, a, z, name: range(a, z), links: here.filter(l => l.i >= a && l.i <= z).sort((p, q) => p.o - q.o || p.a - q.a) }));
  const bare = nodes.filter(n => !n.links.length).length, full = Math.max(1, nodes.length - bare), each = H / nodes.length;
  const low = Math.min(24, each * .8), least = Math.min(20, each * .7);
  const step = Math.max(.2, Math.min(2.4, (H - low * bare - least * full) / all)), base = (H - low * bare - step * here.length) / full;
  let y = 0;
  for (const n of nodes) { n.step = step; n.h = n.links.length ? base + step * n.links.length : low; n.y = y; y += n.h; }
  const short = Math.min(...nodes.map(n => n.h)), nodeSize = short < 10 ? 10 : out || short < 14 ? 12 : 14;
  const edge = 16 + Math.max(...nodes.map(n => n.name.length)) * (out ? 12 : 14) * .612 + 12;

  // Right: every book, in Bible order, with a space between the testaments.
  const ids = [...new Set(here.map(l => l.o))].sort((a, b) => a - b);
  const gap = ids.some(o => o < 39) && ids.some(o => o >= 39) ? 12 : 0, room = H - gap - 4;
  const grow = Math.max(0, Math.min(1.6, (room - 15 * ids.length) / all)), tall = Math.min(30, (room - grow * here.length) / Math.max(1, ids.length));
  const books = ids.map(o => ({ id: o, o, links: here.filter(l => l.o === o).sort((p, q) => p.i - q.i || p.a - q.a) }));
  y = (H - gap - tall * ids.length - grow * here.length) / 2;
  books.forEach((b, j) => {
    if (gap && b.o >= 39 && books[j - 1]?.o < 39) y += gap;
    b.h = tall + grow * b.links.length; b.y = y; y += b.h;
    b.step = Math.min(2.4, (b.h - Math.min(3, b.h * .3)) / b.links.length);
  });
  const row = Math.min(...books.map(b => b.h)), size = row < 10 ? 9 : row < 11.5 ? 10 : row < 13 ? 11 : row < 15.2 ? 12 : 14;
  // With the panel up, a long list of books would be too small to read, so only the connected ones
  // keep their names, moved apart if they need to be.
  const tight = picked && row < 13, named = tight ? books.filter(lit) : books;
  const count = b => distinct(state.verse === null ? b.links : b.links.filter(mine));
  const wide = 18 + Math.max(...ids.map(o => SHORT[o].length)) * 14 * .612 + 12 + Math.max(...books.map(b => String(b.links.length).length)) * 12 * .612 + 14;
  const places = list => list.map(({ id, y, h }) => ({ id, y, h }));
  rows = { verse: places(nodes), book: places(books) };
  order = { verse: nodes.map(n => n.id), book: ids };

  const svg = board.svg, x1 = edge + 3, x2 = W - wide, bend = (x2 - x1) * .5;
  svg.setAttribute("width", W);
  svg.setAttribute("height", H);
  svg.replaceChildren();
  const ends = new Map(here.map(l => [l, {}]));
  const spread = (n, key) => n.links.forEach((l, k) => { ends.get(l)[key] = n.y + n.h / 2 + (k - (n.links.length - 1) / 2) * n.step; });
  nodes.forEach(n => spread(n, "from"));
  books.forEach(n => spread(n, "to"));
  const curve = (a, b) => `M${x1} ${a.toFixed(1)}C${x1 + bend} ${a.toFixed(1)} ${x2 - bend} ${b.toFixed(1)} ${x2} ${b.toFixed(1)}`;
  const line = (d, color, width, fade) => svg.append(shape("path", { class: "thread", d, style: `stroke:${color};stroke-width:${width.toFixed(2)};stroke-opacity:${fade}` }));

  // One thread for each cross reference. The ones between the same verse and book travel together,
  // with a thin edge of background around them, so one bundle passes clearly over another.
  const bundles = new Map(), thin = Math.max(.5, Math.min(1.3, step * .8));
  nodes.forEach((n, k) => n.links.forEach(l => { const key = `${k} ${l.o}`; bundles.set(key, [...(bundles.get(key) || []), l]); }));
  const mean = (list, key) => list.reduce((s, l) => s + ends.get(l)[key], 0) / list.length;
  const groups = [...bundles.values()].map(list => ({ list, lit: list.some(mine), a: mean(list, "from"), b: mean(list, "to"),
    step: Math.min(step, books.find(b => b.o === list[0].o).step) }));
  groups.sort((p, q) => p.lit - q.lit || Math.abs(q.a - q.b) - Math.abs(p.a - p.b));
  for (const g of groups) {
    const color = tint(g.list[0].o), on = g.list.filter(mine), draws = list => list.map(l => curve(ends.get(l).from, ends.get(l).to)).join("");
    if (!picked || g.lit) line(curve(g.a, g.b), "var(--bg)", (g.list.length - 1) * g.step + thin + Math.max(.8, Math.min(2.2, (g.step - .7) * 1.3)), 1);
    if (!picked) line(draws(g.list), color, thin, 1);
    else {
      if (on.length < g.list.length) line(draws(g.list.filter(l => !mine(l))), color, thin, .15);
      if (on.length) line(draws(on), color, Math.max(thin, 1.6), 1);
    }
  }
  const bar = (n, x, color) => {
    const h = Math.min(n.h, Math.max(Math.min(5, n.h * .6), (n.links.length - 1) * n.step + 4));
    svg.append(shape("rect", { x, y: n.y + n.h / 2 - h / 2, width: 3, height: h, rx: 1.5, style: `fill:${color};opacity:${picked && !lit(n) ? .3 : 1}` }));
  };
  nodes.filter(n => n.links.length).forEach(n => bar(n, edge, "var(--blue)"));
  books.forEach(b => bar(b, x2, tint(b.o)));

  const focus = document.activeElement?.dataset?.key;
  // Fingers and the mouse use the whole side (gesture, above); these are for keyboards and screen readers.
  const button = (kind, n, face, name, run) => {
    const b = act(kind, name, face, run), on = state[kind] === n.id && !(out && kind === "verse");
    b.classList.toggle("on", on);
    b.classList.toggle("near", !on && lit(n));
    b.setAttribute("aria-pressed", String(on));
    b.dataset.key = `${kind} ${n.id}`;
    return b;
  };
  board.verse.style.width = `${edge + 4}px`;
  board.verse.replaceChildren(...nodes.map(n => {
    const b = button("verse", n, el("span", null, n.name), `${n.a === n.z ? "Verse" : "Verses"} ${n.name}, ${said(distinct(n.links))}`,
      () => out ? zoom(n.id) : state.verse === n.id ? choose(null, null) : choose(n.id, null));
    Object.assign(b.style, { top: `${n.y}px`, height: `${n.h}px`, width: `${edge - 4}px`, fontSize: `${n.links.length || state.verse === n.id ? nodeSize : Math.min(12, nodeSize)}px` });
    b.classList.toggle("bare", !n.links.length);
    if (short < 10 && picked && !lit(n) && state.verse !== n.id) b.classList.add("under");
    return b;
  }));
  const apart = tight ? Math.min(14, H / Math.max(1, named.length)) : 0, moved = tight ? spaced(named.map(b => b.y + b.h / 2), apart, H) : [];
  if (tight && state.verse !== null && named.length) rows.book = named.map((b, k) => ({ id: b.id, y: moved[k] - apart / 2, h: apart })); // tap the names where they're shown
  const big = books.find(b => b.id === state.book), type = tight ? Math.min(12, Math.floor(apart)) : size;
  board.book.style.width = `${wide - 3}px`;
  board.book.replaceChildren(...books.map(b => {
    const on = b === big, k = tight ? named.indexOf(b) : -1, middle = b.y + b.h / 2;
    const n = button("book", b, el("span", null, SHORT[b.o]), `${BOOKS[b.o]}, ${said(distinct(b.links))}`, () => on ? choose(null, null) : choose(null, b.o));
    if (!picked || lit(b)) n.append(el("small", null, String(count(b))));
    // Each name that moved is tied back to its book by a short line.
    const shift = k < 0 ? 0 : (moved[k] - middle) * up, h = Math.max(b.h, k < 0 ? 0 : apart);
    if (k >= 0) line(`M${x2 + 3} ${middle.toFixed(1)}C${x2 + 9} ${middle.toFixed(1)} ${x2 + 8} ${(middle + shift).toFixed(1)} ${x2 + 14} ${(middle + shift).toFixed(1)}`, tint(b.o), 1, .7 * up);
    Object.assign(n.style, { top: `${middle + shift - h / 2}px`, height: `${h}px`, paddingLeft: `${k < 0 ? 4 : 4 + 9 * up}px`, fontSize: `${on ? 14 : k < 0 ? size : type}px` });
    if (tight && k < 0) n.style.opacity = .5 * (1 - up);
    else if (big && !on && Math.abs(middle - big.y - big.h / 2) < 8 + size * .4) n.classList.add("under");
    return n;
  }));
  if (focus) [...map.querySelectorAll("button")].find(b => b.dataset.key === focus)?.focus({ preventScroll: true });
  board.book.style.setProperty("--count", `${Math.min(12, tight ? type : size)}px`);

  const inside = zoomable && !out;
  $("head").textContent = inside ? `${oneName(bookOf(data.v[first]))} ${many ? range(first, last) : `${chapter(data.v[first])}:${range(first, last)}`}` : data.ref;
  setSub(`Parallel passages in ${ids.length} book${ids.length === 1 ? "" : "s"}`);
  // Zoomed in, Back goes to the whole reading first.
  stepBack = inside ? () => zoom(null) : null;
  $("back").setAttribute("aria-label", inside ? `Back to ${data.ref}` : "Back");
  const hint = out ? "Tap some verses or a book." : "Tap a verse or a book.";
  if (!$("foot").textContent.startsWith(hint))
    $("foot").replaceChildren(el("p", null, hint, el("small", null, "Cross references from ", link(OPENBIBLE, "OpenBible.info"))));
  if (picked) fill(here.filter(mine));
}

// The panel: the verse picked, or the verses that connect to the book picked.
function fill(found) {
  const key = `${state.verse} ${state.book}`;
  if (panel.key === key && panel.zoom === state.zoom) return;
  Object.assign(panel, { key, zoom: state.zoom });
  const at = state.verse, ref = at === null ? data.ref : refName(data.v[at], data.v[at]);
  panel.title.replaceChildren(el("span", null, at === null ? BOOKS[state.book] : ref));
  if (text.length) panel.title.append(SAMPLE ? el("small", null, "(sample)") : atEsvOrg(ref, "(ESV)"));
  if (at !== null) panel.body.replaceChildren(text[at] ? words(el("p"), text[at], false) : el("p", "status", `${trouble} `, atEsvOrg(ref, "Open this verse at ESV.org")));
  else panel.body.replaceChildren(text.length ? "" : el("p", "status", trouble), ...[...new Set(found.map(l => l.i))].sort((a, b) => a - b)
    .map(i => el("p", "line", el("b", null, label(i)), text[i] ? words(el("span"), text[i], false) : atEsvOrg(refName(data.v[i], data.v[i]), "Open this verse at ESV.org"))));
  panel.body.scrollTop = 0;
  clearTimeout(settling);
  const ask = asking();
  if (found.length && !SAMPLE && !refused) settling = setTimeout(() => load(found, ask).catch(e => { console.warn(e); refused = true; }), SETTLE);
  panel.foot.replaceChildren(found.length ? act("read", null, `Read ${said(distinct(found))}`, () => open(found)) : el("p", null, "No passages for this verse"));
}

// The linked passages. The whole page's are loaded together once a finger rests on a verse or a book, so
// nobody waits for the next ones. Crossway limits how much a page can hold, so on a few long or much-linked
// readings they come in turns: what's picked and the verses nearest it, in place of the last ones.
// When nobody has asked Crossway for a page in a while it can take 10 or 20 seconds. So if someone wants
// to read before it's here, just the ones they picked are asked for too, and whichever comes first is shown.
const SETTLE = 250, HURRY = 1500, PATIENCE = 60000; // milliseconds
let loaded = new Map(), loadedFor = null, loading = null, began = 0, wish = 0, settling = 0, refused = false;
const nameOf = l => `${l.a}-${l.z}`, byName = got => new Map(got.passages.map(p => [nameOf(p), p.text]));
const ready = (found, ask) => ask === loadedFor || found.every(l => loaded.has(nameOf(l)));

function asking() {
  if (state.verse !== null) return `?v=${state.verse}`;
  const [a, z] = data.v.length > LIMIT && state.zoom !== null ? stretches[state.zoom] : [0, data.v.length - 1];
  return `?b=${state.book}&from=${a}&to=${z}`;
}
async function load(found, ask) {
  const mine = ++wish;
  while (loading && !ready(found, ask)) await loading.catch(() => {});
  if (ready(found, ask) || mine !== wish) return; // or something else has been picked since
  began = performance.now();
  loading = esv(ask, PATIENCE).then(got => { loaded = byName(got); loadedFor = ask; refused = false; }).finally(() => { loading = null; });
  await loading;
}
async function passages(found, ask) {
  if (ready(found, ask)) return loaded;
  const whole = load(found, ask).then(() => { if (ready(found, ask)) return loaded; throw new Error("The text can't be loaded right now."); });
  const hurry = new Promise(go => setTimeout(go, began + HURRY - performance.now()));
  const soon = await Promise.race([whole, hurry]); // if it can't be had, that's known at once
  if (soon) return soon;
  try { return await Promise.any([whole, esv(`${ask}&only`).then(byName)]); } catch (e) { throw e.errors?.[0] || e; }
}

async function open(found) {
  clearTimeout(settling);
  const sheet = $("sheet"), book = state.book, at = state.verse, ask = asking();
  const title = at !== null ? refName(data.v[at], data.v[at]) : BOOKS[book];
  const close = act("icon", "Close", icon(CLOSE), () => sheet.close());
  const body = el("div", "scroll", el("p", "status", "Loading…"));
  sheet.replaceChildren(el("div", "top", el("h2", null, title, el("span", null, said(distinct(found)))), close), body);
  sheet.showModal();
  try {
    // Without the words, the references are still here, and each opens at ESV.org.
    let reason = "";
    const texts = SAMPLE ? new Map(found.map(l => [nameOf(l), "This is sample text standing in for the ESV, about the length of one verse."]))
      : await passages(found, ask).catch(e => { console.warn(e); reason = why(e); });
    body.replaceChildren(texts ? "" : el("p", "status", `${reason} Tap a passage to open it at ESV.org.`));
    const most = Math.max(...found.map(l => found.filter(x => x.i === l.i).length)), step = Math.min(5, 40 / most), inset = 52 + (most - 1) * step;
    for (const i of [...new Set(found.map(l => l.i))].sort((a, b) => a - b)) {
      const items = found.filter(l => l.i === i).sort((a, b) => a.a - b.a);
      const own = el("div", "own", at === null ? el("h3", null, refName(data.v[i], data.v[i])) : null);
      own.append(text[i] ? words(el("p"), text[i], false) : el("p", null, atEsvOrg(refName(data.v[i], data.v[i]), "Open this verse at ESV.org")));
      // The threads run down the margin side by side. The nearest passage takes the one on the
      // right, so none of them cross.
      const lane = k => inset - 32 - k * step;
      const group = el("div", "group", ...items.map((l, k) => {
        const name = refName(l.a, l.z), raw = texts?.get(nameOf(l));
        const quote = !texts ? null : raw === undefined ? el("p", "kept", "Not shown here, to stay within Crossway's limits. Tap the reference to read it.") : words(el("p"), raw, l.a !== l.z);
        const art = el("article", "item", el("h4", null, atEsvOrg(name, name)), quote);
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
    const terms = el("a", null, "Copyright"), shown = texts || text.length;
    terms.href = "/copyright.html";
    body.append(el("p", "credit", "Cross references from ", link(OPENBIBLE, "OpenBible.info"), " (CC BY). ",
      ...(SAMPLE ? ["Sample text, not the ESV."] : !shown ? [] : ["Scripture quotations are from the ESV® Bible, © Crossway (", link("https://www.esv.org/", "ESV"), "). ", terms, "."])));
    body.scrollTop = 0;
  } catch (e) {
    console.warn(e);
    body.replaceChildren(el("p", "status", "The passages can't be shown right now."));
  }
}

// The map as a picture to keep or send: the threads as they're showing, whatever is picked still
// standing out, with the reading above and the credit below. It's painted from the map itself, so
// the two can't differ. There's no Bible text in it.
function picture() {
  const keep = up, app = $("app"), map = $("map");
  lift(0); // the whole map, as if the panel were down; put back before anything is seen
  draw();
  try {
    const W = map.clientWidth, H = map.clientHeight, narrow = W < 460, above = 84, below = narrow ? 68 : 52, tall = above + H + below;
    const scale = Math.min(1800 / W, Math.sqrt(12e6 / (W * tall))), canvas = el("canvas");
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(tall * scale);
    const c = canvas.getContext("2d"), css = n => getComputedStyle(n), page = css(document.body);
    const say = (text, x, y, size, color, bold, right) => {
      c.font = `${bold ? 700 : 400} ${size}px ${page.fontFamily}`;
      c.fillStyle = color;
      c.textAlign = right ? "right" : "left";
      c.fillText(text, x, y);
    };
    c.scale(scale, scale);
    c.fillStyle = page.backgroundColor;
    c.fillRect(0, 0, W, tall);

    c.save(); // the logo, from the header
    c.translate(20, 20);
    c.scale(.44, .44);
    for (const n of document.querySelectorAll(".mark svg > *")) {
      const at = k => n.getAttribute(k), shape = new Path2D(at("d") || `M${at("points")}Z`);
      if (at("fill") !== "none") { c.fillStyle = at("fill"); c.fill(shape); }
      c.strokeStyle = at("stroke");
      c.lineWidth = at("stroke-width");
      c.stroke(shape);
    }
    c.restore();
    const muted = css($("sub")).color;
    say($("head").textContent, 76, 40, 20, page.color, true);
    say(state.verse !== null ? `Parallel passages · verse ${label(state.verse)}` : state.book !== null ? `Parallel passages in ${BOOKS[state.book]}` : subtitle, 76, 59, 12, muted);

    c.translate(0, above);
    for (const n of board.svg.children) {
      const look = css(n);
      if (n.tagName === "path") {
        c.globalAlpha = Number(look.strokeOpacity);
        c.strokeStyle = look.stroke;
        c.lineWidth = parseFloat(look.strokeWidth);
        c.stroke(new Path2D(n.getAttribute("d")));
      } else {
        const at = k => Number(n.getAttribute(k));
        c.globalAlpha = Number(look.opacity);
        c.fillStyle = look.fill;
        c.beginPath();
        c.roundRect(at("x"), at("y"), at("width"), at("height"), at("rx"));
        c.fill();
      }
    }
    const zero = map.getBoundingClientRect();
    for (const n of map.querySelectorAll(".side button > *")) {
      const look = css(n), box = n.getBoundingClientRect(), size = parseFloat(look.fontSize);
      c.globalAlpha = Number(css(n.parentNode).opacity);
      if (look.backgroundColor !== "rgba(0, 0, 0, 0)") {
        c.fillStyle = look.backgroundColor;
        c.beginPath();
        c.roundRect(box.left - zero.left, box.top - zero.top, box.width, box.height, 3);
        c.fill();
      }
      say(n.textContent, box.left - zero.left + parseFloat(look.paddingLeft), box.top - zero.top + box.height / 2 + size * .34, size, look.color, Number(look.fontWeight) > 500);
    }
    c.globalAlpha = 1;
    say("Cross references: OpenBible.info (CC BY)", 20, H + 30, 12, muted);
    if (narrow) say("pericopal.app", 20, H + 48, 12, muted); else say("pericopal.app", W - 20, H + 30, 12, muted, false, true);
    return new Promise((done, fail) => canvas.toBlob(b => b ? done(b) : fail(new Error("No picture was made")), "image/png"));
  } finally {
    lift(keep);
    draw();
  }
}
// A phone opens its share menu, which can save to Photos. A computer downloads the file.
async function savePicture() {
  try {
    const file = new File([await picture()], `parallel-passages-${location.pathname.split("/")[2]}.png`, { type: "image/png" });
    if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e.name === "AbortError") return; console.warn(e); }
    }
    const a = el("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    tell("Image saved");
  } catch (e) { console.warn(e); tell("The image couldn't be made"); }
}

async function start() {
  const r = await fetch("data.json");
  data = await r.json();
  links = data.l.map(([i, o, a, z]) => ({ i, o, a, z }));
  many = new Set(data.v.map(chapter)).size > 1;
  let marks = [];
  try {
    const got = SAMPLE ? { verses: data.v.map((_, i) => ({ text: "This is sample text standing in for a verse of the reading.", section: i % 9 === 0, paragraph: i % 4 === 0 })) } : await esv();
    marks = got.verses;
    text = got.verses.map(v => v.text);
  } catch (e) { console.warn(e); trouble = why(e); } // the map still works, with links in place of the words
  if (data.v.length > LIMIT) stretches = cut(marks);
  $("map").replaceChildren(board.svg, board.verse, board.book);
  $("panel").append(el("div", "bar", panel.title, act("icon", "Previous", icon("M15 5l-7 7 7 7"), () => next(-1)), act("icon", "Next", icon("M9 5l7 7-7 7"), () => next(1)),
    act("icon", "Show the whole map", icon(CLOSE), () => choose(null, null))), panel.body, panel.foot);
  addEventListener("keydown", e => { if (e.key === "Escape" && goal && !$("sheet").open) choose(null, null); });
  gesture("verse");
  gesture("book");
  $("image").addEventListener("click", savePicture);
  $("image").hidden = false;
  draw();
  new ResizeObserver(() => { if (seen !== `${$("map").clientWidth} ${$("map").clientHeight}`) draw(); }).observe($("map"));
}

$("sheet").addEventListener("close", () => choose(null, null, true)); // from the passages, straight back to the clean map
start().catch(e => { console.warn(e); $("map").replaceChildren(el("p", "status", "This page can't be loaded right now.")); });
