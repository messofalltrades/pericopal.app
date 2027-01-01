// The shared lists: one ready-made copy of each service's resources, who saved them and who
// recommends them, so a visitor makes one request and not a hundred or more.
//
// Everything here is a copy of public records that live in people's own accounts. The accounts stay
// the truth, and a visitor whose list can't be had from here still gets it from them directly.
//
// Three things keep the copy right:
//   listening   Jetstream is the whole network's feed of changes, narrowed to the kinds asked for.
//               It's read for a moment every 20 seconds while people are on the site, and every
//               minute when nobody is. A bookmark (the cursor) means nothing is missed between reads.
//               Staying connected all day would use most of Cloudflare's free allowance.
//   a heads-up  When someone saves or removes something on Pericopal, their page says which record
//               changed. It's never taken at its word: the record is read from their own account.
//   checking    Every night the lists are compared with the accounts themselves and put right.
//
// Jetstream can't be asked for "links into Pericopal's collections", only for Semble's kinds of
// record, so everything on Semble arrives and all but ours is ignored. A deletion arrives with only
// the record's address, which is why every link is kept here under its address.

import { DurableObject } from "cloudflare:workers";

const BOT = "did:plc:try6z4oskna2c5b6t3prmayd";
const HOME = "https://brittlegill.us-west.host.bsky.network"; // where Pericopal's own account lives
const JETSTREAM = "https://jetstream.us-east.bsky.network/xrpc/network.bsky.jetstream.subscribeEvents";
const CONSTELLATION = "https://constellation.microcosm.blue/links";

const COLL = "network.cosmik.collection", LINK = "network.cosmik.collectionLink", CARD = "network.cosmik.card",
  CONN = "network.cosmik.connection", GONE = "network.cosmik.collectionLinkRemoval";
const KINDS = [COLL, LINK, CARD, CONN, GONE];
// Profile edits, two or three a second from the whole network, all ignored. Semble can be quiet for
// minutes, and silence looks the same as being behind. With these, an event newer than the start of
// the read always comes soon, and means everything before it has been heard.
const PULSE = "app.bsky.actor.profile";

// The names the weekly build and the page give things. They match app.js.
const PACK = /^(\d{4}-\d{2}-\d{2}) .*Sermon Prep\s*$/i;
const READING = /^(OT|R1|Ps|Ep|Go)(?: Alt)? \d{4}-\d{2}-\d{2} /;
const SERMON = /^(\d{4}-\d{2}-\d{2} .+) Sermon$/;
const packUrl = uri => `https://semble.so/profile/pericopal.app/collections/${rkeyOf(uri)}`;
const RECOMMEND = "HELPFUL";
const isLogos = u => { try { return /(^|\.)(ref\.ly|logos\.com)$/.test(new URL(u).hostname); } catch (e) { return false; } };

const BUSY = 20e3, IDLE = 60e3, LINGER = 15 * 60e3; // how often to listen, and how long someone counts as visiting
const DEAF = 30 * 60e3;   // after this long without hearing anything, visitors are sent to the accounts
const READ = 8000;        // the longest one read of Jetstream lasts
const ASKS = 30;          // requests in one go: the free plan allows 50, and the last few jobs can run a little over
const DAY = 864e5, WEEK = 7 * DAY;

