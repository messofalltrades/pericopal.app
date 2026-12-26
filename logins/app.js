// Pericopal with sign-in: a test copy of the site at /logins.
// Everything a person saves goes to their own account, in Semble's published record
// formats (network.cosmik.*). There is no server and no database behind this page.

const HANDLE = "pericopal.app";
const DID = "did:plc:try6z4oskna2c5b6t3prmayd";
const PAGE = 12;
// The home lists show only each service's overview, named "YYYY-MM-DD ... Sermon Prep".
const PACK_PATTERN = /^(\d{4}-\d{2}-\d{2}) .*Sermon Prep\s*$/i;
const TZ = "America/Detroit";
const KNOWN_PDS = "https://brittlegill.us-west.host.bsky.network";
const CONSTELLATION = "https://constellation.microcosm.blue";
const SEMBLE_API = "https://api.semble.so/xrpc";
const HANDLE_RESOLVER = "https://bsky.social";

const CARD = "network.cosmik.card", COLL = "network.cosmik.collection",
  LINK = "network.cosmik.collectionLink", CONN = "network.cosmik.connection";
const RECOMMEND = "HELPFUL"; // Semble's connection type for "this helped with that"

const READINGS = { OT: "Old Testament", R1: "First Reading", Ps: "Psalm", Ep: "Epistle", Go: "Gospel" };
const READING_ORDER = ["OT", "R1", "Ps", "Ep", "Go"];
const READING_NAME = /^(OT|R1|Ps|Ep|Go)(?: Alt)? \d{4}-\d{2}-\d{2} /;

const $ = id => document.getElementById(id);
const fmtDate = iso => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const rkeyOf = uri => uri.split("/").pop();

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function button(cls, text, onClick) {
  const b = el("button", `btn ${cls}`.trim(), text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}
function link(text, href, outside) {
  const a = el("a", null, text);
  a.href = href;
  if (outside) { a.target = "_blank"; a.rel = "noopener"; }
  return a;
}

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").textContent = ""; }, 7000);
}

async function getJson(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status} for ${url}`), { status: r.status });
  return r.json();
}

// Only ordinary web pages may become links: anyone can add an address to an open collection.
function webUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:" ? x : null;
  } catch (e) { return null; }
}

// Same page, written differently: ignore www, a trailing slash, the #fragment and tracking tags.
function urlKey(u) {
  try {
    const x = new URL(u);
    x.hash = "";
    for (const k of [...x.searchParams.keys()])
      if (/^(utm_|fbclid$|gclid$|mc_|ref$)/i.test(k)) x.searchParams.delete(k);
    return x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search;
  } catch (e) { return String(u); }
}

// Descriptions on Semble carry instructions meant for Semble; the page explains those itself.
function cleanDesc(d) {
  return (d || "")
    .replace(/\s*Start with the readings[^.]*\.\s*/g, " ")
    .replace(/\s*(Open collection|Those are open):\s*add what helped your prep\.?\s*/gi, " ")
    .trim();
}

// "Go 2026-12-31 New Year's Eve" + "Luke 12:35-40 · New Year's Eve, ..." -> reading info
function readingInfo(name, desc) {
  const m = (name || "").match(READING_NAME);
  if (!m) return null;
  const parts = (desc || "").split(" · ");
  return { code: m[1], label: READINGS[m[1]], ref: parts[0].trim(), day: cleanDesc(parts.slice(1).join(" · ")) };
}

// Every collection for one service shares a base name: "2027-01-17 Epiphany 2".
//   overview "… Sermon Prep"   reading "Go …"   a person's sermon "… Sermon"
function serviceBase(name) {
  const n = (name || "").trim();
  if (PACK_PATTERN.test(n)) return n.replace(/ Sermon Prep$/i, "");
  return READING_NAME.test(n) ? n.replace(/^(OT|R1|Ps|Ep|Go)(?: Alt)? /, "") : null;
}
const dayOf = base => base.slice(11);

// ---- identities and records ----
const idCache = { [DID]: Promise.resolve({ pds: KNOWN_PDS, handle: HANDLE }) };
function identity(did) {
  if (!idCache[did]) {
    const url = did.startsWith("did:web:")
      ? `https://${did.slice(8)}/.well-known/did.json`
      : `https://plc.directory/${did}`;
    idCache[did] = getJson(url).then(doc => ({
      pds: (doc.service || []).find(s => s.id.endsWith("#atproto_pds"))?.serviceEndpoint,
      handle: (doc.alsoKnownAs || []).find(a => a.startsWith("at://"))?.slice(5) || did
    }));
    idCache[did].catch(() => { delete idCache[did]; });
  }
  return idCache[did];
}

const recCache = {};
function getRecord(uri) {
  if (!recCache[uri]) {
    recCache[uri] = (async () => {
      const [, , did, coll, rkey] = uri.split("/");
      const { pds } = await identity(did);
      return getJson(`${pds}/xrpc/com.atproto.repo.getRecord?repo=${did}&collection=${coll}&rkey=${rkey}`);
    })();
    recCache[uri].catch(() => { delete recCache[uri]; });
  }
  return recCache[uri];
}

async function listRecords(pds, did, collection, { fresh } = {}) {
  const recs = [];
  let cursor = "";
  do {
    const data = await getJson(`${pds}/xrpc/com.atproto.repo.listRecords?repo=${did}&collection=${collection}&limit=100` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""), fresh ? { cache: "no-store" } : undefined);
    recs.push(...(data.records || []));
    cursor = data.records?.length ? data.cursor || "" : "";
  } while (cursor);
  return recs;
}

// Records anywhere on the network that point at a target, from the public backlink index.
async function backlinks(target, collection, path) {
  const uris = [];
  let cur = "";
  for (let i = 0; i < 10; i++) {
    const data = await getJson(`${CONSTELLATION}/links?target=${encodeURIComponent(target)}` +
      `&collection=${collection}&path=${path}&limit=100` + (cur ? `&cursor=${encodeURIComponent(cur)}` : ""),
      { headers: { Accept: "application/json" } });
    for (const r of data.linking_records || []) uris.push(`at://${r.did}/${r.collection}/${r.rkey}`);
    cur = data.cursor;
    if (!cur) break;
  }
  return uris;
}

// ---- the hide list Joel keeps in community.json ----
// If it can't be read, other people's additions stay hidden rather than showing unchecked.
const hiddenPromise = getJson("community.json", { cache: "no-cache" }).then(j => ({
  accounts: new Set(j.hiddenAccounts || []), links: new Set((j.hiddenLinks || []).map(urlKey))
})).catch(e => { console.error("Couldn't read community.json", e); return null; });

// ---- signing in ----
const SUB_KEY = "@@atproto/oauth-client-browser(sub)";
const framed = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
let session = null;     // the OAuth session, once signed in
let me = null;          // what's in the signed-in person's own account
let accountState = "out"; // out | wait | in | error
let clientPromise = null;

function oauth() {
  if (!clientPromise) {
    clientPromise = import("./oauth.js").then(({ BrowserOAuthClient }) => BrowserOAuthClient.load({
      clientId: "https://pericopal.app/logins/oauth-client-metadata.json",
      handleResolver: HANDLE_RESOLVER,
      onSessionDeleted: sub => { if (me?.did === sub) signedOut("You've been signed out. Sign in again to keep saving."); }
    }));
    clientPromise.catch(() => { clientPromise = null; });
  }
  return clientPromise;
}
function hasStoredSession() {
  try { return !!localStorage.getItem(SUB_KEY); } catch (e) { return false; }
}

function signedOut(message) {
  session = null; me = null; accountState = "out";
  if (message) toast(message);
  drawAccount();
  refresh();
}

async function signedIn(s) {
  session = s;
  accountState = "wait";
  drawAccount();
  const mine = { did: s.sub, handle: s.sub, pds: null, colls: new Map(), links: new Map(), conns: new Map(), cards: new Map() };
  try {
    const id = await identity(s.sub);
    mine.handle = id.handle; mine.pds = id.pds;
    const load = async (type, map) => {
      for (const r of await listRecords(mine.pds, mine.did, type, { fresh: true })) map.set(r.uri, r);
    };
    // Cards can run to thousands, so the page doesn't wait for them; saving does.
    let cards = null;
    mine.cardsReady = () => {
      cards ||= load(CARD, mine.cards);
      cards.catch(() => { cards = null; }); // so the next save tries again
      return cards;
    };
    mine.cardsReady();
    await Promise.all([load(COLL, mine.colls), load(LINK, mine.links), load(CONN, mine.conns)]);
    if (session !== s) return;
    me = mine;
    accountState = "in";
  } catch (e) {
    if (session !== s) return;
    console.error(e);
    accountState = "error";
  }
  drawAccount();
  refresh();
  if (me) checkSemble();
}

