// The ESV text for pericopal.app.
// This holds Crossway's key so it never reaches a browser. It answers for Pericopal's own readings,
// by collection id, and for one text someone types into First impressions, a few times a minute.
//   GET /3n56vykjys722           ->  { "passages": [{ "ref": "Luke 2:40–52", "text": "[40] ..." }] }
//       ?ref=Luke+2:40-52            what the page thinks it says. If that's on the shelf, it's sent at once
//   GET /text?q=Romans+8:28-39   ->  the same, for a typed reference
//   GET /p/luke-2-40-52          ->  that reading verse by verse, for its parallel-passages page
//   GET /p/luke-2-40-52?v=0      ->  the passages linked to its first verse (?b=18 for one book)
//   GET /list?service=2027-01-17+Epiphany+2  ->  that service's resources, saves and recommendations
//   POST /changed                ->  a page's heads-up that records changed: ["at://...", ...]
//   GET /check/luke-2-40-52      ->  whether that page's reading is on the shelf, without any Bible text
//   GET /                        ->  whether the key works, how full the shelf is, and how the lists are
//                                    doing, without any Bible text
// The readings people are using are kept on a shelf (shelf.js), within Crossway's limits. Nothing else
// is stored, and nothing about who asked. Crossway's terms: https://api.esv.org/

import { askCrossway, readAnswer, toQuery } from "./crossway.js";
export { Shelf } from "./shelf.js";
export { Lists } from "./lists.js";

const SITE = "https://pericopal.app";
const RECORDS = "https://brittlegill.us-west.host.bsky.network/xrpc/com.atproto.repo.getRecord" +
  "?repo=did:plc:try6z4oskna2c5b6t3prmayd&collection=network.cosmik.collection&rkey=";
