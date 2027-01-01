// The shelf: one shared copy of the texts people are using, so Crossway is asked once for each text
// and not once for every visitor.
//
// Crossway lets a site keep 500 verses at most, and no more than half of any one book, and asks that
// copies be refreshed (https://api.esv.org/). So the shelf holds two kinds of text:
//   upcoming   the readings from today through the coming Sunday and the two weeks after it, soonest
//              first, up to 300 verses. They're loaded before anyone asks, and never make way.
//   recent     whatever else people open, in the room that's left. When it runs out, the text that has
//              gone unopened the longest goes first.
// 300 covers a normal three weeks twice over. Holy Week alone runs to 981 verses, so there the limit
// keeps room for what people really open.
//
// A text more than a day old is still sent, while a fresh copy is fetched behind it. After a week
// without a fresh copy it's thrown out. There is a single shelf, because the limits count every copy
// kept anywhere. It knows when a text was last opened, but not by whom.

import { DurableObject } from "cloudflare:workers";
import { askCrossway, readAnswer, toQuery } from "./crossway.js";

export const MOST = 500, UPCOMING = 300, WEEKS = 2;
const HOUR = 36e5, DAY = 864e5, WEEK = 7 * DAY, RETRY = 6e5;
const ASKS = 35; // texts loaded ahead in one go: the free plan allows 50 requests, and some list the readings
// Half the verses in each book, Genesis to Revelation. From tools/verse_counts.json.
const HALF = [766, 606, 429, 644, 479, 329, 309, 42, 405, 347, 408, 359, 471, 411, 140, 203, 83, 535, 1230, 457, 111, 58, 646, 682, 77, 636, 178, 98, 36, 73, 10, 24, 52, 23, 28, 26, 19, 105, 27, 535, 339, 575, 439, 503, 216, 218, 128, 74, 77, 52, 47, 44, 23, 56, 41, 23, 12, 151, 54, 52, 30, 52, 6, 7, 12, 202];

const LIST = "https://brittlegill.us-west.host.bsky.network/xrpc/com.atproto.repo.listRecords" +
  "?repo=did:plc:try6z4oskna2c5b6t3prmayd&collection=network.cosmik.collection&limit=100";
const READING = /^(?:OT|R1|Ps|Ep|Go)(?: Alt)? (\d{4}-\d{2}-\d{2}) /;

const size = x => Object.values(x.books).reduce((a, b) => a + b, 0);

// Which texts must go so this one fits, or null if it can't. Each is { q, books, used, upcoming }.
export function makeRoom(kept, add) {
  const books = { ...add.books }, drop = [];
  let total = size(add);
  for (const x of kept) { total += size(x); for (const b in x.books) books[b] = (books[b] || 0) + x.books[b]; }
  const over = b => books[b] > (HALF[b] || 0);
  for (const x of kept.filter(x => !x.upcoming).sort((a, b) => a.used - b.used)) {
    if (total <= MOST && !Object.keys(x.books).some(over)) continue;
    drop.push(x.q);
    total -= size(x);
    for (const b in x.books) books[b] -= x.books[b];
  }
  return total <= MOST && !Object.keys(books).some(over) ? drop : null;
}