function drawAccount() {
  const who = $("who");
  who.textContent = "";
  if (framed) { who.append(link("Open in its own tab to sign in", location.href, true)); return; }
  if (accountState === "in") {
    who.append(el("span", null, `@${me.handle}`), button("quiet", "Sign out", signOut));
  } else if (accountState === "wait") {
    who.append(el("span", "status", "Signing in…"));
  } else if (accountState === "error") {
    who.append(el("span", null, "Couldn't load your account."), button("quiet", "Try again", () => signedIn(session)),
      button("quiet", "Sign out", signOut));
  } else {
    who.append(button("", "Sign in", () => askSignIn()));
  }
}

async function signOut() {
  const s = session;
  // Forgotten here first, so closing the page before the account server answers still counts.
  try { localStorage.removeItem(SUB_KEY); } catch (e) {}
  signedOut();
  try { await s?.signOut(); } catch (e) { console.warn(e); }
  $("live").textContent = "Signed out";
}

function askSignIn(why) {
  if (framed) { toast("Open this page in its own tab to sign in."); return; }
  if (accountState === "wait") { toast("Still signing you in. Try again in a moment."); return; }
  if (accountState === "error") { toast("Your account didn't load. Tap Try again at the top."); return; }
  $("signInWhy").textContent = why || "Keep track of the sermons you're working on, and share what helped.";
  $("signInErr").textContent = "";
  $("signInDialog").showModal();
}

// "@Joel.example " -> "joel.example"; a bare name is taken as a bsky.social one.
function tidyHandle(v) {
  let h = v.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "").trim().replace(/^@/, "");
  if (/^did:/.test(h) || /^https?:\/\//.test(h)) return h;
  h = h.toLowerCase();
  return h && !h.includes(".") ? `${h}.bsky.social` : h;
}

onSubmit("signInDialog", "signInGo", "Opening…", async () => {
  const h = tidyHandle($("handle").value);
  if (!h) return fail("signInErr", "handle", "Enter your handle first.");
  let client;
  try { client = await oauth(); }
  catch (e) { console.error(e); return fail("signInErr", "handle", "Sign-in couldn't start. Check your connection and try again."); }
  try {
    // Leaves this page. The hash brings the person back to where they were.
    await client.signInRedirect(h, { state: JSON.stringify({ hash: location.hash }) });
  } catch (e) {
    console.error(e);
    const lookup = /resolv|identity|handle/i.test(`${e?.name} ${e?.message}`);
    return fail("signInErr", "handle", lookup
      ? `Couldn't find an account called ${h}. Check the spelling.`
      : "Sign-in didn't finish. Please try again.");
  }
});

const HASH = /^#(c\/[a-z0-9]+|s\/[a-z0-9]+|mine|past)$/i;
function hashFrom(state) {
  try { const h = JSON.parse(state).hash; return HASH.test(h) ? h : ""; } catch (e) { return ""; }
}

// Must run before the page reads the hash: the answer from the sign-in page arrives there.
async function startSession() {
  if (framed) { drawAccount(); return; }
  const p = new URLSearchParams(location.hash.slice(1));
  const back = p.has("state") && (p.has("code") || p.has("error"));
  if (!back && !hasStoredSession()) { drawAccount(); return; }
  accountState = "wait";
  drawAccount();
  const failed = e => {
    console.error(e);
    signedOut(!back ? "Please sign in again to keep saving."
      : e?.params?.get?.("error") === "access_denied" ? "Sign-in was cancelled."
      : "Sign-in didn't finish. Please try again.");
  };
  if (!back) { // the page can show while this runs
    oauth().then(c => c.init()).then(x => x?.session ? signedIn(x.session) : signedOut(), failed);
    return;
  }
  $("list").firstElementChild.textContent = "Signing you in…";
  const home = state => history.replaceState(null, "", location.pathname + hashFrom(state));
  try {
    const result = await (await oauth()).init();
    home(result?.state);
    if (result?.session) signedIn(result.session); else signedOut();
  } catch (e) {
    home(e?.state);
    failed(e);
  }
}