const READING_NAME = /^(OT|R1|Ps|Ep|Go)(?: Alt)? \d{4}-\d{2}-\d{2} /;

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    const say = (status, body) => Response.json(body, { status, headers: {
      "Access-Control-Allow-Origin": SITE, "Cache-Control": "no-store", "Vary": "Origin", "X-Content-Type-Options": "nosniff"
    } });
    try {
      // The shared lists (lists.js). If they can't help, the page reads people's accounts itself.
      if (pathname === "/list" || pathname === "/changed") {
        if (request.headers.get("Origin") !== SITE) return say(403, { error: "This serves pericopal.app only." });
        const lists = env.LISTS?.getByName("all", { locationHint: "enam" });
        if (!lists) return say(503, { error: "The shared lists aren't set up." });
        if (pathname === "/list") {
          const made = await lists.list((searchParams.get("service") || "").slice(0, 200));
          if (!made) return say(503, { error: "That list isn't ready." });
          const sent = say(200, null);
          return new Response(made, { headers: sent.headers });
        }
        if (request.method !== "POST") return say(405, { error: "Only POST is supported." });
        const who = request.headers.get("CF-Connecting-IP") || "unknown";
        if (!env.TELL || !(await env.TELL.limit({ key: who })).success) return say(429, { error: "Too many requests." });
        const uris = Number(request.headers.get("Content-Length")) > 2e4 ? null : await request.json().catch(() => null);
        if (!Array.isArray(uris) || !uris.every(u => typeof u === "string")) return say(400, { error: "Send a list of addresses." });
        await lists.changed(uris);
        return say(200, { ok: true });
      }
      if (request.method !== "GET") return say(405, { error: "Only GET is supported." });
      if (!env.ESV_API_KEY) return say(503, { error: "The ESV key hasn't been added yet." });
      if (pathname === "/") {
        const r = await askCrossway("John 11:35", env.ESV_API_KEY);
        const kept = await shelfOf(env)?.count().catch(() => null);
        return r.ok ? say(200, { ok: "The ESV key works.", typed: !!(env.TYPED && env.TYPED_ALL), shelf: kept || "not working",
          lists: await env.LISTS?.getByName("all", { locationHint: "enam" }).count().catch(() => "not working") || "not set up" }) : say(502, { error: `Crossway answered ${r.status}. Check the key.` });
      }
      // TEMPORARY, for step 2 of the plan: how Crossway handles a whole page's passages in one request.
      // It gives times and counts, and verse numbers that came back wrong, never the words.
      const tried = pathname.match(/^\/try\/(full|plain|short)\/([a-z0-9-]{3,80})$/);
      if (tried) {
        if (!env.TYPED || !(await env.TYPED.limit({ key: "try" })).success) return say(429, { error: "Too many requests." });
        const { ok, data } = await pageData(tried[2]);
        return ok ? say(200, await tryWhole(/^\d+$/.test(searchParams.get("v") || "") ? { ...data, l: data.l.filter(([i]) => i === Number(searchParams.get("v"))) } : data, tried[1], env.ESV_API_KEY)) : say(404, { error: "No such reading." });
      }
      const checked = pathname.match(/^\/check\/([a-z0-9-]{3,80})$/)?.[1];
      if (checked) {
        const { ok, data } = await pageData(checked), got = ok && await keptReading(checked, data, shelfOf(env));
        return say(200, { kept: !!got, verses: ok ? data.v.length : 0, withWords: got ? got.verses.filter(v => v.text).length : 0, sections: got ? got.verses.filter(v => v.section).length : 0 });
      }
      if (request.headers.get("Origin") !== SITE) return say(403, { error: "This serves pericopal.app only." });
      if (pathname === "/text") {
        const { q, error } = typedQuery(searchParams.get("q"));
        if (error) return say(400, { error });
        // Crossway allows the whole site 60 lookups a minute and 5,000 a day. Without the limits set
        // in wrangler.jsonc, typed texts stay off.
        if (!env.TYPED || !env.TYPED_ALL) return say(503, { error: "Typed texts aren't set up yet." });
        const who = request.headers.get("CF-Connecting-IP") || "unknown";
        if (!(await env.TYPED.limit({ key: who })).success || !(await env.TYPED_ALL.limit({ key: "all" })).success)
          return say(429, { error: "Too many requests. Try again in a minute." });
        return answer(await askCrossway(q, env.ESV_API_KEY), say);
      }
      const page = pathname.match(/^\/p\/([a-z0-9-]{3,80})$/)?.[1];
      if (page) {
        // The reading itself is usually on the shelf, and then Crossway isn't asked and nothing is counted.
        const { ok, status, data } = await pageData(page), reading = !searchParams.has("v") && !searchParams.has("b"), shelf = shelfOf(env);
        if (!ok) return status === 404 ? say(404, { error: "No such reading." }) : say(502, { error: "The reading can't be looked up right now." });
        const kept = reading && await keptReading(page, data, shelf).catch(e => console.warn("The shelf didn't answer", e));
        if (kept) return say(200, kept);
        // Rate limits set in wrangler.jsonc, as for typed texts.
        if (!env.PARA || !env.PARA_ALL) return say(503, { error: "Parallel passages aren't set up yet." });
        const who = request.headers.get("CF-Connecting-IP") || "unknown";
        if (!(await env.PARA.limit({ key: who })).success || !(await env.PARA_ALL.limit({ key: "all" })).success)
          return say(429, { error: "Too many requests. Try again in a minute." });
        return reading ? freshReading(page, data, shelf, env.ESV_API_KEY, say) : parallels(data, searchParams, env.ESV_API_KEY, say);
      }
      const id = pathname.match(/^\/([a-z0-9]{8,20})$/)?.[1];
      if (!id) return say(404, { error: "No such reading." });

      // Everything on the shelf is one of Pericopal's readings, so a text that's there needs no looking up.
      const shelf = shelfOf(env), said = (searchParams.get("ref") || "").slice(0, 120);
      const kept = said && await shelf?.have(toQuery(said)).catch(e => console.warn("The shelf didn't answer", e));
      if (kept) return say(200, kept);

      const found = await fetch(RECORDS + id);
      if (found.status === 400 || found.status === 404) return say(404, { error: "No such reading." });
      if (!found.ok) return say(502, { error: "The reading can't be looked up right now." });
      const { name, description } = (await found.json()).value || {};
      if (!READING_NAME.test(name || "")) return say(404, { error: "No such reading." });

      const q = toQuery((description || "").split(" · ")[0]);
      try {
        if (shelf) { const { status, body } = await shelf.text(q); return say(status, body); }
      } catch (e) { console.warn("The shelf didn't answer", e); } // then ask Crossway directly
      return answer(await askCrossway(q, env.ESV_API_KEY), say);
    } catch (e) {
      return say(502, { error: "The text can't be loaded right now." });
    }
  }
};