const didOf = uri => uri.split("/")[2], kindOf = uri => uri.split("/")[3], rkeyOf = uri => uri.split("/").pop();
const detroit = opts => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Detroit", ...opts }).format(Date.now());
const shift = (ymd, days) => new Date(Date.parse(`${ymd}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);

// "Go 2027-01-17 Epiphany 2" and "2027-01-17 Epiphany 2 Sermon Prep" both belong to "2027-01-17 Epiphany 2".
export function serviceOf(name) {
  const n = (name || "").trim();
  if (PACK.test(n)) return n.replace(/ Sermon Prep$/i, "");
  return READING.test(n) ? n.replace(/^(OT|R1|Ps|Ep|Go)(?: Alt)? /, "") : null;
}

// The host is sure that the record, or the whole account, isn't there.
const isGone = (status, body) => status === 404 || status === 400 && /RecordNotFound|RepoNotFound|RepoDeactivated|RepoTakendown|RepoSuspended|InvalidRequest/.test(body?.error || "");

// Reads JSON, but never more than a list of records could hold.
async function ask(url) {
  const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  const parts = [], reader = r.body?.getReader(), dec = new TextDecoder();
  for (let size = 0; reader;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > 3e6) { await reader.cancel(); throw new Error(`Too much from ${url}`); }
    parts.push(dec.decode(value, { stream: true }));
  }
  let body = null;
  try { body = JSON.parse(parts.join("") + dec.decode()); } catch (e) { if (r.ok) throw new Error(`Not JSON: ${url}`); }
  return { ok: r.ok, status: r.status, body };
}

export class Lists extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.kv = ctx.storage.kv;
    for (const q of [
      "colls (uri TEXT PRIMARY KEY, cid TEXT, service TEXT, value TEXT)",            // Pericopal's own
      "sermons (uri TEXT PRIMARY KEY, service TEXT, value TEXT)",                    // pastors' sermons
      "links (uri TEXT PRIMARY KEY, coll TEXT, card TEXT, value TEXT)",              // what's in any of those
      "cards (uri TEXT PRIMARY KEY, cid TEXT, url TEXT, value TEXT)",
      "recs (uri TEXT PRIMARY KEY, source TEXT, target TEXT)",
      "gone (uri TEXT PRIMARY KEY, link TEXT)",                                      // taken off a list by Pericopal
      "people (did TEXT PRIMARY KEY, handle TEXT, pds TEXT, at INTEGER)",
      "services (name TEXT PRIMARY KEY, checked INTEGER, trouble INTEGER DEFAULT 0, due INTEGER DEFAULT 0)",
      "jobs (id INTEGER PRIMARY KEY, kind TEXT, arg TEXT, service TEXT, after INTEGER, tries INTEGER DEFAULT 0, UNIQUE (kind, arg, service))"
    ]) this.sql.exec(`CREATE TABLE IF NOT EXISTS ${q}`);
    for (const q of ["links_coll ON links (coll)", "links_card ON links (card)", "recs_target ON recs (target)", "colls_service ON colls (service)", "sermons_service ON sermons (service)", "gone_link ON gone (link)", "jobs_service ON jobs (service)"])
      this.sql.exec(`CREATE INDEX IF NOT EXISTS ${q}`);
    this.made = new Map();     // service -> the list as it was last sent, until something changes
    this.finding = new Map();  // people being looked up, so several records at once make one request
    // Cloudflare puts this to sleep between listens, so anything that has to last is kept in storage.
    this.visited = this.kv.get("visited") || 0;
    this.sweep = null;         // while Pericopal's own account is being read through: the addresses seen
  }
  all(q, ...args) { return this.sql.exec(q, ...args).toArray(); }
  one(q, ...args) { return this.all(q, ...args)[0]; }
  run(q, ...args) { return this.sql.exec(q, ...args).rowsWritten > 0; }

  // ---- what visitors ask for ----
  async wake() { if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now()); }

  // One service's list, as JSON ready to send. Null if it isn't ready, or if nothing has been heard lately.
  async list(service) {
    const idle = Date.now() - this.visited > LINGER, day = detroit(), sent = this.kv.get("sent");
    this.visited = Date.now();
    if (this.visited - (this.kv.get("visited") || 0) > 60e3) this.kv.put("visited", this.visited); // writes are counted too
    await this.wake();
    if (idle) { const next = await this.ctx.storage.getAlarm(); if (next > Date.now() + BUSY) await this.ctx.storage.setAlarm(Date.now() + 1000); }
    if (Date.now() - (this.kv.get("heard") || 0) > DEAF || !this.one("SELECT checked FROM services WHERE name = ?", service)?.checked) return null;
    if (!this.made.has(service)) this.made.set(service, JSON.stringify(this.make(service)));
    this.kv.put("sent", { day, lists: (sent?.day === day ? sent.lists : 0) + 1 });
    return this.made.get(service);
  }
  make(service) {
    const links = {}, cards = new Map(), dids = new Set(), colls = this.all("SELECT uri, value FROM colls WHERE service = ?", service), logos = new Set();
    const into = coll => this.all("SELECT l.uri, l.value, c.uri AS card, c.cid, c.url, c.value AS body FROM links l JOIN cards c ON c.uri = l.card WHERE l.coll = ? AND l.uri NOT IN (SELECT link FROM gone)", coll);
    for (const { uri } of colls) links[uri] = into(uri).map(x => {
      cards.set(x.card, { uri: x.card, cid: x.cid, value: JSON.parse(x.body) });
      if (didOf(x.uri) !== BOT) dids.add(didOf(x.uri)); else if (isLogos(x.url)) logos.add(x.url);
      return { uri: x.uri, value: JSON.parse(x.value) };
    });
    const pack = colls.find(c => PACK.test(JSON.parse(c.value).name)), whole = pack && packUrl(pack.uri);
    const sermons = this.all("SELECT uri, value FROM sermons WHERE service = ?", service).map(s => ({ uri: s.uri, value: JSON.parse(s.value), urls: into(s.uri).map(x => x.url) }))
      .filter(s => s.urls.includes(whole)).map(s => ({ ...s, urls: s.urls.filter(u => u !== whole) }));
    const recs = [...logos].flatMap(t => this.all("SELECT uri, source, target FROM recs WHERE target = ?", t))
      .sort((a, b) => rkeyOf(a.uri) < rkeyOf(b.uri) ? 1 : -1).map(x => ({ did: didOf(x.uri), source: x.source, target: x.target }));
    recs.forEach(x => dids.add(x.did));
    const people = Object.fromEntries([...dids].map(d => [d, this.one("SELECT handle, pds FROM people WHERE did = ?", d)]).filter(x => x[1]));
    return { service, links, cards: [...cards.values()], sermons, recs, people };
  }
  async count() {
    await this.wake();
    const n = t => this.one(`SELECT COUNT(*) AS n FROM ${t}`).n;
    return { services: n("services"), ready: this.one("SELECT COUNT(*) AS n FROM services WHERE checked IS NOT NULL").n, links: n("links"), sermons: n("sermons"), recommendations: n("recs"),
      waiting: n("jobs"), heard: this.kv.get("heard") ? `${Math.round((Date.now() - this.kv.get("heard")) / 1000)} seconds ago` : "not yet", eachListenTakes: this.kv.get("took") ? `${(this.kv.get("took") / 1000).toFixed(1)} seconds` : null,
      sent: this.kv.get("sent") || null, lastCheck: this.kv.get("last") || null };
  }

  // A page's heads-up. Each record is read from the account it's in, so this can't be used to plant anything.
  async changed(uris) {
    const ours = uris.filter(u => new RegExp(`^at://did:[a-z]+:[A-Za-z0-9._:%-]+/(${KINDS.join("|")})/[A-Za-z0-9._~:-]{1,512}$`).test(u)).slice(0, 30);
    await this.wake();
    // Collections first: a link only counts once what it's in is known.
    for (const turn of [ours.filter(u => kindOf(u) === COLL), ours.filter(u => kindOf(u) !== COLL)]) {
      for (const u of turn) if (kindOf(u) !== CARD || this.one("SELECT 1 AS n FROM links WHERE card = ?", u)) this.queue("record", u, null);
      if (!turn.length) continue;
      while (this.working) await this.working;
      await this.work(ASKS / 2); // with room for the cards the links turn out to need
    }
  }

  // ---- listening ----
  async alarm() {
    let wait = BUSY;
    try {
      this.plan();
      const caughtUp = await this.listen().catch(e => { console.warn("Couldn't listen", e); return true; });
      const more = await this.work(ASKS);
      wait = !caughtUp || more ? 1000 : Date.now() - this.visited < LINGER ? BUSY : IDLE;
    } catch (e) { console.error("The lists couldn't be brought up to date", e); }
    await this.ctx.storage.setAlarm(Date.now() + wait);
  }
  // Reads everything since last time. True once nothing older is left to hear.
  async listen() {
    const began = Date.now(), cursor = this.kv.get("cursor") || (began - 60e3) * 1000;
    const r = await fetch(`${JETSTREAM}?${[...KINDS, PULSE].map(k => `collections=${k}`).join("&")}&kinds=commit&cursor=${cursor}`,
      { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "xrpc.v1.json" } });
    const ws = r.webSocket;
    if (!ws) {
      // Jetstream goes back 36 hours. If it's been longer, start from now and check everything.
      if (r.status === 400 && this.kv.get("cursor")) { this.kv.delete("cursor"); this.kv.delete("swept"); }
      throw new Error(`Jetstream answered ${r.status}`);
    }
    const events = [];
    let last = 0, caughtUp = false;
    await new Promise(done => {
      const timer = setTimeout(done, READ), stop = () => { clearTimeout(timer); done(); };
      ws.addEventListener("message", m => {
        let e;
        try { e = JSON.parse(m.data).payload; } catch (err) { return; }
        if (!e?.seq) return;
        last = e.seq;
        if (KINDS.includes(e.collection)) events.push(e);
        if (Date.parse(e.time) >= began) { caughtUp = true; stop(); }
      });
      ws.addEventListener("close", stop);
      ws.addEventListener("error", stop);
      ws.accept();
    });
    try { ws.close(1000, "Caught up"); } catch (e) {}
    const took = Date.now() - began, usual = this.kv.get("took") || took;
    this.ctx.storage.transactionSync(() => {
      for (const e of events) this.apply(`at://${e.did}/${e.collection}/${e.rkey}`, e.operation === "delete" ? null : { cid: e.cid, value: e.record });
      if (last) { this.kv.put("cursor", last); this.kv.put("heard", Date.now()); this.kv.put("took", usual * .9 + took * .1); }
    });
    return caughtUp || !last;
  }

  // ---- one record, new, changed or (with no record) deleted ----
  // Doing the same one twice does no harm, and Jetstream does repeat itself. True if anything changed.
  apply(uri, rec) {
    const change = ({ [COLL]: this.onColl, [LINK]: this.onLink, [CARD]: this.onCard, [CONN]: this.onConn, [GONE]: this.onGone })[kindOf(uri)];
    return change?.call(this, uri, didOf(uri), rec) || false;
  }
  // Something in this collection changed, so its service's list has to be made again when next asked for.
  stale(coll) {
    for (const t of ["colls", "sermons"]) for (const { service } of this.all(`SELECT service FROM ${t} WHERE uri = ?`, coll)) this.made.delete(service);
  }
  onColl(uri, did, rec) {
    this.stale(uri);
    if (did === BOT) {
      const had = this.one("SELECT cid, service FROM colls WHERE uri = ?", uri), service = serviceOf(rec?.value?.name);
      if (!service) { if (had) this.run("DELETE FROM links WHERE coll = ?", uri); return !!had && this.run("DELETE FROM colls WHERE uri = ?", uri); }
      if (had?.cid === rec.cid) return false;
      this.run("INSERT OR REPLACE INTO colls (uri, cid, service, value) VALUES (?, ?, ?, ?)", uri, rec.cid, service, JSON.stringify({ name: rec.value.name }));
      this.made.delete(service);
      // A new service gets its full check once the build has had time to finish it.
      if (!this.one("SELECT 1 AS n FROM services WHERE name = ?", service)) this.run("INSERT INTO services (name, due) VALUES (?, ?)", service, Date.now() + 10 * 60e3);
      return true;
    }
    const had = this.one("SELECT value FROM sermons WHERE uri = ?", uri), service = (rec?.value?.name || "").match(SERMON)?.[1];
    if (!service || !this.one("SELECT 1 AS n FROM services WHERE name = ?", service)) {
      if (had) this.run("DELETE FROM links WHERE coll = ?", uri);
      return !!had && this.run("DELETE FROM sermons WHERE uri = ?", uri);
    }
    const value = JSON.stringify({ name: rec.value.name, description: rec.value.description || "" });
    if (had?.value === value) return false;
    this.run("INSERT OR REPLACE INTO sermons (uri, service, value) VALUES (?, ?, ?)", uri, service, value);
    this.made.delete(service);
    if (!had) this.queue("into", uri, null); // if it was renamed to this, it may already hold links
    return true;
  }
  onLink(uri, did, rec) {
    const coll = rec?.value?.collection?.uri, card = rec?.value?.card?.uri, was = this.one("SELECT coll, value FROM links WHERE uri = ?", uri);
    if (was) this.stale(was.coll);
    const ours = coll && card && (this.one("SELECT 1 AS n FROM colls WHERE uri = ?", coll) || did === didOf(coll) && this.one("SELECT 1 AS n FROM sermons WHERE uri = ?", coll));
    if (!ours) return this.run("DELETE FROM links WHERE uri = ?", uri);
    const { addedAt, createdAt } = rec.value, value = JSON.stringify({ collection: { uri: coll }, card: { uri: card }, addedAt, createdAt });
    if (was?.value === value) return false;
    this.stale(coll);
    this.run("INSERT OR REPLACE INTO links (uri, coll, card, value) VALUES (?, ?, ?, ?)", uri, coll, card, value);
    if (!this.one("SELECT 1 AS n FROM cards WHERE uri = ?", card)) this.queue("record", card, null);
    if (did !== BOT && !this.one("SELECT 1 AS n FROM people WHERE did = ?", did)) this.queue("person", did, null);
    return true;
  }
  onCard(uri, did, rec) {
    const had = this.one("SELECT cid FROM cards WHERE uri = ?", uri);
    for (const { coll } of this.all("SELECT DISTINCT coll FROM links WHERE card = ?", uri)) this.stale(coll);
    if (!rec) return !!had && this.run("DELETE FROM cards WHERE uri = ?", uri);
    // Only cards in use are kept, except Pericopal's own, whose links come right behind them.
    if (had?.cid === rec.cid || !had && did !== BOT && !this.one("SELECT 1 AS n FROM links WHERE card = ?", uri)) return false;
    return this.run("INSERT OR REPLACE INTO cards (uri, cid, url, value) VALUES (?, ?, ?, ?)", uri, rec.cid, rec.value?.content?.url || null, JSON.stringify(rec.value));
  }
  onConn(uri, did, rec) {
    const v = rec?.value, had = this.one("SELECT source, target FROM recs WHERE uri = ?", uri);
    if (had || v?.connectionType === RECOMMEND && isLogos(v.target)) this.made.clear(); // a text can be read at more than one service
    if (v?.connectionType !== RECOMMEND || !isLogos(v.target) || typeof v.source !== "string") return !!had && this.run("DELETE FROM recs WHERE uri = ?", uri);
    if (had?.source === v.source && had.target === v.target) return false;
    if (!this.one("SELECT 1 AS n FROM people WHERE did = ?", did)) this.queue("person", did, null);
    return this.run("INSERT OR REPLACE INTO recs (uri, source, target) VALUES (?, ?, ?)", uri, v.source, v.target);
  }
  // Semble's way for a collection's owner to take off a link that someone else added. Only the owner's counts.
  onGone(uri, did, rec) {
    const link = rec?.value?.removedLink?.uri;
    this.made.clear();
    if (!link || did !== BOT || didOf(rec.value.collection?.uri || "at://") !== BOT) return this.run("DELETE FROM gone WHERE uri = ?", uri);
    if (this.one("SELECT link FROM gone WHERE uri = ?", uri)?.link === link) return false;
    return this.run("INSERT OR REPLACE INTO gone (uri, link) VALUES (?, ?)", uri, link);
  }

  // ---- checking against the accounts themselves ----
  // The work is split into small jobs kept in a table, because each turn may only make so many
  // requests, and so that a restart carries on where it stopped.
  queue(kind, arg, service, after = 0) {
    this.run("INSERT OR IGNORE INTO jobs (kind, arg, service, after) VALUES (?, ?, ?, ?)", kind, arg, service || "", after);
  }
  // After 3 in the morning in Detroit, and the first time ever, everything is checked. Services near
  // today are checked every night, and the archive a seventh at a time.
  plan() {
    const today = detroit();
    const first = !this.kv.get("swept");
    if ((first || this.kv.get("swept") !== today && Number(detroit({ hour: "2-digit", hourCycle: "h23" })) >= 3) && !this.one("SELECT 1 AS n FROM jobs WHERE kind = 'page'")) {
      this.sweep = { first, day: today, seen: new Set(), fixed: 0 };
      if (first && !this.kv.get("cursor")) this.kv.put("cursor", (Date.now() - 60e3) * 1000); // so what happens meanwhile is heard afterwards
      this.queue("page", `${COLL}|`, null);
      this.kv.put("swept", today);
    }
    for (const { name } of this.all("SELECT name FROM services WHERE due > 0 AND due <= ? ORDER BY name < ?, CASE WHEN name >= ? THEN name END, name DESC LIMIT 4", Date.now(), today, today)) this.checkService(name);
  }
  checkService(name) {
    if (this.one("SELECT 1 AS n FROM jobs WHERE service = ? LIMIT 1", name) || this.one("SELECT 1 AS n FROM jobs WHERE kind = 'page'")) return;
    const colls = this.all("SELECT uri, value FROM colls WHERE service = ?", name), pack = colls.find(c => PACK.test(JSON.parse(c.value).name));
    for (const c of colls) this.queue("into", c.uri, name);
    for (const s of this.all("SELECT uri FROM sermons WHERE service = ?", name)) { this.queue("record", s.uri, name); this.queue("into", s.uri, name); }
    if (pack) this.queue("sermons", packUrl(pack.uri), name);
    for (const { url } of this.all("SELECT DISTINCT c.url FROM links l JOIN cards c ON c.uri = l.card JOIN colls k ON k.uri = l.coll WHERE k.service = ? AND l.uri LIKE ?", name, `at://${BOT}/%`)) if (isLogos(url)) this.queue("recs", url, name);
    this.run("UPDATE services SET due = -1, trouble = 0 WHERE name = ?", name);
  }

  // Does jobs until there are none or the requests run out. True if some are left.
  async work(budget) {
    if (this.working) return this.working;
    this.left = budget;
    this.working = (async () => {
      while (this.left > 0) {
        // Cloudflare counts every row a lookup passes over, so these stop as soon as they have enough.
        const due = Date.now(), jobs = this.all("SELECT * FROM jobs WHERE service = '' AND after <= ? ORDER BY id LIMIT 5", due);
        if (jobs.length < 5) jobs.push(...this.all("SELECT * FROM jobs WHERE service <> '' AND after <= ? ORDER BY id LIMIT ?", due, 5 - jobs.length));
        if (!jobs.length) break;
        await Promise.all(jobs.map(async j => {
          try {
            await this[`do_${j.kind}`](j.arg, j.service || null);
            this.run("DELETE FROM jobs WHERE id = ?", j.id);
          } catch (e) {
            console.warn("A check didn't finish", j.kind, j.arg, e?.message);
            if (j.tries < 3) { this.run("UPDATE jobs SET tries = tries + 1, after = ? WHERE id = ?", Date.now() + 30e3 * 4 ** j.tries, j.id); return; }
            // Given up. One person's account being down shouldn't hold up everyone's list, but without the
            // index we can't say a list is whole.
            this.run("DELETE FROM jobs WHERE id = ?", j.id);
            if (j.service && !["record", "person"].includes(j.kind)) this.run("UPDATE services SET trouble = 1 WHERE name = ?", j.service);
            if (j.kind === "page") { this.sweep = null; this.kv.delete("swept"); }
          }
        }));
      }
      this.finish();
      return !!this.one("SELECT EXISTS (SELECT 1 FROM jobs WHERE after <= ?) OR EXISTS (SELECT 1 FROM services WHERE due > 0 AND due <= ?) AS n", Date.now() + 1500, Date.now()).n;
    })().finally(() => { this.working = null; });
    return this.working;
  }
  // A service whose jobs are all done is ready. One that had trouble is tried again in an hour, and
  // keeps whatever standing it had.
  finish() {
    for (const s of this.all("SELECT name, trouble FROM services WHERE due = -1 AND NOT EXISTS (SELECT 1 FROM jobs WHERE service = services.name)"))
      if (s.trouble) this.run("UPDATE services SET due = ? WHERE name = ?", Date.now() + 36e5, s.name);
      else this.run("UPDATE services SET due = 0, checked = ? WHERE name = ?", Date.now(), s.name);
    if (this.sweep?.done && !this.one("SELECT 1 AS n FROM jobs WHERE tries = 0 LIMIT 1") && !this.one("SELECT 1 AS n FROM services WHERE due = -1 OR due > 0 AND due <= ?", Date.now())) {
      this.kv.put("last", { day: this.sweep.day, first: this.sweep.first || undefined, putRight: this.sweep.first ? undefined : this.sweep.fixed });
      this.sweep = null;
    }
  }
  async get(url) { this.left--; return ask(url); }
  fix(uri, rec) { const did = this.apply(uri, rec); if (did && this.sweep) this.sweep.fixed++; return did; }

  // Pericopal's own account, a page at a time: collections, links, cards, then what it took off.
  async do_page(arg) {
    const [kind, cursor] = arg.split("|");
    if (!this.sweep) this.sweep = { first: !this.one("SELECT 1 AS n FROM services WHERE checked IS NOT NULL"), day: detroit(), seen: null, fixed: 0 }; // restarted part way, so nothing is cleared out at the end
    const { ok, status, body } = await this.get(`${HOME}/xrpc/com.atproto.repo.listRecords?repo=${BOT}&collection=${kind}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!ok) throw new Error(`${status} listing ${kind}`);
    this.ctx.storage.transactionSync(() => { for (const r of body.records || []) { this.sweep.seen?.add(r.uri); this.fix(r.uri, r); } });
    if (body.records?.length && body.cursor) { this.queue("page", `${kind}|${body.cursor}`, null); return; }
    const next = [COLL, LINK, CARD, GONE][[COLL, LINK, CARD, GONE].indexOf(kind) + 1];
    if (next) { this.queue("page", `${next}|`, null); return; }
    const { seen } = this.sweep;
    if (seen?.size) this.ctx.storage.transactionSync(() => {
      for (const t of ["colls", "links", "cards", "gone"]) for (const { uri } of this.all(`SELECT uri FROM ${t} WHERE uri LIKE ?`, `at://${BOT}/%`)) if (!seen.has(uri)) this.queue("record", uri, null);
    });
    // Then each service: all of them the first time, and after that the ones near today and a seventh of the rest.
    const today = detroit(), near = name => name >= shift(today, -14) && name < shift(today, 36), turn = Math.floor(Date.now() / DAY) % 7;
    this.all("SELECT name, checked FROM services").forEach(({ name, checked }, i) => {
      if (this.sweep.first || !checked || near(name) || i % 7 === turn) this.run("UPDATE services SET due = ? WHERE name = ? AND due <> -1", Date.now(), name);
    });
    // Cards other people made, which nothing above looks at: all of them if we may have missed something, or a seventh.
    this.all("SELECT uri FROM cards WHERE uri NOT LIKE ? ORDER BY uri", `at://${BOT}/%`).forEach(({ uri }, i) => { if (this.sweep.first || i % 7 === turn) this.queue("record", uri, null); });
    for (const did of new Set(["links", "recs", "sermons"].flatMap(t => this.all(`SELECT uri FROM ${t}`).map(x => didOf(x.uri))))) if (did !== BOT) this.queue("account", did, null);
    this.run("DELETE FROM people WHERE at < ?", Date.now() - 4 * WEEK);
    this.sweep.done = true;
  }
  // Everything the index says points at something: addresses, all pages.
  async pointing(target, kind, path) {
    const out = [];
    let cursor = "";
    for (let i = 0; i < 10; i++) {
      const { ok, status, body } = await this.get(`${CONSTELLATION}?target=${encodeURIComponent(target)}&collection=${kind}&path=${path}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (!ok || !body) throw new Error(`${status} from the index`);
      for (const r of body.linking_records || []) out.push(`at://${r.did}/${r.collection}/${r.rkey}`);
      cursor = body.cursor;
      if (!cursor) break;
    }
    return out;
  }
  // What the index has and we don't gets read, and so does what we have and the index doesn't. Pericopal's
  // own records were just read from its account.
  compare(found, had, service) {
    const a = new Set(found), b = new Set(had);
    for (const u of new Set([...a, ...b])) if (didOf(u) !== BOT && a.has(u) !== b.has(u)) this.queue("record", u, service);
  }
  async do_into(coll, service) {
    const mine = didOf(coll) !== BOT; // a sermon holds only what its own pastor put there
    const found = (await this.pointing(coll, LINK, ".collection.uri")).filter(u => !mine || didOf(u) === didOf(coll));
    this.compare(found, this.all("SELECT uri FROM links WHERE coll = ?", coll).map(x => x.uri), service);
  }
  async do_recs(target, service) {
    this.compare(await this.pointing(target, CONN, ".target"), this.all("SELECT uri FROM recs WHERE target = ?", target).map(x => x.uri), service);
  }
  // A sermon holds Pericopal's collection for the service, so the index can find sermons by that.
  async do_sermons(pack, service) {
    for (const card of await this.pointing(pack, CARD, ".content.url")) if (didOf(card) !== BOT) this.queue("holder", card, service);
  }
  async do_holder(card, service) {
    // One card can be in two sermons, so it's the links that are looked for.
    for (const u of await this.pointing(card, LINK, ".card.uri")) if (didOf(u) === didOf(card) && !this.one("SELECT 1 AS n FROM links WHERE uri = ?", u)) this.queue("sermon", u, service);
  }
  async do_sermon(link, service) {
    const coll = (await this.read(link))?.value?.collection?.uri;
    if (!coll || didOf(coll) !== didOf(link)) return;
    const rec = await this.read(coll);
    if (rec) this.fix(coll, rec);
    if (this.one("SELECT 1 AS n FROM sermons WHERE uri = ?", coll)) this.queue("into", coll, service);
  }
  // One record, read from the account it's in. Null if it's gone.
  async read(uri) {
    const { ok, status, body } = await this.account(didOf(uri), `getRecord?repo=${didOf(uri)}&collection=${kindOf(uri)}&rkey=${encodeURIComponent(rkeyOf(uri))}`);
    if (ok && body?.value) return { cid: body.cid, value: body.value };
    if (isGone(status, body)) return null;
    throw new Error(`${status} reading ${uri}`);
  }
  // Asks someone's account. If it won't answer, they may have moved to another host since we last
  // looked them up, so that's checked before believing that anything is gone.
  async account(did, method) {
    const was = await this.person(did), at = pds => this.get(`${pds}/xrpc/com.atproto.repo.${method}`);
    let r = null, trouble = null;
    try { r = await at(was.pds); } catch (e) { trouble = e; }
    if (did !== BOT && (trouble || !r.ok && r.status !== 429 && r.body?.error !== "RecordNotFound")) {
      const now = await this.find(did, was);
      if (now.pds !== was.pds) return at(now.pds);
    }
    if (trouble) throw trouble;
    return r;
  }
  // An account that was deleted or turned off takes everything in it along, and nobody announces each piece.
  async do_account(did) {
    const { ok, status, body } = await this.account(did, `describeRepo?repo=${did}`);
    if (ok) return;
    if (!isGone(status, body)) throw new Error(`${status} asking for ${did}`);
    for (const t of ["links", "cards", "recs", "sermons"]) for (const { uri } of this.all(`SELECT uri FROM ${t} WHERE uri LIKE ?`, `at://${did}/%`)) this.fix(uri, null);
    this.run("DELETE FROM people WHERE did = ?", did);
    this.made.clear();
  }
  async do_record(uri) { this.fix(uri, await this.read(uri)); }
  async do_person(did) { await this.person(did); }
  async person(did) {
    if (did === BOT) return { handle: "pericopal.app", pds: HOME };
    const had = this.one("SELECT handle, pds, at FROM people WHERE did = ?", did);
    if (had && Date.now() - had.at < WEEK) return had;
    if (!this.finding.has(did)) this.finding.set(did, this.find(did, had).finally(() => this.finding.delete(did)));
    return this.finding.get(did);
  }
  async find(did, had) {
    const { ok, status, body } = await this.get(did.startsWith("did:web:") ? `https://${did.slice(8)}/.well-known/did.json` : `https://plc.directory/${did}`);
    const pds = body?.service?.find(s => s.id.endsWith("#atproto_pds"))?.serviceEndpoint;
    if (!ok || !/^https:\/\/[a-z0-9.-]+$/i.test(pds || "")) { if (had) return had; throw new Error(`${status} looking up ${did}`); }
    const handle = (body.alsoKnownAs || []).find(a => a.startsWith("at://"))?.slice(5) || did;
    this.run("INSERT OR REPLACE INTO people (did, handle, pds, at) VALUES (?, ?, ?, ?)", did, handle, pds, Date.now());
    if (had?.handle !== handle) this.made.clear();
    return { handle, pds };
  }
}