// ---- writing to the person's own account ----
async function call(method, body) {
  let r;
  try {
    r = await session.fetchHandler(`/xrpc/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
    });
  } catch (e) {
    if (/Token(Refresh|Revoked|Invalid)Error/.test(e?.name || "")) {
      signedOut("Your sign-in has expired. Sign in again to keep saving.");
      throw Object.assign(e, { told: true });
    }
    throw e;
  }
  if (!r.ok) {
    const info = await r.json().catch(() => ({}));
    throw Object.assign(new Error(`${method}: ${r.status} ${info.error || ""} ${info.message || ""}`), { status: r.status });
  }
  return r.json();
}
const mapFor = type => ({ [CARD]: me.cards, [COLL]: me.colls, [LINK]: me.links, [CONN]: me.conns })[type];

async function create(type, record) {
  const value = { $type: type, ...record };
  const owner = me;
  const out = await call("com.atproto.repo.createRecord", { repo: owner.did, collection: type, record: value });
  const rec = { uri: out.uri, cid: out.cid, value };
  recCache[rec.uri] = Promise.resolve(rec);
  if (me === owner) mapFor(type).set(rec.uri, rec);
  return rec;
}
async function put(type, uri, cid, value) {
  const out = await call("com.atproto.repo.putRecord",
    { repo: me.did, collection: type, rkey: rkeyOf(uri), record: value, swapRecord: cid });
  const rec = { uri, cid: out.cid, value };
  recCache[uri] = Promise.resolve(rec);
  mapFor(type).set(uri, rec);
  return rec;
}
async function remove(uris) {
  const owner = me;
  for (let i = 0; i < uris.length; i += 100) {
    const part = uris.slice(i, i + 100);
    await call("com.atproto.repo.applyWrites", {
      repo: owner.did,
      writes: part.map(u => ({ $type: "com.atproto.repo.applyWrites#delete", collection: u.split("/")[3], rkey: rkeyOf(u) }))
    });
    for (const u of part) {
      delete recCache[u];
      if (me === owner) mapFor(u.split("/")[3]).delete(u);
    }
  }
}
const strong = r => ({ uri: r.uri, cid: r.cid });
const now = () => new Date().toISOString();
const via = ref => ref ? { provenance: { $type: "network.cosmik.defs#provenance", via: strong(ref) } } : {};

const META = ["title", "description", "author", "publishedDate", "siteName", "imageUrl", "type", "doi", "isbn"];
function copyMeta(m) {
  const out = { $type: "network.cosmik.card#urlMetadata" };
  for (const k of META) if (typeof m?.[k] === "string" && m[k]) out[k] = [...m[k]].slice(0, 1000).join("");
  return out;
}

// One Semble card per address: use the person's own card if they already have it.
async function ensureCard(url, meta, source) {
  await me.cardsReady();
  const key = urlKey(url);
  for (const r of me.cards.values())
    if (r.value?.type === "URL" && r.value.content?.url && urlKey(r.value.content.url) === key) return { card: r, fresh: false };
  const card = await create(CARD, {
    type: "URL",
    content: { $type: "network.cosmik.card#urlContent", url, metadata: copyMeta(meta) },
    createdAt: now(), ...via(source)
  });
  return { card, fresh: true };
}

async function addToCollection(collRef, url, meta, source) {
  const { card, fresh } = await ensureCard(url, meta, source);
  const at = now();
  const made = await create(LINK, {
    collection: strong(collRef), card: strong(card), addedBy: me.did, addedAt: at, createdAt: at, ...via(source)
  });
  if (fresh) queueCheck(made.uri, collRef.uri, url);
  return made;
}

// Semble reads new records from the network, and takes a while over a new card. A link that
// arrives in that gap is skipped there, though it is saved and shows here. So each link to a
// brand new card is looked up on Semble once, later, and saved again if Semble missed it.
const CHECK_KEY = "pericopal-semble-check", CHECK_AFTER = 30000;
let checkTimer;
function readChecks() { try { return JSON.parse(localStorage.getItem(CHECK_KEY)) || []; } catch (e) { return []; } }
function writeChecks(list) { try { localStorage.setItem(CHECK_KEY, JSON.stringify(list.slice(-50))); } catch (e) {} }
function queueCheck(linkUri, coll, url) {
  writeChecks([...readChecks(), { did: me.did, link: linkUri, coll, url, at: Date.now(), tries: 0 }]);
  clearTimeout(checkTimer);
  checkTimer = setTimeout(checkSemble, CHECK_AFTER + 1000);
}
let checking = false;
async function checkSemble() {
  if (checking || !me) return;
  checking = true;
  const owner = me;
  try {
    for (const c of readChecks()) {
      if (me !== owner) break;
      if (c.did !== owner.did) continue;
      if (Date.now() - c.at < CHECK_AFTER) { clearTimeout(checkTimer); checkTimer = setTimeout(checkSemble, CHECK_AFTER); continue; }
      const drop = () => writeChecks(readChecks().filter(x => x.link !== c.link));
      if (c.again) { await create(LINK, c.again); drop(); continue; } // interrupted half way last time
      const rec = owner.links.get(c.link);
      if (!rec) { drop(); continue; }
      let page;
      try {
        page = await getJson(`${SEMBLE_API}/network.cosmik.collection.getByAtUri?handle=${encodeURIComponent(c.coll.split("/")[2])}` +
          `&recordKey=${rkeyOf(c.coll)}&limit=50&sortBy=createdAt&sortOrder=desc`);
      } catch (e) {
        // Semble is down, or doesn't have the collection yet. Try on a later visit, three times at most.
        if ((c.tries || 0) >= 2) drop();
        else writeChecks(readChecks().map(x => x.link === c.link ? { ...x, tries: (x.tries || 0) + 1 } : x));
        continue;
      }
      if (!Array.isArray(page.urlCards)) { drop(); continue; }
      if (!page.urlCards.some(u => urlKey(u.url) === urlKey(c.url))) {
        // The old copy goes first: if Semble is only running late, taking it out second
        // would undo the new one there. The record is kept until the new copy is saved.
        const again = { ...rec.value, createdAt: now() };
        writeChecks(readChecks().map(x => x.link === c.link ? { ...x, again } : x));
        await remove([c.link]);
        await create(LINK, again);
      }
      drop();
    }
  } catch (e) { console.warn("Semble check stopped", e); }
  finally { checking = false; }
}

// ---- my sermons: closed Semble collections named "2027-01-17 Epiphany 2 Sermon" ----
const SERMON = /^(\d{4}-\d{2}-\d{2}) (.+) Sermon$/;
function asSermon(rec) {
  const m = (rec.value?.name || "").match(SERMON);
  if (!m) return null;
  return { rec, uri: rec.uri, rkey: rkeyOf(rec.uri), date: m[1], day: m[2], base: `${m[1]} ${m[2]}`,
    ref: (rec.value.description || "").split(" · ")[0].trim() || m[2] };
}
const mySermons = () => me ? [...me.colls.values()].map(asSermon).filter(Boolean) : [];
const sermonFor = base => base ? mySermons().filter(s => s.base === base)
  .sort((a, b) => new Date(a.rec.value.createdAt) - new Date(b.rec.value.createdAt))[0] || null : null;
const linksIn = collUri => me ? [...me.links.values()].filter(l => l.value?.collection?.uri === collUri) : [];

const SEMBLE_COLL = /^https:\/\/semble\.so\/profile\/pericopal\.app\/collections\/([a-z0-9]+)\/?$/i;
const collUrl = rkey => `https://semble.so/profile/${HANDLE}/collections/${rkey}`;

async function subFor(rkey) {
  try {
    const rec = await getRecord(`at://${DID}/${COLL}/${rkey}`);
    return { rkey, name: rec.value?.name, desc: rec.value?.description };
  } catch (e) { return { rkey }; }
}

// What's saved in one of the person's sermons, newest first.
async function sermonItems(sermon) {
  const out = await Promise.all(linksIn(sermon.uri).map(async l => {
    try {
      const rec = me.cards.get(l.value.card.uri) || await getRecord(l.value.card.uri);
      const card = rec.value;
      if (card?.type !== "URL" || !webUrl(card.content?.url)) return null;
      const inner = card.content.url.match(SEMBLE_COLL);
      return { card, ref: strong(rec), sub: inner ? await subFor(inner[1]) : null,
        addedAt: l.value.addedAt || l.value.createdAt, adder: me.did, savers: [me.did], mineLinks: [l.uri] };
    } catch (e) { console.warn("Skipped a saved link", e); return null; }
  }));
  const byUrl = new Map();
  for (const it of out.filter(Boolean)) if (!byUrl.has(urlKey(it.card.content.url))) byUrl.set(urlKey(it.card.content.url), it);
  return [...byUrl.values()].sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt));
}
// The person's links from one collection to one address, whichever of their cards they use.
const savedLinks = (sermon, url) => linksTo(sermon.uri, url);
function linksTo(collUri, url) {
  const key = urlKey(url);
  return linksIn(collUri).filter(l => {
    const c = me.cards.get(l.value.card?.uri);
    return c?.value?.content?.url && urlKey(c.value.content.url) === key;
  });
}
const savedCount = sermon => linksIn(sermon.uri).filter(l =>
  !SEMBLE_COLL.test(me.cards.get(l.value.card?.uri)?.value?.content?.url || "")).length;

// Ask which text, then save the sermon. Resolves to the sermon, or null if cancelled.
function chooseText({ base, sermon, preferred }) {
  return new Promise(resolve => {
    const box = $("textOptions");
    $("textTitle").textContent = sermon ? "Change your text" : `Your ${dayOf(base)} sermon`;
    $("textGo").textContent = sermon ? "Save text" : "Start my sermon";
    $("textErr").textContent = "";
    $("otherText").value = "";
    box.textContent = "";
    box.append(el("p", "status", "Loading the readings…"));
    $("otherWrap").hidden = true;
    let choices = [], done = false;
    const dialog = $("textDialog");
    const picked = () => box.querySelector("input:checked")?.value;
    const draw = () => {
      box.textContent = "";
      [...choices, { value: "other", text: "Another text" }].forEach(c => {
        const lab = el("label", "opt"), i = el("input");
        i.type = "radio"; i.name = "text"; i.value = c.value;
        i.addEventListener("change", () => { $("otherWrap").hidden = picked() !== "other"; $("textErr").textContent = ""; });
        lab.append(i, el("span", null, c.text));
        box.append(lab);
      });
      const current = sermon && choices.find(c => c.ref === sermon.ref);
      const start = sermon ? (current ? current.value : "other") : preferred || null;
      const want = start && box.querySelector(`input[value="${CSS.escape(start)}"]`);
      if (want) want.checked = true;
      if (sermon && !current) $("otherText").value = sermon.ref;
      $("otherWrap").hidden = picked() !== "other";
    };
    servicePack(base).then(async pack => {
      const { items } = await loadItems(pack.rec.uri);
      choices = items.filter(i => i.sub).map(i => ({ sub: i.sub, r: readingInfo(i.sub.name, i.sub.desc) })).filter(x => x.r)
        .sort((a, b) => READING_ORDER.indexOf(a.r.code) - READING_ORDER.indexOf(b.r.code))
        .map(x => ({ value: x.sub.rkey, ref: x.r.ref, text: x.r.ref.startsWith(x.r.label) ? x.r.ref : `${x.r.label}: ${x.r.ref}` }));
    }).catch(e => console.error(e)).finally(() => { if (!done) draw(); });

    dialog.onclose = () => { done = true; dialog.onclose = null; dialog.commit = null; resolve(dialog.result || null); dialog.result = null; };
    dialog.commit = async () => {
      const v = picked();
      if (!v) return fail("textErr", null, "Pick a text first.");
      const other = $("otherText").value.replace(/\s+/g, " ").trim();
      if (v === "other" && !other) return fail("textErr", "otherText", "Type your text, such as Romans 8:28-39.");
      const choice = choices.find(c => c.value === v);
      const ref = (choice ? choice.ref : other).replace(/ · /g, " ");
      try {
        dialog.result = sermon ? await changeText(sermon, ref, choice) : await startSermon(base, ref, choice);
        dialog.close();
      } catch (e) {
        console.error(e);
        if (e.told) { dialog.close(); return; }
        fail("textErr", null, "That didn't save. Please try again.");
      }
    };
    dialog.showModal();
  });
}
onSubmit("textDialog", "textGo", "Saving…", () => $("textDialog").commit?.());

async function startSermon(base, ref, choice) {
  const existing = sermonFor(base);
  if (existing) return existing;
  const at = now();
  const rec = await create(COLL, {
    name: `${base} Sermon`.slice(0, 100), description: `${ref} · ${dayOf(base)}`.slice(0, 500),
    accessType: "CLOSED", collaborators: [], createdAt: at, updatedAt: at
  });
  if (choice) {
    // The reading's own Pericopal collection goes in first. The sermon stands without it.
    try { await addReading(rec, choice.value); } catch (e) { if (e.told) throw e; console.warn(e); }
  }
  $("live").textContent = `Started your sermon on ${ref}`;
  return asSermon(rec);
}
async function addReading(collRec, rkey) {
  const sub = await subFor(rkey);
  return addToCollection(collRec, collUrl(rkey), { title: sub.name, description: sub.desc, siteName: "Semble" });
}
async function changeText(sermon, ref, choice) {
  const value = { ...sermon.rec.value, description: `${ref} · ${sermon.day}`.slice(0, 500), updatedAt: now() };
  const rec = await put(COLL, sermon.uri, sermon.rec.cid, value);
  const old = linksIn(sermon.uri).filter(l => {
    const m = (me.cards.get(l.value.card?.uri)?.value?.content?.url || "").match(SEMBLE_COLL);
    return m && m[1] !== choice?.value;
  }).map(l => l.uri);
  if (choice && !savedLinks(asSermon(rec), collUrl(choice.value)).length) await addReading(rec, choice.value);
  if (old.length) await remove(old);
  $("live").textContent = `Your text is now ${ref}`;
  return asSermon(rec);
}

// ---- things a tap does ----
const busy = new Set();
// Runs one tap at a time per button, redraws, and puts keyboard focus back on it.
async function tap(key, work) {
  if (busy.has(key)) return;
  busy.add(key);
  redraw(key);
  try { await work(); }
  catch (e) { console.error(e); if (!e.told) toast("That didn't save. Check your connection and try again."); }
  finally { busy.delete(key); redraw(key); }
}
function redraw(key) {
  renderOpen?.();
  if (key) [...document.querySelectorAll("[data-key]")].find(b => b.dataset.key === key && !b.closest("[hidden]"))?.focus({ preventScroll: true });
}

async function toggleSave(it, ctx) {
  if (!me) return askSignIn("Sign in to save this to your sermon.");
  const url = it.card.content.url;
  let sermon = ctx.sermon ? mySermons().find(s => s.uri === ctx.sermon) : sermonFor(ctx.base);
  if (!sermon) {
    sermon = await chooseText({ base: ctx.base, preferred: ctx.rkey });
    redraw();
    if (!sermon) return;
  }
  await tap(`save:${urlKey(url)}`, async () => {
    await me.cardsReady();
    const have = savedLinks(sermon, url).map(l => l.uri);
    if (have.length) {
      await remove(have);
      $("live").textContent = "Removed from your sermon";
    } else {
      await addToCollection(sermon.rec, url, it.card.content.metadata, it.ref);
      $("live").textContent = `Saved to your sermon on ${sermon.ref}`;
    }
  });
}

// A recommendation is a Semble connection from the resource to the reading's Logos link.
const myRecs = (url, logos) => me ? [...me.conns.values()].filter(c => c.value?.connectionType === RECOMMEND &&
  c.value.target === logos && urlKey(c.value.source) === urlKey(url)) : [];
async function toggleRecommend(it, ctx) {
  if (!me) return askSignIn("Sign in to recommend this to others preaching this text.");
  const url = it.card.content.url;
  await tap(`rec:${urlKey(url)}`, async () => {
    const have = myRecs(url, ctx.logos).map(c => c.uri);
    if (have.length) {
      await remove(have);
      $("live").textContent = "Recommendation removed";
    } else {
      const at = now();
      await create(CONN, { source: url, target: ctx.logos, connectionType: RECOMMEND, createdAt: at, updatedAt: at });
      $("live").textContent = "Recommended";
    }
  });
}

// Everyone else's recommendations for a text: address -> accounts.
async function loadRecs(logos) {
  const hidden = await hiddenPromise;
  const out = new Map();
  if (!hidden) return out;
  const recs = await Promise.allSettled((await backlinks(logos, CONN, ".target")).map(async u => ({ did: u.split("/")[2], v: (await getRecord(u)).value })));
  for (const r of recs) {
    if (r.status !== "fulfilled" || r.value.v?.connectionType !== RECOMMEND || r.value.v.target !== logos) continue;
    const key = urlKey(r.value.v.source);
    if (hidden.accounts.has(r.value.did) || hidden.links.has(key)) continue;
    out.set(key, (out.get(key) || new Set()).add(r.value.did));
  }
  return out;
}

// ---- adding a link to a reading's open collection ----
let adding = null, titleFor = "";
function askAdd(ctx) {
  if (!me) return askSignIn("Sign in to add a link for others preaching this text.");
  adding = ctx;
  titleFor = "";
  $("addRef").textContent = ctx.title;
  $("addUrl").value = ""; $("addName").value = ""; $("addErr").textContent = "";
  $("addName").placeholder = "Fills in by itself";
  const sermon = sermonFor(ctx.base);
  $("addAlsoWrap").hidden = !sermon;
  $("addAlso").checked = false;
  if (sermon) $("addAlsoWrap").querySelector("span").textContent = `Also save to my sermon on ${sermon.ref}`;
  $("addDialog").showModal();
}
function readAddress() {
  let v = $("addUrl").value.trim();
  if (v && !/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
  const u = webUrl(v);
  return u && u.hostname.includes(".") && !u.username && !u.password && u.href.length <= 2000 ? u.href : null;
}
// Semble looks the page up: this page can't read other sites itself.
const lookups = {};
function lookUp(url) {
  lookups[url] ||= getJson(`${SEMBLE_API}/network.cosmik.card.getUrlMetadata?url=${encodeURIComponent(url)}`,
    { signal: AbortSignal.timeout(9000) }).then(j => j.metadata || {});
  lookups[url].catch(() => { delete lookups[url]; });
  return lookups[url];
}
async function fillTitle() {
  const url = readAddress();
  if (!url || url === titleFor) return;
  titleFor = url;
  const before = $("addName").value;
  $("addName").placeholder = "Looking up the title…";
  let title = "";
  try { title = (await lookUp(url)).title || ""; } catch (e) { console.warn(e); }
  if (titleFor !== url) return;
  $("addName").placeholder = title ? "" : "Type a title";
  if ($("addName").value === before) $("addName").value = title;
}
$("addUrl").addEventListener("change", fillTitle);
$("addUrl").addEventListener("paste", () => setTimeout(fillTitle));

onSubmit("addDialog", "addGo", "Adding…", async () => {
  const ctx = adding, url = readAddress();
  if (!url) return fail("addErr", "addUrl", "Enter a full web address, such as https://example.com/article.");
  const key = urlKey(url);
  if (ctx.keys().has(key)) return fail("addErr", "addUrl", "That link is already in this collection.");
  const hidden = await hiddenPromise;
  if (hidden?.links.has(key)) return fail("addErr", "addUrl", "That link can't be added here.");
  let meta = {};
  try { meta = await lookUp(url); } catch (e) {}
  const title = $("addName").value.replace(/\s+/g, " ").trim() || meta.title;
  if (!title) return fail("addErr", "addName", "Add a title so people know what it is.");
  meta = { ...meta, title };
  try {
    const coll = await getRecord(ctx.uri);
    await addToCollection(coll, url, meta);
  } catch (e) {
    console.error(e);
    if (e.told) { $("addDialog").close(); return; }
    return fail("addErr", null, "That didn't save. Please try again.");
  }
  const also = $("addAlso").checked && !$("addAlsoWrap").hidden, sermon = sermonFor(ctx.base);
  $("addDialog").close();
  let note = "Added to the Community tab.";
  if (also && sermon && !savedLinks(sermon, url).length) {
    try { await addToCollection(sermon.rec, url, meta); note = "Added, and saved to your sermon."; }
    catch (e) { console.error(e); note = "Added, but it didn't save to your sermon."; }
  }
  toast(note);
  ctx.tab.open = 1;
  redraw();
});

function removeAdded(it, ctx) {
  sure("Remove your link?", "It comes off this page for everyone. It stays in your Semble library.", "Remove link",
    () => tap(`del:${urlKey(it.card.content.url)}`, async () => {
      await me.cardsReady();
      await remove(linksTo(ctx.uri, it.card.content.url).map(l => l.uri));
    }));
}

// ---- dialogs ----
function fail(errId, fieldId, text) {
  $(errId).textContent = text;
  if (fieldId) $(fieldId).focus();
}
function onSubmit(dialogId, goId, busyText, work) {
  const d = $(dialogId), go = $(goId);
  let working = false;
  d.querySelector("form").addEventListener("submit", async e => {
    e.preventDefault();
    if (working) return;
    working = true;
    const label = go.textContent;
    go.textContent = busyText;
    go.setAttribute("aria-busy", "true");
    d.querySelectorAll(".err").forEach(x => { x.textContent = ""; });
    try { await work(); }
    finally { working = false; if (go.textContent === busyText) go.textContent = label; go.removeAttribute("aria-busy"); }
  });
  d.addEventListener("cancel", e => { if (working && dialogId !== "signInDialog") e.preventDefault(); });
  d.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => { if (!working || dialogId === "signInDialog") d.close(); }));
  d.addEventListener("input", () => d.querySelectorAll(".err").forEach(x => { x.textContent = ""; }));
}
let sureWork = null;
function sure(title, text, go, work) {
  $("sureTitle").textContent = title; $("sureText").textContent = text; $("sureGo").textContent = go;
  sureWork = work;
  $("sureDialog").showModal();
}
onSubmit("sureDialog", "sureGo", "One moment…", async () => { $("sureDialog").close(); await sureWork?.(); });