// The one shelf for the whole site, near Michigan.
const shelfOf = env => env.SHELF?.getByName("esv", { locationHint: "enam" });

async function answer(r, say) {
  const { status, body } = await readAnswer(r);
  return say(status, body);
}

// ---- the reading on a parallel-passages or Book of Concord page, verse by verse ----
async function pageData(slug) {
  const r = await fetch(`${SITE}/parallels/${slug}/data.json`);
  return { ok: r.ok, status: r.status, data: r.ok ? await r.json() : null };
}
// The shelf's copy is the same text the main page shows, so sharing it takes no more room. It has no
// headings. Only readings longer than LONG need to know where the sections start, to zoom in by
// stretches (LIMIT in parallels.js), so for those the shelf also keeps the numbers of those verses.
const LONG = 20;
async function keptReading(slug, data, shelf) {
  if (!shelf) return null;
  const sections = data.v.length > LONG ? await shelf.sections(slug) : [];
  const body = sections && await shelf.have(toQuery(data.ref));
  return body ? cutUp(body, data, sections) : null;
}
function cutUp(body, data, sections) {
  const verses = byVerse(body.passages.map(p => p.text), data.v);
  for (const id of sections) { const v = verses[data.v.indexOf(id)]; if (v) v.section = true; }
  return { verses };
}
// Not kept yet: Crossway is asked, and the shelf keeps the answer if there's room.
async function freshReading(slug, data, shelf, key, say) {
  if (shelf) try {
    const sections = data.v.length > LONG ? await shelf.sections(slug) : [];
    if (sections) {
      const { status, body } = await shelf.text(toQuery(data.ref));
      return say(status, status === 200 ? cutUp(body, data, sections) : body);
    }
  } catch (e) { console.warn("The shelf didn't answer", e); } // then ask Crossway directly
  const r = await askCrossway(toQuery(data.ref), key, {
    "include-headings": "true", "include-heading-horizontal-lines": "true", "horizontal-line-length": "10"
  });
  if (!r.ok) return answer(r, say);
  const verses = byVerse((await r.json()).passages || [], data.v);
  if (data.v.length > LONG && verses.some(v => v.text))
    await shelf?.sections(slug, data.v.filter((_, i) => verses[i].section)).catch(e => console.warn("The sections weren't kept", e));
  return say(200, { verses });
}

// Parallel passages. Only what the site itself lists for a reading (parallels/<slug>/data.json)
// can be asked for. Crossway allows 500 verses, and half of any book, at a time.
async function parallels(data, query, key, say) {
  const number = name => /^\d{1,3}$/.test(query.get(name) || "") ? Number(query.get(name)) : null;
  const v = number("v"), b = number("b"), from = number("from") ?? 0, to = number("to") ?? data.v.length - 1;
  const wanted = data.l.filter(([i, o]) => v !== null ? i === v : o === b && i >= from && i <= to);
  if (!wanted.length) return say(404, { error: "No passages there." });

  // Count the verses of each book on the page, the reading's own among them, and stop at the limits.
  const onPage = new Map(), take = new Map(), omitted = [];
  const add = (o, id) => onPage.set(o, (onPage.get(o) || new Set()).add(id));
  for (const id of data.v) add(Math.floor(id / 1000000) - 1, id);
  let total = data.v.length;
  for (const [, o, a, z, n] of [...wanted].sort((x, y) => x[2] - y[2])) {
    const name = `${a}-${z}`;
    if (take.has(name)) continue;
    if (total + n > 500 || (onPage.get(o)?.size || 0) + n > data.half[o]) { omitted.push([a, z]); continue; }
    total += n;
    for (let k = 0; k < n; k++) add(o, `${name}+${k}`);
    take.set(name, [a, z]);
  }
  const asked = [...take.values()];
  if (!asked.length) return say(200, { passages: [], omitted });
  const r = await askCrossway(asked.map(([a, z]) => refOf(a, z)).join(";"), key);
  if (!r.ok) return answer(r, say);
  const got = await r.json();
  const passages = asked.map(([a, z], i) => {
    const at = got.parsed?.findIndex(([s, e]) => s <= a && a <= e) ?? -1;
    return { a, z, text: (got.passages?.[at >= 0 ? at : i] || "").trim() };
  });
  return say(200, { passages, omitted });
}

