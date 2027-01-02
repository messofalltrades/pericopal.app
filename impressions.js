// First impressions: nine questions a preacher answers about a text before opening any resources.
// The answers stay in this browser until the person copies, exports or posts them. Posting puts a
// site.standard.document in their own account, in Leaflet's format, and Leaflet shows it.
// Nothing here suggests an answer.

const STORE = "pericopal-impressions";
const DOC = "site.standard.document", PUB = "site.standard.publication";
const GROUPS = ["First impressions", "Questions about the text"]; // above each question
const HEADS = ["My First Impressions", "Questions About the Text"]; // on the finished page
// From Joel's First Impressions for Biblical Reading. The first five go under the first heading.
export const QUESTIONS = [
  "What main ideas remain in your mind after hearing the text out loud?",
  "What are the main images?",
  "What life experiences does the text evoke for you?",
  "What other scriptural passages come to mind?",
  "What in this text connects directly to the people God has entrusted to your care?",
  "What ideas or images are hard to understand?",
  "What ideas are hard to put into practice?",
  "What cultural beliefs, habits, and values does the text contradict or challenge?",
  "What do you want to know about the text, its author, its setting? Why?"
];
const groupOf = i => i < 5 ? 0 : 1;
const CREDIT = "Scripture quotations marked “ESV” are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved.";

// ---- the Bible text, as pieces that can be underlined ----
// Crossway's plain text: a blank line between paragraphs, "[41]" before a verse, and lines of
// poetry each on their own line, set in by four spaces a level. Every word is kept as sent.
// A verse is named by its place in the text ("0.3"), so the names hold when the text is loaded again.
export function parseText(passages) {
  return passages.map(({ ref, text }, p) => {
    let v = -1;
    const blocks = [];
    for (const block of text.replace(/\r/g, "").split(/\n[ \t]*\n/)) {
      const lines = block.split("\n").filter(l => l.trim());
      if (!lines.length) continue;
      const depth = lines.map(l => l.match(/^ */)[0].length), poem = lines.length > 1 || depth[0] >= 4;
      blocks.push({ poem, lines: lines.map((l, i) => {
        const bits = [];
        l.trim().split(/\[(\d+(?::\d+)?)\]\s*/).forEach((x, j) => {
          if (j % 2) { v++; bits.push({ n: x, v: `${p}.${v}`, text: "" }); }
          else if (x) { if (j) bits[bits.length - 1].text = x.trim(); else bits.push({ v: v < 0 ? null : `${p}.${v}`, text: x.trim() }); }
        });
        return { depth: poem ? Math.min(3, Math.max(0, Math.round(depth[i] / 4) - 1)) : 0, bits };
      }) });
    }
    return { ref, blocks };
  });
}

// ---- the finished page, as plain data that every format is made from ----
const paras = s => (s || "").split(/\n+/).map(x => x.trim()).filter(Boolean);
// Words between *asterisks* are italic, as they are in a text message or a Markdown note. "2 * 3 * 4"
// and "**" stay as typed. Plain text and Markdown keep the asterisks.
export function italics(s) {
  const out = [];
  let at = 0;
  for (const m of s.matchAll(/\*(?=[^\s*])([^*\n]*[^\s*])\*/g)) {
    const end = m.index + m[0].length, touches = /[\p{L}\p{N}*]/u;
    if (touches.test(s[m.index - 1] || "") || touches.test(s[end] || "")) continue;
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    out.push({ text: m[1], italic: true });
    at = end;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  return out;
}
export const titleOf = e => (e.title || "").trim() || `First Impressions on ${e.ref}`;
// Whose words these are: what the person typed, or else their handle once they're signed in.
let handle = "";
const byOf = e => (e.by ?? (store().by || (handle ? `@${handle}` : ""))).trim();
// The author when a post is shared on Pericopal. A name left blank becomes the handle, which the row shows anyway.
const signedBy = e => byOf(e) || (handle ? `@${handle}` : "");
// The day they were written, which is when these were anyone's first impressions, and the service
// they were for if they started from one. People come back to the same text years apart.
const startOf = e => e.created || e.updated || Date.now();
const longDate = ms => new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
const whenOf = e => longDate(startOf(e)) + (e.base ? ` · for ${e.base.slice(11)}` : "");
// The line under a post's title, worded the way Joel words his own posts. The person can change it,
// or clear it to leave it off. "Christmas 2" is written out as "the second Sunday after Christmas".
const KIND = { OT: "the Old Testament text", R1: "the first reading", Ps: "the psalm", Ep: "the epistle text", Go: "the Gospel text" };
const NTH = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" ");
const SEASON = { Advent: "of Advent", Christmas: "after Christmas", Epiphany: "after the Epiphany", Lent: "in Lent", Easter: "of Easter", Pentecost: "after Pentecost" };
export function serviceInWords(base) {
  const day = base.slice(11), [, season, n] = day.match(/^([A-Z][a-z]+) (\d{1,2})$/) || [], [y, m, d] = base.slice(0, 10).split("-").map(Number);
  const nth = n > 20 ? NTH[n - 21] && `twenty-${NTH[n - 21]}` : NTH[n - 1];
  const name = SEASON[season] && nth ? `the ${nth} Sunday ${SEASON[season]}`
    : /^(Ascension|Baptism|Day of|Last Sunday|Martyrdom|Sunday of|Transfiguration)\b/.test(day) ? `the ${day}` : day;
  return `${name}, ${new Date(y, m - 1, d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`;
}
export const subtitleOf = e => (e.subtitle ?? `This is the beginning step of my sermon work on ${KIND[e.code] || e.ref}${e.base ? ` for ${serviceInWords(e.base)}` : ""}.`).trim();
export function outline(entry, text, esv) {
  const sections = [0, 1].map(g => ({
    head: (entry.heads?.[g] || "").trim() || HEADS[g],
    items: QUESTIONS.map((q, i) => ({ q, i, paras: paras(entry.answers[i]) })).filter(x => groupOf(x.i) === g && x.paras.length)
  })).filter(s => s.items.length);
  for (const x of entry.extra || []) {
    const body = paras(x.body), head = (x.title || "").trim();
    if (body.length || head) sections.push({ head, items: [{ q: null, paras: body }] });
  }
  return { title: titleOf(entry), subtitle: subtitleOf(entry), line: [byOf(entry) && `By ${byOf(entry)}`, whenOf(entry)].filter(Boolean).join(" · "), text: text || [], marks: new Set(entry.marks || []), esv, sections };
}

const SMALL = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const raised = n => [...n].map(c => SMALL[c] || (c === ":" ? "˸" : c)).join("");
const html = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function toHtml(o) {
  const bit = b => (b.n ? `<sup>${b.n}</sup>&nbsp;` : "") + (o.marks.has(b.v) ? `<u>${html(b.text)}</u>` : html(b.text));
  const line = l => "&nbsp;".repeat(l.depth * 4) + l.bits.map(bit).join(" ");
  let out = `<h1>${html(o.title)}</h1><p>${html(o.line)}</p>`;
  for (const p of o.text) {
    if (o.text.length > 1) out += `<p><b>${html(p.ref)}</b></p>`;
    for (const b of p.blocks) out += `<p>${b.lines.map(line).join("<br>")}</p>`;
  }
  if (o.esv) out += `<p>(ESV) <a href="https://www.esv.org/">www.esv.org</a></p>`;
  for (const s of o.sections) {
    if (s.head) out += `<h2>${html(s.head)}</h2>`;
    for (const x of s.items) out += (x.q ? `<h3>${html(x.q)}</h3>` : "") + x.paras.map(t => `<p>${italics(t).map(w => w.italic ? `<em>${html(w.text)}</em>` : html(w.text)).join("")}</p>`).join("");
  }
  if (o.esv) out += `<p><small>${html(CREDIT)}</small></p>`;
  return out;
}
export function toText(o, md) {
  const mark = t => md ? `<u>${t}</u>` : `_${t}_`, h = (n, t) => md ? `${"#".repeat(n)} ${t}` : t;
  const bit = b => (b.n ? `${raised(b.n)} ` : "") + (o.marks.has(b.v) && b.text ? mark(b.text) : b.text);
  const quote = lines => md ? lines.map((l, i) => `> ${l}${i < lines.length - 1 ? "  " : ""}`).join("\n") : lines.join("\n");
  const out = [h(1, o.title), o.line];
  for (const p of o.text) {
    if (o.text.length > 1) out.push(md ? `**${p.ref}**` : p.ref);
    const blocks = p.blocks.map(b => quote(b.lines.map(l => (md ? "&emsp;" : "    ").repeat(l.depth) + l.bits.map(bit).join(" "))));
    out.push(md ? blocks.join("\n>\n") : blocks.join("\n\n"));
  }
  if (o.esv) out.push(md ? "(ESV) [www.esv.org](https://www.esv.org/)" : "(ESV) www.esv.org");
  for (const s of o.sections) {
    if (s.head) out.push(md ? h(2, s.head) : s.head.toUpperCase());
    for (const x of s.items) { if (x.q) out.push(h(3, x.q)); out.push(...x.paras); }
  }
  if (o.esv) out.push(CREDIT);
  return out.join("\n\n") + "\n";
}