// ---- home: Upcoming and Past services ----
const list = $("list"), more = $("more"), moreBtn = $("moreBtn");
let packsPromise = null, view = "upcoming", shown = 0, current = [];

const today = () => new Intl.DateTimeFormat("en-CA",
  { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const fmtService = ymd => new Date(`${ymd}T12:00:00Z`).toLocaleDateString(undefined,
  { timeZone: "UTC", weekday: "long", year: "numeric", month: "short", day: "numeric" });

// Every pack on the account, oldest service first; same-day services in build order.
function loadPacks() {
  if (!packsPromise) {
    packsPromise = listRecords(KNOWN_PDS, DID, COLL).then(recs => recs
      .map(rec => ({ rec, date: (rec.value?.name || "").match(PACK_PATTERN)?.[1] })).filter(p => p.date)
      .sort((a, b) => a.date.localeCompare(b.date) || new Date(a.rec.value.createdAt) - new Date(b.rec.value.createdAt)));
    packsPromise.catch(() => { packsPromise = null; });
  }
  return packsPromise;
}
async function servicePack(base) {
  const pack = (await loadPacks()).find(p => serviceBase(p.rec.value.name) === base);
  if (!pack) throw new Error(`No overview for ${base}`);
  return pack;
}

function renderPacks(items) {
  for (const { rec, date } of items) {
    const v = rec.value, li = el("li"), a = el("a");
    a.href = `#c/${rkeyOf(rec.uri)}`;
    a.append(el("p", "title", v.name || "Untitled collection"));
    const d = cleanDesc(v.description);
    if (d) a.append(el("p", "desc", d));
    const s = sermonFor(serviceBase(v.name));
    a.append(el("p", "meta", fmtService(date) + (s ? ` · You're preaching ${s.ref}` : "")));
    li.append(a);
    list.append(li);
  }
}
function showMore() {
  renderPacks(current.slice(shown, shown + PAGE));
  shown += PAGE;
  more.hidden = shown >= current.length;
}
moreBtn.addEventListener("click", showMore);

async function loadHome(which) {
  view = which;
  const past = which === "past";
  $("listTitle").textContent = past ? "Past services" : "Upcoming";
  $("homeBack").hidden = !past;
  $("pastLink").hidden = past;
  more.hidden = true;
  list.textContent = "";
  list.append(el("li", "status", "Loading collections…"));
  try {
    const packs = await loadPacks();
    if (view !== which) return;
    const t = today();
    current = past
      ? packs.filter(p => p.date < t).sort((a, b) => b.date.localeCompare(a.date) ||
          new Date(a.rec.value.createdAt) - new Date(b.rec.value.createdAt))
      : packs.filter(p => p.date >= t);
    list.textContent = "";
    shown = 0;
    if (!current.length) {
      list.append(el("li", "status", past ? "No past services yet."
        : "Nothing scheduled yet. The next packs are built on Tuesday."));
      return;
    }
    showMore();
  } catch (err) {
    if (view !== which) return;
    list.textContent = "";
    list.append(el("li", "status", "Couldn't load collections right now. Please try again in a moment."));
    console.error(err);
  }
}

// ---- one collection ----
let detailToken = 0;
let parent = null; // the overview a reading collection was opened from: { rkey, name }

// Links in one of Pericopal's collections. What the signed-in person has added comes from
// their own account, not the index, so it shows and disappears at once.
async function fetchLinks(collUri) {
  let uris, indexOk = true;
  try { uris = await backlinks(collUri, LINK, ".collection.uri"); }
  catch (e) {
    console.warn("Backlink index unavailable, showing Pericopal's own links only", e);
    indexOk = false;
    uris = (await listRecords(KNOWN_PDS, DID, LINK)).filter(r => r.value?.collection?.uri === collUri).map(r => r.uri);
  }
  const hidden = await hiddenPromise;
  if (!hidden) indexOk = false;
  const links = (await Promise.allSettled(uris.map(async u => ({ uri: u, did: u.split("/")[2], v: (await getRecord(u)).value }))))
    .filter(r => r.status === "fulfilled").map(r => r.value)
    .filter(l => l.did === DID || (hidden && !hidden.accounts.has(l.did)));
  return { links, indexOk, hidden };
}
const linkSets = {};
function linkSet(collUri) {
  linkSets[collUri] ||= fetchLinks(collUri);
  linkSets[collUri].then(s => { if (!s.indexOk) delete linkSets[collUri]; }, () => { delete linkSets[collUri]; });
  return linkSets[collUri];
}

async function loadItems(collUri) {
  const { links: found, indexOk, hidden } = await linkSet(collUri);
  const links = me && me.did !== DID
    ? [...found.filter(l => l.did !== me.did), ...linksIn(collUri).map(r => ({ uri: r.uri, did: me.did, v: r.value }))]
    : found;
  const seen = new Map();
  const raw = (await Promise.allSettled(links.map(async l => {
    const cardUri = l.v?.card?.uri;
    if (!cardUri) return null;
    if (seen.has(l.did + cardUri)) { seen.get(l.did + cardUri).push(l.uri); return null; }
    const uris = [l.uri];
    seen.set(l.did + cardUri, uris);
    const rec = await getRecord(cardUri), card = rec.value;
    if (card?.type !== "URL" || !webUrl(card.content?.url)) return null;
    if (l.did !== DID && hidden?.links.has(urlKey(card.content.url))) return null;
    const inner = card.content.url.match(SEMBLE_COLL);
    return { card, ref: strong(rec), sub: inner ? await subFor(inner[1]) : null,
      addedAt: l.v.addedAt || l.v.createdAt, adder: l.did, uris };
  }))).filter(r => r.status === "fulfilled" && r.value).map(r => r.value);
  // One entry per web address, however many people saved it. Pericopal's own copy wins;
  // everyone else who saved it is listed on that entry, earliest first.
  raw.sort((a, b) => new Date(a.addedAt) - new Date(b.addedAt));
  const byUrl = new Map();
  for (const it of raw) {
    const mineLinks = it.adder === me?.did ? it.uris : [];
    const key = it.sub ? "sub:" + it.sub.rkey : urlKey(it.card.content.url);
    const g = byUrl.get(key);
    if (!g) { byUrl.set(key, { ...it, mineLinks, savers: [it.adder], firstOtherAt: it.adder === DID ? null : it.addedAt }); continue; }
    g.mineLinks = [...g.mineLinks, ...mineLinks];
    if (!g.savers.includes(it.adder)) g.savers.push(it.adder);
    if (it.adder !== DID && !g.firstOtherAt) g.firstOtherAt = it.addedAt;
    if (it.adder === DID && g.adder !== DID) Object.assign(g, { card: it.card, ref: it.ref, sub: it.sub, addedAt: it.addedAt, adder: DID });
  }
  return { items: [...byUrl.values()].sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt)), indexOk };
}