// The readings worth loading ahead: today's through the second Sunday after the coming one.
export function lookAhead(records, today) {
  const end = new Date(`${today}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + (7 - end.getUTCDay()) % 7 + 7 * WEEKS);
  const last = end.toISOString().slice(0, 10), out = new Map();
  records.map(r => ({ date: r.value?.name?.match(READING)?.[1], ref: (r.value?.description || "").split(" · ")[0].trim() }))
    .filter(x => x.date >= today && x.date <= last && x.ref).sort((a, b) => a.date.localeCompare(b.date))
    .forEach(x => { const q = toQuery(x.ref); if (!out.has(q)) out.set(q, x.date); });
  return out; // the question for Crossway -> the first day it's read
}

export class Shelf extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS texts (q TEXT PRIMARY KEY, body TEXT NOT NULL, books TEXT NOT NULL, got INTEGER NOT NULL, used INTEGER NOT NULL, upcoming TEXT)");
    this.asking = new Map(); // requests on their way, so ten people opening one text at once make one
    this.tried = 0;
  }
  all() {
    return this.sql.exec("SELECT q, books, got, used, upcoming FROM texts").toArray().map(x => ({ ...x, books: JSON.parse(x.books) }));
  }

  // A text that's kept, or null.
  have(q) {
    this.loadAhead();
    const x = this.sql.exec("SELECT body, got, used FROM texts WHERE q = ?", q).toArray()[0], now = Date.now();
    if (!x || now - x.got > WEEK) return null;
    if (now - x.used > HOUR) this.sql.exec("UPDATE texts SET used = ? WHERE q = ?", now, q); // Cloudflare counts every write
    if (now - x.got > DAY) this.ctx.waitUntil(this.ask(q).then(out => this.keep(q, out, true)).catch(e => console.warn("Kept the older copy", q, e)));
    return JSON.parse(x.body);
  }
  // A text, from the shelf or from Crossway: { status, body }.
  async text(q) {
    const body = this.have(q);
    if (body) return { status: 200, body };
    const out = await this.ask(q);
    this.keep(q, out, true);
    return { status: out.status, body: out.body };
  }
  // Where a long reading's sections start: verse numbers only, for the parallel-passages pages.
  sections(slug, ids) {
    if (ids) this.ctx.storage.kv.put(`sections ${slug}`, ids);
    return ids || this.ctx.storage.kv.get(`sections ${slug}`) || null;
  }
  count() {
    const all = this.all(), sum = list => list.reduce((n, x) => n + size(x), 0), ahead = all.filter(x => x.upcoming);
    return { texts: all.length, verses: sum(all), upcoming: { texts: ahead.length, verses: sum(ahead) }, loadedAhead: this.ctx.storage.kv.get("day") || null };
  }

  ask(q) {
    if (!this.asking.has(q)) this.asking.set(q, askCrossway(q, this.env.ESV_API_KEY).then(readAnswer).finally(() => this.asking.delete(q)));
    return this.asking.get(q);
  }
  // Puts a text on the shelf if the limits allow. One loaded ahead is only kept as an upcoming text.
  keep(q, { status, body, books }, opened, date) {
    if (status !== 200 || !books) return false;
    const kept = this.all(), old = kept.find(x => x.q === q), rest = kept.filter(x => x !== old);
    const ahead = rest.filter(x => x.upcoming).reduce((n, x) => n + size(x), 0);
    const upcoming = ahead + size({ books }) <= UPCOMING ? date || old?.upcoming || null : null;
    if (!opened && !upcoming) return false;
    const drop = makeRoom(rest, { q, books });
    if (!drop) return false;
    const now = Date.now();
    for (const x of drop) this.sql.exec("DELETE FROM texts WHERE q = ?", x);
    this.sql.exec("INSERT OR REPLACE INTO texts (q, body, books, got, used, upcoming) VALUES (?, ?, ?, ?, ?, ?)",
      q, JSON.stringify(body), JSON.stringify(books), now, opened ? now : old?.used || 0, upcoming);
    return true;
  }

  // The first visit of each day, in Detroit, brings the upcoming texts up to date. Nobody waits for it.
  loadAhead() {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Detroit" }).format(Date.now());
    if (this.ctx.storage.kv.get("day") === today || Date.now() - this.tried < RETRY) return;
    this.tried = Date.now();
    this.ctx.waitUntil(this.tidy(today).then(() => this.ctx.storage.kv.put("day", today))
      .catch(e => console.warn("The upcoming texts will be tried again in a few minutes", e)));
  }
  async tidy(today) {
    const records = [];
    let cursor = "";
    for (let page = 0; page < 10; page++) {
      const r = await fetch(LIST + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""));
      if (!r.ok) throw new Error(`The readings can't be listed: ${r.status}`);
      const got = await r.json();
      records.push(...got.records || []);
      cursor = got.records?.length ? got.cursor : "";
      if (!cursor) break;
    }
    const ahead = lookAhead(records, today), now = Date.now();
    if (!ahead.size) return;

    // What's here already is sorted out first, in one step, so nothing upcoming can be dropped below.
    this.sql.exec("DELETE FROM texts WHERE got < ?", now - WEEK);
    this.sql.exec("UPDATE texts SET upcoming = NULL");
    const here = new Map(this.all().map(x => [x.q, x]));
    let room = UPCOMING;
    for (const [q, date] of ahead) {
      const x = here.get(q);
      if (!x) continue;
      if ((room -= size(x)) < 0) break;
      this.sql.exec("UPDATE texts SET upcoming = ? WHERE q = ?", date, q);
    }
    let asks = 0;
    for (const [q, date] of ahead) {
      if (now - (here.get(q)?.got || 0) < DAY / 2 && here.has(q)) continue;
      if (++asks > ASKS) break;
      const out = await this.ask(q);
      if (out.status === 429) throw new Error("Crossway asked for a pause");
      if (out.status === 200 && !this.keep(q, out, false, date)) break; // full: what comes later waits to be opened
    }
  }
}