// Leaflet's own format: a list of blocks, with styling given by byte positions.
const bytes = s => new TextEncoder().encode(s).length;
export function toLeaflet(o) {
  const F = "pub.leaflet.richtext.facet", blocks = [];
  const add = block => blocks.push({ $type: "pub.leaflet.pages.linearDocument#block", block });
  const text = (plaintext, facets, more) => add({ $type: "pub.leaflet.blocks.text", plaintext, ...(facets?.length ? { facets } : {}), ...more });
  const header = (level, plaintext) => add({ $type: "pub.leaflet.blocks.header", level, plaintext });
  const facet = (byteStart, byteEnd, ...features) => ({ $type: F, index: { $type: `${F}#byteSlice`, byteStart, byteEnd }, features });
  for (const p of o.text) {
    if (o.text.length > 1) text(p.ref, [facet(0, bytes(p.ref), { $type: `${F}#bold` })]);
    for (const b of p.blocks) {
      let s = "";
      const facets = [];
      b.lines.forEach((l, i) => {
        s += (i ? "\n" : "") + "\u2003".repeat(l.depth);
        let run = null; // one highlight runs through verses marked side by side, numbers included
        l.bits.forEach((x, j) => {
          s += (j ? " " : "") + (x.n ? `${raised(x.n)}\u00a0` : "");
          const from = bytes(s);
          s += x.text;
          if (!x.text) return;
          if (!o.marks.has(x.v)) run = null;
          else if (run) run.index.byteEnd = bytes(s);
          else facets.push(run = facet(from, bytes(s), { $type: `${F}#highlight` }));
        });
      });
      add({ $type: "pub.leaflet.blocks.blockquote", plaintext: s, ...(facets.length ? { facets } : {}) });
    }
  }
  if (o.esv) text("(ESV) www.esv.org", [facet(6, 17, { $type: `${F}#link`, uri: "https://www.esv.org/" })], { textSize: "small" });
  const words = t => {
    let s = "";
    const facets = [];
    for (const w of italics(t)) {
      const from = bytes(s);
      s += w.text;
      if (w.italic) facets.push(facet(from, bytes(s), { $type: `${F}#italic` }));
    }
    text(s, facets);
  };
  for (const s of o.sections) {
    if (s.head) header(2, s.head);
    for (const x of s.items) { if (x.q) header(3, x.q); x.paras.forEach(words); }
  }
  if (o.esv) text(CREDIT, null, { textSize: "small" });
  return { $type: "pub.leaflet.content", pages: [{ $type: "pub.leaflet.pages.linearDocument", blocks }] };
}

// Record names that sort by time, as the network expects.
let lastTid = 0;
export function newTid() {
  const A = "234567abcdefghijklmnopqrstuvwxyz";
  lastTid = Math.max(lastTid + 1, Date.now() * 1000);
  let n = (BigInt(lastTid) << 10n) | BigInt(Math.floor(Math.random() * 1024)), out = "";
  for (let i = 0; i < 13; i++) { out = A[Number(n & 31n)] + out; n >>= 5n; }
  return out;
}

// ---- what's kept in this browser ----
let memory = null;
function store() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(STORE)); } catch (e) {}
  s ||= memory || {};
  return { off: !!s.off, hidden: s.hidden || {}, entries: s.entries || {}, place: s.place || null, by: s.by || "" };
}
function change(work) {
  const s = store();
  work(s);
  memory = s;
  try { localStorage.setItem(STORE, JSON.stringify(s)); } catch (e) {}
}
const answered = e => QUESTIONS.filter((q, i) => (e?.answers?.[i] || "").trim()).length;
const begun = e => !!e && (answered(e) > 0 || e.marks?.length > 0 || e.extra?.length > 0);
// A typed text is filed under what the person typed, and shown the way Crossway writes it.
// When someone starts over on the same text, the earlier one gets a mark and is kept.
const keyOf = t => t.rkey ? `c:${t.rkey}` : `t:${plainRef(t.typed || t.ref)}${t.mark ? `~${t.mark}` : ""}`;
const plainRef = r => r.toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ").replace(/\s*([-:,])\s*/g, "$1").trim();
const addressOf = (t, page) => `#fi/${t.rkey || `t/${encodeURIComponent(t.typed || t.ref)}${t.mark ? `~${t.mark}` : ""}`}${page ? `/${page}` : ""}`;
export const ADDRESS = /^#fi(\/([a-z0-9]{8,20}|s\/[A-Za-z0-9]{1,60}|t\/[A-Za-z0-9%.,:()-]{1,150}(?:~[a-z0-9]{6,12})?)(\/(page|post))?)?$/;

// "Luke 2:40-52" as a book and runs of verses, so the same text can be found again when it's written a
// little differently, or a few verses longer.
export function versesOf(ref) {
  const m = plainRef(ref).replace(/[().]/g, " ").replace(/\s+/g, " ").trim().match(/^((?:[1-3] ?)?[a-z][a-z ]*?) (\d.*)$/);
  if (!m) return null;
  const runs = [], whole = !m[2].includes(":"), at = (c, v) => c * 1000 + v;
  let c = 0;
  for (const part of m[2].split(/[,;\s]+/)) {
    const x = part.match(/^(?:(\d+):)?(\d+)[a-d]?(?:-(?:(\d+):)?(\d+)[a-d]?)?$/);
    if (!x) { if (/^[a-z]/.test(part) && part !== "or") break; else continue; }
    const [a, b] = [Number(x[2]), Number(x[4] || x[2])];
    if (whole) { runs.push([at(a, 0), at(b, 999)]); continue; }
    if (x[1]) c = Number(x[1]);
    const from = at(c, a);
    if (x[3]) c = Number(x[3]);
    runs.push([from, at(c, b)]);
  }
  return runs.length ? { book: m[1].replace(/ /g, "").replace(/^psalms$/, "psalm"), runs } : null;
}
export function sameText(a, b) {
  const x = versesOf(a), y = versesOf(b);
  if (!x || !y) return plainRef(a) === plainRef(b);
  const near = x.book === y.book || (Math.min(x.book.length, y.book.length) > 2 && (x.book.startsWith(y.book) || y.book.startsWith(x.book)));
  return near && x.runs.some(p => y.runs.some(q => p[0] <= q[1] && q[0] <= p[1]));
}

// Whether a title names this very text, wherever it is in the title and however it's punctuated:
// "First Impressions on Luke 2:40-52" or "Luke 2:40–52: my first impressions". Optional verses can
// be in or out. Verses that only overlap don't count: Mark 1:1-8 and Mark 1:4-11 are weeks apart.
export function titleNames(title, ref) {
  const verses = text => {
    const v = versesOf(text), out = [];
    for (const [a, b] of (v?.runs || []).sort((x, y) => x[0] - y[0])) {
      const last = out[out.length - 1];
      if (last && (a <= last[1] + 1 || a === (Math.floor(last[1] / 1000) + 1) * 1000 + 1)) last[1] = Math.max(last[1], b); // it goes straight on
      else out.push([a, b]);
    }
    return out.length ? { book: v.book, key: out.join(" ") } : null;
  };
  const want = [ref, ref.replace(/\([^)]*\)/g, " ")].map(verses).filter(Boolean);
  const flat = title.toLowerCase().replace(/[–—]/g, "-").replace(/\b20\d\d\b/g, "|").replace(/\s+/g, " "); // a year isn't a verse
  if (!want.length) return plainRef(title).includes(plainRef(ref));
  // A dash with spaces around it usually divides a title, but it can be a range too: "2:40 - 52".
  return [flat.replace(/ -+ |: /g, "|"), flat.replace(/ - (?=\d)/g, "-").replace(/ -+ |: /g, "|")].some(t =>
    [...t.matchAll(/[a-z0-9]+/g)].some(({ index: i }) => {
      if (/^[a-z]/.test(t[i]) && /(^|\D)[1-3] ?$/.test(t.slice(0, i))) return false; // the "John" in "1 John"
      const has = verses(t.slice(i).split("|")[0]);
      return !!has && want.some(w => w.key === has.key && (w.book === has.book || (has.book.length > 2 && w.book.startsWith(has.book))));
    }));
}