// The Logos link Pericopal gives each reading stands for the text itself.
const isLogos = u => /(^|\.)(ref\.ly|logos\.com)$/.test(webUrl(u)?.hostname || "");
function logosOf(items) {
  const own = items.filter(it => !it.sub && it.savers.includes(DID) && isLogos(it.card.content.url));
  return own.length ? own[own.length - 1].card.content.url : null; // the first one added
}

// Sites label themselves inconsistently (1517 vs 1517.org); use one name per source.
const SOURCES = {
  "1517.org": "1517", "mbird.com": "Mockingbird", "ref.ly": "Logos", "logos.com": "Logos",
  "biblegateway.com": "Bible Gateway", "concordiatheology.org": "Concordia Theology"
};
function sourceLabel(host, siteName) {
  if (host === "scholar.csl.edu") {
    const series = (siteName || "").replace(/\s*Academic Year\s*/i, " ").trim();
    return series ? `Concordia Seminary · ${series}` : "Concordia Seminary";
  }
  return SOURCES[host] || siteName || host;
}

// ---- read marks: { urlKey: when }, kept in this browser and shared with the regular site ----
const STORE = "pericopal-read";
let memory = {};
function marks() {
  try { return JSON.parse(localStorage.getItem(STORE)) || memory; } catch (e) { return memory; }
}
function setMark(key, on) {
  const m = marks();
  if (on) m[key] = Date.now(); else delete m[key];
  memory = m;
  try { localStorage.setItem(STORE, JSON.stringify(m)); } catch (e) {}
}
const markKey = it => urlKey(it.card.content.url);

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M7.2 12.4l3.2 3.2 6.4-7"/></svg>';
let renderOpen = null; // redraws the open page from what's already loaded