// TEMPORARY, with /try above.
const SHORT = "Gen|Ex|Lev|Num|Deut|Josh|Judg|Ruth|1 Sam|2 Sam|1 Kings|2 Kings|1 Chron|2 Chron|Ezra|Neh|Est|Job|Ps|Prov|Eccles|Song|Isa|Jer|Lam|Ezek|Dan|Hos|Joel|Amos|Obad|Jonah|Mic|Nah|Hab|Zeph|Hag|Zech|Mal|Matt|Mark|Luke|John|Acts|Rom|1 Cor|2 Cor|Gal|Eph|Phil|Col|1 Thess|2 Thess|1 Tim|2 Tim|Titus|Philem|Heb|James|1 Pet|2 Pet|1 John|2 John|3 John|Jude|Rev".split("|");
async function tryWhole(data, way, key) {
  const count = new Map(), take = new Map(), book = id => Math.floor(id / 1000000) - 1;
  let total = data.v.length;
  for (const id of data.v) count.set(book(id), (count.get(book(id)) || 0) + 1);
  for (const [, o, a, z, n] of data.l) {
    if (take.has(`${a}-${z}`) || total + n > 500 || (count.get(o) || 0) + n > data.half[o]) continue;
    total += n; count.set(o, (count.get(o) || 0) + n); take.set(`${a}-${z}`, [a, z, n]);
  }
  const asked = [...take.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const q = asked.map(([a, z]) => way === "short" ? refOf(a, z).replace(BOOKS[book(a)], SHORT[book(a)]) : refOf(a, z)).join(";");
  const params = new URLSearchParams({ "include-passage-references": "false", "include-headings": "false", "include-footnotes": "false",
    "include-verse-numbers": "true", "include-first-verse-numbers": "true", "include-short-copyright": "false", "indent-paragraphs": "0",
    "indent-poetry": "true", "indent-poetry-lines": "4", "indent-declares": "8", "indent-psalm-doxology": "4", "line-length": "0" });
  const address = `https://api.esv.org/v3/passage/text/?${params}&q=` + (way === "full" ? encodeURIComponent(q) : q.replace(/ /g, "+"));
  const began = Date.now(), r = await fetch(address, { headers: { Authorization: `Token ${key}` } }), first = Date.now() - began;
  const raw = await r.text(), ms = Date.now() - began, out = { way, status: r.status, address: address.length, asked: asked.length, verses: total - data.v.length, first, ms, size: raw.length };
  if (!r.ok) return { ...out, type: r.headers.get("Content-Type"), server: r.headers.get("Server") };
  const got = JSON.parse(raw), marks = (got.passages || []).map(t => (t.match(/\[\d+(?::\d+)?\]/g) || []).length);
  const same = (got.parsed || []).map(([s, e], i) => asked[i] && s === asked[i][0] && e === asked[i][1]);
  const where = new Set((got.parsed || []).map(([s, e]) => `${s}-${e}`));
  return { ...out, passages: got.passages?.length, parsed: got.parsed?.length, inOrder: same.filter(Boolean).length,
    notFound: asked.filter(([a, z]) => !where.has(`${a}-${z}`)).map(([a, z]) => `${a}-${z}`).slice(0, 20),
    empty: marks.filter(n => !n).length, otherCount: asked.filter(([, , n], i) => marks[i] !== n).map(([a, z, n]) => `${a}-${z}`).slice(0, 20) };
}

const BOOKS = "Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalm|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|");
export function refOf(a, z) {
  const c = id => Math.floor(id / 1000) % 1000, v = id => id % 1000;
  return `${BOOKS[Math.floor(a / 1000000) - 1]} ${c(a)}:${v(a)}` + (a === z ? "" : c(a) === c(z) ? `-${v(z)}` : `-${c(z)}:${v(z)}`);
}