export function impressions(site) {
  const { $, el, button, link, toast, icon } = site;
  const say = text => { $("live").textContent = ""; requestAnimationFrame(() => { $("live").textContent = text; }); };
  const box = $("fi"), down = '<path d="M6 9.5l6 6 6-6"/>', forward = '<path d="M9.5 6l6 6-6 6"/>';
  const svg = d => { const s = el("span", "ic"); s.innerHTML = icon(d); return s; };
  const entryOf = t => store().entries[keyOf(t)];

  // ---- who can see it ----
  const LOCK = '<path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>', GLOBE = '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.6 5.2 3.6 8.5s-1 6.1-3.6 8.5c-2.6-2.4-3.6-5.2-3.6-8.5s1-6.1 3.6-8.5z"/>';
  const PEOPLE = '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.8 13.9c2 .8 3.2 2.6 3.2 5.1"/>';
  function who(picture, ...words) {
    const s = el("span", picture === LOCK ? "fiwho" : "fiwho pub");
    s.append(svg(picture), " ");
    s.append(...words);
    return s;
  }
  const isShared = (reading, url) => !!reading?.rkey && !!url && site.hasLink(reading.rkey, url);
  // A line for each: only them, or anyone on Leaflet, and then whoever opens this reading on Pericopal.
  function audience(url, where, reading) {
    if (!url) return [who(LOCK, "Private, only you can see this")];
    return [who(GLOBE, `Public on ${where}`), ...(isShared(reading, url) ? [who(PEOPLE, "Shared on Pericopal")] : [])];
  }

  // ---- which sermon they belong to ----
  // First impressions go with a sermon: the text chosen for a service in My sermons. A sermon on one
  // of the service's readings is filed under that reading. One on another text is filed under the
  // text and the service's date, so the same text years later is a new one.
  const stamp = date => date.replace(/-/g, "");
  const idOf = (date, ref) => `${date} ${plainRef(ref)}`; // what Hide remembers
  function ofSermon(s) {
    const ref = s.text && plainRef(s.text), season = 120 * 864e5;
    if (!ref) return null;
    return Object.values(store().entries).filter(e => begun(e) && [e.ref, e.typed || ""].some(r => plainRef(r) === ref) &&
      (e.base ? e.base.slice(0, 10) === s.date : Math.abs(Date.parse(s.date) - startOf(e)) <= season)) // no service on it: from before they were tied to sermons
      .sort((a, b) => Number(b.done) - Number(a.done) || b.updated - a.updated)[0] || null;
  }
  const noteFor = s => { const e = ofSermon(s); return !e ? "" : e.post ? "First impressions posted" : e.done ? "First impressions recorded" : "First impressions started"; };

  // ---- earlier ones on the same text ----
  // The ones in this browser, and the posts in the person's own account with "first impressions" and
  // the text in the title, whether they wrote them here or in Leaflet.
  let posts = null; // { did, list, ready }
  let looked = null; // whose posts have been looked for, found or not
  function loadPosts() {
    const me = site.me();
    if (!me) return Promise.resolve();
    if (posts?.did === me.did) return posts.ready;
    const mine = posts = { did: me.did, list: [] };
    return mine.ready = Promise.all([site.listRecords(me.pds, me.did, DOC, { fresh: true }), site.listRecords(me.pds, me.did, PUB, { fresh: true })]).then(([docs, pubs]) => {
      const at = new Map(pubs.map(p => [p.uri, p.value || {}]));
      mine.list = docs.flatMap(({ uri, value: v }) => {
        // A title that starts "First Impressions on" is all text after that. In any other, `ref` is empty and titleNames finds it.
        if (!/first\s+impressions/i.test(v?.title || "")) return [];
        const said = v.title.match(/^\s*first impressions (?:on|of|for):? (.+)$/i)?.[1] || "", ref = versesOf(said) ? said : "", pub = at.get(v?.site), base = pub?.url || (/^https:/.test(v?.site) ? v.site : null);
        if (!base || !v.publishedAt) return [];
        try {
          const url = new URL(base.replace(/\/+$/, "") + (v.path || ""));
          return url.protocol !== "https:" ? [] : [{ uri, title: v.title.trim(), ref: ref.trim(), when: Date.parse(v.publishedAt), url: url.href, source: pub?.name || "Leaflet",
            where: /(^|\.)leaflet\.pub$/.test(url.hostname) || (pub && byLeaflet(pub)) ? "Leaflet" : url.hostname }];
        } catch (e) { return []; }
      });
    }).catch(e => { console.warn("Earlier posts can't be loaded right now", e); if (posts === mine) posts = null; })
      .then(() => { looked = me.did; });
  }
  // Posted already, from any device: the post is within 8 weeks of the day they're preaching it.
  // The same text three years on is a new one.
  const posted = (ref, date) => !!site.me() && posts?.did === site.me().did &&
    posts.list.some(p => titleNames(p.title, ref) && Math.abs(p.when - Date.parse(date)) <= 56 * 864e5);
  const looking = () => !!site.me() && looked !== site.me().did;
  // `own` is the one they're looking at, or the one behind the sermon. Newest first.
  function earlierOn(ref, own, before) {
    const kept = Object.values(store().entries).filter(e => begun(e) && (!own || keyOf(e) !== keyOf(own)));
    const uris = new Set([...kept, own].map(e => e?.post?.uri).filter(Boolean));
    return [...kept.filter(e => sameText(e.ref, ref)).map(asRow),
      ...(site.me() ? posts?.list || [] : []).filter(p => !uris.has(p.uri) && (p.ref ? sameText(p.ref, ref) : titleNames(p.title, ref))).map(p => ({ ...p, ref: p.ref || ref, by: signedBy({}), key: `fi:${p.uri}`, href: p.url, away: true }))
    ].filter(x => x.when <= before).sort((a, b) => b.when - a.when);
  }
  const asRow = e => ({ by: signedBy(e), key: `fi:${keyOf(e)}`, title: titleOf(e), source: e.post ? e.post.name || "Leaflet" : "Pericopal", when: startOf(e), ref: e.ref,
    part: e.done ? "" : `${answered(e)} of 9 answered`, href: addressOf(e, e.done ? "page" : ""), url: e.post?.url, where: "Leaflet", post: e.done && !e.post ? addressOf(e, "post") : null });

  // ---- one set of first impressions, as a row like any other resource ----
  // `reading` is the one it can be shared on. This sermon's own has the gold edge and its own title.
  // On the finished page the rows are plain, with nothing behind three dots.
  function fiRow(x, reading, { star, plain, base } = {}) {
    const title = star ? "My First Impressions" : x.title, li = el("li", star ? "res star" : "res"), a = el("a"), main = el("span", "main"), src = el("span", "src");
    a.href = x.href;
    if (x.away) { a.target = "_blank"; a.rel = "noopener"; }
    src.append(el("b", null, x.source), [``, longDate(x.when), x.part].filter((s, i) => !i || s).join(" · "));
    main.append(el("span", "title", title), src, ...audience(x.url, x.where, reading));
    a.append(main);
    li.append(a);
    if (plain) return li;
    const saved = x.url && base ? site.savedButton(x.url, title, base) : null, canShare = x.url && reading?.rkey && reading.open !== false;
    const side = el("div", "side"), open = site.more() === x.key;
    if (saved) side.append(saved);
    if (x.url || x.post) {
      const dots = button("icon", null, () => { site.more(open ? null : x.key); site.redraw(`${x.key}:more`); });
      dots.innerHTML = site.ICONS.dots;
      dots.dataset.key = `${x.key}:more`;
      dots.setAttribute("aria-label", `More: ${title}, ${longDate(x.when)}`);
      dots.setAttribute("aria-expanded", String(open));
      side.append(dots);
    }
    li.append(side);
    site.talk.onRow(li, side, x.url, title);
    if (!open || !(x.url || x.post)) return li;
    const acts = el("div", "acts");
    if (x.url) {
      const word = site.sharesByMenu() ? "Share" : "Copy link", b = button("icon", null, () => site.shareLink(b, x.url, title));
      b.innerHTML = site.ICONS.share;
      b.setAttribute("aria-label", `${word}: ${title}`);
      if (!site.sharesByMenu()) b.title = word;
      acts.append(b);
      site.talk.firstOn(b, x.url, title);
    }
    if (canShare) {
      const on = isShared(reading, x.url), key = site.shareKey(x.url), busy = site.isBusy(key);
      const b = button(on ? "main" : "", busy ? "One moment…" : on ? "Shared. Tap to undo" : "Share on Pericopal", () =>
        site.toggleShare(reading.rkey, x.url, { title: x.title, author: x.by, siteName: x.source, description: `First impressions on ${x.ref}` }));
      b.dataset.key = key;
      if (busy) b.setAttribute("aria-busy", "true");
      b.setAttribute("aria-label", `${on ? "Shared on Pericopal. Tap to undo" : "Share on Pericopal"}: ${title}`);
      acts.append(b);
    }
    if (x.post) {
      const go = link("Post to Leaflet", x.post);
      go.className = "btn";
      acts.append(go);
    }
    li.append(acts);
    return li;
  }
  const rowsOf = lis => { const ul = el("ul", "rows"); ul.append(...lis); return ul; };
  // In My resources. `t` is the text of the sermon, or the open reading if there's none. This sermon's
  // own comes first once it's finished. The rest are earlier ones on the same text, and the open
  // reading's if that's another of the day's readings.
  function forMine(t, s, base, here) {
    const own = (t.rkey && entryOf(t)) || (s && ofSermon(s)) || null, list = earlierOn(t.ref, own, Date.parse(base.slice(0, 10)) + 864e5).map(x => [x, t]);
    const other = here && here.rkey !== t.rkey ? entryOf(here) : null;
    if (other?.done && !list.some(([x]) => x.key === asRow(other).key)) list.unshift([asRow(other), here]);
    const first = own?.done ? asRow(own) : null, all = [first, ...list.map(([x]) => x)].filter(Boolean);
    return { n: all.length, urls: all.map(x => x.url).filter(Boolean),
      top: first && rowsOf([fiRow(first, t, { star: true, base })]),
      rest: list.length ? rowsOf(list.map(([x, reading]) => fiRow(x, reading, { base }))) : null };
  }

  // ---- when the whole sermon is deleted ----
  // The ones recorded in this browser for that service, whichever of its readings they're on. `stay`
  // counts posts that can't be deleted from here: from another account, or made in another browser,
  // where the answers are too.
  function workOn(s) {
    const own = ofSermon(s), all = Object.values(store().entries), near = 120 * 864e5;
    const mine = all.filter(e => (begun(e) || e.done || e.post) && (e.base === s.base || (own && keyOf(e) === keyOf(own))));
    const away = e => !!e.post && e.post.uri.split("/")[2] !== did(), known = new Set(all.map(e => e.post?.uri));
    const others = s.text ? (posts?.list || []).filter(p => !known.has(p.uri) && titleNames(p.title, s.text) && Math.abs(p.when - Date.parse(s.date)) <= near) : [];
    return { entries: mine.filter(e => !away(e)), stay: mine.filter(away).length + others.length };
  }
  async function dropPost(e) {
    await site.call("com.atproto.repo.deleteRecord", { repo: did(), collection: DOC, rkey: e.post.uri.split("/").pop() });
    posts = null;
    change(s => { const x = s.entries[keyOf(e)]; if (x) x.post = null; });
  }
  function dropEntries(entries) {
    change(s => { for (const e of entries) delete s.entries[keyOf(e)]; });
    if (on && entries.some(e => keyOf(e) === on.key)) on = null;
  }

  // ---- the rows that lead here ----
  let justHidden = null; // the text whose row was hidden a moment ago, so it can be undone
  // First among the resources: a row like theirs, with a gold edge, and a gold arrow where they have
  // + because this one opens here. Hide is behind the three dots, where theirs is.
  const MORE = "fi";
  function firstRow(e, ref, small, desc, href, onHide) {
    const title = titleOn(e, ref), row = el("div", "res star"), a = el("a"), main = el("span", "main"), side = el("div", "side");
    a.href = href;
    small.className = "src";
    main.append(titleNode(e, ref), small);
    if (desc) main.append(el("span", "desc", desc));
    a.append(main);
    const go = el("a", "btn icon go");
    go.href = href;
    go.innerHTML = icon(forward);
    go.tabIndex = -1; // the row is already a link to the same place
    go.setAttribute("aria-hidden", "true");
    const open = site.more() === MORE, dots = button("icon", null, () => { site.more(open ? null : MORE); site.redraw("fi:more"); });
    dots.innerHTML = site.ICONS.dots;
    dots.dataset.key = "fi:more";
    dots.setAttribute("aria-label", `More: ${title}`);
    dots.setAttribute("aria-expanded", String(open));
    side.append(go, dots);
    row.append(a, side);
    if (open) {
      const acts = el("div", "acts"), b = button("", "Hide", () => { site.more(null); onHide(); });
      b.dataset.key = "fi:hide";
      b.setAttribute("aria-label", `Hide: ${title}`);
      acts.append(b);
      row.append(acts);
    }
    return row;
  }
  const sub = (lead, rest) => { const s = el("span"); if (lead) s.append(el("b", null, lead), " · "); s.append(rest); return s; };
  // Among the resources the title names the text, and follows it from reading to reading.
  const lead = e => `${begun(e) ? "Finish" : "Record"} your first impressions on `;
  const titleOn = (e, ref) => lead(e) + ref;
  function titleNode(e, ref) {
    const t = el("span", "title", lead(e)), book = ref.match(/^(?:[1-3] )?[^\d]*(?= \d)/)?.[0] || "";
    // The book stays with its chapter, and no part breaks at a hyphen.
    const parts = ref.slice(book.length).trim().split(" ");
    if (book) parts[0] = `${book} ${parts[0]}`;
    parts.forEach((x, i) => t.append(i ? " " : "", el("span", "whole", x)));
    return t;
  }
  // `e` is what's recorded so far, `desc` a last line to show when that's nothing.
  function offer(id, e, ref, href, desc) {
    if (justHidden !== id) justHidden = null;
    const s = store(), out = { top: null, hidden: [] };
    const quiet = (text, key, work) => { const b = button("quiet", text, work); b.dataset.key = key; return b; };
    if (!s.off && !s.hidden[id]) {
      out.top = firstRow(e, ref, sub("Pericopal", begun(e) ? `${answered(e)} of 9 done` : "9 questions"), begun(e) ? "" : desc, href, () => {
        change(x => { x.hidden[id] = Date.now(); });
        justHidden = id;
        site.redraw("fi:undo");
        say("First impressions is hidden for this text.");
      });
    } else if (justHidden === id) {
      const p = el("div", "fihid"), row = el("div");
      p.append(el("span", null, s.off ? "First impressions is hidden on every text. My sermons has a button to bring it back." : "First impressions is hidden for this text."), row);
      row.append(quiet("Undo", "fi:undo", () => {
        change(x => { delete x.hidden[id]; x.off = false; });
        justHidden = null;
        site.redraw("fi:more");
      }));
      if (!s.off) row.append(quiet("Hide it on every text", "fi:every", () => {
        change(x => { x.off = true; });
        site.redraw("fi:undo");
        say("First impressions is hidden on every text.");
      }));
      out.top = p;
    }
    if (!s.off && s.hidden[id]) {
      const li = el("li", "res hid"), t = titleNode(e, ref), side = el("div", "side");
      const b = button("", "Unhide", () => {
        change(x => { delete x.hidden[id]; });
        justHidden = null;
        site.redraw("fi:more");
      });
      b.setAttribute("aria-label", `Unhide: ${titleOn(e, ref)}`);
      side.append(b);
      li.append(t, side);
      out.hidden.push(li);
    }
    return out;
  }
  // Among a reading's resources. It's offered on the text they're preaching, or on every reading
  // until they've picked one. Starting it picks that text, the way saving a resource does. Once
  // they've posted on a text, it isn't offered on that one. It waits for their posts to load, so it
  // never shows and then goes away.
  function forReading(r, base) {
    const e = entryOf(r), s = site.sermonFor(base);
    if (e?.done) return { top: null, hidden: [] }; // it's in My resources
    if (!begun(e) && (site.accountState() === "wait" || base.slice(0, 10) < site.today() || (s?.text && plainRef(s.text) !== plainRef(r.ref)) ||
      looking() || posted(r.ref, base.slice(0, 10)))) return { top: null, hidden: [] };
    const out = offer(idOf(base.slice(0, 10), r.ref), e, r.ref, addressOf(r), s?.text ? "" : "Adds to My sermons");
    if (!site.me() && !begun(e)) out.top?.querySelectorAll("a").forEach(a => a.addEventListener("click", ev => {
      ev.preventDefault();
      site.askSignIn("Sign in to record first impressions. They go with your sermon on this text.");
    }));
    return out;
  }
  // On a sermon's own page, until they're finished. A past sermon only shows what was recorded.
  function forSermon(s) {
    const e = ofSermon(s);
    if (e?.done || !s.text || (!e && (s.date < site.today() || looking() || posted(s.text, s.date)))) return null;
    return offer(idOf(s.date, s.text), e, s.text, `#fi/s/${s.rkey}`).top;
  }
  // At the end of My sermons: first impressions with no sermon to open them from (the sermon was
  // deleted, or its text changed), and the way back for someone who hid the offer.
  function rest(sermons) {
    const out = [], filed = new Set(sermons.map(ofSermon).filter(Boolean).map(keyOf)), { off, hidden, entries } = store();
    const others = Object.values(entries).filter(e => begun(e) && !filed.has(keyOf(e))).sort((a, b) => b.updated - a.updated);
    if (others.length) {
      const ul = el("ul", "rows");
      others.forEach(e => {
        const li = el("li", "res"), a = el("a"), main = el("span", "main");
        a.href = addressOf(e, e.done ? "page" : "");
        main.append(el("span", "title", e.ref), el("span", "src", `${whenOf(e)}${e.done ? "" : ` · ${answered(e)} of 9 answered`}`),
          ...audience(e.post?.url, "Leaflet", e));
        a.append(main, svg(forward));
        li.append(a);
        ul.append(li);
      });
      const box = el("section", "fiothers");
      box.append(el("h3", "sec", site.me() ? "Other first impressions" : "First impressions in this browser"), ul);
      out.push(box);
    }
    if (off || Object.keys(hidden).length) out.push(button("quiet", "Show first impressions again", () => {
      change(x => { x.off = false; x.hidden = {}; });
      site.redraw();
      say("First impressions is back.");
      toast("First impressions is back on your sermons.");
    }));
    return out;
  }
  // ---- one text ----
  let on = null; // { key, target, entry, text, failed }
  let parked = false; // waiting for the sign-in to load before opening one
  let from = null; // the page they came from
  addEventListener("hashchange", e => { const h = new URL(e.oldURL).hash; if (!ADDRESS.test(h)) from = h || "#"; });
  const leave = to => { location.replace(to); };
  function backTo(entry) {
    if (from) return from;
    const s = site.mySermons().find(x => { const e = ofSermon(x); return e && keyOf(e) === keyOf(entry); });
    return s ? `#s/${s.rkey}` : entry.rkey ? `#c/${entry.rkey}` : "#mine";
  }
  function save(patch) {
    const fresh = !begun(on.entry);
    on.entry.created ||= on.entry.updated || Date.now();
    Object.assign(on.entry, patch, { updated: Date.now() });
    change(s => { s.entries[on.key] = on.entry; });
    // With the first answer, this becomes the text they're preaching, unless they've picked one.
    if (on.entry.rkey && ((fresh && begun(on.entry)) || patch.done)) site.claimText(on.entry.base, on.entry.ref).catch(e => {
      console.error(e);
      if (!e.told) toast("Your answers are safe here, but this text couldn't be added to My sermons.");
    });
  }
  // Which text an address means, or null after sending them somewhere better.
  async function targetOf(name) {
    const me = site.me(), wait = site.accountState() === "wait";
    const park = () => { parked = true; site.showOnly("fi", null); note("Loading…"); return null; };
    if (name.startsWith("s/")) {
      if (wait) return park();
      const s = site.mySermons().find(x => x.rkey === name.slice(2));
      if (!s?.text) { leave(s ? `#s/${s.rkey}` : "#mine"); return null; }
      const e = ofSermon(s);
      if (e) return e.code || !e.rkey ? e : await site.readingById(e.rkey) || e;
      const r = (await site.readingsOf(s.base)).find(x => plainRef(x.ref) === plainRef(s.text));
      return r ? { rkey: r.rkey, ref: r.ref, base: s.base, code: r.code } : { ref: s.text, mark: stamp(s.date), base: s.base };
    }
    if (name.startsWith("t/")) {
      const [text, mark] = name.slice(2).split("~"), t = { ref: decodeURIComponent(text).replace(/\s+/g, " ").trim(), ...(mark ? { mark } : {}) };
      if (on?.key === keyOf(t) || entryOf(t)) return { ...entryOf(t), ...t };
      if (wait) return park();
      const s = site.mySermons().find(x => x.text && stamp(x.date) === mark && plainRef(x.text) === plainRef(t.ref));
      if (!s) { leave("#mine"); return null; }
      return { ...t, base: s.base };
    }
    const saved = store().entries[`c:${name}`];
    if (!saved && on?.key !== `c:${name}`) {
      if (wait) return park();
      if (!me) { leave(`#c/${name}`); return null; }
      site.showOnly("fi", null);
      note("Loading…");
    }
    const r = await site.readingById(name);
    if (!r) { site.showOnly("fi", null); note("Couldn't load this text. Please try again in a moment."); return null; }
    const s = site.sermonFor(r.base);
    if (!saved && s?.text && plainRef(s.text) !== plainRef(r.ref)) { leave(`#c/${name}`); return null; }
    return r;
  }
  async function show(address, token) {
    const m = address.match(ADDRESS);
    justHidden = null;
    parked = false;
    if (!m || !m[1]) return leave("#mine");
    const page = m[4] || "";
    let target;
    try { target = await targetOf(m[2]); }
    catch (e) { console.error(e); if (site.live(token)) { site.showOnly("fi", null); note("Couldn't load this text. Please try again in a moment."); } return; }
    if (!target || !site.live(token)) return;
    if (m[2].startsWith("s/")) history.replaceState(null, "", addressOf(target, page));
    const key = keyOf(target);
    if (on?.key !== key) {
      const saved = store().entries[key];
      on = { key, target, text: null, failed: null,
        entry: saved || { ref: target.ref, base: target.base, ...(target.rkey ? { rkey: target.rkey } : { typed: target.ref, mark: target.mark }), answers: {}, marks: [], heads: {}, extra: [], at: 0, done: false, post: null } };
      if (target.code) on.entry.code = target.code; // which reading it is, for a post's subtitle
    }
    site.showOnly("fi", null);
    document.title = `First impressions: ${on.entry.ref} · Pericopal`;
    fit();
    if (page === "page") drawPage(); else if (page === "post") drawPost(token); else drawAsk();
    loadText(on);
  }
  const go = page => { location.hash = addressOf(on.entry, page); };
  function note(text) {
    box.textContent = "";
    const bar = el("div", "fibar");
    bar.append(link("← My sermons", "#mine"));
    const p = el("p", "status", text), body = el("div", "fibody");
    body.append(p);
    box.append(bar, body);
  }
  // Loaded once for each text someone opens, and kept only while the page is.
  async function loadText(of) {
    if (of.text || of.loading) return;
    of.loading = true;
    of.failed = null;
    try {
      const passages = await site.passagesFor(of.target);
      of.text = parseText(passages);
      // The reference as Crossway writes it, so "rom 8:28" is filed as Romans 8:28.
      const proper = passages.map(p => p.ref).filter(Boolean).join("; ");
      if (!of.target.rkey && proper && !begun(of.entry) && !of.entry.title) of.entry.ref = proper;
    } catch (e) {
      console.error(e);
      of.failed = e.status === 400 || e.status === 404 ? "Couldn't find that text. Check the reference and try again."
        : `${site.why(e)} You can still answer the questions.`;
      of.notFound = e.status === 400 || e.status === 404;
    }
    of.loading = false;
    if (on === of) box.dispatchEvent(new Event("text"));
  }

  // The same links as under the text on the reading's own page.
  function readOnRow() {
    const p = el("p", "elsewhere", "Read it on "), at = el("span"), of = on;
    const first = of.failed && !of.notFound ? [site.esvOrg(of.entry.ref)] : []; // when the words aren't here
    at.append(...first, ...site.readOn(of.entry.ref));
    p.append(at);
    site.linksFor(of.target).then(own => { if (own.length) at.replaceChildren(...first, ...site.readOn(of.entry.ref, own)); })
      .catch(e => console.warn("The Logos link can't be loaded right now", e));
    return p;
  }
  // The Bible text on the page. With `tap`, tapping a verse underlines it.
  function drawText(into, tap, creditTo = into) {
    into.textContent = "";
    creditTo.textContent = "";
    if (!on.text) {
      into.append(el("p", "status", on.failed || "Loading the text…"));
      if (on.failed) into.append(readOnRow());
      return;
    }
    const marks = new Set(on.entry.marks), seen = new Set(), spans = new Map();
    const toggle = v => {
      if (marks.has(v)) marks.delete(v); else marks.add(v);
      spans.get(v).forEach(x => x.classList.toggle("on", marks.has(v)));
      into.querySelector(`.n[data-v="${v}"]`)?.setAttribute("aria-pressed", String(marks.has(v)));
      save({ marks: [...marks] });
    };
    for (const p of on.text) {
      if (on.text.length > 1) into.append(el("h3", "piece", p.ref));
      for (const b of p.blocks) {
        const para = el("p", b.poem ? "poem" : null);
        for (const l of b.lines) {
          const row = b.poem ? el("span", "l") : para;
          if (b.poem) row.style.setProperty("--in", l.depth);
          for (const x of l.bits) {
            const span = el("span", "v");
            if (x.n) {
              const sup = el("sup");
              if (tap) { // the number is the verse's button, for the keyboard and screen readers
                // A real button could be left behind at the end of a line, apart from its verse.
                const n = el("span", "n", x.n);
                n.setAttribute("role", "button");
                n.tabIndex = 0;
                n.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(x.v); } });
                n.dataset.v = x.v;
                n.setAttribute("aria-label", `Underline verse ${x.n}`);
                n.setAttribute("aria-pressed", String(marks.has(x.v)));
                sup.append(n);
              } else sup.append(x.n);
              sup.append("\u00a0");
              span.append(sup);
            }
            const words = el("span", marks.has(x.v) ? "w on" : "w", x.text);
            span.append(words, " ");
            if (x.v !== null) {
              if (!spans.has(x.v)) spans.set(x.v, []);
              spans.get(x.v).push(words);
              if (tap) span.addEventListener("click", () => { if (getSelection()?.isCollapsed !== false) toggle(x.v); });
            }
            row.append(span);
          }
          if (b.poem) para.append(row, " ");
        }
        into.append(para);
      }
    }
    if (site.useSample) return;
    const credit = el("p", "elsewhere", "(ESV) ");
    credit.append(link("www.esv.org", "https://www.esv.org/", true), link("Copyright", "/copyright.html"));
    creditTo.append(credit);
    if (tap) creditTo.append(readOnRow()); // the finished page keeps their own words near the top instead
  }
  const sampleNote = () => el("p", "sample", "Sample text. The ESV will go here.");
  const whenText = work => { box.ontext = null; if (box.heard) box.removeEventListener("text", box.heard); box.addEventListener("text", box.heard = work); };

  // ---- the questions, one at a time ----
  function drawAsk() {
    const { entry } = on;
    if (entry.at >= 9) return drawReview();
    box.textContent = "";
    const bar = el("div", "fibar"), body = el("div", "fibody"), passage = el("div", "fitext"), sheet = el("div", "fisheet");
    bar.append(el("b", null, "First impressions"), link("Finish later", backTo(entry)));
    const h = el("h2", "firef", entry.ref);
    body.tabIndex = 0;
    body.setAttribute("aria-label", "The text");
    const hint = el("p", "fihint", "Tap a verse to underline it.");
    hint.hidden = !!on.failed; // no words, so nothing to underline
    body.append(h, hint);
    if (site.useSample) body.append(sampleNote());
    body.append(passage);
    drawText(passage, true);
    whenText(() => { h.textContent = entry.ref; hint.hidden = !!on.failed; drawText(passage, true); });

    const fold = el("button", "fifold"), count = el("span"), bars = el("div", "fibars"), q = el("label", "fiq"), a = el("textarea"), acts = el("div", "fiacts");
    fold.type = "button";
    fold.append(count, svg(down));
    bars.setAttribute("aria-hidden", "true");
    QUESTIONS.forEach(() => bars.append(el("i")));
    a.id = "fiAnswer";
    q.htmlFor = "fiAnswer";
    a.placeholder = "Write whatever comes to mind";
    const prev = button("quiet", "Back", () => move(entry.at - 1)), skip = button("", "Skip", () => { a.value = ""; keep(); move(entry.at + 1); }),
      next = button("main", "Next", () => move(entry.at + 1));
    // Tapping these keeps the phone's keyboard up when someone is typing their way through.
    for (const b of [prev, skip, next]) b.addEventListener("pointerdown", e => { if (document.activeElement === a) e.preventDefault(); });
    acts.append(prev, el("span"), skip, next);
    let open = true;
    const setOpen = x => {
      open = x;
      sheet.classList.toggle("shut", !open);
      fold.setAttribute("aria-expanded", String(open));
      fold.setAttribute("aria-label", `${open ? "Fold the question away" : "Open the question"}. ${count.textContent}`);
    };
    const keep = () => { if ((entry.answers[entry.at] || "") !== a.value) save({ answers: { ...entry.answers, [entry.at]: a.value } }); };
    const draw = () => {
      const i = entry.at;
      count.textContent = `${GROUPS[groupOf(i)]} · ${i + 1} of 9`;
      q.textContent = QUESTIONS[i];
      a.value = entry.answers[i] || "";
      prev.hidden = i === 0;
      next.textContent = i === 8 ? "Finish" : "Next";
      [...bars.children].forEach((b, j) => { b.className = j === i ? "now" : (entry.answers[j] || "").trim() ? "done" : ""; });
      setOpen(true);
    };
    const move = to => {
      keep();
      const typing = document.activeElement === a;
      if (begun(entry)) save({ at: to }); else entry.at = to;
      if (to >= 9) return drawReview();
      draw();
      if (typing) a.focus(); else say(`Question ${to + 1} of 9`);
    };
    a.addEventListener("input", keep);
    fold.addEventListener("click", () => { if (open) a.blur(); setOpen(!open); });
    q.addEventListener("click", () => { if (!open) setOpen(true); });
    sheet.append(fold, bars, q, a, acts);
    box.append(bar, body, sheet);
    draw();
  }

  function drawReview() {
    const { entry } = on;
    entry.at = 9;
    box.textContent = "";
    whenText(() => {});
    const bar = el("div", "fibar"), body = el("div", "fibody"), foot = el("div", "fifoot"), list = el("div", "filist");
    bar.append(el("b", null, "First impressions"), link("Finish later", backTo(entry)));
    const h = el("h2", "firef", "Review");
    h.tabIndex = -1;
    body.append(h, el("p", "ficount", `${answered(entry)} of 9 answered`), list);
    QUESTIONS.forEach((text, i) => {
      const b = el("button"), has = (entry.answers[i] || "").trim();
      b.type = "button";
      b.append(el("span", null, text), el("small", null, has ? "Answered" : "Skipped"));
      b.addEventListener("click", () => { entry.at = i; if (begun(entry)) save({ at: i }); drawAsk(); box.querySelector("textarea").focus(); });
      list.append(b);
    });
    foot.append(button("main wide", "Finish and export", () => { save({ done: true, at: 9 }); go("page"); }));
    box.append(bar, body, foot);
    h.focus({ preventScroll: true });
  }

  // ---- the finished page ----
  const grow = t => { if (t.closest(".fiwords")) return; t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; };
  let growers = [], signedIn = null;
  function field(cls, name, value, placeholder, write, oneLine) {
    const t = el("textarea", cls);
    t.value = value;
    t.rows = 1;
    t.placeholder = placeholder || "";
    t.setAttribute("aria-label", name);
    t.addEventListener("input", () => {
      if (oneLine && t.value.includes("\n")) t.value = t.value.replace(/\n+/g, " ");
      grow(t);
      write(t.value);
    });
    if (oneLine) t.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); t.blur(); } });
    growers.push(t);
    return t;
  }
  // An answer as it will look: italics in place of the asterisks, until it's tapped to edit. The
  // styled words lie over the box and let every tap through to it.
  function wording(t) {
    const wrap = el("div", "fiwords"), shown = el("div", "shown"), typed = el("div", "typed");
    shown.setAttribute("aria-hidden", "true");
    const draw = () => {
      const parts = italics(t.value);
      wrap.classList.toggle("styled", parts.some(w => w.italic));
      shown.replaceChildren(...parts.map(w => w.italic ? el("em", null, w.text) : w.text));
      typed.textContent = `${t.value || t.placeholder}\u200b`; // so a new line at the end counts
    };
    t.addEventListener("input", draw);
    draw();
    wrap.append(t, shown, typed);
    return wrap;
  }
  // Only a post has a subtitle, so it's asked for on the way to posting and can be changed after.
  function subtitleField() {
    const lab = el("label", "fisub");
    lab.append(el("span", null, "Subtitle"), field("", "Subtitle", subtitleOf(on.entry), "No subtitle", v => save({ subtitle: v }), true));
    return lab;
  }
  function drawPage() {
    const { entry } = on;
    box.textContent = "";
    growers = [];
    const bar = el("div", "fibar line"), body = el("div", "fibody page"), foot = el("div", "fifoot"), passage = el("div", "fitext");
    const questions = link("← Questions", addressOf(entry));
    questions.addEventListener("click", () => { entry.at = 9; });
    bar.append(questions, el("span", "fihint", "Tap any response to edit"));
    body.append(field("t1", "Title", titleOf(entry), `First Impressions on ${entry.ref}`, v => save({ title: v }), true));
    if (entry.post) body.append(subtitleField());
    // Their name goes right under the title. Someone who isn't signed in can type one, and it's
    // remembered for the next text. Leaflet shows the author itself, so a post leaves it out.
    const by = el("div", "fiby"), name = field("", "Your name", byOf(entry), "Add your name", v => { save({ by: v }); change(s => { s.by = v.trim(); }); }, true);
    by.append(el("span", null, "By"), name);
    const seen = el("p", "fiseen"), page = on;
    const drawSeen = () => seen.replaceChildren(...(entry.post ? [who(GLOBE, "Public. Anyone can read it on ", link("Leaflet", entry.post.url, true), "."),
      ...(isShared(entry, entry.post.url) ? [who(PEOPLE, `Shared on Pericopal, with the resources for ${entry.ref}.`)] : [])] : [who(LOCK, "Private. Only you can see this.")]));
    drawSeen();
    site.cards().then(() => { if (on === page) drawSeen(); });
    body.append(by, el("p", "fiwhen", whenOf(entry)), seen);
    signedIn = () => { if (entry.by === undefined && document.activeElement !== name) { name.value = byOf(entry); grow(name); } };
    if (site.useSample) body.append(sampleNote());
    // A long text folds to three lines here, so the person's own words are on the first screen.
    const seeMore = el("button", "btn more-text"), label = el("span");
    let whole = false;
    seeMore.type = "button";
    seeMore.append(label, svg(down));
    const foldText = () => {
      const long = passage.scrollHeight > 5 * parseFloat(getComputedStyle(passage).lineHeight);
      passage.classList.toggle("folded", long && !whole);
      seeMore.hidden = !long;
      label.textContent = whole ? "See less" : "See more";
      seeMore.setAttribute("aria-expanded", String(whole));
    };
    seeMore.addEventListener("click", () => { whole = !whole; foldText(); });
    const credit = el("div", "fitext");
    body.append(passage, seeMore, credit);
    const drawIt = () => { drawText(passage, false, credit); foldText(); };
    whenText(drawIt);
    [0, 1].forEach(g => {
      const has = QUESTIONS.map((q, i) => i).filter(i => groupOf(i) === g && (entry.answers[i] || "").trim());
      if (!has.length) return;
      body.append(field("t2", "Heading", entry.heads?.[g] || HEADS[g], HEADS[g], v => save({ heads: { ...entry.heads, [g]: v } }), true));
      has.forEach(i => body.append(el("h3", null, QUESTIONS[i]),
        wording(field("t3", QUESTIONS[i], entry.answers[i], "", v => save({ answers: { ...entry.answers, [i]: v } })))));
    });
    const extras = el("div");
    const drawExtra = (x, focus) => {
      const section = el("div", "fiextra"), head = field("t2", "Section heading", x.title, "Name this section", v => { x.title = v; save({}); }, true), text = field("t3", "Section text", x.body, "Write here", v => { x.body = v; save({}); });
      const remove = button("quiet", "Delete section", () => {
        const empty = !x.title.trim() && !x.body.trim();
        save({ extra: entry.extra.filter(y => y !== x) });
        if (empty) { section.remove(); add.focus(); return; }
        const gone = el("div", "figone"), undo = button("quiet", "Undo", () => {
          const rows = [...extras.children], at = rows.slice(0, rows.indexOf(gone)).filter(r => r.className === "fiextra").length;
          save({ extra: [...entry.extra.slice(0, at), x, ...entry.extra.slice(at)] });
          gone.replaceWith(section);
          [head, text].forEach(grow);
          remove.focus();
        });
        gone.append(el("span", null, "Section deleted."), undo);
        section.replaceWith(gone);
        undo.focus();
      });
      section.append(head, wording(text), remove);
      extras.append(section);
      [head, text].forEach(grow);
      if (focus) head.focus();
    };
    entry.extra ||= [];
    entry.extra = entry.extra.filter(x => x.title.trim() || x.body.trim());
    body.append(extras);
    entry.extra.forEach(x => drawExtra(x));
    const add = button("dash", "+ Add a section", () => { const x = { title: "", body: "" }; entry.extra.push(x); drawExtra(x, true); });
    // Below their own words, so an old answer never comes before a new first impression.
    const old = el("div"), of = on;
    const drawOld = () => {
      const list = on === of ? earlierOn(entry.ref, entry, startOf(entry)) : [];
      old.className = list.length ? "fiothers" : "";
      old.replaceChildren(...(list.length ? [el("h3", "sec", "Your earlier first impressions"), rowsOf(list.map(x => fiRow(x, entry, { plain: true })))] : []));
    };
    body.append(add, old);
    drawOld();
    Promise.all([loadPosts(), site.cards()]).then(drawOld);
    body.append(button("quiet", "Delete these first impressions", () => site.sure("Delete these first impressions?",
      entry.post ? "Your answers come out of this browser. The post on Leaflet stays up." : "Your answers come out of this browser. This can't be undone.", "Delete", async () => {
        const back = backTo(entry);
        change(s => { delete s.entries[on.key]; });
        on = null;
        location.hash = back;
      })));

    // Copy, export, post, share
    const kept = el("p", "fihint"), formats = el("div", "fiformats"), four = el("div", "fifour");
    if (entry.post) kept.append("Posted on Leaflet. Changes here show there after you update it. ", link("See post options", addressOf(entry, "post")));
    else kept.append("Kept only in this browser, so copy, export or post it.");
    const ready = work => async () => {
      if (!on.text && on.loading) { toast("The Bible text is still loading. Try again in a moment."); return; }
      const o = outline(entry, on.text, !!on.text && !site.useSample);
      await work(o);
    };
    const flash = (b, text, label) => { clearTimeout(b.again); b.textContent = text; b.again = setTimeout(() => { b.textContent = label; }, 2000); };
    const copy = button("main", "Copy", ready(async o => {
      const plain = toText(o);
      try {
        if (window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([toHtml(o)], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) })]);
        else await navigator.clipboard.writeText(plain);
        flash(copy, "Copied", "Copy");
        say("Copied");
      } catch (e) { console.error(e); toast("That didn't copy. Try Export instead."); }
    }));
    const showFormats = open => { formats.hidden = !open; exp.setAttribute("aria-expanded", String(open)); };
    const exp = button("", "Export", () => showFormats(formats.hidden));
    showFormats(false);
    // Going back to the page folds the export choices away. A button in the page waits for its click,
    // because folding them as it's pressed could move it out from under the pointer.
    for (const kind of ["focusin", "input", "click"]) body.addEventListener(kind, e => {
      if (!formats.hidden && (kind === "click" || e.target.matches("textarea"))) showFormats(false);
    });
    formats.append(el("p", null, "Export as"));
    for (const type of ["docx", "md", "pdf", "txt"]) {
      const b = button("", `.${type}`, ready(async o => {
        if (b.busy) return;
        b.busy = true;
        b.textContent = "One moment…";
        try {
          const blob = type === "md" ? new Blob([toText(o, true)], { type: "text/markdown" })
            : type === "txt" ? new Blob([toText(o)], { type: "text/plain" })
            : await (await import("./export.js?v=4"))[type](o, CREDIT, italics);
          const a = el("a"), url = URL.createObjectURL(blob);
          a.href = url;
          a.download = `${o.title.replace(/[–—]/g, "-").replace(/:/g, ".").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "First Impressions"} ${new Date(startOf(entry)).toLocaleDateString("en-CA")}.${type}`;
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          flash(b, "Saved", `.${type}`);
          say(`Saved as ${type}`);
        } catch (e) { console.error(e); b.textContent = `.${type}`; toast("That file couldn't be made. Try another format."); }
        b.busy = false;
      }));
      b.setAttribute("aria-label", `Export as ${type}`);
      formats.append(b);
    }
    const post = button("", entry.post ? "Update" : "Post", ready(async o => {
      if (!entry.post) { save({}); go("post"); return; }
      if (post.busy) return;
      post.busy = true;
      post.textContent = "Updating…";
      const ok = await update(o);
      post.busy = false;
      if (ok) { flash(post, "Updated", "Update"); say("Updated on Leaflet"); } else post.textContent = "Update";
    }));
    if (entry.post) post.setAttribute("aria-label", "Update the post on Leaflet");
    four.append(copy, exp, post);
    if (navigator.share) {
      const share = button("icon", null, ready(async o => {
        try { await navigator.share(entry.post ? { title: o.title, url: entry.post.url } : { title: o.title, text: toText(o) }); }
        catch (e) { if (e.name !== "AbortError") { console.error(e); toast("The share menu didn't open. Try Copy instead."); } }
      }));
      share.innerHTML = site.ICONS.share;
      share.setAttribute("aria-label", "Share");
      four.append(share);
    } else four.classList.add("three");
    foot.append(formats, kept, four);
    box.append(bar, body, foot);
    drawIt();
    growers.forEach(grow);
    document.fonts?.ready.then(() => growers.forEach(t => { if (t.isConnected) grow(t); }));
  }

  // ---- posting to Leaflet ----
  const did = () => site.me()?.did;
  // A publication Leaflet made, or that its theme editor has touched. Other apps store posts in
  // formats of their own, so theirs aren't offered yet.
  const byLeaflet = v => {
    try { if (/(^|\.)leaflet\.pub$/.test(new URL(v.url).hostname)) return true; } catch (e) { return false; }
    return /^pub\.leaflet\./.test(v.theme?.$type || "");
  };
  async function places() {
    const me = site.me();
    const pubs = (await site.listRecords(me.pds, me.did, PUB, { fresh: true })).filter(r => r.value?.name && byLeaflet(r.value))
      .map(r => ({ uri: r.uri, name: r.value.name, small: "Your publication on Leaflet", url: r.value.url.replace(/\/+$/, "") }));
    return [...pubs, { uri: null, name: "On its own", small: "A single post on Leaflet", url: `https://leaflet.pub/p/${me.did}` }];
  }
  function record(o, place, path, first) {
    const at = new Date().toISOString();
    return { $type: DOC, title: o.title, ...(o.subtitle ? { description: o.subtitle } : {}), site: place.uri || `https://leaflet.pub/p/${did()}`, path,
      publishedAt: first || at, ...(first ? { updatedAt: at } : {}),
      content: toLeaflet(o) };
  }
  const refused = e => {
    console.error(e);
    if (e.told) return;
    toast(e.status === 401 || e.status === 403 ? "Your sign-in doesn't allow posting. Sign out and in again, then try once more."
      : "That didn't go through. Your answers are safe here, so please try again.");
  };
  async function update(o) {
    const { entry } = on, p = entry.post;
    if (!site.me()) { site.askSignIn("Sign in to update your post on Leaflet."); return false; }
    if (p.uri.split("/")[2] !== did()) { toast("This was posted from another account. Sign in with that one to change it."); return false; }
    if (site.useSample || !o.text.length) { toast("The Bible text isn't loaded, so an update would take it out of your post. Reload the page and try again."); return false; }
    try {
      await site.inLine(async () => {
        const out = await site.call("com.atproto.repo.putRecord", { repo: did(), collection: DOC, rkey: p.uri.split("/").pop(), validate: false,
          record: record(o, { uri: p.site }, p.path, p.at) });
        save({ post: { ...p, cid: out.cid } });
      });
      return true;
    } catch (e) { refused(e); return false; }
  }

  let seen = 0;
  function drawPost(token) {
    const { entry } = on, mine = ++seen, still = () => mine === seen && site.live(token);
    box.textContent = "";
    growers = [];
    whenText(() => {});
    const bar = el("div", "fibar line"), body = el("div", "fibody post"), foot = el("div", "fifoot");
    bar.append(link("← Your page", addressOf(entry, "page")));
    box.append(bar, body);
    if (entry.post) return drawPosted(body);
    if (!site.me()) {
      const waiting = site.accountState() === "wait";
      body.append(el("h2", "firef", "Post it on Leaflet"), el("p", waiting ? "status" : null, waiting ? "Signing you in…"
        : "Sign in to post. Leaflet uses the same account."));
      if (!waiting) body.append(button("main", "Sign in", () => site.askSignIn("Sign in to post your first impressions on Leaflet.")));
      return;
    }
    body.append(el("p", "status", "Looking for your publications…"));
    Promise.all([places(), site.mayPost()]).then(([list, allowed]) => {
      if (!still()) return;
      body.textContent = "";
      if (!allowed) {
        body.append(el("h2", "firef", "Post it on Leaflet"), el("p", null, "You signed in before Pericopal could post for you. Sign in once more to allow it. Your answers stay here."),
          button("main", "Sign in again", () => { $("handle").value ||= site.me()?.handle || ""; site.askSignIn("Sign in once more to post your first impressions on Leaflet."); }));
        return;
      }
      const alone = list.length === 1, set = el("fieldset");
      set.append(el("legend", "firef", alone ? "Post it on Leaflet?" : "Where should it go?"));
      let place = list.find(p => (p.uri || "alone") === store().place) || list[0];
      list.forEach(p => {
        const lab = el("label", "fiplace"), i = el("input"), s = el("span");
        i.type = "radio"; i.name = "fiPlace"; i.checked = p === place;
        i.addEventListener("change", () => { place = p; });
        s.append(el("b", null, p.name), el("small", null, p.small));
        lab.append(i, s);
        set.append(lab);
      });
      body.append(set, subtitleField());
      if (alone) {
        const p = el("p", "fiwant", "Want one place for all your posts? ");
        p.append(link("Start a publication on Leaflet", "https://leaflet.pub/lish/createPub", true), ". Your publication will be displayed here when you come back.");
        body.append(p);
      }
      const send = button("main wide", "Post to Leaflet", async () => {
        if (send.busy) return;
        if (site.useSample) { toast("Posting is off while the page shows sample text."); return; }
        if (!on.text && on.loading) { toast("The Bible text is still loading. Try again in a moment."); return; }
        send.busy = true;
        send.textContent = "Posting…";
        send.setAttribute("aria-busy", "true");
        const of = on, o = outline(entry, on.text, !!on.text && !site.useSample);
        try {
          await site.inLine(async () => {
            const rkey = newTid(), path = `/${rkey}`, value = record(o, place, path);
            const out = await site.call("com.atproto.repo.createRecord", { repo: did(), collection: DOC, rkey, validate: false, record: value });
            const post = { uri: out.uri, cid: out.cid, site: place.uri, name: place.uri ? place.name : null, path, url: `${place.url}${path}`, at: value.publishedAt };
            change(s => { s.place = place.uri || "alone"; });
        posts = null;
            Object.assign(of.entry, { post, updated: Date.now() });
            change(s => { s.entries[of.key] = of.entry; });
          });
          if (on === of && still()) { $("toast").textContent = ""; drawPost(token); say("Posted"); }
        } catch (e) { refused(e); }
        send.busy = false;
        send.textContent = "Post to Leaflet";
        send.removeAttribute("aria-busy");
      });
      foot.append(el("p", "fiwarn", "Nothing is posted until you tap the button. Anyone can read this post. Leave out names and anything told to you in confidence."), send);
      box.append(foot);
      growers.forEach(grow);
    }, e => {
      console.error(e);
      if (still()) { body.textContent = ""; body.append(el("p", "status", "Couldn't look up your publications. Please try again in a moment."), button("", "Try again", () => drawPost(token))); }
    });
  }
  // Someone who went to Leaflet to start a publication finds it listed when they come back.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !box.hidden && /\/post$/.test(location.hash) && on && !on.entry.post && site.me() && box.querySelector(".fiwant")) site.again();
  });

  function drawPosted(body) {
    const { entry } = on, p = entry.post, row = el("div", "fiopen"), acts = el("div", "row");
    const h = el("h2", "firef", p.name ? `Posted to ${p.name}` : "Posted on Leaflet");
    h.tabIndex = -1;
    const open = link("Open on Leaflet", p.url, true), title = titleOf(entry);
    open.className = "btn main";
    const share = button("icon", null, () => site.shareLink(share, p.url, title));
    share.innerHTML = site.ICONS.share;
    share.setAttribute("aria-label", "Share the link");
    row.append(open, share);
    const draft = link("Draft a Bluesky post", `https://bsky.app/intent/compose?text=${encodeURIComponent(`${title}\n\n${p.url}`)}`, true);
    draft.className = "btn";
    const edit = link("Edit post", addressOf(entry, "page"));
    edit.className = "btn quiet";
    acts.append(edit, button("quiet", "Delete post", () => site.sure("Delete this post?", `It comes off Leaflet${site.isListed(p.url) ? " and Pericopal" : ""}. Your answers stay in this browser.`, "Delete post", async () => {
      if (!site.me()) return site.askSignIn("Sign in to delete your post.");
      if (p.uri.split("/")[2] !== did()) return toast("This was posted from another account. Sign in with that one to delete it.");
      const of = on;
      try {
        await site.inLine(async () => {
          await site.call("com.atproto.repo.deleteRecord", { repo: did(), collection: DOC, rkey: p.uri.split("/").pop() });
          of.entry.post = null;
          posts = null;
          change(s => { s.entries[of.key] = of.entry; });
        });
        await site.unlist(p.url).catch(e => { console.error(e); if (!e.told) toast("The post is deleted, but its link is still on Pericopal. You can remove it under Resources."); });
        if (on === of) go("page");
        setTimeout(() => toast("Post deleted."), 50); // changing pages clears the last message
      } catch (e) { refused(e); }
    })));
    body.append(h, el("p", "fititle", title), row, draft, acts);

    if (entry.rkey) {
      const part = el("div", "fifind");
      const draw = () => {
        part.textContent = "";
        const there = site.me() && site.hasLink(entry.rkey, p.url);
        part.append(el("h3", null, there ? "Shared on Pericopal" : "Share it on Pericopal?"), el("p", null, there ? `The link is with the resources for ${entry.ref}, with your handle.` : `This adds the link to the resources for ${entry.ref}, with your handle, so others preparing that text can find it.`));
        const b = button(there ? "main" : "", there ? "Shared. Tap to undo" : "Share on Pericopal", async () => {
          if (b.busy) return;
          if (!site.me()) return site.askSignIn("Sign in to add your link.");
          b.busy = true;
          b.textContent = "One moment…";
          try { await (there ? site.dropLink(entry.rkey, p.url) : site.addLink(entry.rkey, p.url, { title, author: signedBy(entry), siteName: p.name || "Leaflet", description: `First impressions on ${entry.ref}` })); }
          catch (e) { refused(e); }
          draw();
        });
        part.append(b);
      };
      draw();
      site.cards().then(draw);
      body.append(part);
    }
    const back = link(`Back to ${entry.ref}`, backTo(entry));
    back.className = "fiback";
    body.append(back);
    h.focus({ preventScroll: true });
  }

  // ---- fitting the screen: a phone's keyboard covers the page without resizing it ----
  const vv = window.visualViewport;
  function fit() {
    if (box.hidden || !vv) return;
    if (vv.scale > 1.01) return; // zoomed in on purpose
    box.style.height = `${Math.round(vv.height)}px`;
    box.style.transform = vv.offsetTop ? `translateY(${Math.round(vv.offsetTop)}px)` : "";
  }
  vv?.addEventListener("resize", fit);
  vv?.addEventListener("scroll", fit);
  addEventListener("resize", () => { fit(); if (!box.hidden) growers.forEach(t => { if (t.isConnected) grow(t); }); });

  // Called when someone signs in or out.
  function account() {
    handle = site.me()?.handle || "";
    if (parked && site.accountState() !== "wait" && ADDRESS.test(location.hash)) { parked = false; site.again(); }
    if (/\/page$/.test(location.hash) && on) signedIn?.();
  }
  return { show, account, forReading, forMine, forSermon, loadPosts, rest, noteFor, workOn, dropPost, dropEntries, STORE };
}