function markButton(it, done, title) {
  const av = mediaKind(it.card.content.url) === "av";
  const b = el("button", "mark");
  b.type = "button";
  b.innerHTML = CHECK;
  const on = av ? "Played" : "Read", off = av ? "Mark played" : "Mark read";
  b.append(el("span", null, done ? on : off));
  b.setAttribute("aria-label", `${done ? `${on}. Move back to the list` : off}: ${title}`);
  b.addEventListener("click", () => {
    const visible = () => [...document.querySelectorAll(".mark")].filter(x => !x.closest("[hidden]"));
    const at = visible().indexOf(b);
    setMark(markKey(it), !done);
    renderOpen?.();
    $("live").textContent = done ? "Moved back to the list" : "Moved to Done";
    const all = visible();
    all[Math.min(at, all.length - 1)]?.focus({ preventScroll: true });
  });
  return b;
}

function byline(node, dids) {
  dids.forEach((d, i) => {
    if (i) node.append(i === dids.length - 1 ? " and " : ", ");
    const by = el("span", "by", d === me?.did ? "you" : "");
    node.append(by);
    if (d !== me?.did) identity(d).then(id => { by.textContent = "@" + id.handle; }).catch(() => { by.textContent = "a contributor"; });
  });
}

function actButton(kind, it, on, text, title, work) {
  const key = `${kind}:${urlKey(it.card.content.url)}`;
  const b = button("", busy.has(key) ? "Saving…" : text, work);
  b.dataset.key = key;
  if (kind !== "del") b.setAttribute("aria-pressed", String(on));
  if (busy.has(key)) b.setAttribute("aria-busy", "true");
  b.setAttribute("aria-label", `${text}: ${title}`);
  return b;
}

function linkCard(it, done, ctx) {
  const c = it.card.content, m = c.metadata || {};
  const li = el("li", done ? "item done" : "item"), a = el("a");
  a.href = webUrl(c.url).href;
  a.target = "_blank";
  a.rel = "noopener";
  const u = webUrl(c.url), host = u.hostname.replace(/^www\./, "");
  // A Bible Gateway link for several passages is titled by its first one only;
  // show every passage it opens instead.
  let title = m.title || c.url;
  const q = u.searchParams.get("search");
  if (host === "biblegateway.com" && q && q.includes(";")) {
    const version = u.searchParams.get("version");
    title = "All the readings";
    a.append(el("p", "site", `Bible Gateway${version ? " · " + version : ""}`), el("p", "title", title),
      el("p", "desc", q.split(";").map(x => x.trim()).join("; ")));
  } else {
    a.append(el("p", "site", sourceLabel(host, m.siteName)), el("p", "title", title));
    if (m.description) a.append(el("p", "desc clamp", m.description));
  }
  const verb = ctx.sermon ? "Saved" : it.again ? "Also saved" : "Added";
  const meta = el("p", "meta", it.addedAt ? `${verb} ${fmtDate(it.addedAt)}` : verb);
  const others = ctx.sermon ? [] : it.savers.filter(d => d !== DID);
  if (others.length) {
    meta.append(it.adder === DID && !it.again ? " · also saved by " : " · by ");
    byline(meta, others);
  }
  a.append(meta);
  li.append(a, markButton(it, done, title));

  const row = el("div", "acts"), key = urlKey(c.url);
  const canRecommend = ctx.logos && !isLogos(c.url) && host !== "biblegateway.com";
  if (canRecommend) {
    const who = [...(ctx.recs?.get(key) || [])].filter(d => d !== me?.did);
    const mine = myRecs(c.url, ctx.logos).length > 0;
    if (mine) who.unshift(me.did);
    if (who.length) {
      const p = el("p", "rec", "Recommended by ");
      byline(p, who);
      row.append(p);
    }
    if (ctx.base || ctx.sermon) row.append(saveButton());
    row.append(actButton("rec", it, mine, mine ? "Recommended" : "Recommend", title, () => toggleRecommend(it, ctx)));
  } else if (ctx.base || ctx.sermon) row.append(saveButton());
  if (it.mineLinks?.length && ctx.canRemove) row.append(actButton("del", it, false, "Remove my link", title, () => removeAdded(it, ctx)));
  if (row.childNodes.length) li.append(row);
  return li;

  function saveButton() {
    const s = ctx.sermon ? mySermons().find(x => x.uri === ctx.sermon) : sermonFor(ctx.base);
    const saved = !!s && savedLinks(s, c.url).length > 0;
    return actButton("save", it, saved, saved ? "Saved to my sermon" : "Save to my sermon", title, () => toggleSave(it, ctx));
  }
}

// Links point to web pages, not files, so sort by what each source's page holds.
// (Same rules as the regular site; a new source needs a rule in both.)
function mediaKind(url) {
  let u;
  try { u = new URL(url); } catch (e) { return "read"; }
  const host = u.hostname.replace(/^www\./, ""), path = u.pathname;
  if (host === "scholar.csl.edu") return /^\/(cs\d{4}|lal[a-z]*|lks|hebrewll|greekll)\//.test(path) ? "av" : "read";
  if (host === "1517.org") return /^\/(podcast-overview|podcasts?|videos?)\//.test(path) ? "av" : "read";
  if (host === "mbird.com") return /^\/podcasts?\//.test(path) ? "av" : "read";
  return "read";
}

// A list of links, split into Read and Watch / listen (each in its original order),
// then the ones marked in this browser, latest first.
function groupedLinks(items, ctx) {
  const frag = document.createDocumentFragment();
  const groups = [{ label: "Read", items: [] }, { label: "Watch / listen", items: [] }, { label: "Done", items: [], done: true }];
  const m = marks();
  for (const it of items)
    groups[m[markKey(it)] ? 2 : mediaKind(it.card.content.url) === "av" ? 1 : 0].items.push(it);
  groups[2].items.sort((a, b) => m[markKey(b)] - m[markKey(a)]);
  for (const g of groups) {
    if (!g.items.length) continue;
    frag.append(el("h4", "kind", `${g.label} (${g.items.length})`));
    const ul = el("ul");
    g.items.forEach(it => ul.append(linkCard(it, !!g.done, ctx)));
    frag.append(ul);
  }
  return frag;
}

