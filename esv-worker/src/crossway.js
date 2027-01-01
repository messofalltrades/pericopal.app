// Asking Crossway for the ESV, and reading what comes back. Crossway's terms: https://api.esv.org/

export function askCrossway(q, key, more = {}) {
  const params = new URLSearchParams({
    q, "include-passage-references": "false", "include-headings": "false", "include-footnotes": "false",
    "include-verse-numbers": "true", "include-first-verse-numbers": "true",
    "include-short-copyright": "false", // the page shows (ESV), the link and the notice itself
    "indent-paragraphs": "0", "indent-poetry": "true", "indent-poetry-lines": "4",
    "indent-declares": "8", "indent-psalm-doxology": "4", "line-length": "0", ...more
  });
  return fetch(`https://api.esv.org/v3/passage/text/?${params}`, { headers: { Authorization: `Token ${key}` } });
}

// Crossway's answer as the page wants it: { status, body }. With a text comes how many of its verses
// are from each book, which the shelf counts by, or null if that can't be told.
export async function readAnswer(r) {
  if (r.status === 429) return { status: 429, body: { error: "Too many requests. Try again in a minute." } };
  if (!r.ok) return { status: 502, body: { error: "The text can't be loaded right now." } };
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
    const book = Math.floor(id / 1000000) - 1;
    books[book] = (books[book] || 0) + n;
  }
  return books;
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
