// Asking Crossway for the ESV, and reading what comes back. Crossway's terms: https://api.esv.org/

import { WorkerEntrypoint } from "cloudflare:workers";

// What the shelf sends its questions through (shelf.js counts them first). It can't send them itself: a
// Durable Object can have only six requests waiting at a time, for everybody together (measured Jan 1,
// 2027), and Crossway can take 18 seconds over one. From here, each goes on its own. Only this Worker
// can call it.
export class Crossway extends WorkerEntrypoint {
  text(q, more) { return askCrossway(q, this.env.ESV_API_KEY, more).then(readAnswer); }
  passages(asked) { return askPassages(asked, this.env.ESV_API_KEY); }
}

// Crossway refuses an address of 4,300 characters (tried Jan 1, 2027; 3,965 was fine), and asking for a
// whole page of linked passages comes close. So ":" and ";" aren't spelled out as %3A and %3B.
export function askCrossway(q, key, more) {
  const params = new URLSearchParams({
    "include-passage-references": "false", "include-headings": "false", "include-footnotes": "false",
    "include-verse-numbers": "true", "include-first-verse-numbers": "true",
    "include-short-copyright": "false", // the page shows (ESV), the link and the notice itself
    "indent-paragraphs": "0", "indent-poetry": "true", "indent-poetry-lines": "4",
    "indent-declares": "8", "indent-psalm-doxology": "4", "line-length": "0", ...more
  });
  const plain = encodeURIComponent(q).replace(/%3A/g, ":").replace(/%3B/g, ";").replace(/%2C/g, ",").replace(/%20/g, "+");
  return fetch(`https://api.esv.org/v3/passage/text/?${params}&q=${plain}`, { headers: { Authorization: `Token ${key}` } });
}

// What a page gets when Crossway can't be asked. It then shows links to ESV.org in place of the words.
export const BUSY = { status: 429, body: { error: "The words can't be shown right now." } };
export const NO_ANSWER = { status: 502, body: { error: "The text can't be loaded right now." } };

// Crossway's answer as the page wants it: { status, body }. With a text comes how many of its verses
// are from each book, which the shelf counts by, or null if that can't be told.
export async function readAnswer(r) {
  if (r.status === 429) return { ...BUSY, wait: Number(r.headers.get("Retry-After")) || 30 }; // seconds
  if (!r.ok) return NO_ANSWER;
  const got = await r.json();
  if (!got.passages?.length) return { status: 404, body: { error: "No text found for that reference." } };
  return { status: 200, books: versesByBook(got),
    body: { passages: got.passages.map((text, i) => ({ ref: got.passage_meta?.[i]?.canonical || "", text })) } };
}
// Verse ids run book, chapter, verse: 42002040 is Luke 2:40. Books are numbered from 0 here.
export function versesByBook({ passages, passage_meta, parsed }) {
  const books = {};
  for (const [i, text] of passages.entries()) {
    const id = passage_meta?.[i]?.chapter_start?.[0] ?? parsed?.[i]?.[0], n = (text.match(/\[\d+(?::\d+)?\]/g) || []).length;
    if (!id || !n) return null;
    const book = bookOf(id);
    books[book] = (books[book] || 0) + n;
  }
  return books;
}

// Many passages at once, for a parallel-passages page. Each is [first verse, last verse], and one can
// sit inside another, so every answer is matched to its own two ends.
async function askPassages(asked, key) {
  const r = await askCrossway(asked.map(([a, z]) => refOf(a, z)).join(";"), key);
  if (!r.ok) return readAnswer(r);
  const { passages = [], parsed = [] } = await r.json();
  const at = new Map(parsed.map(([a, z], i) => [`${a}-${z}`, i])), inStep = passages.length === asked.length;
  return { status: 200, body: { passages: asked.map(([a, z], i) => ({ a, z, text: (passages[at.get(`${a}-${z}`) ?? (inStep ? i : -1)] || "").trim() })) } };
}
// The ESV's own abbreviations, without the periods. Crossway reads them, and they keep the address short.
const BOOKS = "Gen|Ex|Lev|Num|Deut|Josh|Judg|Ruth|1 Sam|2 Sam|1 Kings|2 Kings|1 Chron|2 Chron|Ezra|Neh|Est|Job|Ps|Prov|Eccles|Song|Isa|Jer|Lam|Ezek|Dan|Hos|Joel|Amos|Obad|Jonah|Mic|Nah|Hab|Zeph|Hag|Zech|Mal|Matt|Mark|Luke|John|Acts|Rom|1 Cor|2 Cor|Gal|Eph|Phil|Col|1 Thess|2 Thess|1 Tim|2 Tim|Titus|Philem|Heb|James|1 Pet|2 Pet|1 John|2 John|3 John|Jude|Rev".split("|");
export const bookOf = id => Math.floor(id / 1000000) - 1;
export function refOf(a, z) {
  const c = id => Math.floor(id / 1000) % 1000, v = id => id % 1000;
  return `${BOOKS[bookOf(a)]} ${c(a)}:${v(a)}` + (a === z ? "" : c(a) === c(z) ? `-${v(z)}` : `-${c(z)}:${v(z)}`);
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