function collectionCard(sub, parentInfo) {
  const li = el("li"), a = el("a");
  a.href = `#c/${sub.rkey}`;
  a.addEventListener("click", () => { parent = parentInfo; });
  const r = readingInfo(sub.name, sub.desc);
  a.append(el("p", "site", r ? r.label : "Collection"), el("p", "title", r ? r.ref : sub.name || "Collection"),
    el("p", "meta open", "Open this reading's collection →"));
  li.append(a);
  return li;
}

function section(title, hint, nodes) {
  const frag = document.createDocumentFragment();
  frag.append(el("h3", "sec", title));
  if (hint) frag.append(el("p", "hint", hint));
  if (nodes instanceof DocumentFragment) { frag.append(nodes); return frag; }
  const ul = el("ul");
  nodes.forEach(n => ul.append(n));
  frag.append(ul);
  return frag;
}

function tabbed(links, community, indexOk, tab, ctx) {
  const wrap = el("div"), bar = el("div", "tabs");
  bar.setAttribute("role", "tablist");
  const panes = [
    { label: "Pericopal", items: links, empty: "No links from Pericopal in this collection yet." },
    { label: indexOk ? `Community (${community.length})` : "Community", items: community, add: true,
      empty: indexOk ? "No one else has added links to this collection yet."
                     : "Community links can't be loaded right now. Please try again later." }
  ];
  const buttons = [], panels = [];
  panes.forEach((p, i) => {
    const b = el("button", null, p.label);
    b.type = "button";
    b.setAttribute("role", "tab");
    const panel = el("div");
    panel.setAttribute("role", "tabpanel");
    if (p.add && ctx.open) {
      const row = el("div", "row addrow");
      row.append(button("", "Add a link", () => askAdd({ ...ctx, tab })));
      panel.append(row);
    }
    panel.append(p.items.length ? groupedLinks(p.items, { ...ctx, canRemove: i === 1 }) : el("p", "status", p.empty));
    b.addEventListener("click", () => select(i));
    buttons.push(b); panels.push(panel);
    bar.append(b); wrap.append(panel);
  });
  function select(i) {
    tab.open = i; // so marking or saving a link doesn't switch tabs
    buttons.forEach((b, j) => b.setAttribute("aria-selected", String(i === j)));
    panels.forEach((p, j) => { p.hidden = i !== j; });
  }
  wrap.prepend(bar);
  select(tab.open);
  return wrap;
}

// The box above a service or a reading: what you're preaching, or a way to say so.
function drawSermonBox(ctx, full) {
  const at = $("sermonBox");
  at.textContent = "";
  if (!ctx?.base) return;
  const box = el("section", "box");
  const s = sermonFor(ctx.base);
  if (!s) {
    const start = async () => {
      if (!me) return askSignIn("Sign in to keep track of the sermon you're working on.");
      await chooseText({ base: ctx.base, preferred: ctx.rkey });
      redraw();
    };
    const row = el("div", "row");
    row.append(button("main", "I'm preaching this", start));
    box.append(el("p", null, full ? "Preaching this service? Pick your text and save resources as you go."
      : `Preaching on ${dayOf(ctx.base)}? Pick your text and save resources as you go.`), row);
  } else {
    box.append(el("p", "small", "You're preaching"), el("p", "big", s.ref));
    const n = savedCount(s);
    if (full && ctx.saved?.length) {
      const ul = el("ul");
      ctx.saved.forEach(it => {
        const li = el("li");
        li.append(link(it.card.content.metadata?.title || it.card.content.url, webUrl(it.card.content.url).href, true));
        ul.append(li);
      });
      box.append(ul);
    }
    const row = el("div", "row");
    row.append(link(n ? `Open my sermon (${n} saved)` : "Open my sermon", `#s/${s.rkey}`));
    box.append(row);
    if (!n) box.append(el("p", "small", "Nothing saved yet. Tap Save to my sermon on anything you want to keep."));
  }
  at.append(box);
}

function showOnly(id) {
  for (const x of ["home", "detail", "mine"]) $(x).hidden = x !== id;
  const mine = id === "mine";
  $("mineBack").hidden = true; // only one sermon's page shows it
  $("navMine").toggleAttribute("aria-current", mine);
  $("navHome").toggleAttribute("aria-current", !mine);
}

async function showDetail(rkey, keepPlace) {
  const token = ++detailToken;
  renderOpen = null;
  showOnly("detail");
  const body = $("cbody"), back = $("back");
  if (!keepPlace) {
    window.scrollTo(0, 0);
    if (parent && parent.rkey !== rkey) {
      back.href = `#c/${parent.rkey}`;
      back.textContent = `← ${parent.name || "Back"}`;
    } else {
      back.href = view === "past" ? "#past" : "#";
      back.textContent = view === "past" ? "← Past services" : "← Upcoming";
    }
    $("ctitle").textContent = "Loading…";
    $("cdesc").hidden = true;
    $("ccount").hidden = true;
    $("sermonBox").textContent = "";
    body.textContent = "";
    body.append(el("p", "status", "Loading links…"));
  }

  const collUri = `at://${DID}/${COLL}/${rkey}`;
  try {
    const coll = await getRecord(collUri);
    const v = coll.value || {}, r = readingInfo(v.name, v.description);
    const title = r ? `${r.label}: ${r.ref}` : (v.name || "Untitled collection");
    const base = serviceBase(v.name), tab = keepPlace?.tab || { open: 0 };
    let loaded = await loadItems(collUri);
    if (token !== detailToken) return;
    $("ctitle").textContent = title;
    document.title = `${title} · Pericopal`;
    const desc = r ? r.day : cleanDesc(v.description);
    if (desc) { $("cdesc").textContent = desc; $("cdesc").hidden = false; }
    const logos = r || !base ? logosOf(loaded.items) : null;
    const ctx = { base, logos, rkey: r ? rkey : null, uri: collUri, title: r ? r.ref : title, recs: null,
      open: v.accessType === "OPEN", saved: [], keys: () => new Set(loaded.items.map(it => urlKey(it.card.content.url))) };
    const meInfo = { rkey, name: title };

    const draw = () => {
      const { items, indexOk } = loaded;
      const links = items.filter(it => !it.sub && it.adder === DID);
      // Community: links new to the collection, plus Pericopal's own links that others
      // saved again, shown on the date someone first re-saved them.
      const community = items.filter(it => !it.sub && it.savers.some(d => d !== DID))
        .map(it => it.adder === DID ? { ...it, again: true, addedAt: it.firstOtherAt } : it)
        .sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt));
      const subs = items.filter(it => it.sub).sort((a, b) => {
        const ra = readingInfo(a.sub.name, a.sub.desc), rb = readingInfo(b.sub.name, b.sub.desc);
        return (ra ? READING_ORDER.indexOf(ra.code) : 9) - (rb ? READING_ORDER.indexOf(rb.code) : 9);
      });
      const m = marks(), done = links.filter(it => m[markKey(it)]).length;
      const count = plural(links.length, "link");
      $("ccount").hidden = !!subs.length;
      $("ccount").textContent = done ? `${done} of ${count} done` : count;
      drawSermonBox(ctx, !r);
      body.textContent = "";
      if (!subs.length && (v.accessType !== "CLOSED" || community.length)) {
        body.append(tabbed(links, community, indexOk, tab, ctx));
      } else if (!links.length && !subs.length) {
        body.append(el("p", "status", "No links in this collection yet."));
      } else if (subs.length) {
        const todo = links.filter(it => !m[markKey(it)]);
        if (todo.length) body.append(section("For all the readings", null, groupedLinks(todo, ctx)));
        body.append(section("One collection for each reading", "Sermons, podcasts and commentary on each text.",
          subs.map(it => collectionCard(it.sub, meInfo))));
        body.append(groupedLinks(links.filter(it => m[markKey(it)]), ctx));
      } else body.append(groupedLinks(links, ctx));
    };
    // Draw now, then again once anything the person just changed has been read back in.
    renderOpen = () => {
      draw();
      Promise.all([loadItems(collUri), refreshSaved()]).then(([next]) => {
        const changed = JSON.stringify(shape(next)) !== JSON.stringify(shape(loaded));
        loaded = next;
        if (token === detailToken && (changed || refreshSaved.changed)) keepFocus(draw);
      }).catch(e => console.warn(e));
    };
    renderOpen.tab = tab;
    const shape = l => l.items.map(it => [urlKey(it.card.content.url), it.savers, it.mineLinks]);
    async function refreshSaved() {
      const s = r ? null : sermonFor(base), was = ctx.saved.map(it => it.card.content.url).join();
      ctx.saved = s ? (await sermonItems(s)).filter(it => !it.sub) : [];
      refreshSaved.changed = was !== ctx.saved.map(it => it.card.content.url).join();
    }
    await refreshSaved();
    if (token !== detailToken) return;
    draw();
    if (logos) loadRecs(logos).then(recs => {
      ctx.recs = recs;
      if (token === detailToken && recs.size) keepFocus(draw);
    }).catch(e => console.warn("Recommendations can't be loaded right now", e));
    // Saved marks read from the person's cards, which can finish loading later.
    me?.cardsReady().then(() => { if (token === detailToken) keepFocus(draw); }, () => {});
  } catch (err) {
    if (token !== detailToken) return;
    console.error(err);
    $("ctitle").textContent = "Couldn't load this collection";
    body.textContent = "";
    body.append(el("p", "status", "Please try again in a moment."));
  }
}
// Redrawing replaces the buttons, so put focus back on the one that had it.
function keepFocus(draw) {
  const key = document.activeElement?.dataset?.key;
  draw();
  if (key) [...document.querySelectorAll("[data-key]")].find(b => b.dataset.key === key && !b.closest("[hidden]"))?.focus({ preventScroll: true });
}