// Crossway's text, cut into the reading's verses, noting which verse opens a section (a line of
// underscores sits above each heading) and which opens a paragraph.
export function byVerse(passages, ids) {
  const out = ids.map(() => ({ text: "", section: false, paragraph: false }));
  let i = -1, section = false;
  for (const passage of passages) {
    let heading = false, blank = true;
    for (const line of passage.replace(/\r/g, "").split("\n")) {
      if (/^_{3,}\s*$/.test(line)) { heading = section = true; continue; }
      if (!line.trim()) { blank = true; if (heading === "text") heading = false; else if (i >= 0 && out[i].text) out[i].text += "\n"; continue; }
      if (heading && !/\[\d+(?::\d+)?\]/.test(line)) { heading = "text"; continue; }
      heading = false;
      line.trim().split(/\[(\d+(?::\d+)?)\]\s*/).forEach((part, k) => {
        if (k % 2) {
          const n = Number(part.split(":").pop());
          let next = i + 1;
          while (next < ids.length && ids[next] % 1000 !== n) next++;
          if (next >= ids.length) return;
          i = next;
          Object.assign(out[i], { section, paragraph: blank });
          section = blank = false;
        } else if (part && i >= 0) {
          out[i].text += (out[i].text && !/\s$/.test(out[i].text) ? (k ? " " : "\n") : "") + part.trim();
          blank = false;
        }
      });
    }
  }
  for (const v of out) v.text = v.text.replace(/\n{2,}/g, "\n").trim();
  return out;
}

// One typed text: a book, then a chapter or verses, from two chapters at most. Crossway allows half
// a book at a time, so the shortest books get less.
const SHORT_BOOK = /^(joel|nah|hab|zep|hag|2 ?th|tit|2 ?pe?t)/i;
const ONE_CHAPTER = [[/^ob/i, 10], [/^(philem|phlm|phm)/i, 12], [/^2 ?jo?h?n/i, 6], [/^3 ?jo?h?n/i, 7], [/^jude?$/i, 12]];
export function typedQuery(typed) {
  const ref = (typed || "").replace(/[–—]/g, "-").replace(/\s+/g, " ").replace(/\s*([-:,])\s*/g, "$1").trim();
  const say = error => ({ error });
  const m = ref.length <= 60 && ref.match(/^((?:[1-3] ?)?[A-Za-z]+\.?(?: [A-Za-z]+){0,3}) (\d[\d:,-]*[a-d]?)$/);
  if (!m) return say("Type one text, such as Romans 8:28-39.");
  const book = m[1].replace(".", ""), parts = [];
  let chapter = null;
  for (const token of m[2].replace(/(\d)[a-d]\b/g, "$1").split(",").filter(Boolean)) {
    const t = token.match(/^(?:(\d{1,3}):)?(\d{1,3})(?:-(?:(\d{1,3}):)?(\d{1,3}))?$/);
    if (!t) return say("Type one text, such as Romans 8:28-39.");
    const [from, to] = [Number(t[2]), Number(t[4] || t[2])];
    if (t[1]) chapter = Number(t[1]);
    if (chapter === null) parts.push({ from: 1, to: 999, start: from, end: to, whole: true });      // "Psalm 23", "Ruth 1-2"
    else { const end = Number(t[3] || chapter); parts.push({ from, to, start: chapter, end }); chapter = end; }
  }
  const one = ONE_CHAPTER.find(([name]) => name.test(book));
  if (one) { // "Jude 20-25" gives verses, and "Jude 1:20-25" does too
    const count = parts.reduce((n, p) => n + (p.whole ? p.end - p.start : p.to - p.from) + 1, 0);
    if (count > one[1] || (parts[0].whole && ref.endsWith(" 1"))) return say(`${book} is so short that only ${one[1]} verses can be shown at a time.`);
    return { q: ref };
  }
  const chapters = Math.max(...parts.map(p => p.end)) - Math.min(...parts.map(p => p.start)) + 1;
  if (parts.some(p => p.end < p.start || (p.start === p.end && p.to < p.from))) return say("Check the numbers in that reference.");
  if (chapters > (SHORT_BOOK.test(book) ? 1 : 2)) return say(`That's too long to show at once. Try ${SHORT_BOOK.test(book) ? "one chapter" : "two chapters"} or less.`);
  return { q: ref };
}
