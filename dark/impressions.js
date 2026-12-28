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
export const titleOf = e => (e.title || "").trim() || `First Impressions on ${e.ref}`;
// Whose words these are: what the person typed, or else their handle once they're signed in.
let handle = "";
const byOf = e => (e.by ?? (store().by || (handle ? `@${handle}` : ""))).trim();
// The day they were written, which is when these were anyone's first impressions, and the service
// they were for if they started from one. People come back to the same text years apart.
const startOf = e => e.created || e.updated || Date.now();
const longDate = ms => new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
const whenOf = e => longDate(startOf(e)) + (e.base ? ` · for ${e.base.slice(11)}` : "");
export function outline(entry, text, esv) {
  const sections = [0, 1].map(g => ({
    head: (entry.heads?.[g] || "").trim() || HEADS[g],
    items: QUESTIONS.map((q, i) => ({ q, i, paras: paras(entry.answers[i]) })).filter(x => groupOf(x.i) === g && x.paras.length)
  })).filter(s => s.items.length);
  for (const x of entry.extra || []) {
    const body = paras(x.body), head = (x.title || "").trim();
    if (body.length || head) sections.push({ head, items: [{ q: null, paras: body }] });
  }
  return { title: titleOf(entry), line: [byOf(entry) && `By ${byOf(entry)}`, whenOf(entry)].filter(Boolean).join(" · "), text: text || [], marks: new Set(entry.marks || []), esv, sections };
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
    for (const x of s.items) out += (x.q ? `<h3>${html(x.q)}</h3>` : "") + x.paras.map(t => `<p>${html(t)}</p>`).join("");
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
        l.bits.forEach((x, j) => {
          s += (j ? " " : "") + (x.n ? `${raised(x.n)}\u00a0` : "");
          const from = bytes(s);
          s += x.text;
          if (o.marks.has(x.v) && x.text) facets.push(facet(from, bytes(s), { $type: `${F}#underline` }));
        });
      });
      add({ $type: "pub.leaflet.blocks.blockquote", plaintext: s, ...(facets.length ? { facets } : {}) });
    }
  }
  if (o.esv) text("(ESV) www.esv.org", [facet(6, 17, { $type: `${F}#link`, uri: "https://www.esv.org/" })], { textSize: "small" });
  for (const s of o.sections) {
    if (s.head) header(2, s.head);
    for (const x of s.items) { if (x.q) header(3, x.q); x.paras.forEach(t => text(t)); }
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
export const ADDRESS = /^#fi(\/([a-z0-9]{8,20}|t\/[A-Za-z0-9%.,:()-]{1,150}(?:~[a-z0-9]{6,12})?)(\/(page|post))?)?$/;

export function impressions(site) {
  const { $, el, button, link, toast, icon } = site;
  const say = text => { $("live").textContent = ""; requestAnimationFrame(() => { $("live").textContent = text; }); };
  const box = $("fi"), down = '<path d="M6 9.5l6 6 6-6"/>', forward = '<path d="M9.5 6l6 6-6 6"/>';
  const svg = d => { const s = el("span", "ic"); s.innerHTML = icon(d); return s; };
  const entryOf = t => store().entries[keyOf(t)];

  // ---- the row among a reading's resources ----
  let justHidden = null; // the reading whose row was hidden a moment ago, so it can be undone
  function goldRow(title, small, href, onHide) {
    const row = el("div", "gold"), a = el("a");
    a.href = href;
    a.append(el("b", null, title), small);
    row.append(a);
    if (onHide) {
      const b = el("button", null, "Hide");
      b.type = "button";
      b.dataset.key = "fi:hide";
      b.setAttribute("aria-label", "Hide first impressions");
      b.addEventListener("click", onHide);
      row.append(b);
    } else a.append(svg(forward));
    return row;
  }
  const sub = (lead, rest) => { const s = el("span"); if (lead) s.append(el("b", null, lead), " · "); s.append(rest); return s; };
  const focusOn = key => document.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
  function forReading(r) {
    const id = r.rkey || keyOf(r);
    if (justHidden !== id) justHidden = null;
    const s = store(), e = entryOf(r), out = { top: null, hidden: [], mine: null };
    if (e?.done) { out.mine = mineRow(e); return out; }
    const quiet = (text, key, work) => { const b = button("quiet", text, work); b.dataset.key = key; return b; };
    if (!s.off && !s.hidden[id]) {
      const n = answered(e);
      out.top = goldRow(n ? "Finish first impressions" : "Record first impressions", sub("Pericopal", n ? `${n} of 9 done` : "9 questions"), addressOf(r), () => {
        change(x => { x.hidden[id] = Date.now(); });
        justHidden = id;
        site.redraw("fi:undo");
        say("First impressions is hidden for this text.");
      });
    } else if (justHidden === id) {
      const p = el("div", "fihid"), row = el("div");
      p.append(el("span", null, s.off ? "First impressions is hidden on every text. It's still on My sermons." : "First impressions is hidden for this text."), row);
      row.append(quiet("Undo", "fi:undo", () => {
        change(x => { delete x.hidden[id]; x.off = false; });
        justHidden = null;
        site.redraw("fi:hide");
      }));
      if (!s.off) row.append(quiet("Hide it on every text", "fi:every", () => {
        change(x => { x.off = true; });
        site.redraw("fi:undo");
        say("First impressions is hidden on every text.");
      }));
      out.top = p;
    }
    if (!s.off && s.hidden[id]) {
      const li = el("li", "res hid"), t = el("span", "title", "Record first impressions"), side = el("div", "side");
      const b = button("", "Unhide", () => {
        change(x => { delete x.hidden[id]; });
        justHidden = null;
        site.redraw("fi:hide");
      });
      b.setAttribute("aria-label", "Unhide: Record first impressions");
      side.append(b);
      li.append(t, side);
      out.hidden.push(li);
    }
    return out;
  }
  // The first impressions behind a sermon: the ones on its reading, or on the same text typed by hand
  // within a few months of it, since people come back to a text years later.
  const DAY = 864e5, SEASON = 120 * DAY;
  function ofSermon(s) {
    const ref = s.text && plainRef(s.text);
    if (!ref) return null;
    return Object.values(store().entries).filter(e => begun(e) && (e.base ? e.base.slice(0, 10) === s.date && plainRef(e.ref) === ref
      : [e.ref, e.typed || ""].some(r => plainRef(r) === ref) && Math.abs(Date.parse(s.date) - startOf(e)) <= SEASON))
      .sort((a, b) => Number(b.done) - Number(a.done) || b.updated - a.updated)[0] || null;
  }
  const recorded = s => !!ofSermon(s)?.done;
  // The row on a sermon's own page. `reading` is undefined until it's known whether Pericopal has the text.
  function forSermon(s, reading) {
    const e = ofSermon(s);
    if (e?.done) return mineRow(e);
    if (e) return forReading(e).top;
    if (!s.text || reading === undefined || s.date < site.today()) return null;
    const t = reading || { ref: s.text };
    if (entryOf(t)?.done) return goldRow("Record first impressions", sub("Pericopal", "9 questions"), "#fi"); // that was for an earlier year, and #fi asks which
    return forReading(t).top;
  }
  function mineRow(e) {
    const ul = el("ul", "rows"), li = el("li", "res"), a = el("a"), main = el("span", "main"), src = el("span", "src");
    a.href = addressOf(e, "page");
    src.append(el("b", null, "Pericopal"), e.post ? " · Posted on Leaflet" : " · Tap to read or edit");
    main.append(el("span", "title", "My First Impressions"), src);
    a.append(main, svg(forward));
    li.append(a);
    ul.append(li);
    return ul;
  }

  // ---- on My sermons, and the page it opens ----
  const startRow = () => goldRow("Record first impressions", sub(null, "Nine questions on any text"), "#fi");

  // Someone who types a text they've already recorded can open that one or start a new one.
  const needsChoice = ref => {
    const e = entryOf({ ref });
    return begun(e) && (e.done || Date.now() - startOf(e) > 30 * 864e5) ? e : null;
  };
  function choose(e, ref, into) {
    into.textContent = "";
    const p = el("p", null, `You recorded ${e.ref} on ${longDate(startOf(e))}.`), row = el("div", "row");
    const again = button("", "Start a new one", () => {
      change(s => {
        const key = keyOf({ ref }), old = s.entries[key];
        if (!old) return;
        old.mark = startOf(old).toString(36);
        s.entries[keyOf(old)] = old;
        delete s.entries[key];
      });
      on = null;
      location.hash = addressOf({ ref });
    }), open = button("main", "Open it", () => { location.hash = addressOf(e, e.done ? "page" : ""); });
    row.append(open, again);
    into.append(p, row);
    open.focus();
  }

  function typedForm() {
    const form = el("form", "fiany"), lab = el("label", "sec", "Any other text"), row = el("div", "fityped"), input = el("input"), err = el("p", "err"), choice = el("div", "fichoice");
    lab.htmlFor = input.id = "fiTyped";
    Object.assign(input, { type: "text", placeholder: "Romans 8:28-39", autocomplete: "off", maxLength: 60 });
    input.setAttribute("autocorrect", "off"); input.spellcheck = false;
    input.setAttribute("aria-describedby", err.id = "fiErr");
    err.setAttribute("aria-live", "polite");
    const go = el("button", "btn main", "Start");
    go.type = "submit";
    row.append(input, go);
    form.append(lab, row, err, choice);
    input.addEventListener("input", () => { err.textContent = ""; choice.textContent = ""; });
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      const ref = input.value.replace(/\s+/g, " ").trim();
      if (!/^(?:[1-3] ?)?[a-z]+\.?(?: [a-z]+){0,3} \d[\d:,–—\- ]*[a-d]?$/i.test(ref)) { err.textContent = "Type one text, such as Romans 8:28-39."; input.focus(); return; }
      const known = await site.readingFor(plainRef(ref), plainRef).catch(() => null); // no need to ask for a text Pericopal already has
      const before = !known && needsChoice(ref);
      if (before) { choose(before, ref, choice); return; }
      const to = known || { ref };
      location.hash = addressOf(to, entryOf(to)?.done ? "page" : "");
    });
    return form;
  }

  // The lists are drawn again when a sign-in finishes loading. The box for typing a text stays as it
  // is, so nobody loses what they were typing.
  let picker = null; // { top, form, end }
  async function start(token) {
    const again = picker && !$("fiStart").hidden;
    site.showOnly("fiStart", "navMine");
    document.title = "Record first impressions · Pericopal";
    const body = $("fiStartBody");
    const draw = (services, sermons) => {
      if (!picker) {
        picker = { top: el("div"), form: typedForm(), end: el("div") };
        body.textContent = "";
        body.append(picker.top, picker.form, picker.end);
      }
      const { top, end } = picker;
      top.textContent = end.textContent = "";
      if (sermons.length) {
        const ul = el("ul");
        sermons.forEach(({ s, reading }) => {
          const li = el("li"), a = el("a");
          a.href = addressOf(reading || { ref: s.text });
          if (!reading) a.addEventListener("click", ev => {
            const e = needsChoice(s.text);
            if (!e) return;
            ev.preventDefault();
            let into = li.querySelector(".fichoice");
            if (!into) li.append(into = el("div", "fichoice"));
            choose(e, s.text, into);
          });
          a.append(el("p", "site", `${site.fmtService(s.date)} · ${s.day}`), el("p", "title", s.text));
          a.insertAdjacentHTML("beforeend", site.RIBBON);
          li.append(a);
          ul.append(li);
        });
        top.append(el("h3", "sec", "My sermons"), ul);
      }
      if (services.length) {
        top.append(el("h3", "sec", "Upcoming"));
        services.forEach(({ pack, readings }) => {
          const card = el("div", "ficard"), refs = el("div", "refs");
          card.append(el("p", "site", site.fmtService(pack.date)), el("p", "day", site.dayOf(pack.base)), refs);
          readings.forEach(r => refs.append(link(r.ref, addressOf(r, entryOf(r)?.done ? "page" : ""))));
          top.append(card);
        });
      }
      const done = Object.values(store().entries).filter(begun).sort((a, b) => b.updated - a.updated);
      if (done.length) {
        const ul = el("ul", "rows");
        done.forEach(e => {
          const li = el("li", "res"), a = el("a"), main = el("span", "main");
          a.href = addressOf(e, e.done ? "page" : "");
          main.append(el("span", "title", e.ref), el("span", "src", `${whenOf(e)} · ${e.post ? "Posted on Leaflet" : e.done ? "Finished" : `${answered(e)} of 9 answered`}`));
          a.append(main, svg(forward));
          li.append(a);
          ul.append(li);
        });
        end.append(el("h3", "sec", "Recorded"), ul);
      }
      const offer = el("label", "fioffer"), tick = el("input");
      tick.type = "checkbox";
      tick.checked = !store().off;
      tick.addEventListener("change", () => change(s => { s.off = !tick.checked; if (tick.checked) s.hidden = {}; }));
      offer.append(tick, el("span", null, "Offer this on every text's resources"));
      end.append(offer);
    };
    if (!again) {
      picker = null;
      window.scrollTo(0, 0);
      body.textContent = "";
      body.append(el("p", "status", "Loading the readings…"));
    }
    const t = site.today();
    let services = [], sermons = [];
    try {
      const packs = (await site.loadPacks()).filter(p => site.isAhead(p.date)).slice(0, 3);
      services = await Promise.all(packs.map(async pack => ({ pack, readings: await site.readingsOf(pack.base) })));
      sermons = (await Promise.all(site.mySermons().filter(s => s.text && s.date >= t).sort((a, b) => a.date.localeCompare(b.date))
        .map(async s => ({ s, reading: (await site.readingsOf(s.base)).find(r => r.ref === s.text) }))))
        .filter(({ s, reading }) => {
          const e = entryOf(reading || { ref: s.text });
          return !e?.done || (!reading && Date.parse(s.date) - startOf(e) > 120 * 864e5); // that was for an earlier year
        });
    } catch (e) { console.error(e); }
    if (site.live(token)) draw(services, sermons);
  }

  // ---- one text ----
  let on = null; // { key, target, entry, text, failed }
  function save(patch) {
    on.entry.created ||= on.entry.updated || Date.now();
    Object.assign(on.entry, patch, { updated: Date.now() });
    change(s => { s.entries[on.key] = on.entry; });
  }
  async function show(address, token) {
    const m = address.match(ADDRESS);
    justHidden = null;
    if (!m || !m[1]) return start(token);
    const page = m[4] || "";
    let target;
    if (m[2].startsWith("t/")) {
      try {
        const [ref, mark] = m[2].slice(2).split("~");
        target = { ref: decodeURIComponent(ref).replace(/\s+/g, " ").trim(), ...(mark ? { mark } : {}) };
      } catch (e) { return start(token); }
    } else {
      if (on?.key !== `c:${m[2]}`) { site.showOnly("fi", null); note("Loading…"); }
      try { target = await site.readingById(m[2]); } catch (e) { console.error(e); }
      if (!site.live(token)) return;
      if (!target) { site.showOnly("fi", null); note("Couldn't load this text. Please try again in a moment."); return; }
    }
    const key = keyOf(target);
    if (on?.key !== key) {
      const saved = store().entries[key];
      on = { key, target, text: null, failed: null,
        entry: saved || { ref: target.ref, ...(target.rkey ? { rkey: target.rkey, base: target.base } : { typed: target.ref }), answers: {}, marks: [], heads: {}, extra: [], at: 0, done: false, post: null } };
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
        : e.status === 429 ? "Too many texts at once. Try again in a minute."
        : "The text can't be loaded right now. You can still answer the questions.";
    }
    of.loading = false;
    if (on === of) box.dispatchEvent(new Event("text"));
  }

  // The Bible text on the page. With `tap`, tapping a verse underlines it.
  function drawText(into, tap, creditTo = into) {
    into.textContent = "";
    creditTo.textContent = "";
    if (!on.text) {
      into.append(el("p", "status", on.failed || "Loading the text…"));
      if (on.failed) {
        const p = el("p", "elsewhere", "Read it on ");
        p.append(link("Bible Gateway", `https://www.biblegateway.com/passage/?search=${encodeURIComponent(on.entry.ref)}&version=ESV`, true));
        into.append(p);
      }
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
  }
  const sampleNote = () => el("p", "sample", "Sample text. The ESV will go here.");
  const whenText = work => { box.ontext = null; if (box.heard) box.removeEventListener("text", box.heard); box.addEventListener("text", box.heard = work); };

  // ---- the questions, one at a time ----
  function drawAsk() {
    const { entry } = on;
    if (entry.at >= 9) return drawReview();
    box.textContent = "";
    const bar = el("div", "fibar"), body = el("div", "fibody"), passage = el("div", "fitext"), sheet = el("div", "fisheet");
    const back = entry.rkey ? `#c/${entry.rkey}` : "#fi";
    bar.append(el("b", null, "First impressions"), link("Finish later", back));
    const h = el("h2", "firef", entry.ref);
    body.tabIndex = 0;
    body.setAttribute("aria-label", "The text");
    body.append(h, el("p", "fihint", "Tap a verse to underline it."));
    if (site.useSample) body.append(sampleNote());
    body.append(passage);
    drawText(passage, true);
    whenText(() => { h.textContent = entry.ref; drawText(passage, true); });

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
    bar.append(el("b", null, "First impressions"), link("Finish later", entry.rkey ? `#c/${entry.rkey}` : "#fi"));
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
    foot.append(button("main wide", "Finish and share", () => { save({ done: true, at: 9 }); go("page"); }));
    box.append(bar, body, foot);
    h.focus({ preventScroll: true });
  }

  // ---- the finished page ----
  const grow = t => { t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; };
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
  function drawPage() {
    const { entry } = on;
    box.textContent = "";
    growers = [];
    const bar = el("div", "fibar line"), body = el("div", "fibody page"), foot = el("div", "fifoot"), passage = el("div", "fitext");
    const questions = link("← Questions", addressOf(entry));
    questions.addEventListener("click", () => { entry.at = 9; });
    bar.append(questions, el("span", "fihint", "Tap any response to edit"));
    body.append(field("t1", "Title", titleOf(entry), `First Impressions on ${entry.ref}`, v => save({ title: v }), true));
    // Their name goes right under the title. Someone who isn't signed in can type one, and it's
    // remembered for the next text. Leaflet shows the author itself, so a post leaves it out.
    const by = el("div", "fiby"), name = field("", "Your name", byOf(entry), "Add your name", v => { save({ by: v }); change(s => { s.by = v.trim(); }); }, true);
    by.append(el("span", null, "By"), name);
    body.append(by, el("p", "fiwhen", whenOf(entry)));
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
        field("t3", QUESTIONS[i], entry.answers[i], "", v => save({ answers: { ...entry.answers, [i]: v } }))));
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
      section.append(head, text, remove);
      extras.append(section);
      [head, text].forEach(grow);
      if (focus) head.focus();
    };
    entry.extra ||= [];
    entry.extra = entry.extra.filter(x => x.title.trim() || x.body.trim());
    body.append(extras);
    entry.extra.forEach(x => drawExtra(x));
    const add = button("dash", "+ Add a section", () => { const x = { title: "", body: "" }; entry.extra.push(x); drawExtra(x, true); });
    body.append(add);
    body.append(button("quiet", "Delete these first impressions", () => site.sure("Delete these first impressions?",
      entry.post ? "Your answers come out of this browser. The post on Leaflet stays up." : "Your answers come out of this browser. This can't be undone.", "Delete", async () => {
        change(s => { delete s.entries[on.key]; });
        const back = entry.rkey ? `#c/${entry.rkey}` : "#fi";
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
            : await (await import("./export.js?v=3"))[type](o, CREDIT);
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
    return { $type: DOC, title: o.title, site: place.uri || `https://leaflet.pub/p/${did()}`, path,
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
    whenText(() => {});
    const bar = el("div", "fibar line"), body = el("div", "fibody post"), foot = el("div", "fifoot");
    bar.append(link("← Your page", addressOf(entry, "page")));
    box.append(bar, body);
    if (entry.post) return drawPosted(body);
    if (!site.me()) {
      const waiting = site.accountState() === "wait";
      body.append(el("h2", "firef", "Post it on Leaflet"), el("p", waiting ? "status" : null, waiting ? "Signing you in…"
        : "Sign in with your Bluesky account to post. Leaflet uses the same one."));
      if (!waiting) body.append(button("main", "Sign in", () => site.askSignIn("Sign in to post your first impressions on Leaflet.")));
      return;
    }
    body.append(el("p", "status", "Looking for your publications…"));
    places().then(list => {
      if (!still()) return;
      body.textContent = "";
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
      body.append(set);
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
            Object.assign(of.entry, { post, updated: Date.now() });
            change(s => { s.entries[of.key] = of.entry; });
          });
          if (on === of && still()) { $("toast").textContent = ""; drawPost(token); say("Posted"); }
        } catch (e) { refused(e); }
        send.busy = false;
        send.textContent = "Post to Leaflet";
        send.removeAttribute("aria-busy");
      });
      foot.append(el("p", "fiwarn", "Anyone can read this post. Leave out names and anything told to you in confidence."), send);
      box.append(foot);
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
    acts.append(edit, button("quiet", "Delete post", () => site.sure("Delete this post?", "It comes off Leaflet. Your answers stay in this browser.", "Delete post", async () => {
      if (!site.me()) return site.askSignIn("Sign in to delete your post.");
      if (p.uri.split("/")[2] !== did()) return toast("This was posted from another account. Sign in with that one to delete it.");
      const of = on;
      try {
        await site.inLine(async () => {
          await site.call("com.atproto.repo.deleteRecord", { repo: did(), collection: DOC, rkey: p.uri.split("/").pop() });
          of.entry.post = null;
          change(s => { s.entries[of.key] = of.entry; });
        });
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
        part.append(el("h3", null, "Let other pastors find it on Pericopal?"), el("p", null, `This adds the link to the resources for ${entry.ref}, with your name.`));
        const b = button("", there ? "Added. Tap to undo" : "+ Add my link", async () => {
          if (b.busy) return;
          if (!site.me()) return site.askSignIn("Sign in to add your link.");
          b.busy = true;
          b.textContent = there ? "Removing…" : "Adding…";
          try { await (there ? site.dropLink(entry.rkey, p.url) : site.addLink(entry.rkey, p.url, { title, siteName: p.name || "Leaflet", description: `First impressions on ${entry.ref}` })); }
          catch (e) { refused(e); }
          draw();
        });
        part.append(b);
      };
      draw();
      body.append(part);
    }
    const back = link(`Back to ${entry.ref}`, entry.rkey ? `#c/${entry.rkey}` : "#fi");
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
    if (/\/page$/.test(location.hash) && on) signedIn?.();
  }
  return { show, account, forReading, forSermon, startRow, recorded, STORE };
}