function showHome(which) {
  detailToken++;
  renderOpen = null;
  parent = null;
  showOnly("home");
  document.title = which === "past" ? "Past services · Pericopal" : "Pericopal: sign-in test";
  window.scrollTo(0, 0);
  loadHome(which);
}

// ---- my sermons ----
function signedOutNote(body) {
  if (accountState === "wait") { body.append(el("p", "status", "Loading your sermons…")); return; }
  if (accountState === "error") { body.append(el("p", "status", "Your account didn't load. Tap Try again at the top.")); return; }
  const box = el("section", "box"), row = el("div", "row");
  row.append(button("main", "Sign in", () => askSignIn("Sign in to keep track of the sermons you're working on.")));
  box.append(el("p", null, "Sign in to pick the text you're preaching and save the resources you're using, on any device."), row);
  body.append(box);
}

function showMine() {
  const token = ++detailToken;
  parent = null;
  showOnly("mine");
  document.title = "My sermons · Pericopal";
  window.scrollTo(0, 0);
  const body = $("mineBody");
  renderOpen = () => {
    $("mineTitle").textContent = "My sermons";
    body.textContent = "";
    if (!me) return signedOutNote(body);
    const all = mySermons(), t = today();
    if (!all.length) {
      body.append(el("p", "status", "No sermons yet."));
      const p = el("p");
      p.append(link("Choose a service", "#"), ", then tap I'm preaching this.");
      body.append(p);
      return;
    }
    const card = s => {
      const li = el("li"), a = el("a");
      a.href = `#s/${s.rkey}`;
      a.append(el("p", "title", s.ref), el("p", "desc", `${s.day} · ${fmtService(s.date)}`),
        el("p", "meta", savedCount(s) ? `${savedCount(s)} saved` : "Nothing saved yet"));
      li.append(a);
      return li;
    };
    const now = all.filter(s => s.date >= t).sort((a, b) => a.date.localeCompare(b.date));
    const past = all.filter(s => s.date < t).sort((a, b) => b.date.localeCompare(a.date));
    if (now.length) body.append(section("Current", null, now.map(card)));
    if (past.length) body.append(section("Past", null, past.map(card)));
  };
  renderOpen();
  me?.cardsReady().then(() => { if (token === detailToken) renderOpen?.(); }, () => {});
}

async function showSermon(rkey) {
  const token = ++detailToken;
  renderOpen = null;
  showOnly("mine");
  window.scrollTo(0, 0);
  const body = $("mineBody");
  body.textContent = "";
  if (!me) { $("mineTitle").textContent = "My sermons"; document.title = "My sermons · Pericopal"; return signedOutNote(body); }
  const find = () => mySermons().find(s => s.rkey === rkey);
  if (!find()) {
    $("mineTitle").textContent = "Sermon not found";
    const p = el("p");
    p.append(link("See all my sermons", "#mine"));
    body.append(el("p", "status", "It may have been deleted or renamed on Semble."), p);
    return;
  }
  $("mineBack").hidden = false;
  const ctx = { sermon: find().uri, logos: null, recs: null };
  let items = [], pack = null;
  const draw = () => {
    const s = find();
    if (!s) return;
    $("mineTitle").textContent = s.ref;
    document.title = `${s.ref} · Pericopal`;
    body.textContent = "";
    const row = el("div", "row addrow");
    const change = button("", "Change text", async () => { await chooseText({ base: s.base, sermon: find() }); await load(); });
    row.append(change, button("quiet", "Delete sermon", () => sure("Delete this sermon?",
      "Your saved resources stay in your Semble library.", "Delete sermon", async () => {
        try {
          await remove([...linksIn(s.uri).map(l => l.uri), s.uri]);
          location.hash = "#mine";
          setTimeout(() => toast("Sermon deleted."), 50);
        } catch (e) { console.error(e); if (!e.told) toast("That didn't delete. Please try again."); }
      })));
    body.append(el("p", "cdesc", `${s.day} · ${fmtService(s.date)}`), row);
    const subs = items.filter(i => i.sub), saved = items.filter(i => !i.sub);
    const cards = subs.map(i => collectionCard(i.sub, null));
    if (pack) {
      const li = el("li"), a = el("a");
      a.href = `#c/${rkeyOf(pack.rec.uri)}`;
      a.append(el("p", "site", "Service"), el("p", "title", s.day), el("p", "meta open", "Open all the readings →"));
      li.append(a);
      cards.push(li);
    }
    if (saved.length) body.append(groupedLinks(saved, ctx));
    else body.append(el("p", "status", "Nothing saved yet. Open a reading and tap Save to my sermon."));
    if (cards.length) body.append(section("Find more", null, cards));
    const p = el("p", "small");
    p.append(link("See this collection on Semble", `https://semble.so/profile/${me.handle}/collections/${s.rkey}`, true));
    body.append(p);
  };
  async function load() {
    const s = find();
    if (!s) return;
    items = await sermonItems(s);
    if (token !== detailToken) return;
    keepFocus(draw);
    const sub = items.find(i => i.sub)?.sub;
    const logos = sub ? logosOf((await loadItems(`at://${DID}/${COLL}/${sub.rkey}`)).items) : null;
    if (token !== detailToken || logos === ctx.logos) return;
    ctx.logos = logos;
    keepFocus(draw);
    if (logos) loadRecs(logos).then(recs => { ctx.recs = recs; if (token === detailToken) keepFocus(draw); })
      .catch(e => console.warn("Recommendations can't be loaded right now", e));
  }
  renderOpen = () => { keepFocus(draw); };
  // A resource taken out stays listed until the page is left, so a slip can be undone.
  draw();
  if (!items.length) body.querySelector(".status").textContent = "Loading what you've saved…";
  servicePack(find().base).then(p => { pack = p; if (token === detailToken) keepFocus(draw); }).catch(() => {});
  load().catch(e => { console.error(e); toast("Some of this sermon couldn't load."); });
}

// ---- pages ----
function route() {
  const h = location.hash;
  let m;
  if ((m = h.match(/^#c\/([a-z0-9]+)$/i))) { showDetail(m[1]); loadPacks().catch(() => {}); }
  else if ((m = h.match(/^#s\/([a-z0-9]+)$/i))) showSermon(m[1]);
  else if (h === "#mine") showMine();
  else showHome(h === "#past" ? "past" : "upcoming");
}
// Someone signed in or out: redraw the page they're on, in place.
function refresh() {
  const m = location.hash.match(/^#c\/([a-z0-9]+)$/i);
  if (m) showDetail(m[1], { tab: renderOpen?.tab });
  else route();
}

addEventListener("hashchange", () => {
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
  $("toast").textContent = "";
  route();
});
addEventListener("storage", e => { if (e.key === STORE) renderOpen?.(); });

await startSession();
route();
