// The ESV text for pericopal.app.
// This holds Crossway's key so it never reaches a browser. It answers for Pericopal's own readings,
// by collection id, and for one text someone types into First impressions, a few times a minute.
//   GET /3n56vykjys722           ->  { "passages": [{ "ref": "Luke 2:40–52", "text": "[40] ..." }] }
//       ?ref=Luke+2:40-52            what the page thinks it says. If that's on the shelf, it's sent at once
//   GET /text?q=Romans+8:28-39   ->  the same, for a typed reference
//   GET /p/luke-2-40-52          ->  that reading verse by verse, for its parallel-passages page
//   GET /p/luke-2-40-52?v=0      ->  the passages linked to its first verse (?b=18 for one book), and as
//                                    many of the page's others as Crossway allows (&only for no others)
//   GET /list?service=2027-01-17+Epiphany+2  ->  that service's resources, saves and recommendations
//   POST /changed                ->  a page's heads-up that records changed: ["at://...", ...]
//   GET /check/luke-2-40-52      ->  whether that page's reading is on the shelf, without any Bible text
//       ?v=3                         how its linked passages come: how many, and how long it took
//   GET /                        ->  whether the key works, how full the shelf is, and how the lists are
//                                    doing, without any Bible text
// The readings people are using are kept on a shelf (shelf.js), within Crossway's limits. Nothing else
// is stored, and nothing about who asked. Crossway's terms: https://api.esv.org/

import { askCrossway, askPassages, bookOf, readAnswer, refOf, toQuery } from "./crossway.js";
export { Shelf } from "./shelf.js";
export { Lists } from "./lists.js";
// TEMPORARY, for step 3: whether requests from one object wait for each other. Nothing here asks Crossway.
import { WorkerEntrypoint } from "cloudflare:workers";
export class Apart extends WorkerEntrypoint {
  async slow() { const r = await fetch("https://httpbin.org/delay/4"); await r.text(); return r.status; }
}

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
      const way = pathname.match(/^\/try\/(direct|apart)$/)?.[1]; // TEMPORARY
      if (way) {
        if (!(await env.TYPED.limit({ key: "try" })).success) return say(429, { error: "Too many requests." });
        const began = Date.now();
        return say(200, { way, took: await Promise.all(Array.from({ length: 12 }, () => shelfOf(env).slow(way).then(x => [x, Date.now() - began], e => [String(e), Date.now() - began]))) });
      }
      const checked = pathname.match(/^\/check\/([a-z0-9-]{3,80})$/)?.[1];
      if (checked) {
        const { ok, data } = await pageData(checked);
        if (ok && (searchParams.has("v") || searchParams.has("b"))) {
          const began = Date.now(), { status, body } = await linkedPassages(checked, data, searchParams, env, request), sent = body.passages || [];
          const ends = p => (p.text.match(/\[\d+(?::\d+)?\]/g) || []).map(n => Number(n.slice(1, -1).split(":").pop()));
          return say(200, { status, milliseconds: Date.now() - began, passages: sent.length, withWords: sent.filter(p => p.text).length,
            rightVerses: sent.filter(p => ends(p)[0] === p.a % 1000 && ends(p).pop() === p.z % 1000).length, error: body.error });
        }
        const got = ok && await keptReading(checked, data, shelfOf(env));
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
        const { ok, status, data } = await pageData(page), shelf = shelfOf(env);
        if (!ok) return status === 404 ? say(404, { error: "No such reading." }) : say(502, { error: "The reading can't be looked up right now." });
        if (searchParams.has("v") || searchParams.has("b")) {
          const { status, body } = await linkedPassages(page, data, searchParams, env, request);
          return say(status, body);
        }
        // The reading itself is usually on the shelf, and then Crossway isn't asked and nothing is counted.
        const kept = await keptReading(page, data, shelf).catch(e => console.warn("The shelf didn't answer", e));
        if (kept) return say(200, kept);
        const no = await tooMany(env, request);
        return no ? say(no.status, no.body) : freshReading(page, data, shelf, env.ESV_API_KEY, say);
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

// Rate limits for the parallel-passages pages, set in wrangler.jsonc, as for typed texts.
async function tooMany(env, request) {
  if (!env.PARA || !env.PARA_ALL) return { status: 503, body: { error: "Parallel passages aren't set up yet." } };
  const who = request.headers.get("CF-Connecting-IP") || "unknown";
  if ((await env.PARA.limit({ key: who })).success && (await env.PARA_ALL.limit({ key: "all" })).success) return null;
  return { status: 429, body: { error: "Too many requests. Try again in a minute." } };
}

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

// ---- the passages linked to a reading ----
async function linkedPassages(slug, data, query, env, request) {
  const only = query.has("only"), { found, need, asked } = linkedTo(data, query, only), shelf = shelfOf(env);
  if (!asked.length) return found ? { status: 200, body: { passages: [] } } : { status: 404, body: { error: "No passages there." } };
  // What's on the shelf, or already on its way for someone else, is sent without asking Crossway, and isn't counted.
  const ask = more => shelf?.linked(slug, need, only, more).catch(e => console.warn("The shelf didn't answer", e));
  return await ask() || await tooMany(env, request) || await ask(asked) || await askPassages(asked, env.ESV_API_KEY);
}
// Parallel passages. Only what the site itself lists for a reading (parallels/<slug>/data.json)
// can be asked for. Crossway allows 500 verses, and half of any book, at a time, the reading's own among
// them. Most pages fit whole. On the others, what was picked comes first and then the verses nearest it.
// Gives { need, asked }: the names of the ones that were picked, and everything to ask for, each
// [first verse, last verse, how many].
const LONGEST = 3700; // characters in one question, so the address stays under 4,096
export function linkedTo(data, query, only) {
  const number = name => /^\d{1,3}$/.test(query.get(name) || "") ? Number(query.get(name)) : null;
  const v = number("v"), b = number("b"), from = v ?? number("from") ?? 0, to = v ?? number("to") ?? data.v.length - 1;
  const picked = ([i, o]) => i >= from && i <= to && (v !== null || o === b), away = ([i]) => Math.max(from - i, i - to, 0);
  const wanted = data.l.filter(picked), rest = only ? [] : data.l.filter(l => !picked(l)).sort((x, y) => away(x) - away(y));
  if (!wanted.length) return { found: 0, need: [], asked: [] };

  const count = new Map(), take = new Map(), add = (o, n) => count.set(o, (count.get(o) || 0) + n);
  for (const id of data.v) add(bookOf(id), 1);
  let total = data.v.length, long = 0;
  for (const [, o, a, z, n] of [...wanted.sort((x, y) => x[2] - y[2]), ...rest]) {
    const name = `${a}-${z}`, more = refOf(a, z).length + 1;
    if (take.has(name) || total + n > 500 || (count.get(o) || 0) + n > data.half[o] || long + more > LONGEST) continue;
    total += n;
    long += more;
    add(o, n);
    take.set(name, [a, z, n]);
  }
  return { found: wanted.length, need: [...new Set(wanted.map(([, , a, z]) => `${a}-${z}`))].filter(name => take.has(name)),
    asked: [...take.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1]) };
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
