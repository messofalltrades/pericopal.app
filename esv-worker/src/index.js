// The ESV text for pericopal.app.
// This holds Crossway's key so it never reaches a browser, and answers only for Pericopal's own
// readings, by collection id, so nobody can use it to fetch other passages.
//   GET /3n56vykjys722  ->  { "passages": [{ "ref": "Luke 2:40–52", "text": "[40] ..." }] }
//   GET /               ->  whether the key works, without any Bible text
// Nothing is stored or logged. Crossway's terms: https://api.esv.org/

const SITE = "https://pericopal.app";
const RECORDS = "https://brittlegill.us-west.host.bsky.network/xrpc/com.atproto.repo.getRecord" +
  "?repo=did:plc:try6z4oskna2c5b6t3prmayd&collection=network.cosmik.collection&rkey=";
const READING_NAME = /^(OT|R1|Ps|Ep|Go)(?: Alt)? \d{4}-\d{2}-\d{2} /;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const say = (status, body) => Response.json(body, { status, headers: {
      "Access-Control-Allow-Origin": SITE, "Cache-Control": "no-store", "Vary": "Origin", "X-Content-Type-Options": "nosniff"
    } });
    try {
      if (request.method !== "GET") return say(405, { error: "Only GET is supported." });
      if (!env.ESV_API_KEY) return say(503, { error: "The ESV key hasn't been added yet." });
      if (pathname === "/") {
        const r = await askCrossway("John 11:35", env.ESV_API_KEY);
        return r.ok ? say(200, { ok: "The ESV key works." }) : say(502, { error: `Crossway answered ${r.status}. Check the key.` });
      }
      if (request.headers.get("Origin") !== SITE) return say(403, { error: "This serves pericopal.app only." });
      const id = pathname.match(/^\/([a-z0-9]{8,20})$/)?.[1];
      if (!id) return say(404, { error: "No such reading." });

      const found = await fetch(RECORDS + id);
      if (found.status === 400 || found.status === 404) return say(404, { error: "No such reading." });
      if (!found.ok) return say(502, { error: "The reading can't be looked up right now." });
      const { name, description } = (await found.json()).value || {};
      if (!READING_NAME.test(name || "")) return say(404, { error: "No such reading." });

      const r = await askCrossway(toQuery((description || "").split(" · ")[0]), env.ESV_API_KEY);
      if (r.status === 429) return say(429, { error: "Too many requests. Try again in a minute." });
      if (!r.ok) return say(502, { error: "The text can't be loaded right now." });
      const got = await r.json();
      if (!got.passages?.length) return say(404, { error: "No text for this reading." });
      return say(200, { passages: got.passages.map((text, i) => ({ ref: got.passage_meta?.[i]?.canonical || "", text })) });
    } catch (e) {
      return say(502, { error: "The text can't be loaded right now." });
    }
  }
};

function askCrossway(q, key) {
  const params = new URLSearchParams({
    q, "include-passage-references": "false", "include-headings": "false", "include-footnotes": "false",
    "include-verse-numbers": "true", "include-first-verse-numbers": "true",
    "include-short-copyright": "false", // the page shows (ESV), the link and the notice itself
    "indent-paragraphs": "0", "indent-poetry": "true", "indent-poetry-lines": "4",
    "indent-declares": "8", "indent-psalm-doxology": "4", "line-length": "0"
  });
  return fetch(`https://api.esv.org/v3/passage/text/?${params}`, { headers: { Authorization: `Token ${key}` } });
}

// Lectionary references say more than Crossway's search understands. Optional verses are
// included, half verses become whole ones, and "or" gives both texts:
//   "Isaiah 30:(8-14) 15-17"  -> "Isaiah 30:8-17"
//   "Romans 8:31b-39"         -> "Romans 8:31-39"
//   "Mark 2:23-28 (3:1-6)"    -> "Mark 2:23-28;Mark 3:1-6"
export function toQuery(reference) {
  return reference.replace(/[–—]/g, "-").split(/\s+or\s+/i).map(oneBook).join(";");
}
function oneBook(ref) {
  const m = ref.trim().match(/^((?:[1-3] )?[A-Za-z][A-Za-z ]*?) (\d.*)$/);
  if (!m || !m[2].includes(":")) return ref.trim(); // "Psalm 29", "Jude 20-25"
  const [, book, rest] = m, parts = [];
  let chapter = null;
  for (const token of rest.replace(/(\d)[a-d]\b/g, "$1").split(/[\s,;()]+/).filter(Boolean)) {
    const t = token.match(/^(?:(\d+):)?(?:(\d+)(?:-(?:(\d+):)?(\d+))?)?$/);
    if (!t) return ref.trim();
    if (t[1]) chapter = Number(t[1]);
    if (!t[2]) continue; // "30:" on its own, before "(8-14)"
    const from = Number(t[2]), endChapter = Number(t[3] || chapter), to = Number(t[4] || t[2]);
    const last = parts[parts.length - 1];
    if (last && last.endChapter === chapter && from === last.to + 1) Object.assign(last, { endChapter, to });
    else parts.push({ chapter, from, endChapter, to });
    chapter = endChapter;
  }
  return parts.map(p => `${book} ${p.chapter}:${p.from}` +
    (p.endChapter !== p.chapter ? `-${p.endChapter}:${p.to}` : p.to !== p.from ? `-${p.to}` : "")).join(";");
}
