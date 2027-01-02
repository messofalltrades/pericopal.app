// pericopal.app: the readings and resources for each service, with sign-in.
// Everything a person saves goes to their own account, in Semble's published record
// formats (network.cosmik.*). There is no server and no database behind this page.

import { impressions as startImpressions, ADDRESS } from "./impressions.js?v=29";
import { comments } from "./comments.js?v=2";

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
// Accounts by name or handle, on any host. Bluesky's search can miss a new account, and the
// community-run one misses some older ones, so both are asked.
const PEOPLE = ["https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead",
  "https://typeahead.waow.tech/xrpc/tech.waow.typeahead.searchActors"];
// Who can keep a new account. Any other host's accounts can sign in; these are only the ones offered to someone new.
const HOSTS = [
  { name: "Bluesky", at: "https://bsky.social", say: "The largest app in the ecosystem, a social app that started at Twitter. You'll be @you.bsky.social." },
  { name: "Eurosky", at: "https://eurosky.social", say: "A nonprofit in the Netherlands. Americans can join too. You'll be @you.eurosky.social or @you.mu.social." },
  { name: "selfhosted.social", at: "https://selfhosted.social", say: "A small, independent community. You'll be @you.selfhosted.social." },
  { name: "Spark", at: "https://pds.sprk.so", say: "A video social app. You'll be @you.sprk.so." }
];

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

// ---- the shared lists ----
// The Worker in esv-worker/ keeps a ready-made copy of each service's resources, saves and
// recommendations (esv-worker/src/lists.js), so a visit takes one request and not a hundred or more.
// It's only a copy. If it can't be had, the page reads Pericopal's account, the index and people's
// accounts itself. ?direct in the address makes it do that, so tools/compare.html can check that both
// ways show the same lists.
const WORKER = "https://pericopal-esv.joelwerner10.workers.dev";
const SHARED = !new URLSearchParams(location.search).has("direct");
const sharedLists = new Map(); // a service -> its list, or null
function sharedList(base) {
  if (!SHARED || !base) return null;
  if (!sharedLists.has(base)) sharedLists.set(base, getJson(`${WORKER}/list?service=${encodeURIComponent(base)}`, { signal: AbortSignal.timeout(4000) }).then(got => {
    for (const c of got.cards) recCache[c.uri] ||= Promise.resolve(c);
    for (const [did, id] of Object.entries(got.people)) idCache[did] ||= Promise.resolve(id);
    return got;
  }).catch(e => { console.warn("The shared list isn't available, so this reads the accounts directly", e); return null; }));
  return sharedLists.get(base);
}
// Says which records this page just changed, so the shared copy is right for everyone else in a
// moment. The Worker reads them from the account itself. If this is lost, it hears soon anyway.
let changed = [], tellTimer;
function tell(uris) {
  if (!SHARED) return;
  changed.push(...uris);
  clearTimeout(tellTimer);
  tellTimer = setTimeout(() => {
    while (changed.length) fetch(`${WORKER}/changed`, { method: "POST", body: JSON.stringify(changed.splice(0, 30)), keepalive: true }).catch(e => console.warn(e));
  }, 300);
}

// ---- the hide list Joel keeps in community.json ----
// If it can't be read, other people's additions stay hidden rather than showing unchecked.
const hiddenPromise = getJson(new URL("community.json", import.meta.url), { cache: "no-cache" }).then(j => ({
  accounts: new Set(j.hiddenAccounts || []), links: new Set((j.hiddenLinks || []).map(urlKey)), comments: new Set(j.hiddenComments || [])
})).catch(e => { console.error("Couldn't read community.json", e); return null; });

// ---- authors and dates for links that come without them ----
// authors.json lists them by web address. authors/collect.mjs adds new ones every week. An empty name shows no author. If it can't be read, those rows just go without.
let named = {}, dated = {};
const namedPromise = getJson(new URL("authors.json", import.meta.url), { cache: "no-cache" }).then(j => {
  const byPage = list => Object.fromEntries(Object.entries(list || {}).map(([u, x]) => [urlKey(u), x]));
  named = byPage(j.authors);
  dated = byPage(j.dates);
}).catch(e => { console.error("Couldn't read authors.json", e); });

// ---- signing in ----
const SUB_KEY = "@@atproto/oauth-client-browser(sub)";
const NEW_KEY = "pericopal-new-account"; // someone left to make an account, and when
const HANDLE_KEY = "pericopal-handle"; // the last handle used here, or empty when it should not be kept
const framed = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
let session = null;     // the OAuth session, once signed in
let me = null;          // what's in the signed-in person's own account
let accountState = "out"; // out | wait | in | error
let clientPromise = null;

function oauth() {
  if (!clientPromise) {
    clientPromise = import("./oauth.js").then(({ BrowserOAuthClient }) => BrowserOAuthClient.load({
      clientId: "https://pericopal.app/oauth-client-metadata.json",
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
    if (keptHandle() !== "" && !/^did:/.test(me.handle)) keepHandle(me.handle);
    accountState = "in";
  } catch (e) {
    if (session !== s) return;
    console.error(e);
    accountState = "error";
    toast("Your account didn't load. Open the menu and tap Try again.");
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

function askSignIn(why, isNew) {
  if (framed) { toast("Open this page in its own tab to sign in."); return; }
  if (accountState === "wait") { toast("Still signing you in. Try again in a moment."); return; }
  if (accountState === "error") { toast("Your account didn't load. Open the menu and tap Try again."); return; }
  $("signInWhy").textContent = why || "";
  $("signInErr").textContent = "";
  $("keepHandle").checked = keptHandle() !== "";
  $("handle").value ||= isNew ? "" : keptHandle() || "";
  clearPeople();
  $("signInDialog").showModal();
  // On a phone the keyboard would cover "New here?", so it waits for a tap.
  $(matchMedia("(pointer: fine)").matches ? "handle" : "signInTitle").focus();
}

// "@Joel.example " -> "joel.example"
function tidyHandle(v) {
  const h = v.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "").trim().replace(/^@/, "");
  return /^did:/.test(h) || /^https?:\/\//.test(h) ? h : h.toLowerCase();
}

// Opens the account's own page. That site can take a while, and the library's own way of doing
// this calls it a failure after five seconds, so the page goes there itself and keeps waiting.
const SLOW = 20000;
async function leaveFor(dialogId, input, options) {
  const d = $(dialogId), stop = new AbortController(), hash = add?.link ? addAddress() : location.hash;
  let going = false;
  const shut = () => { stop.abort(); if (going) window.stop(); };
  d.addEventListener("close", shut, { once: true });
  try {
    const url = await (await oauth()).authorize(input, { ...options, signal: stop.signal, state: JSON.stringify({ hash }) });
    if (stop.signal.aborted) return "closed"; // they changed their mind while it was being looked up
    if (add?.link) history.replaceState(null, "", hash); // the Back button brings it back too
    going = true;
    location.assign(url.href);
    // Nothing below runs unless they come back with the Back button, close the box, or it's very slow.
    return await new Promise(done => {
      const t = setTimeout(done, SLOW, "slow");
      const over = why => { clearTimeout(t); done(why); };
      addEventListener("pageshow", e => { if (e.persisted) over("back"); }, { once: true });
      stop.signal.addEventListener("abort", () => over("closed"), { once: true });
    });
  } catch (e) {
    if (stop.signal.aborted) return "closed";
    throw e;
  } finally { d.removeEventListener("close", shut); }
}

onSubmit("signInDialog", "signInGo", "Taking you there…", async () => {
  const h = tidyHandle($("handle").value);
  if (!h) return fail("signInErr", "handle", "Enter your handle first.");
  if (h.includes("@")) return fail("signInErr", "handle", "That looks like an email address. Type your name or handle instead.");
  if (!/[.:]/.test(h) || /\s/.test(h)) {
    fail("signInErr", "handle", "Pick your account from the list, or type your whole handle, with its ending.");
    findPeople();
    return;
  }
  clearPeople();
  noteNew(false);
  keepHandle($("keepHandle").checked ? null : "");
  try {
    if (await leaveFor("signInDialog", h) === "slow") $("signInErr").textContent = "Your account's page is slow to open. Keep waiting, or try again.";
  } catch (e) {
    console.error(e);
    const lookup = /resolv|identity|handle/i.test(`${e?.name} ${e?.message}`);
    return fail("signInErr", "handle", lookup
      ? `Couldn't find an account called ${h}. Check the spelling.`
      : "Sign-in couldn't start. Check your connection and try again.");
  }
});

// The handle is kept in this browser once a sign-in works, so next time takes one tap.
function keptHandle() { try { return localStorage.getItem(HANDLE_KEY); } catch (e) { return null; } }
function keepHandle(h) {
  try {
    if (h === null) { if (keptHandle() === "") localStorage.removeItem(HANDLE_KEY); }
    else localStorage.setItem(HANDLE_KEY, h);
  } catch (e) {}
}
$("keepHandle").addEventListener("change", () => keepHandle($("keepHandle").checked ? null : "")); // unticking forgets it right away
$("handle").addEventListener("focus", () => { if ($("handle").value === keptHandle()) $("handle").select(); });

// ---- accounts to pick from while someone types ----
let peopleTimer = 0, peopleAsk = null, active = -1;
const peopleSeen = new Map();

function clearPeople() {
  clearTimeout(peopleTimer);
  peopleAsk?.abort();
  $("people").hidden = true;
  $("people").textContent = "";
  $("peopleSay").textContent = "";
  $("handle").setAttribute("aria-expanded", "false");
  setActive(-1);
}
function setActive(n) {
  active = n;
  [...$("people").children].forEach((o, i) => { o.classList.toggle("on", i === n); o.setAttribute("aria-selected", String(i === n)); });
  if (n < 0) $("handle").removeAttribute("aria-activedescendant");
  else $("handle").setAttribute("aria-activedescendant", `person${n}`);
}
function pickPerson(handle) {
  $("handle").value = handle;
  $("signInErr").textContent = "";
  clearPeople();
  $("signInGo").focus();
}
function personRow(p, i) {
  // Some people ask apps not to show them to anyone signed out, so only their handle is listed.
  const labels = (p.labels || []).map(l => l.val), shy = labels.includes("!no-unauthenticated");
  const name = !shy && p.displayName?.trim() || "";
  const row = el("div", "person"), face = el("span", "face", ([...(name || p.handle)][0] || "").toUpperCase()), words = el("span");
  row.id = `person${i}`;
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", "false");
  face.setAttribute("aria-hidden", "true");
  if (!labels.length && /^https:\/\/cdn\.bsky\.app\/img\/avatar\//.test(p.avatar || "")) {
    const img = el("img");
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("load", () => face.replaceChildren(img));
    img.src = p.avatar.replace("/img/avatar/", "/img/avatar_thumbnail/");
  }
  if (name) words.append(el("b", null, name));
  words.append(el("small", null, `@${p.handle}`));
  row.append(face, words);
  row.addEventListener("click", () => pickPerson(p.handle));
  return row;
}
// Asks both searches, and shows what they find: once both have answered, or a moment after the
// first one finds someone, and then again when the slower one answers.
function searchPeople(q, signal, show) {
  const got = PEOPLE.map(() => null);
  let left = got.length, timer = 0;
  const list = () => {
    // Taken in turn, so neither search crowds out the other.
    const seen = new Set(), all = [0, 1, 2, 3, 4].flatMap(i => got.map(a => a?.[i])).filter(p => p?.handle && p.handle !== "handle.invalid" && !seen.has(p.did) && seen.add(p.did));
    // "mark" finds mark.anything before markus.anything; otherwise the searches' own order stands.
    const near = p => p.handle === q || p.handle.split(".")[0] === q ? 0 : 1;
    return all.sort((a, b) => near(a) - near(b)).slice(0, 5);
  };
  PEOPLE.forEach(async (at, i) => {
    try { got[i] = (await getJson(`${at}?limit=5&q=${encodeURIComponent(q)}`, { signal })).actors || []; }
    catch (e) { if (!signal.aborted) console.warn("One account search didn't answer", e); }
    if (!--left) {
      clearTimeout(timer);
      if (got.every(Boolean)) peopleSeen.set(q, list());
      show(list());
    } else if (got[i]?.length) timer = setTimeout(() => show(list()), 700);
  });
}
function findPeople() {
  clearTimeout(peopleTimer);
  peopleAsk?.abort();
  const q = tidyHandle($("handle").value);
  if (q.length < 2 || /[@:/\s]$|^did:|^https?:|@/.test(q)) return clearPeople();
  const ask = peopleAsk = new AbortController();
  let shown = null;
  const show = list => {
    if (ask.signal.aborted || !$("signInDialog").open) return;
    if (!shown) {
      if (!list.length || (list.length === 1 && list[0].handle === q)) return clearPeople();
      $("people").textContent = "";
      $("people").hidden = false;
      $("handle").setAttribute("aria-expanded", "true");
      setActive(-1);
    }
    // Late ones go at the end, so nothing moves just as someone taps it.
    const more = list.filter(p => !shown?.has(p.did));
    if (!more.length) return;
    shown ||= new Set();
    for (const p of more) { $("people").append(personRow(p, shown.size)); shown.add(p.did); }
    $("peopleSay").textContent = `${plural(shown.size, "account")} to pick from`;
  };
  if (peopleSeen.has(q)) show(peopleSeen.get(q)); else searchPeople(q, ask.signal, show);
}
$("handle").addEventListener("input", () => {
  clearTimeout(peopleTimer);
  peopleTimer = setTimeout(findPeople, 200);
});
$("handle").addEventListener("keydown", e => {
  const n = $("people").hidden ? 0 : $("people").children.length;
  if (!n || e.isComposing) return;
  if (e.key === "ArrowDown") setActive((active + 1) % n);
  else if (e.key === "ArrowUp") setActive(active <= 0 ? n - 1 : active - 1);
  else if (e.key === "Enter" && active >= 0) $("people").children[active].click();
  else if (e.key === "Escape") clearPeople();
  else return;
  e.preventDefault();
});

// ---- making an account ----
const chosenHost = () => HOSTS.find(h => $("hosts").querySelector(`input[value="${h.name}"]`).checked);
function showHost() {
  $("hostSay").textContent = chosenHost().say;
  $("newGo").textContent = `Continue to ${chosenHost().name}`;
}
HOSTS.forEach((h, i) => {
  const lab = el("label"), radio = el("input");
  radio.type = "radio"; radio.name = "host"; radio.value = h.name; radio.checked = !i;
  radio.addEventListener("change", showHost);
  const [first, ...rest] = h.name.split("."), name = el("span", null, first);
  if (rest.length) name.append(el("wbr"), `.${rest.join(".")}`); // a long name breaks at its dot
  lab.append(radio, name);
  $("hosts").append(lab);
});
showHost();
$("toNew").addEventListener("click", () => { $("signInDialog").close(); $("newErr").textContent = ""; $("newDialog").showModal(); $("newTitle").focus(); });
$("toSignIn").addEventListener("click", () => { $("newDialog").close(); askSignIn(); });

onSubmit("newDialog", "newGo", () => `Taking you to ${chosenHost().name}…`, async () => {
  const host = chosenHost(), radios = [...$("hosts").querySelectorAll("input")];
  radios.forEach(r => { r.disabled = true; });
  noteNew(true);
  try {
    const how = await leaveFor("newDialog", host.at, { prompt: "create" });
    if (how === "slow") $("newErr").textContent = `${host.name} is slow to open. Keep waiting, or try again.`;
    else if (how) noteNew(false);
  } catch (e) {
    console.error(e);
    noteNew(false);
    fail("newErr", null, `Couldn't reach ${host.name}. Try again, or choose another.`);
  } finally { radios.forEach(r => { r.disabled = false; }); showHost(); }
});
function noteNew(leaving) {
  try { leaving ? localStorage.setItem(NEW_KEY, String(Date.now())) : localStorage.removeItem(NEW_KEY); } catch (e) {}
}
// True once, for someone who left to make an account in the last day.
function wasNew() {
  let at = 0;
  try { at = Number(localStorage.getItem(NEW_KEY)); } catch (e) {}
  noteNew(false);
  return Date.now() - at < 864e5;
}

const HASH = /^#(c\/[a-z0-9]+|s\/[a-z0-9]+|mine|upcoming|past)$/i;
function hashFrom(state) {
  try { const h = JSON.parse(state).hash; return HASH.test(h) || ADDRESS.test(h) || ADD_LINK.test(h) ? h : ""; } catch (e) { return ""; }
}

// Must run before the page reads the hash: the answer from the sign-in page arrives there.
async function startSession() {
  if (framed) { drawAccount(); return; }
  const p = new URLSearchParams(location.hash.slice(1));
  const back = p.has("state") && (p.has("code") || p.has("error"));
  if (!back && !hasStoredSession()) { drawAccount(); return; }
  accountState = "wait";
  drawAccount();
  const made = back && wasNew();
  const failed = e => {
    console.error(e);
    // Making an account can take longer than the host waits (five minutes without a tap) or the
    // library remembers a sign-in for (ten minutes).
    const late = /expired/i.test(e?.params?.get?.("error_description") || "");
    if (made && (late || e?.params?.get?.("error") !== "access_denied")) {
      signedOut();
      return askSignIn("If you finished making your account, sign in with your new handle.", true);
    }
    signedOut(late ? "That took too long, so the sign-in expired. Please try again." : !back ? "Please sign in again to keep saving."
      : e?.params?.get?.("error") === "access_denied" ? "Sign-in was cancelled."
      : "Sign-in didn't finish. Please try again.");
  };
  if (!back) { // the page can show while this runs
    oauth().then(c => c.init()).then(x => x?.session ? signedIn(x.session) : signedOut(), failed);
    return;
  }
  serviceStatus("Signing you in…");
  const home = state => history.replaceState(null, "", location.pathname + hashFrom(state));
  try {
    const result = await (await oauth()).init();
    home(result?.state);
    if (!result?.session) signedOut();
    else signedIn(result.session).then(() => { if (made && me) toast(`Your account is ready. You're signed in as @${me.handle}.`); });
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
  tell([rec.uri]);
  return rec;
}
async function put(type, uri, cid, value) {
  const out = await call("com.atproto.repo.putRecord",
    { repo: me.did, collection: type, rkey: rkeyOf(uri), record: value, swapRecord: cid });
  const rec = { uri, cid: out.cid, value };
  recCache[uri] = Promise.resolve(rec);
  mapFor(type).set(uri, rec);
  tell([uri]);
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
    tell(part);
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
  const young = r => Date.now() - new Date(r.value?.createdAt) < 120000;
  if (fresh || young(card) || young(collRef)) queueCheck(made.uri, collRef.uri, url);
  return made;
}

// Semble reads new records from the network, and takes a while over a new card. A link that
// arrives in that gap is skipped there, though it is saved and shows here. So each link to a
// brand new card or collection is looked up on Semble once, later, and saved again if Semble missed it.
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
// The collection holds what the person saved for that service. Its description is the only
// record of the ribbon:
//   "Epiphany 2 · John 1:43-51"  on, because they saved something from that text
//   "John 1:43-51 · Epiphany 2"  on, because they tapped it or picked the text
//   "Epiphany 2"                 off, because they turned it off
// So the ribbon turns on, off or to another text by changing one line, and nothing saved moves.
const SERMON = /^(\d{4}-\d{2}-\d{2}) (.+) Sermon$/;
const describe = (day, text, tapped) => (!text ? day : tapped ? `${text} · ${day}` : `${day} · ${text}`).slice(0, 500);
function asSermon(rec) {
  const m = (rec.value?.name || "").match(SERMON);
  if (!m) return null;
  const day = m[2], said = rec.value.description || "", bySaving = said.startsWith(`${day} · `);
  const text = (bySaving ? said.slice(day.length + 3) : said.includes(" · ") ? said.split(" · ")[0] : "").trim() || null;
  return { rec, uri: rec.uri, rkey: rkeyOf(rec.uri), date: m[1], day, base: `${m[1]} ${day}`,
    text, tapped: !!text && !bySaving, label: text || day };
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
  await namedPromise;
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
// The person's links to one address from any of Pericopal's collections.
const sharedLinks = url => me ? [...me.links.values()].filter(l => l.value?.collection?.uri?.startsWith(`at://${DID}/`) &&
  urlKey(me.cards.get(l.value.card?.uri)?.value?.content?.url || "") === urlKey(url)) : [];
const savedCount = sermon => linksIn(sermon.uri).filter(l =>
  !SEMBLE_COLL.test(me.cards.get(l.value.card?.uri)?.value?.content?.url || "")).length;

// Ask for a different text. Resolves to the sermon, or null if cancelled.
function chooseText(sermon) {
  return new Promise(resolve => {
    const box = $("textOptions");
    $("textErr").textContent = "";
    box.textContent = "";
    box.append(el("p", "status", "Loading the readings…"));
    let choices = [], done = false;
    const dialog = $("textDialog");
    const picked = () => box.querySelector("input:checked")?.value;
    const draw = () => {
      box.textContent = "";
      if (!choices.length) { box.append(el("p", "status", "The readings didn't load. Close this and try again.")); return; }
      choices.forEach(c => {
        const lab = el("label", "opt"), i = el("input");
        i.type = "radio"; i.name = "text"; i.value = c.value;
        i.checked = c.ref === sermon.text;
        i.addEventListener("change", () => { $("textErr").textContent = ""; });
        lab.append(i, el("span", null, c.text));
        box.append(lab);
      });
    };
    readingsOf(sermon.base).then(rs => {
      choices = rs.map(x => ({ value: x.rkey, ref: x.ref, text: x.ref.startsWith(x.label) ? x.ref : `${x.label}: ${x.ref}` }));
    }).catch(e => console.error(e)).finally(() => { if (!done) draw(); });

    dialog.onclose = () => { done = true; dialog.onclose = null; dialog.commit = null; resolve(dialog.result || null); dialog.result = null; };
    dialog.commit = async () => {
      const choice = choices.find(c => c.value === picked());
      if (!choice) return fail("textErr", null, "Pick a text first.");
      try {
        const set = dialog.result = await inLine(() => setText(sermon, choice.ref));
        dialog.close();
        if (set.stuck) toast(stuckNote(choice.ref));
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

// Saving, recommending or adding something puts it in the person's sermon for that service,
// starting one if need be. Starting one also turns the ribbon on for the text they saved from.
// After that only the person moves it, so if they turn it off, it stays off.
async function ensureSermon(ctx) {
  await me.cardsReady();
  const have = sermonFor(ctx.base);
  if (have) return have;
  const sermon = await startSermon(ctx.base, ctx.title, false);
  toast(`Saved to My sermons. ${sermon.text} is marked as your text.`);
  return sermon;
}
async function saveTo(sermon, it) {
  const url = it.card.content.url;
  if (!savedLinks(sermon, url).length) await addToCollection(sermon.rec, url, it.card.content.metadata, it.ref);
}
async function startSermon(base, text, tapped) {
  const at = now();
  const rec = await create(COLL, {
    name: `${base} Sermon`.slice(0, 100), description: describe(dayOf(base), text, tapped),
    accessType: "CLOSED", collaborators: [], createdAt: at, updatedAt: at
  });
  // Pericopal's collection for the service goes in first, so the sermon leads back to the
  // readings on Semble, and the index can count what people use. The sermon stands without it.
  try {
    const pack = (await servicePack(base)).rec;
    await addToCollection(rec, collUrl(rkeyOf(pack.uri)), { title: pack.value.name, description: pack.value.description, siteName: "Semble" });
  } catch (e) { if (e.told) throw e; console.warn(e); }
  return asSermon(rec);
}
// The person's own choice, so it counts as tapped. What they recommended for this sermon goes with
// it to the new text. With the ribbon off there's nowhere to go, so it waits at the old one.
async function setText(sermon, text) {
  const s = asSermon(await put(COLL, sermon.uri, sermon.rec.cid, { ...sermon.rec.value, description: describe(sermon.day, text, true), updatedAt: now() }));
  if (text) {
    try { await moveRecs(s); }
    catch (e) { if (e.told) throw e; console.error(e); s.stuck = true; }
  }
  return s;
}
const stuckNote = ref => `${ref} is your text, but what you recommended didn't move with it. Turn the ribbon off and on to try again.`;
async function moveRecs(sermon) {
  await me.cardsReady();
  const mine = [...me.conns.values()].filter(c => c.value?.connectionType === RECOMMEND && savedLinks(sermon, c.value.source).length);
  if (!mine.length) return;
  const day = await Promise.all((await readingsOf(sermon.base)).map(async x =>
    ({ ref: x.ref, links: logosLinks((await loadItems(x.uri)).items).map(it => it.card.content.url) })));
  const to = day.find(x => x.ref === sermon.text)?.links[0], here = new Set(day.flatMap(x => x.links));
  if (!to) return;
  for (const c of mine) {
    if (c.value.target === to || !here.has(c.value.target)) continue; // or it's for another service
    const at = now();
    if (!myRecs(c.value.source, to).length) await create(CONN, { ...c.value, target: to, createdAt: at, updatedAt: at });
    await remove([c.uri]);
  }
}
// The Semble cards that can go along with these links. A card stays if it's in another collection,
// has a note on Semble, or was there before these links were.
function spareCards(links) {
  const going = new Set(links.map(l => l.uri)), at = r => Date.parse(r.value.createdAt || r.value.addedAt) || 0;
  const noted = new Set([...me.cards.values()].map(c => c.value?.parentCard?.uri).filter(Boolean)), cards = new Set();
  for (const uri of new Set(links.map(l => l.value.card?.uri))) {
    const card = me.cards.get(uri), uses = [...me.links.values()].filter(l => l.value?.card?.uri === uri);
    if (card && !noted.has(uri) && uses.every(l => going.has(l.uri)) && at(card) > Math.min(...uses.map(at)) - 120000) cards.add(uri);
  }
  return cards;
}
// Takes links away, along with the cards nothing else uses.
async function dropLinks(links) {
  const uris = links.map(l => l.uri), cards = [...spareCards(links)];
  writeChecks(readChecks().filter(c => !uris.includes(c.link))); // or the Semble check could put one back
  await remove([...uris, ...cards]);
}
const removeSermon = sermon => remove([...linksIn(sermon.uri).map(l => l.uri), sermon.uri]);

// ---- deleting a sermon ----
// Everything else the person has done for a service, so it can be listed first and then deleted with
// the sermon: first impressions and their posts, links added to its readings, recommendations for its
// texts, and Semble cards that nothing else of theirs uses.
async function workFor(s) {
  await Promise.all([me.cardsReady(), impressions.loadPosts()]);
  const readings = await readingsOf(s.base), saved = linksIn(s.uri), texts = new Map(); // a Logos link -> its text
  // What Pericopal's own account added is everyone's list of resources, not work on a sermon.
  // A post is taken off every reading it's shared on, because its link would lead nowhere.
  const fi = impressions.workOn(s), dead = fi.entries.filter(e => e.post).flatMap(e => sharedLinks(e.post.url));
  const own = me.did !== DID, added = [...new Set([...(own ? readings.flatMap(x => linksIn(x.uri)) : []), ...dead])];
  if (own) for (const x of readings) for (const it of logosLinks((await loadItems(x.uri)).items)) texts.set(it.card.content.url, x.ref);
  // A recommendation is for a text, not a Sunday, so another sermon on that text can rest on it too.
  const others = mySermons().filter(o => o.uri !== s.uri);
  const recs = [...me.conns.values()].filter(c => c.value?.connectionType === RECOMMEND && texts.has(c.value.target) &&
    !others.some(o => o.text === texts.get(c.value.target) && savedLinks(o, c.value.source).length));
  const cards = spareCards([...added, ...saved]);
  const real = saved.filter(l => !SEMBLE_COLL.test(me.cards.get(l.value.card?.uri)?.value?.content?.url || ""));
  return { ...fi, added, recs, saved: real.length, keep: real.filter(l => !cards.has(l.value.card?.uri)).length,
    records: [...added, ...recs, ...saved].map(r => r.uri).concat([...cards]) };
}
// Posts go first, because they're the most public, and the answers in this browser go last. The sermon
// itself is the last record, so if anything fails it's still there to try again from.
async function deleteAll(s) {
  const work = await workFor(s);
  for (const e of work.entries) if (e.post) await impressions.dropPost(e);
  const gone = new Set(work.records);
  writeChecks(readChecks().filter(c => !gone.has(c.link))); // or the Semble check could put one back
  await remove([...work.records, s.uri]);
  impressions.dropEntries(work.entries);
}
// What the choice takes, or leaves, in words. Null if there's nothing but the sermon.
function workLines(w, all) {
  const out = [], posts = w.entries.filter(e => e.post).length, refs = [...new Set(w.entries.map(e => e.ref))];
  if (refs.length) out.push(refs.length > 1 ? `Your first impressions on ${refs.join(" and ")}` : "Your first impressions");
  if (posts) out.push(posts > 1 ? `Your ${posts} posts on Leaflet` : "Your post on Leaflet");
  if (w.added.length) out.push(`${plural(w.added.length, "link")} you shared on Pericopal`);
  if (w.recs.length) out.push(plural(w.recs.length, "recommendation"));
  if (w.saved) out.push(plural(w.saved, "saved resource") + (all ? "" : ", in your account"));
  return out.length ? out : null;
}
let dropping = null; // { find, after, work, failed }
function askDelete(find, after) {
  const s = find(), mine = dropping = { find, after, work: null, failed: false };
  if (!s) return;
  $("dropWhat").textContent = [s.text, s.day].filter(Boolean).join(" · ");
  $("dropErr").textContent = "";
  $("dropPick").querySelector("input").checked = true;
  drawDrop();
  $("dropDialog").showModal();
  workFor(s).then(w => { mine.work = w; }, e => { console.error(e); mine.failed = true; })
    .then(() => { if (dropping === mine) drawDrop(); });
}
const dropsAll = () => !$("dropPick").hidden && $("dropPick").querySelector("input[value=all]").checked;
function drawDrop() {
  const { work, failed } = dropping, box = $("dropList");
  $("dropPick").hidden = !!work && !workLines(work);
  const all = dropsAll(), lines = work && workLines(work, all);
  box.textContent = "";
  $("dropGo").textContent = all ? "Delete all my work" : "Delete sermon";
  if (failed) { box.append(el("p", null, "Pericopal couldn't check what else you've done for it.")); return; }
  if (!work) { box.append(el("p", "status", "Checking what you've done for it…")); return; }
  if (!lines) { box.append(el("p", null, "It comes out of My sermons. You haven't saved anything for it.")); return; }
  const ul = el("ul");
  lines.forEach(x => ul.append(el("li", null, x)));
  box.append(el("p", "lab", all ? "This will be deleted:" : "This stays:"), ul);
  if (!all) return;
  if (work.keep) box.append(el("p", null, work.saved === 1 ? "The saved resource stays in your account, because you also saved it separately."
    : `${work.keep === work.saved ? "The saved resources stay" : work.keep === 1 ? "1 of the saved resources stays" : `${work.keep} of the saved resources stay`} in your account, because you also saved ${work.keep === 1 ? "it" : "them"} separately.`));
  if (work.stay) box.append(el("p", null, `${work.stay === 1 ? "A post" : `${work.stay} posts`} made in another browser or account can't be deleted from here, so ${work.stay === 1 ? "it stays" : "they stay"} up.`));
  box.append(el("p", null, "This can't be undone."));
}
$("dropPick").addEventListener("change", drawDrop);
onSubmit("dropDialog", "dropGo", "Deleting…", async () => {
  const d = dropping, all = dropsAll(), done = () => {
    $("dropDialog").close();
    d.after(all ? "All your work on that sermon is deleted." : "Sermon deleted.");
  };
  if (all && !d.work) return fail("dropErr", null, d.failed ? "Close this and try again, or delete only the sermon." : "Still checking what you've done for it. Try again in a moment.");
  if (all && d.work.entries.some(e => e.post) && !await mayPost())
    return fail("dropErr", null, "Your sign-in doesn't allow deleting your post. Sign out and in again, then try once more. Nothing is deleted yet.");
  try {
    await inLine(async () => {
      const s = d.find();
      if (!s) return; // deleted on Semble or in another tab
      if (all) await deleteAll(s); else await removeSermon(s);
    });
    done();
  } catch (e) {
    console.error(e);
    if (e.told) return $("dropDialog").close();
    if (!all) return fail("dropErr", null, "That didn't delete. Check your connection and try again.");
    // Look again, so the list shows what's left.
    const before = d.work.records.length + d.work.entries.filter(x => x.post).length;
    try { d.work = await workFor(d.find()); drawDrop(); } catch (x) { console.warn(x); }
    renderOpen?.();
    fail("dropErr", null, d.work.records.length + d.work.entries.filter(x => x.post).length < before
      ? "Not all of it was deleted. What's left is listed here, and the sermon is still in My sermons, so you can try again."
      : "That didn't delete. Check your connection and try again.");
  }
});

// The ribbon: on, off, or moved to this text. Whatever is saved stays saved either way. A sermon
// with no ribbon and nothing in it has nothing to keep, so it isn't left behind in their account.
async function tapRibbon(reading, base) {
  if (!me) return askSignIn("Sign in to mark the text you're preaching.");
  await tap("ribbon", async () => {
    await me.cardsReady();
    const s = sermonFor(base), off = s?.text === reading.ref, n = s ? savedCount(s) : 0;
    let set = null;
    if (!s) await startSermon(base, reading.ref, true);
    else if (off && !n) await removeSermon(s);
    else set = await setText(s, off ? null : reading.ref);
    toast(set?.stuck ? stuckNote(reading.ref) : !off ? `${reading.ref} is your text. Pericopal will open here.`
      : n ? `Ribbon off. What you saved is still in My sermons.` : "Ribbon off.");
  });
}

// ---- things a tap does ----
const busy = new Set();
// Changes to the person's account go one after another, each starting from what the last one
// left, so quick taps can't cross.
let line = Promise.resolve();
function inLine(work) {
  const mine = line.then(() => {
    if (!me) throw Object.assign(new Error("Signed out"), { told: true });
    return work();
  });
  line = mine.catch(() => {});
  return mine;
}
// Runs a tap in its turn, redraws, and puts keyboard focus back on its button.
async function tap(key, work) {
  if (busy.has(key)) return;
  busy.add(key);
  redraw(key);
  try { await inLine(work); }
  catch (e) { console.error(e); if (!e.told) toast("That didn't save. Check your connection and try again."); }
  finally { busy.delete(key); redraw(key); }
}
function redraw(key) {
  renderOpen?.();
  if (key) [...document.querySelectorAll("[data-key]")].find(b => b.dataset.key === key && !b.closest("[hidden]"))?.focus({ preventScroll: true });
}

async function toggleSave(it, ctx) {
  if (!me) return askSignIn("Sign in to save this to your sermon.");
  const url = it.card.content.url, key = `save:${urlKey(url)}`;
  const find = () => ctx.sermon ? mySermons().find(s => s.uri === ctx.sermon) : sermonFor(ctx.base), have = find();
  if (have && savedLinks(have, url).length) return askUnsave(url, key, find, !!ctx.sermon);
  await tap(key, async () => {
    const sermon = ctx.sermon ? find() : await ensureSermon(ctx);
    await me.cardsReady();
    if (savedLinks(sermon, url).length) return; // tapped before the page knew it was saved
    await saveTo(sermon, it);
    $("live").textContent = `Saved to your sermon for ${sermon.day}`;
  });
}
// The check mark takes a link out of the sermon, and out of their account if nothing else uses it.
function askUnsave(url, key, find, onPage) {
  // Taking back the only save takes back the sermon it started, unless they tapped the ribbon.
  const s = find(), links = savedLinks(s, url), alone = !onPage && !s.tapped && savedCount(s) === links.length;
  sure("Remove from your sermon?", `It comes out of your sermon${spareCards(links).size ? " and is deleted from your account."
    : sharedLinks(url).length ? ". The link you added stays in Resources for everyone."
      : ". A copy stays in your account, because you also saved it separately."}${alone ? " It's the only thing you saved, so the sermon comes out of My sermons too." : ""}`, "Remove",
    () => tap(key, async () => {
      await me.cardsReady();
      const sermon = find();
      if (!sermon) return;
      await dropLinks(savedLinks(sermon, url));
      if (!onPage && !sermon.tapped && !savedCount(sermon)) await removeSermon(sermon);
      $("live").textContent = "Removed from your sermon";
    }));
}

// A recommendation is a Semble connection from the resource to the Logos link for the text the
// person is preaching, whichever reading the resource is listed under. Each page says where that
// is with ctx.credit().
const myRecs = (url, logos) => me ? [...me.conns.values()].filter(c => c.value?.connectionType === RECOMMEND &&
  c.value.target === logos && urlKey(c.value.source) === urlKey(url)) : [];
async function toggleRecommend(it, ctx) {
  if (!me) return askSignIn("Sign in to recommend this to others preaching this text.");
  const url = it.card.content.url;
  await tap(`rec:${urlKey(url)}`, async () => {
    const to = ctx.credit();
    if (!to?.logos) return;
    const have = myRecs(url, to.logos).map(c => c.uri);
    if (have.length) {
      await remove(have);
      $("live").textContent = "Recommendation removed";
    } else {
      const at = now();
      await create(CONN, { source: url, target: to.logos, connectionType: RECOMMEND, createdAt: at, updatedAt: at });
      $("live").textContent = "Recommended";
      if (ctx.title && to.ref && to.ref !== ctx.title) toast(`Recommended for ${to.ref}.`);
      if (ctx.base) {
        try { await saveTo(await ensureSermon(ctx), it); }
        catch (e) { if (e.told) throw e; console.error(e); toast("Recommended, but it didn't save to your sermon."); }
      }
    }
  });
}

// Everyone else's recommendations for a text: address -> accounts.
async function loadRecs(logos, base) {
  const hidden = await hiddenPromise, got = await sharedList(base);
  const out = new Map();
  if (!hidden) return out;
  const recs = got ? got.recs.map(x => ({ status: "fulfilled", value: { did: x.did, v: { connectionType: RECOMMEND, source: x.source, target: x.target } } }))
    : await Promise.allSettled((await backlinks(logos, CONN, ".target")).map(async u => ({ did: u.split("/")[2], v: (await getRecord(u)).value })));
  for (const r of recs) {
    if (r.status !== "fulfilled" || r.value.v?.connectionType !== RECOMMEND || r.value.v.target !== logos) continue;
    const key = urlKey(r.value.v.source);
    if (hidden.accounts.has(r.value.did) || hidden.links.has(key)) continue;
    out.set(key, (out.get(key) || new Set()).add(r.value.did));
  }
  return out;
}

// The sermons people are preparing for this service, each with its text and what's saved in it.
// A sermon holds Pericopal's collection for the service, so the index can find sermons by that.
const settled = async list => (await Promise.allSettled(list)).filter(x => x.status === "fulfilled").map(x => x.value);
const didOf = uri => uri.split("/")[2];
async function loadUses(pack) {
  const { base } = pack;
  const hidden = await hiddenPromise, sermons = new Map(), got = await sharedList(base);
  if (!hidden) return null;
  if (got) return got.sermons.filter(s => didOf(s.uri) !== DID && !hidden.accounts.has(didOf(s.uri)))
    .map(s => ({ did: didOf(s.uri), text: asSermon(s).text, keys: new Set(s.urls.filter(Boolean).map(urlKey)) }));
  const cards = (await backlinks(collUrl(rkeyOf(pack.rec.uri)), CARD, ".content.url"))
    .filter(u => didOf(u) !== DID && !hidden.accounts.has(didOf(u)));
  await settled(cards.slice(0, 100).map(async u => {
    const own = (await backlinks(u, LINK, ".card.uri")).filter(l => didOf(l) === didOf(u));
    await settled(own.map(async l => {
      const coll = (await getRecord(l)).value?.collection?.uri || "";
      const s = didOf(coll) === didOf(u) && asSermon(await getRecord(coll));
      if (s && s.base === base) sermons.set(coll, { did: didOf(coll), text: s.text, keys: new Set() });
    }));
  }));
  await settled([...sermons].map(async ([coll, s]) => {
    const own = (await backlinks(coll, LINK, ".collection.uri")).filter(l => didOf(l) === didOf(coll));
    await settled(own.map(async l => {
      const url = (await getRecord((await getRecord(l)).value.card.uri)).value?.content?.url;
      if (url && !SEMBLE_COLL.test(url)) s.keys.add(urlKey(url));
    }));
  }));
  return [...sermons.values()];
}
// A saved resource counts for the text of the sermon it's in, whichever reading it's listed under:
// address -> the accounts using it on this text.
function usesOf(sermons, ref) {
  if (!sermons) return null;
  const out = new Map();
  for (const s of sermons) if (s.text === ref) for (const k of s.keys) out.set(k, (out.get(k) || new Set()).add(s.did));
  return out;
}

// Everyone who uses or recommends a link, each counted once. Whoever added it isn't counted,
// so nobody can move their own link up.
const others = (map, key) => [...(map?.get(key) || [])].filter(d => d !== me?.did);
const iUse = (it, ctx) => { const s = sermonFor(ctx.base); return !!s && s.text === ctx.ref && savedLinks(s, it.card.content.url).length > 0; };
function backers(it, ctx) {
  const key = markKey(it), who = new Set([...others(ctx.recs, key), ...others(ctx.uses, key), ...(it.from ? [] : it.savers.filter(d => d !== DID))]);
  if (me && (iUse(it, ctx) || (ctx.logos && myRecs(it.card.content.url, ctx.logos).length))) who.add(me.did);
  who.delete(it.adder);
  return who.size;
}
// Everyone counted in "Saved by 3 people": whoever has the link in a sermon on this text and
// whoever recommends it, each once. Whoever added it isn't counted, because the row already says
// so: "Added by". Pericopal's own account isn't a person. In My resources, it.listed is the same
// link as the reading lists it, which knows who added it.
function savedBy(it, ctx, fans) {
  const as = it.listed || it, who = new Set([...others(ctx.uses, urlKey(it.card.content.url)), ...fans, ...(as.from ? [] : as.savers)]);
  if (iUse(it, ctx)) who.add(me.did);
  who.delete(as.adder);
  who.delete(DID);
  return who;
}

// ---- adding a link to a reading's open collection ----
// One sheet, opened two ways. The Add button opens it empty, on the reading they're looking at. An
// address made for it opens it filled in:
//   pericopal.app/#add?url=…             goes on the text they've marked for their next sermon
//   pericopal.app/#add/[reading]?url=…   goes on that reading ("&title=…" is optional in both)
// Anyone can make one of those, so opening one never saves anything: they see the whole address, and
// nothing happens until they tap Add. The page behind shows whichever reading is chosen.
const ADD_LINK = /^#add(?:\/([a-z0-9]+))?\?(.+)$/i;
let add = null; // { link, rkey, ctx, from, card, packs, pack, readings, x, listed, done }
const STILL = "Still signing you in. Try again in a moment.";
const justAdded = new Set(); // shown at the top of the list for the rest of the visit

// A link that was pasted in whole, without being encoded, still counts, even with "&" and "#" in it.
function readAddLink(hash) {
  const [, rkey, q] = hash.match(ADD_LINK), raw = q.match(/^url=(https?:\/\/.+)$/i)?.[1], p = new URLSearchParams(q);
  return { rkey: rkey || null, url: (raw || p.get("url") || "").trim(), title: raw ? "" : (p.get("title") || "").replace(/\s+/g, " ").trim().slice(0, 300) };
}
// The same address again, with any changes they made, for coming back to after signing in.
const addAddress = () => `#add${add.x ? `/${add.x.rkey}` : ""}?${new URLSearchParams({ url: $("addUrl").value.trim(), title: $("addName").value.trim() })}`;

function askAdd(ctx) {
  if (!me) return askSignIn("Sign in to add a link for others preaching this text.");
  openAdd(ctx.base ? { rkey: ctx.rkey } : { ctx }); // a collection outside any service has no other readings
}
function openAddLink(hash) {
  const { rkey, url, title } = readAddLink(hash);
  history.replaceState(null, "", location.pathname + location.search);
  showDefault();
  openAdd({ link: true, rkey, card: true }, url, title);
}
function openAdd(how, url = "", title = "") {
  const d = $("addDialog");
  add = { link: false, rkey: null, ctx: null, card: false, packs: null, pack: null, readings: [], x: null, listed: null, done: false, ...how,
    from: !how.link && held ? { ...held, hash: location.hash, y: scrollY } : null };
  titleFor = "";
  d.style.marginBottom = d.style.maxHeight = "";
  $("addUrl").value = url; $("addName").value = title; $("addErr").textContent = "";
  $("addNameWrap").hidden = !title;
  if (add.card && !readAddress()) {
    add.card = false;
    $("addErr").textContent = "That link didn't come through. Paste it here.";
  }
  drawAdd();
  if (!d.open) d.showModal();
  d.querySelector(".sheetbody").scrollTop = 0;
  $("addTitle").focus(); // not the address: on a phone the keyboard would cover the sheet
  if (title) titleFor = readAddress(); else if (url) fillTitle();
  placeAdd();
}

// Which reading it goes on: the one asked for, or the text they've marked for their next sermon. The
// ribbon they tapped counts before one that came on from saving, as it does for the page's own start.
// With no text marked, they're asked.
async function placeAdd() {
  const a = add;
  if (a.ctx || a.x || (a.link && accountState !== "in")) { drawAdd(); return; } // signing in or out calls this again
  try {
    const packs = await loadPacks(), ahead = packs.filter(p => isAhead(p.date)), colls = await loadColls();
    if (add !== a || a.x) return;
    const asked = a.rkey && colls.find(r => rkeyOf(r.uri) === a.rkey && READING_NAME.test(r.value?.name || ""));
    const mine = ahead.find(p => sermonFor(p.base)?.tapped) || ahead.find(p => sermonFor(p.base)?.text);
    const pack = (asked && packs.find(p => p.base === serviceBase(asked.value.name))) || mine || ahead.find(p => isSunday(p.date)) || ahead[0] || packs[packs.length - 1];
    if (!pack) throw new Error("No services");
    a.packs = ahead.includes(pack) ? ahead : [pack, ...ahead];
    await openDay(pack, asked ? a.rkey : null);
  } catch (e) {
    if (add !== a) return;
    console.error(e);
    $("addErr").textContent = "The readings didn't load. Close this and try again.";
  }
}
async function openDay(pack, rkey) {
  const a = add, readings = (await readingsOf(pack.base)).filter(x => x.open);
  if (add !== a) return;
  const text = sermonFor(pack.base)?.text;
  Object.assign(a, { pack, readings, x: null, listed: null });
  const x = readings.find(x => x.rkey === rkey) || readings.find(x => x.ref === text);
  if (x) chooseReading(x); else { drawAdd(); lookAt(rkeyOf(pack.rec.uri)); }
}
function chooseReading(x) {
  add.x = x;
  add.listed = null;
  drawAdd();
  lookAt(x.rkey);
  checkListed();
}
// The page behind turns to the reading, and lines up so its name shows above the sheet.
function lookAt(rkey) {
  const { link, from, pack } = add;
  // My resources is the same whichever reading is open, so adding from there stays there.
  if (!link && (held?.rkey === rkey || (from?.tab === 1 && from.base === pack.base))) return;
  history.replaceState(null, "", `#c/${rkey}`);
  openCollection(rkey, true).then(() => {
    const top = $("serviceBody").getBoundingClientRect().top + scrollY - 8;
    if (add && !$("serviceBody").hidden) window.scrollTo(0, innerHeight - $("addDialog").offsetHeight > top + 170 ? 0 : top);
  });
}
// If the link is there already, the sheet offers to save it instead.
async function checkListed() {
  const a = add, x = a.x, url = readAddress();
  if (!x || !url) return;
  try {
    const { items } = await loadItems(x.uri);
    if (add !== a || a.x !== x || readAddress() !== url) return;
    a.listed = items.find(it => !it.sub && markKey(it) === urlKey(url)) || null;
    drawAdd();
  } catch (e) { console.warn(e); } // it's checked again when they tap Add
}

function drawAdd() {
  const a = add, x = a.x, s = a.pack && sermonFor(a.pack.base), out = a.link && !me, kept = !!(a.listed && s && savedLinks(s, readAddress()).length);
  $("addTitle").textContent = a.listed ? "This one's already here" : a.link ? "Add this to Pericopal?" : "Add a resource";
  $("addCard").hidden = !a.card;
  $("addFields").hidden = a.card;
  $("addCardTitle").textContent = $("addName").value.trim() || "Looking up the title…";
  $("addCardUrl").textContent = readAddress() || "";

  $("addPlace").hidden = out || !a.pack;
  if (!$("addPlace").hidden) {
    $("addRef").textContent = x ? x.ref : "Which reading is it for?";
    $("addMine").hidden = !x || x.ref !== s?.text;
    $("addDay").replaceChildren(...a.packs.map(p => {
      const o = el("option", null, `${noon(p.date).toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric" })}, ${dayOf(p.base)}`);
      o.value = p.base;
      return o;
    }));
    $("addDay").value = a.pack.base;
    const box = $("addReadings"), at = [...box.children].indexOf(document.activeElement);
    box.replaceChildren(...a.readings.map(r => {
      const b = el("button", null, r.alt ? `${SHORT[r.code]} (alt)` : SHORT[r.code]), mine = r.ref === s?.text;
      b.type = "button";
      b.setAttribute("aria-pressed", String(r === x));
      b.setAttribute("aria-label", `${r.label}${r.alt ? ", alternate" : ""}: ${r.ref}${mine ? ", your text" : ""}`);
      if (mine) b.insertAdjacentHTML("beforeend", RIBBON);
      b.addEventListener("click", () => { $("addErr").textContent = ""; if (add?.x !== r && !$("addGo").hasAttribute("aria-busy")) chooseReading(r); });
      return b;
    }));
    if (at >= 0) box.children[at]?.focus({ preventScroll: true });
  }

  const ref = x?.ref || a.ctx?.title, whole = () => el("span", "whole", ref);
  const care = " Please leave out anything personal or pastorally sensitive.";
  $("addSay").replaceChildren(...(out ? [accountState === "wait" ? "Loading your account…" : accountState === "error" ? "Your account didn't load, so this can't be added yet."
      : "Sign in to add it. This link will still be here when you come back."]
    : a.listed ? ["It's in the resources for ", whole(), kept ? ", and it's saved to your sermon." : ". You can still save it to your sermon."]
    : !ref ? [`Everyone preaching that reading will see it, with your name.${care}`]
    : ["Everyone preaching ", whole(), " will see it, with your name", ...(a.ctx ? [`.${care}`] : s ? [`, and it's saved to your sermon.${care}`]
      : [". It's also saved to My sermons, with ", whole(), ` marked as your text.${care}`])]));
  const go = $("addGo");
  a.go = out ? (accountState === "error" ? "Try again" : accountState === "wait" ? "Add" : "Sign in") : kept ? "Done" : a.listed ? "Save to my sermon" : "Add";
  if (!go.hasAttribute("aria-busy")) go.textContent = a.go;
  $("addHold").hidden = !a.link || out || kept;
  $("addHold").textContent = `Nothing is saved until you tap ${a.listed ? "the button" : a.go}.`;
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
let titleFor = "";
async function fillTitle() {
  const url = readAddress();
  if (!url || url === titleFor || !add || $("addGo").hasAttribute("aria-busy")) return;
  titleFor = url;
  const before = $("addName").value;
  $("addNameWrap").hidden = false;
  $("addName").placeholder = "Looking up the title…";
  let title = "";
  try { title = (await lookUp(url)).title || ""; } catch (e) { console.warn(e); }
  if (titleFor !== url || !add) return;
  $("addName").placeholder = title ? "" : "Type a title";
  if ($("addName").value === before) $("addName").value = title;
  if (!$("addName").value.trim()) add.card = false; // they'll need to type one
  drawAdd();
}
// While they're still in the box, not as they leave it: the title field opening just then would
// move the Add button out from under their finger. A link pasted whole folds away into its title.
let fillTimer;
$("addUrl").addEventListener("input", e => {
  clearTimeout(fillTimer);
  if (add.listed) { add.listed = null; drawAdd(); }
  const pasted = e.inputType === "insertFromPaste" && readAddress();
  fillTimer = setTimeout(() => { fillTitle(); checkListed(); }, pasted ? 0 : 600);
  if (!pasted) return;
  add.card = true;
  if (titleFor !== pasted) $("addName").value = "";
  drawAdd();
  $("addGo").focus({ preventScroll: true });
});
$("addEdit").addEventListener("click", () => {
  add.card = false;
  $("addNameWrap").hidden = false;
  drawAdd();
  $("addName").focus();
});
$("addDay").addEventListener("change", () => {
  $("addErr").textContent = "";
  openDay(add.packs.find(p => p.base === $("addDay").value), null).catch(e => { console.error(e); $("addErr").textContent = "The readings didn't load. Please try again."; });
});
// Closed without adding: the page goes back to where it was.
$("addDialog").addEventListener("close", () => {
  if ($("addDialog").open || !add) return; // another link opened it again
  const { done, from } = add;
  add = null;
  clearTimeout(fillTimer);
  if (done || !from || held?.rkey === from.rkey) return;
  const { hash, y, ...was } = from;
  held = was; // so it opens on the same tab
  history.replaceState(null, "", hash || location.pathname + location.search);
  openCollection(was.rkey, true).then(() => {
    // The list is still loading, so the page may be too short to go back that far yet.
    const ear = new AbortController(), until = Date.now() + 2000;
    for (const kind of ["pointerdown", "wheel", "keydown"]) addEventListener(kind, () => ear.abort(), { signal: ear.signal });
    const back = () => {
      if (ear.signal.aborted) return;
      window.scrollTo(0, y);
      if (Math.abs(scrollY - y) < 2 || Date.now() > until || add) ear.abort(); else requestAnimationFrame(back);
    };
    back();
  });
});
// A phone's keyboard covers the page without resizing it, so the sheet sits on top of it.
if (window.visualViewport) {
  const vv = window.visualViewport, lift = () => {
    if (!add || vv.scale > 1.01) return;
    const d = $("addDialog"), under = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
    d.style.marginBottom = under > 80 ? `${under}px` : "";
    d.style.maxHeight = under > 80 ? `${Math.round(vv.height) - 8}px` : "";
  };
  for (const kind of ["resize", "scroll"]) vv.addEventListener(kind, lift);
}

onSubmit("addDialog", "addGo", () => me ? (add.listed ? "Saving…" : "Adding…") : "One moment…", async () => {
  const a = add, url = readAddress(), over = text => {
    a.done = true;
    $("addDialog").close();
    if (text) toast(text);
    redraw("add");
  };
  if (!me) {
    if (framed) return fail("addErr", null, "Open Pericopal in its own tab to sign in.");
    if (accountState === "wait") return fail("addErr", null, STILL);
    if (accountState === "error") return void signedIn(session);
    return askSignIn("Sign in to add this link. It will still be here when you come back.");
  }
  if (a.go === "Done") return over();
  if (!url) { a.card = false; drawAdd(); return fail("addErr", "addUrl", "Paste a full web address, such as https://example.com/article."); }
  if (!a.x && !a.ctx) return fail("addErr", null, a.pack ? "Pick a reading first." : "The readings are still loading. Try again in a moment.");
  const ctx = a.ctx || { base: a.pack.base, rkey: a.x.rkey, uri: a.x.uri, title: a.x.ref, ref: a.x.ref };
  const key = urlKey(url);
  // Signed out part way: a link waits for them to sign in again, and the button's own sheet closes as before.
  const lost = e => { if (!e.told) return false; if (a.link) drawAdd(); else $("addDialog").close(); return true; };
  if (a.listed) {
    try {
      await inLine(async () => {
        const sermon = await ensureSermon(ctx);
        await saveTo(sermon, a.listed);
        over(`Saved to your sermon for ${sermon.day}.`);
      });
    } catch (e) { console.error(e); if (!lost(e)) fail("addErr", null, "That didn't save. Please try again."); }
    return;
  }
  if (a.ctx ? (await ctx.keys()).has(key) : (await loadItems(ctx.uri)).items.some(it => !it.sub && markKey(it) === key)) {
    if (a.ctx) return fail("addErr", null, "That link is already in the list.");
    return checkListed();
  }
  const hidden = await hiddenPromise;
  if (hidden?.links.has(key)) return fail("addErr", null, "That link can't be added here.");
  await me.cardsReady();
  let meta = {};
  try { meta = await lookUp(url); } catch (e) {}
  const title = $("addName").value.replace(/\s+/g, " ").trim() || meta.title;
  if (!title) { a.card = false; $("addNameWrap").hidden = false; drawAdd(); return fail("addErr", "addName", "Add a title so people know what it is."); }
  meta = { ...meta, title };
  let note = "Added.";
  try {
    await inLine(async () => {
    await addToCollection(await getRecord(ctx.uri), url, meta);
    justAdded.add(key);
    if (ctx.base) {
      try {
        const sermon = await ensureSermon(ctx);
        if (!savedLinks(sermon, url).length) await addToCollection(sermon.rec, url, meta);
        note = `Added, and saved to your sermon for ${sermon.day}.`;
      } catch (e) {
        if (e.told) throw e;
        console.error(e);
        note = "Added, but it didn't save to your sermon.";
      }
    }
    });
  } catch (e) {
    console.error(e);
    if (lost(e)) return;
    return fail("addErr", null, "That didn't save. Please try again.");
  }
  over(note);
  if (a.link || (a.from && held?.rkey !== a.from.rkey)) document.querySelector(".tabrow").scrollIntoView(); // where the link now is
});

// The person's link comes off the reading, and out of their Semble library if nothing else uses it.
async function removeAdded(it, ctx) {
  const url = it.card.content.url;
  try { await me.cardsReady(); } catch (e) { console.error(e); return toast("Your account didn't load. Check your connection and try again."); }
  const mine = sermonFor(ctx.base), gone = spareCards(linksTo(ctx.uri, url)).size > 0;
  sure("Remove your link?", gone ? "It comes off this page for everyone and is deleted from your account."
    : `It comes off this page for everyone. ${mine && savedLinks(mine, url).length ? "It stays in My resources until you tap its check mark."
      : "A copy stays in your account, because you also saved it separately."}`, "Remove link",
    () => tap(`del:${urlKey(url)}`, async () => {
      await me.cardsReady();
      await dropLinks(linksTo(ctx.uri, url));
    }));
}

// ---- dialogs ----
function fail(errId, fieldId, text) {
  $(errId).textContent = text;
  if (fieldId) $(fieldId).focus();
}
function onSubmit(dialogId, goId, busyText, work) {
  const LEAVING = ["signInDialog", "newDialog"]; // these can be closed while they wait
  const d = $(dialogId), go = $(goId);
  let working = false;
  d.querySelector("form").addEventListener("submit", async e => {
    e.preventDefault();
    if (working) return;
    working = true;
    const label = go.textContent, busy = typeof busyText === "function" ? busyText() : busyText;
    go.textContent = busy;
    go.setAttribute("aria-busy", "true");
    d.querySelectorAll(".err").forEach(x => { x.textContent = ""; });
    try { await work(); }
    finally { working = false; if (go.textContent === busy) go.textContent = label; go.removeAttribute("aria-busy"); }
  });
  d.addEventListener("cancel", e => { if (working && !LEAVING.includes(dialogId)) e.preventDefault(); });
  d.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => { if (!working || LEAVING.includes(dialogId)) d.close(); }));
  d.addEventListener("input", () => d.querySelectorAll(".err").forEach(x => { x.textContent = ""; }));
}
let sureWork = null;
function sure(title, text, go, work) {
  $("sureTitle").textContent = title; $("sureText").textContent = text; $("sureGo").textContent = go;
  sureWork = work;
  $("sureDialog").showModal();
}
onSubmit("sureDialog", "sureGo", "One moment…", async () => { $("sureDialog").close(); await sureWork?.(); });

// ---- services ----
let collsPromise = null, shown = 0, current = [], view = "upcoming";

const today = () => new Intl.DateTimeFormat("en-CA",
  { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const hourNow = () => Number(new Intl.DateTimeFormat("en-US",
  { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
const noon = ymd => new Date(`${ymd}T12:00:00Z`);
const isSunday = ymd => noon(ymd).getUTCDay() === 0;
// A Sunday is still ahead until noon that day, and any other service until its day is over.
const isAhead = ymd => ymd > today() || (ymd === today() && !(isSunday(ymd) && hourNow() >= 12));
const fmtService = ymd => noon(ymd).toLocaleDateString(undefined,
  { timeZone: "UTC", weekday: "long", year: "numeric", month: "short", day: "numeric" });
const fmtTab = ymd => noon(ymd).toLocaleDateString(undefined,
  { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

// Every collection on the account, read once per visit.
function loadColls() {
  if (!collsPromise) {
    collsPromise = listRecords(KNOWN_PDS, DID, COLL).then(recs => {
      for (const r of recs) recCache[r.uri] ||= Promise.resolve(r);
      return recs;
    });
    collsPromise.catch(() => { collsPromise = null; });
  }
  return collsPromise;
}
// The services, oldest first; same-day services in build order.
const loadPacks = async () => (await loadColls())
  .map(rec => ({ rec, date: (rec.value?.name || "").match(PACK_PATTERN)?.[1], base: serviceBase(rec.value?.name) }))
  .filter(p => p.date)
  .sort((a, b) => a.date.localeCompare(b.date) || new Date(a.rec.value.createdAt) - new Date(b.rec.value.createdAt));
async function servicePack(base) {
  const pack = (await loadPacks()).find(p => p.base === base);
  if (!pack) throw new Error(`No overview for ${base}`);
  return pack;
}
// A service's readings, in the order they're read. They share the service's date and day name.
const readingsOf = async base => readingsIn(await loadColls(), base);
function readingsIn(colls, base) {
  return colls.filter(r => READING_NAME.test(r.value?.name || "") && serviceBase(r.value.name) === base)
    .map(r => ({ uri: r.uri, rkey: rkeyOf(r.uri), open: r.value.accessType === "OPEN",
      alt: / Alt /.test(r.value.name.slice(0, 7)), ...readingInfo(r.value.name, r.value.description) }))
    .sort((a, b) => a.alt - b.alt || READING_ORDER.indexOf(a.code) - READING_ORDER.indexOf(b.code));
}

// ---- Upcoming, and the Archive of past services ----
const list = $("list"), more = $("more");
function renderPacks(items) {
  for (const { rec, date, base } of items) {
    const li = el("li"), a = el("a"), s = sermonFor(base);
    a.href = `#c/${rkeyOf(rec.uri)}`;
    a.append(el("p", "site", fmtService(date)), el("p", "title", dayOf(base)));
    const refs = cleanDesc(rec.value.description).match(/Readings: (.*?)\.?$/)?.[1];
    if (refs) a.append(el("p", "desc", refs));
    if (s?.text) a.append(el("p", "meta", `You're preaching ${s.text}`));
    li.append(a);
    list.append(li);
  }
}
function showMore() {
  renderPacks(current.slice(shown, shown + PAGE));
  shown += PAGE;
  more.hidden = shown >= current.length;
}
$("moreBtn").addEventListener("click", showMore);

async function showList(which) {
  detailToken++;
  renderOpen = null;
  view = which;
  const past = which === "past";
  showOnly("home", past ? null : "navUpcoming");
  document.title = `${past ? "Archive" : "Upcoming"} · Pericopal`;
  window.scrollTo(0, 0);
  $("listTitle").textContent = past ? "Archive" : "Upcoming";
  more.hidden = true;
  list.textContent = "";
  list.append(el("li", "status", "Loading services…"));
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
        : "Nothing scheduled yet. The next services are built on Tuesday."));
      return;
    }
    showMore();
  } catch (err) {
    if (view !== which) return;
    list.textContent = "";
    list.append(el("li", "status", "Couldn't load the services right now. Please try again in a moment."));
    console.error(err);
  }
}

// ---- what's in a collection ----
let detailToken = 0;

// Links in one of Pericopal's collections. What the signed-in person has added comes from
// their own account, not the index, so it shows and disappears at once.
async function fetchLinks(collUri) {
  let uris, indexOk = true;
  const got = await sharedList(serviceBase((await loadColls()).find(r => r.uri === collUri)?.value?.name));
  if (got?.links[collUri]) {
    const hidden = await hiddenPromise;
    await namedPromise;
    return { links: got.links[collUri].map(l => ({ uri: l.uri, did: didOf(l.uri), v: l.value })).filter(l => l.did === DID || (hidden && !hidden.accounts.has(l.did))), indexOk: !!hidden, hidden };
  }
  try { uris = await backlinks(collUri, LINK, ".collection.uri"); }
  catch (e) {
    console.warn("Backlink index unavailable, showing Pericopal's own links only", e);
    indexOk = false;
    uris = (await listRecords(KNOWN_PDS, DID, LINK)).filter(r => r.value?.collection?.uri === collUri).map(r => r.uri);
  }
  const hidden = await hiddenPromise;
  await namedPromise;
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
    if (!g) { byUrl.set(key, { ...it, mineLinks, savers: [it.adder] }); continue; }
    g.mineLinks = [...g.mineLinks, ...mineLinks];
    if (!g.savers.includes(it.adder)) g.savers.push(it.adder);
    if (it.adder === DID && g.adder !== DID) Object.assign(g, { card: it.card, ref: it.ref, sub: it.sub, addedAt: it.addedAt, adder: DID });
  }
  return { items: [...byUrl.values()].sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt)), indexOk };
}

// The Logos link Pericopal gives each reading stands for the text itself. A reading with an
// alternate has two; the first one added is the main text.
const hostOf = u => (webUrl(u)?.hostname || "").replace(/^www\./, "");
const isLogos = u => /(^|\.)(ref\.ly|logos\.com)$/.test(hostOf(u));
const logosLinks = items => items.filter(it => !it.sub && it.savers.includes(DID) && isLogos(it.card.content.url)).reverse();
const logosOf = items => logosLinks(items)[0]?.card.content.url || null;
// Where else to read or hear a text. Logos comes from the reading's own links, so it's missing until they load.
function readOn(ref, own = []) {
  const logos = logosLinks(own);
  return [...logos.map(it => {
    const which = (it.card.content.metadata?.title || "").match(/^(.+?\d) \(/)?.[1];
    return link(logos.length > 1 && which ? `Logos: ${which}` : "Logos", webUrl(it.card.content.url).href, true);
  }), link("Bible Gateway", `https://www.biblegateway.com/passage/?search=${encodeURIComponent(ref)}&version=ESV`, true), ...listenTo(ref)];
}

// A reference as ESV.org reads it. Optional and half verses are included, as they are in the text:
// "Isaiah 30:(8–14) 15–17" is 30:8-14,15-17.
function plainRef(ref) {
  const [, before, verses] = ref.replace(/[–—]/g, "-").match(/^([^:]*:)(.*)$/) || [null, ref, ""];
  return before + verses.replace(/(\d)[a-d]\b/g, "$1").split(/[\s,;()]+/).filter(Boolean).join(",");
}
// The same text at ESV.org, for when its words can't be shown here.
function esvOrg(ref, text = "ESV.org") {
  return link(text, `https://www.esv.org/${encodeURIComponent(plainRef(ref.split(" or ")[0]))}/`, true);
}
// The text read aloud, in Crossway's own player, which plays just these verses. An "or" has one for each text.
// The player's address is written the way esv.org/resources/audio-player shows it: Psalm+118%3A1%2C+5%2C+8
function listenTo(ref) {
  return ref.split(" or ").map((text, i, all) => {
    const a = link(all.length > 1 ? `Listen: ${text}` : "Listen",
      `https://www.esv.org/audio-player/${encodeURIComponent(plainRef(text).replace(/,/g, ", ")).replace(/%20/g, "+")}/`, true);
    a.setAttribute("aria-label", `Listen to ${text} on ESV.org`);
    return a;
  });
}

// Why there are no words, said simply. 429 is the Worker holding back to stay within Crossway's limits.
const why = e => e?.status === 429 ? "Pericopal is experiencing heavy traffic at the moment." : "The text can't be shown at the moment.";

// ---- hidden resources: { urlKey: when }, kept in this browser ----
// The name is from when these were read and played marks. Keeping it means anything marked then is hidden now.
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

let renderOpen = null; // redraws the open page from what's already loaded

function byline(node, all) {
  const dids = all.length > 2 ? all.slice(0, 1) : all; // "@a and 4 others"
  dids.forEach((d, i) => {
    if (i) node.append(i === all.length - 1 ? " and " : ", ");
    const by = d === me?.did ? el("span", "by you", "you") : el("span", "by");
    node.append(by);
    if (d !== me?.did) identity(d).then(id => { by.textContent = "@" + id.handle; }).catch(() => { by.textContent = "a contributor"; });
  });
  if (dids.length < all.length) node.append(` and ${all.length - dids.length} others`);
}

// ---- one resource, one row: what it is, where it's from, and + to save it ----
const icon = path => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const RIBBON = '<svg class="ribbon" viewBox="0 0 22 26" aria-hidden="true"><path d="M4 2h14v21l-7-6-7 6z"/></svg>';
const ICONS = {
  plus: icon('<path d="M12 5v14M5 12h14"/>'),
  check: icon('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  down: icon('<path d="M6 9.5l6 6 6-6"/>'),
  dots: icon('<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3.2"/>'),
  share: icon('<path d="M12 15V3.5M8 7.5l4-4 4 4M8.5 10.5h-3v10h13v-10h-3"/>')
};

// Links point to web pages, not files, so sort by what each source's page holds.
// (Same rules as the regular site; a new source needs a rule in both.)
function mediaKind(url) {
  let u;
  try { u = new URL(url); } catch (e) { return "read"; }
  const host = u.hostname.replace(/^www\./, ""), path = u.pathname;
  if (host === "scholar.csl.edu") return /^\/((?:cs|gc|hc)\d{4}|lal[a-z0-9]*|lks|hebrewll|greekll)\//.test(path) ? "av" : "read";
  if (host === "1517.org") return /^\/(podcast-overview|podcasts?|videos?)\//.test(path) ? "av" : "read";
  if (host === "mbird.com") return /^\/podcasts?\//.test(path) ? "av" : "read";
  return "read";
}

// Sites label themselves inconsistently (1517 vs 1517.org); use one short name per source.
const SOURCES = {
  "1517.org": "1517", "mbird.com": "Mockingbird", "ref.ly": "Logos", "logos.com": "Logos",
  "biblegateway.com": "Bible Gateway", "concordiatheology.org": "Concordia Theology",
  "scholar.csl.edu": "Concordia Seminary", "pericopal.app": "Pericopal"
};
const KINDS = {
  "scholar.csl.edu": [[/^\/cs\d{4}\//, "Chapel sermon"], [/^\/lks\//, "Lectionary Kick-start"], [/^\/lal/, "Lectionary at Lunch"],
    [/^\/hebrewll\//, "Hebrew Lectionary Lab"], [/^\/greekll\//, "Greek Lectionary Lab"],
    [/^\/hc\d{4}\//, "Hebrew Club"], [/^\/gc\d{4}\//, "Greek Club"]],
  "1517.org": [[/^\/podcast/, "Podcast"], [/^\/videos?\//, "Video"], [/^\/articles?\//, "Article"]],
  "mbird.com": [[/^\/podcasts?\//, "Podcast"], [/./, "Article"]],
  // The seminary's feed links its Homiletical Helps as concordiatheology.org/?p=123.
  "concordiatheology.org": [[/^\/$/, "Homiletical Help"], [/./, "Article"]],
  "pericopal.app": [[/^\/parallels\//, "Cross references"], [/^\/concord\//, "Citations"]],
  "youtube.com": [[/./, "Video"]], "youtu.be": [[/./, "Video"]]
};
// "Mockingbird", "Podcast"
function sourceOf(url, siteName) {
  const host = hostOf(url), path = webUrl(url).pathname;
  return [SOURCES[host] || siteName || host, (KINDS[host] || []).find(([p]) => p.test(path))?.[1]];
}

// Who wrote or preached it, if anyone is named. Concordia Theology lists every article under
// "Editor" and opens the description with the real name: "By Robert Kolb Context Jesus has…".
// (The M is for Leopoldo A. Sánchez M.)
const BYLINE = /^[Bb]y (?:(?:Rev|Dr|Prof)\.? )*((?:\p{Lu}(?:\. ?| ))*\p{Lu}[\p{L}'’-]+ (?:\p{Lu}(?:\. ?| ))*(?:(?:[Vv]on|[Vv]an|[Dd]e|[Dd]er|St\.) )*\p{Lu}[\p{L}'’-]+(?:,? (?:Jr|Sr|M)\.)?),? /u;
// The seminary credits every Lectionary Kick-start to the same three, but Semble keeps only the first.
const KICKSTART = ["Peter Nafzger", "David Schmitt", "Jessica Bordeleau"];
const NOT_A_NAME = /^(the )?(editors?|editorial (staff|team)|admin(istrator)?|staff|guest( (author|writer|contributor))?|unknown|anonymous)$/i;
const letters = s => (s || "").toLowerCase().replace(/^the\s+|\.(org|com|net|edu)$|[^\p{L}\p{N}]/gu, "");
function authorOf(url, m, desc) {
  const host = hostOf(url), given = named[urlKey(url)];
  if (typeof given === "string") return given.trim();
  if (host === "concordiatheology.org" && BYLINE.test(desc)) return desc.match(BYLINE)[1];
  // First impressions can be signed with a handle, which always has a dot: @joelwerner.me. A site's own @name doesn't.
  const who = (typeof m.author === "string" ? m.author : "").replace(/\s+/g, " ").trim();
  if (host === "scholar.csl.edu" && /^\/lks\/\d/.test(webUrl(url).pathname) && (!who || KICKSTART.includes(who)))
    return `${KICKSTART.slice(0, -1).join(", ")} and ${KICKSTART.at(-1)}`;
  // A source's own name is already on the next line.
  const source = [sourceOf(url, m.siteName)[0], m.siteName, host].map(letters);
  return !who || who.length > 80 || NOT_A_NAME.test(who) || /^(https?:|@(?!\S+\.\S))/i.test(who) || source.includes(letters(who)) ? "" : who;
}

// When it was posted, or for a sermon, preached: "Jan 3, 2027". A date alone is stored as midnight
// UTC; one with a time is read in Eastern time. The seminary files sermons with no known day under January 1.
function dateOf(url, m) {
  const given = m.publishedDate || dated[urlKey(url)], at = new Date(given || NaN), year = at.getUTCFullYear();
  if (!(year >= 1900 && year <= new Date().getFullYear() + 1)) return "";
  const alone = /^\d{4}-\d\d-\d\d(T00:00:00(\.0+)?Z)?$/.test(given);
  if (alone && hostOf(url) === "scholar.csl.edu" && at.getUTCMonth() === 0 && at.getUTCDate() === 1) return String(year);
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: alone ? "UTC" : "America/New_York" });
}
const FULL_DATE = /\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}\b/;

// What a row says. Many titles only repeat the reading, which is already at the top of a
// service's page, so there the part that tells them apart comes first.
function rowText(it, onService) {
  const c = it.card.content, m = c.metadata || {}, u = webUrl(c.url), host = hostOf(c.url);
  let title = (m.title || c.url).replace(/\s+[|–-]\s+(Concordia Theology|Mockingbird|1517)\s*$| · Pericopal$/i, "").trim();
  let desc = (m.description || "").replace(/\s+/g, " ").trim(), x;
  const q = u.searchParams.get("search");
  if (host === "biblegateway.com" && q?.includes(";")) return { title: "All the readings", desc: q.split(";").map(s => s.trim()).join("; ") };
  if (desc === title) desc = "";
  if (host === "scholar.csl.edu") {
    title = title.replace(/^\d{2,3}[.-]\s+|^\d{2}-\d{2}\s+/, "");
    // These two lead with the preacher, so there's no author line.
    if ((x = desc.match(/^Chapel Sermon by (.+?) from (.+?) on \w+, (\w+ \d+, \d{4})/))) return { title: x[1], desc: m.publishedDate ? x[2] : `${x[2]} · ${x[3]}` };
    if ((x = desc.match(/^By (.+?), Published on \d\d\/\d\d\/(\d\d)\b/))) return { title: x[1], desc: m.publishedDate ? title : `${title} · ${(x[2] > 50 ? 1900 : 2000) + Number(x[2])}` };
  }
  if (onService && host === "1517.org" && (x = title.match(/^(?:Old Testament|First Reading|Psalm|Epistle|Gospel): .+? \((.+)\)$/))) title = x[1];
  if (onService && host === "concordiatheology.org") title = title.split(/\s+[•·]\s+/).filter(p => !/\d:\d/.test(p)).join(" · ") || title;
  const who = authorOf(c.url, m, desc);
  if (host === "concordiatheology.org") desc = desc.replace(BYLINE, "").replace(/^(Context|Introduction) (?=\p{Lu})/u, "");
  return { title, who: who === title ? "" : who, desc };
}

function actButton(kind, it, on, text, title, work, picture) {
  const key = `${kind}:${urlKey(it.card.content.url)}`;
  const b = button(picture ? "icon" : "", null, work);
  if (picture) b.innerHTML = picture; else b.textContent = busy.has(key) ? "Saving…" : text;
  b.dataset.key = key;
  if (kind === "save" || kind === "rec") b.setAttribute("aria-pressed", String(on));
  if (busy.has(key)) b.setAttribute("aria-busy", "true");
  b.setAttribute("aria-label", `${text}: ${title}`);
  return b;
}

// Share: a phone or tablet opens its own share menu. A computer copies the link, and the button
// says so for two seconds, so it can be used again.
const sharesByMenu = () => !!navigator.share && matchMedia("(pointer: coarse)").matches;
async function shareLink(b, url, title) {
  if (sharesByMenu()) {
    try { await navigator.share({ title, url }); return; }
    catch (e) { if (e.name === "AbortError") return; console.warn("The share menu didn't open", e); }
  }
  try { await navigator.clipboard.writeText(url); }
  catch (e) { console.error(e); toast("The link didn't copy. Open it and copy its address instead."); return; }
  clearTimeout(b.again);
  b.classList.remove("icon");
  b.textContent = "Copied";
  $("live").textContent = "";
  requestAnimationFrame(() => { $("live").textContent = "Link copied"; });
  b.again = setTimeout(() => { b.classList.add("icon"); b.innerHTML = ICONS.share; $("live").textContent = ""; }, 2000);
}

let moreFor = null; // the row whose extra buttons are open
// Comments on Leaflet posts: the count on a post's row, and the thread it opens.
const talk = comments({ el, link, button, icon, urlKey, webUrl, plural, fmtDate, byline, getJson, getRecord, listRecords, identity, backlinks, hidden: hiddenPromise, HANDLE_RESOLVER });
const closeRows = () => { moreFor = null; talk.close(); };
let showHidden = null; // the page whose hidden resources are showing
// A resource someone hid: its title, which still opens, and a button to bring it back.
function hiddenRow(it) {
  const c = it.card.content, { title } = rowText(it, !it.mixed && !it.from), li = el("li", "res hid"), a = el("a"), main = el("span", "main");
  openRow(a, c.url);
  main.append(el("span", "title", title));
  a.append(main);
  const back = actButton("hide", it, true, "Unhide", title, () => {
    const at = [...li.parentNode.children].indexOf(li);
    setMark(markKey(it), false);
    renderOpen?.();
    $("live").textContent = "Back in the list";
    const left = [...document.querySelectorAll(".res.hid .btn")];
    if (!left.length) showHidden = null;
    (left[Math.min(at, left.length - 1)] || document.querySelector(`[data-key="more:${CSS.escape(markKey(it))}"]`))?.focus({ preventScroll: true });
  });
  const side = el("div", "side");
  side.append(back);
  li.append(a, side);
  return li;
}
function linkRow(it, ctx, canHide) {
  const c = it.card.content, m = c.metadata || {}, key = urlKey(c.url);
  const { title, who: author, desc } = rowText(it, !ctx.sermon && !it.mixed && !it.from);
  const li = el("li", "res"), a = el("a");
  openRow(a, c.url);
  const main = el("span", "main"), src = el("span", "src"), [source, kind] = sourceOf(c.url, m.siteName);
  const when = FULL_DATE.test(title) ? "" : dateOf(c.url, m); // one date is enough: Homiletical Helps have their Sunday's in the title
  src.append(el("b", null, source), kind ? ` · ${kind}` : "");
  if (when) src.append(" · ", el("span", "whole", when));
  main.append(el("span", "title", title), ...(author ? [el("span", "author", author)] : []), src);
  if (desc) main.append(el("span", "desc", desc));

  // Where it's listed if that's another reading, who added it, how many saved it, and who
  // recommends it, on one line. The last two are for this page's text.
  const note = el("span", "note"), say = text => note.append(note.childNodes.length ? ` · ${text}` : text);
  const canRecommend = !it.whole && !isLogos(c.url) && hostOf(c.url) !== "biblegateway.com";
  const mine = canRecommend && ctx.logos && myRecs(c.url, ctx.logos).length > 0;
  // Putting a link in the reading's collection again, as people can on Semble, says the same
  // thing as Recommend, so both show as recommending it.
  const again = ctx.sermon || it.mixed || it.from ? [] : it.savers.filter(d => d !== DID);
  const fans = new Set([...(mine ? [me.did] : []), ...again, ...(canRecommend && ctx.logos ? others(ctx.recs, key) : [])]);
  fans.delete(it.adder);
  if (it.from) say(`From the ${it.from}`);
  if (again.includes(it.adder) || (it.from && it.adder !== DID)) { say("Added by "); byline(note, [it.adder]); }
  // Shows once someone else has saved it, and waits for the counts so it never reads low.
  const who = ctx.uses ? [...savedBy(it, ctx, fans)] : [];
  if (who.some(d => d !== me?.did)) say(`Saved by ${who.length === 1 ? "1 person" : `${who.length} people`}`);
  if (fans.size) { say("Recommended by "); byline(note, [...fans]); }
  if (note.childNodes.length) main.append(note);
  a.append(main);

  const side = el("div", "side");
  if (ctx.base || ctx.sermon) {
    const s = ctx.sermon ? mySermons().find(x => x.uri === ctx.sermon) : sermonFor(ctx.base);
    const saved = !!s && savedLinks(s, c.url).length > 0;
    // Their own first impressions are in My resources without being saved, so there's nothing to add or take out.
    side.append(s && ctx.own?.has(key) ? actButton("save", it, true, "In my sermon", title,
      () => toast("You wrote these first impressions, so they're always in My resources."), ICONS.check)
      : actButton("save", it, saved, saved ? "Saved to my sermon" : "Save to my sermon", title,
        () => toggleSave(it, ctx), saved ? ICONS.check : ICONS.plus));
  }
  const open = moreFor === key;
  const dots = actButton("more", it, open, "More", title, () => { moreFor = open ? null : key; redraw(`more:${key}`); }, ICONS.dots);
  dots.setAttribute("aria-expanded", String(open));
  side.append(dots);
  li.append(a, side);
  talk.onRow(li, side, a.href, title);

  if (open) {
    const row = el("div", "acts");
    if (canHide) row.append(actButton("hide", it, false, "Hide", title, () => {
      const at = [...li.parentNode.children].indexOf(li);
      moreFor = null;
      setMark(markKey(it), true);
      renderOpen?.();
      $("live").textContent = "Hidden. It's at the bottom of the list.";
      const rows = [...document.querySelectorAll('.res:not(.hid) [data-key^="more:"]')].filter(x => !x.closest("[hidden]"));
      (rows[Math.min(at, rows.length - 1)] || document.querySelector(".hidbtn"))?.focus({ preventScroll: true });
    }));
    const share = actButton("share", it, false, sharesByMenu() ? "Share" : "Copy link", title, () => shareLink(share, a.href, title), ICONS.share);
    if (!sharesByMenu()) share.title = "Copy link";
    row.append(share);
    talk.firstOn(share, a.href, title);
    const to = canRecommend && ctx.credit();
    if (to?.logos) {
      const did = myRecs(c.url, to.logos).length > 0;
      row.append(actButton("rec", it, did, (did ? "Recommended" : "Recommend") + (to.ref ? ` for ${to.ref}` : ""), title, () => toggleRecommend(it, ctx)));
    }
    if (it.mineLinks?.length && ctx.canRemove && !it.mixed && !it.from) row.append(actButton("del", it, false, "Remove my link", title, () => removeAdded(it, ctx)));
    li.append(row);
  }
  return li;
}

// Things to read, then things to hear or watch.
const byKind = (a, b) => kindRank(a) - kindRank(b);
const kindRank = it => mediaKind(it.card.content.url) !== "av" ? 0 : it.whole ? 1 : 2;
// The pages Pericopal makes for a reading. They open in this tab, so their Back button comes back here.
const OURS = ["https://pericopal.app/parallels/", "https://pericopal.app/concord/"];
const openRow = (a, url) => {
  a.href = webUrl(url).href;
  if (OURS.some(x => a.href.startsWith(x))) return;
  a.target = "_blank";
  a.rel = "noopener";
};
// The links the most people use or recommend come first; the rest keep the usual order. This is
// worked out once, when a reading opens, so nothing moves while someone is tapping.
function popularOrder(items, ctx) {
  const n = new Map(items.map(it => [it, [backers(it, ctx), others(ctx.recs, markKey(it)).length]]));
  const lead = it => { const k = OURS.findIndex(x => webUrl(it.card?.content.url)?.href.startsWith(x)); return k < 0 ? OURS.length : k; }; // ours, after First impressions
  const sorted = [...items].sort((a, b) => lead(a) - lead(b) || n.get(b)[0] - n.get(a)[0] || n.get(b)[1] - n.get(a)[1] || byKind(a, b));
  return new Map(sorted.map((it, i) => [markKey(it), i]));
}

// The ones hidden in this browser fold up at the bottom. What someone saved can't be hidden: the
// check mark takes it off the list instead.
function linkRows(items, ctx, saved, extra = []) {
  const frag = document.createDocumentFragment(), m = saved ? {} : marks();
  const place = it => ctx.order?.get(markKey(it)) ?? -1; // just added: at the top, where they'll see it
  const todo = items.filter(it => !m[markKey(it)]).sort((a, b) => ctx.order ? place(a) - place(b) || byKind(a, b) : byKind(a, b));
  const hidden = items.filter(it => m[markKey(it)]).sort((a, b) => m[markKey(b)] - m[markKey(a)]);
  const list = (group, row) => { const ul = el("ul", "rows"); group.forEach(it => ul.append(row(it))); return ul; };
  if (todo.length) frag.append(list(todo, it => linkRow(it, ctx, !saved)));
  else if (hidden.length) frag.append(el("p", "status", "You've hidden everything here."));
  if (!hidden.length && !extra.length) return frag;
  const page = location.hash, open = showHidden === page, b = el("button", "hidbtn", `Hidden (${hidden.length + extra.length})`), ul = list(hidden, hiddenRow);
  ul.prepend(...extra);
  b.type = "button";
  b.dataset.key = "hidden";
  b.setAttribute("aria-expanded", String(open));
  b.insertAdjacentHTML("beforeend", ICONS.down);
  ul.hidden = !open;
  b.addEventListener("click", () => {
    ul.hidden = !ul.hidden;
    showHidden = ul.hidden ? null : page;
    b.setAttribute("aria-expanded", String(!ul.hidden));
  });
  frag.append(b, ul);
  return frag;
}

function collectionCard(sub) {
  const li = el("li"), a = el("a");
  a.href = `#c/${sub.rkey}`;
  const r = readingInfo(sub.name, sub.desc);
  a.append(el("p", "site", r ? r.label : "Collection"), el("p", "title", r ? r.ref : sub.name || "Collection"),
    el("p", "meta open", r ? "Open the text and its resources →" : "Open this collection →"));
  li.append(a);
  return li;
}
function section(title, nodes) {
  const frag = document.createDocumentFragment(), ul = el("ul");
  nodes.forEach(n => ul.append(n));
  frag.append(el("h3", "sec", title), ul);
  return frag;
}

// ---- the Bible text ----
// The ESV comes from Crossway through a small Cloudflare Worker (esv-worker in this repository)
// that holds the key and answers only for Pericopal's own readings. The Worker keeps one shared copy
// of the texts people are using, within Crossway's limits. Here, a passage stays in memory while its
// service is open. Crossway's terms bar AI systems from reading the
// text, so anyone checking this page with one should add ?sample to the address.
const ESV_URL = WORKER;
const useSample = !ESV_URL || new URLSearchParams(location.search).has("sample");
let passages = { base: null, got: new Map() };
function loadPassage(reading, base) {
  if (passages.base !== base) passages = { base, got: new Map() };
  const { got } = passages;
  if (!got.has(reading.rkey)) {
    got.set(reading.rkey, getJson(`${ESV_URL}/${reading.rkey}?ref=${encodeURIComponent(reading.ref)}`, { signal: AbortSignal.timeout(15000) }));
    got.get(reading.rkey).catch(() => got.delete(reading.rkey));
  }
  return got.get(reading.rkey);
}
// Crossway's plain text: a blank line between paragraphs, "[41]" before a verse, and lines of
// poetry each on their own line, set in by four spaces a level. Every word is kept as sent.
function drawPassage({ passages }) {
  const frag = document.createDocumentFragment();
  const verse = (node, text) => text.split(/\[(\d+(?::\d+)?)\]\s*/).forEach((x, i) => {
    if (i % 2) node.append(el("sup", null, `${x}\u00a0`)); else if (x) node.append(x);
  });
  for (const { ref, text } of passages) {
    if (passages.length > 1) frag.append(el("h3", "piece", ref));
    for (const block of text.replace(/\r/g, "").split(/\n[ \t]*\n/)) {
      const lines = block.split("\n").filter(l => l.trim());
      if (!lines.length) continue;
      const depth = lines.map(l => l.match(/^ */)[0].length), poem = lines.length > 1 || depth[0] >= 4;
      const p = el("p", poem ? "poem" : null);
      if (!poem) verse(p, lines[0].trim());
      else lines.forEach((l, i) => {
        const row = el("span", "l");
        row.style.setProperty("--in", Math.min(3, Math.max(0, Math.round(depth[i] / 4) - 1)));
        verse(row, l.trim());
        p.append(row, " ");
      });
      frag.append(p);
    }
  }
  return frag;
}

// Until the Worker is connected, sample lines, one for each verse of the reading, in the
// typeface and at roughly the length the real passage will have.
const SAMPLE = [
  "This is sample text, set in the typeface the passage will use, so you can judge its size and spacing on your own phone.",
  "Each numbered line stands in for one verse of this reading, which makes the page about as long as it will really be.",
  "The ESV will take the place of these lines once it is connected to the site.",
  "Tap See more to open the rest of a long reading, and See less to fold it up again."
];
// "61:10-62:3", "2:(1-14) 15-20" or "17:1-7, 15-16" -> the verse numbers, as near as a sample needs.
function sampleVerses(ref) {
  const out = [], run = (a, b) => { for (let n = a; n <= b && out.length < 40; n++) out.push(n); };
  const rest = (ref.match(/\d:(.*)$/)?.[1] || "1-12").replace(/[()]/g, " ").replace(/(\d)[a-c]\b/g, "$1").replace(/–/g, "-");
  for (const part of rest.split(/[,;\s]+/)) {
    const x = part.match(/^(?:\d+:)?(\d+)(?:-(?:(\d+):)?(\d+))?$/);
    if (!x) continue;
    const from = Number(x[1]), to = Number(x[3] || x[1]);
    if (x[2]) { run(from, from + 1); run(1, to); } else run(from, to);
  }
  return out.length ? out : [1, 2, 3, 4, 5, 6];
}
function samplePassage(ref) {
  const frag = document.createDocumentFragment();
  let p = null;
  sampleVerses(ref).forEach((n, i) => {
    if (i % 4 === 0) { p = el("p"); frag.append(p); }
    p.append(el("sup", null, `${n}\u00a0`), SAMPLE[i % SAMPLE.length] + " ");
  });
  return frag;
}

// ---- swiping between readings, and between the two lists ----
// On a touch screen, a swipe above the tabs opens the next reading or the one before, and a swipe
// below them moves between Resources and My resources. It's only a shortcut: the buttons do the
// same and stay. A mouse or a trackpad never swipes, because dragging a mouse selects text and a
// sideways trackpad swipe is the browser's own Back and Forward. So are the edges of a phone's screen.
let beside = null; // (below the tabs?, 1 or -1) -> how to open what's on that side, or null at the end
const intoView = n => { if (n.getBoundingClientRect().top < 0) n.scrollIntoView(); };
{
  const area = $("serviceBody"), EDGE = 24, calm = matchMedia("(prefers-reduced-motion: reduce)");
  const moving = low => low ? [$("resources")] : [$("ref").parentNode, $("text")];
  const at = x => x ? `translateX(${Math.round(x)}px)` : "none";
  const place = (low, x) => { if (!calm.matches) for (const n of moving(low)) n.style.transform = x ? at(x) : ""; };
  const glide = (low, from, to, ms) => calm.matches ? Promise.resolve() : Promise.all(moving(low).map(n =>
    n.animate([{ transform: at(from.x), opacity: from.o ?? 1 }, { transform: at(to.x), opacity: to.o ?? 1 }], { duration: ms, easing: "ease-out" }).finished.catch(() => {})));
  let drag = null, turning = false;

  const back = d => { place(d.low, 0); glide(d.low, { x: d.shown }, { x: 0 }, 160); };
  async function turn(d, to) {
    const side = Math.sign(d.dx), far = Math.min(160, innerWidth * .4);
    turning = true;
    place(d.low, 0);
    try {
      await glide(d.low, { x: d.shown }, { x: side * Math.max(far, Math.abs(d.shown)), o: 0 }, 110);
      to.open();
    } finally { turning = false; }
    glide(d.low, { x: -side * far / 2, o: 0 }, { x: 0 }, 180);
  }
  function move(e) {
    const d = drag, t = e.touches[0];
    if (!d || e.touches.length > 1) return;
    const dx = t.clientX - d.x, dy = t.clientY - d.y;
    if (!d.on) {
      if (Math.hypot(dx, dy) < 8) return;
      // Scrolling, holding to select words, or a scroll that has already begun: not a swipe.
      if (Math.abs(dx) < Math.abs(dy) * 1.3 || e.timeStamp - d.since > 400 || !e.cancelable) { stop(); return; }
      d.on = true;
      beside?.(d.low, dx < 0 ? 1 : -1)?.warm?.();
    }
    if (e.cancelable) e.preventDefault();
    const ms = Math.max(1, e.timeStamp - d.last);
    d.speed = .6 * (dx - d.dx) / ms + .4 * d.speed;
    d.last = e.timeStamp;
    d.dx = dx;
    d.shown = beside?.(d.low, dx < 0 ? 1 : -1) ? dx : dx * .2; // nothing on that side: it barely gives
    place(d.low, d.shown);
  }
  function stop() { const d = drag; drag = null; d?.ear.abort(); return d?.on ? d : null; }
  function end(e) {
    const d = stop();
    if (!d) return;
    if (e.cancelable) e.preventDefault(); // so the row under the finger isn't tapped too
    const way = Math.sign(d.dx), speed = e.timeStamp - d.last > 80 ? 0 : d.speed * way; // held still, then let go
    const to = beside?.(d.low, -way), px = Math.abs(d.dx);
    if (to && speed > -.2 && (px > Math.min(110, innerWidth * .28) || px > 24 && speed > .35)) turn(d, to); else back(d);
  }
  area.addEventListener("touchstart", e => {
    const was = stop(), t = e.touches[0];
    if (was) back(was);
    if (turning || e.touches.length > 1 || t.clientX < EDGE || t.clientX > innerWidth - EDGE ||
      (window.visualViewport?.scale || 1) > 1.01 || getSelection()?.isCollapsed === false) return;
    const ear = new AbortController(), on = { signal: ear.signal };
    drag = { x: t.clientX, y: t.clientY, since: e.timeStamp, last: e.timeStamp, low: Boolean(e.target.closest(".tabrow, #resources")), on: false, dx: 0, shown: 0, speed: 0, ear };
    // Heard on what was touched, because the list can be redrawn while a finger is on it.
    e.target.addEventListener("touchmove", move, { ...on, passive: false });
    e.target.addEventListener("touchend", end, on);
    e.target.addEventListener("touchcancel", () => { const d = stop(); if (d) back(d); }, on);
  }, { passive: true });
  area.addEventListener("touchmove", () => {}, { passive: false }); // Safari needs one here from the start to let a swipe hold the page still
}

// ---- one service: the text, then its resources ----
const SHORT = { OT: "OT", R1: "First", Ps: "Psalm", Ep: "Epistle", Go: "Gospel" };
let held = null;       // the service on the first tab: { base, rkey, tab }

// Long readings start folded, so the resources are never far away. Opening one lasts for the visit.
const unfolded = new Set();
function foldText() {
  const box = $("passage"), more = $("textMore"), open = unfolded.has(held?.rkey);
  const long = $("passageText").offsetHeight > 9 * parseFloat(getComputedStyle(box).lineHeight);
  box.classList.toggle("folded", long && !open);
  more.hidden = !long;
  more.firstElementChild.textContent = open ? "See less" : "See more";
  more.setAttribute("aria-expanded", String(open));
}
$("textMore").addEventListener("click", () => {
  const open = !unfolded.has(held.rkey);
  if (open) unfolded.add(held.rkey); else unfolded.delete(held.rkey);
  foldText();
  if (!open && $("ref").getBoundingClientRect().top < 0) $("ref").parentNode.scrollIntoView();
});
new ResizeObserver(foldText).observe($("passageText")); // the typeface arriving, or the phone turning

function hold(pack, rkey) {
  // Another reading opens on Resources. My resources is the same on every reading, so staying on it
  // looked as if what's there had been added to all of them.
  held = { base: pack.base, rkey, tab: held?.base === pack.base && held.rkey === rkey ? held.tab : 0 };
  $("navService").textContent = fmtTab(pack.date);
  $("navService").href = `#c/${rkey || rkeyOf(pack.rec.uri)}`;
}

function showOnly(id, nav) {
  for (const x of ["home", "service", "detail", "mine", "fi"]) $(x).hidden = x !== id;
  document.documentElement.classList.toggle("fi-on", id === "fi");
  $("mineBack").hidden = true; // only one sermon's page shows it
  for (const n of ["navService", "navUpcoming", "navMine"]) {
    if (n === nav) $(n).setAttribute("aria-current", "page"); else $(n).removeAttribute("aria-current");
  }
}

// The page with no address of its own opens on the next service where the person has tapped the
// ribbon, or on the coming Sunday. A ribbon that came on from saving doesn't count, so saving
// something for a later week doesn't move them off this one.
function showDefault() {
  const token = ++detailToken;
  renderOpen = null;
  showOnly("service", "navService");
  serviceStatus("Loading…");
  if (accountState !== "wait") { openDefault(token); return; }
  // Their account says which service is theirs. If it's slow, don't keep them waiting.
  setTimeout(() => { if (token === detailToken) openDefault(token); }, 5000);
}
async function openDefault(token) {
  try {
    const packs = await loadPacks();
    if (token !== detailToken) return;
    const ahead = packs.filter(p => isAhead(p.date));
    const marked = ahead.find(p => sermonFor(p.base)?.tapped);
    const pack = marked || ahead.find(p => isSunday(p.date)) || ahead[0] || packs[packs.length - 1];
    if (!pack) { serviceStatus("Nothing here yet. The next services are built on Tuesday."); return; }
    showService(pack);
  } catch (e) {
    if (token !== detailToken) return;
    console.error(e);
    serviceStatus("Couldn't load this right now. Please try again in a moment.");
  }
}
function serviceStatus(text) {
  $("serviceStatus").textContent = text;
  $("serviceStatus").hidden = false;
  $("serviceBody").hidden = true;
}

// An address can name a service, one of its readings, or a collection that is neither.
async function openCollection(rkey, keep) {
  const token = ++detailToken;
  if (!keep) {
    renderOpen = null;
    showOnly("service", "navService");
    serviceStatus("Loading…");
    window.scrollTo(0, 0);
  }
  try {
    const packs = await loadPacks();
    if (token !== detailToken) return;
    const rec = (await loadColls()).find(r => rkeyOf(r.uri) === rkey);
    const base = serviceBase(rec?.value?.name), pack = base && packs.find(p => p.base === base);
    if (pack) showService(pack, READING_NAME.test(rec.value.name) ? rkey : null, keep);
    else showDetail(rkey, keep);
  } catch (e) {
    if (token !== detailToken) return;
    console.error(e);
    serviceStatus("Couldn't load this right now. Please try again in a moment.");
  }
}

async function showService(pack, rkey, keep) {
  const token = ++detailToken;
  renderOpen = null;
  showOnly("service", "navService");
  const { base } = pack, live = () => token === detailToken;
  const readings = await readingsOf(base);
  if (!live()) return;
  if (!readings.length) { showDetail(rkeyOf(pack.rec.uri)); return; }
  // The reading asked for, then the text they're preaching, then the Gospel.
  const sermon = sermonFor(base);
  let r = readings.find(x => x.rkey === rkey) || (sermon && readings.find(x => x.ref === sermon.text)) ||
    readings.find(x => x.code === "Go") || readings[0];
  if (held?.base !== base) closeRows();
  hold(pack, r.rkey);
  let ctx, loaded, failed, sermons = null; // null until the counts are in, or if they can't be loaded
  const usesReady = loadUses(pack).catch(e => { console.warn("Save counts can't be loaded right now", e); return null; }).then(all => sermons = all);

  // Saving and recommending count for the text they're preaching, whichever reading is open. With
  // no text marked, recommending counts for the open one, which becomes their text if this starts
  // the sermon.
  const texts = new Map(); // a reading's address -> its Logos link, and who recommends what for it
  const myReading = () => { const s = sermonFor(base); return s?.text ? readings.find(x => x.ref === s.text) : r; };
  const credit = () => texts.get(myReading()?.uri) || null;
  async function recsFor(t) {
    if (!t.logos) return new Map();
    try { return t.recs ||= await loadRecs(t.logos, base); }
    catch (e) { console.warn("Recommendations can't be loaded right now", e); return new Map(); }
  }
  async function loadCredit() {
    const x = myReading();
    if (!x || x === r) return;
    if (!texts.has(x.uri)) texts.set(x.uri, { ref: x.ref, logos: logosOf((await loadItems(x.uri)).items), recs: null });
    await recsFor(texts.get(x.uri));
  }

  // Everything listed for the service, the way one text's page lists it: its own links and the whole
  // service's, then the other readings'. My resources counts from this, so the numbers are the same
  // whichever reading is open.
  async function listingOf(x) {
    const out = new Map(), sets = await Promise.all([x.uri, pack.rec.uri, ...readings.filter(y => y.uri !== x.uri).map(y => y.uri)].map(uri => loadItems(uri)));
    sets.forEach((got, i) => got.items.forEach(it => {
      if (!it.sub && !out.has(markKey(it))) out.set(markKey(it), i > 1 ? { ...it, from: true } : it);
    }));
    return out;
  }

  function openReading(x) {
    r = x;
    closeRows();
    hold(pack, r.rkey);
    // Changing the reading isn't a new page, so Back still leaves the service.
    history.replaceState(null, "", `#c/${r.rkey}`);
    start();
    $("live").textContent = r.ref;
  }
  // The lists and texts on either side load quietly once this reading is up, so changing readings
  // doesn't wait on them. Texts from the Archive don't, because they usually aren't among the ones the
  // Worker keeps and Crossway allows the whole site 60 lookups a minute. They load when a swipe begins.
  function loadBeside() {
    const i = readings.indexOf(r);
    for (const x of [readings[i - 1], readings[i + 1]].filter(Boolean)) {
      if (!useSample && isAhead(pack.date)) loadPassage(x, base).catch(() => {});
      loadItems(x.uri).then(({ items }) => {
        if (!texts.has(x.uri)) texts.set(x.uri, { ref: x.ref, logos: logosOf(items), recs: null });
        return recsFor(texts.get(x.uri));
      }).catch(e => console.warn(e));
    }
  }
  function openTab(i) {
    held.tab = i;
    closeRows();
    keepFocus(resources);
  }

  function top() {
    document.title = `${r.ref} · Pericopal`;
    const series = (pack.rec.value.description || "").match(/Series [ABC]\b/)?.[0];
    $("serviceName").textContent = dayOf(base) + (series ? `, ${series}` : "");
    const s = sermonFor(base);
    const on = s?.text === r.ref, ribbon = $("ribbon");
    ribbon.setAttribute("aria-pressed", String(on));
    ribbon.setAttribute("aria-label", `My text: ${r.ref}`);
    ribbon.toggleAttribute("aria-busy", busy.has("ribbon"));
    ribbon.onclick = () => tapRibbon(r, base);
    const nav = $("readings");
    nav.textContent = "";
    for (const x of readings) {
      const b = el("button", null, x.alt ? `${SHORT[x.code]} (alt)` : SHORT[x.code]);
      b.type = "button";
      b.dataset.key = `reading:${x.rkey}`;
      b.setAttribute("aria-pressed", String(x === r));
      const mine = s?.text === x.ref;
      if (mine) b.insertAdjacentHTML("beforeend", RIBBON);
      b.setAttribute("aria-label", `${x.label}${x.alt ? ", alternate" : ""}: ${x.ref}${mine ? ", your text" : ""}`);
      b.addEventListener("click", () => {
        if (x === r) return;
        openReading(x);
        [...nav.children].find(y => y.dataset.key === `reading:${r.rkey}`)?.focus({ preventScroll: true });
      });
      nav.append(b);
    }
    $("ref").textContent = r.ref;
  }

  function outside() {
    $("textLinks").replaceChildren(...readOn(r.ref, loaded?.own));
  }

  async function load() {
    const own = await loadItems(r.uri);
    // What covers the whole service, such as the Kick-start, belongs with every reading.
    const whole = await loadItems(pack.rec.uri).catch(e => { console.warn(e); return { items: [], indexOk: false }; });
    const list = own.items.filter(it => !it.sub && !(it.savers.includes(DID) && isLogos(it.card.content.url)));
    const have = new Set(list.map(markKey));
    for (const it of whole.items)
      if (!it.sub && hostOf(it.card.content.url) !== "biblegateway.com" && !have.has(markKey(it))) list.push({ ...it, whole: true });
    return { own: own.items, list, extra: [], indexOk: own.indexOk };
  }
  // What people preaching this text, this person included, saved or recommended from the service's
  // other readings. Only what Pericopal already lists shows, never a link someone kept to themselves.
  async function helped(c, list) {
    const keys = new Set(c.kept), s = sermonFor(base);
    for (const m of [c.uses, c.recs]) for (const k of m?.keys() || []) if (others(m, k).length) keys.add(k);
    if (s?.text === c.ref) c.saved.forEach(it => keys.add(markKey(it)));
    if (me && c.logos) for (const x of me.conns.values())
      if (x.value?.connectionType === RECOMMEND && x.value.target === c.logos) keys.add(urlKey(x.value.source));
    list.forEach(it => keys.delete(markKey(it)));
    if (!keys.size) return [];
    const out = [];
    const rest = await Promise.all(readings.filter(x => x.uri !== c.uri).map(async x =>
      ({ x, items: await loadItems(x.uri).then(got => got.items, e => { console.warn(e); return []; }) })));
    for (const { x, items } of rest) for (const it of items) {
      if (it.sub || isLogos(it.card.content.url) || hostOf(it.card.content.url) === "biblegateway.com" || !keys.delete(markKey(it))) continue;
      out.push({ ...it, mineLinks: [], from: `${x.alt ? "alternate " : ""}${x.label}` });
      c.kept.add(markKey(it)); // stays until they leave this reading, so a slip can be undone
    }
    return out;
  }
  // One that turns up after the list has been drawn goes last, so nothing moves under a finger.
  function addExtra(c, got, extra) {
    got.extra = extra;
    for (const it of extra) if (c.order && !c.order.has(markKey(it))) c.order.set(markKey(it), c.order.size);
  }
  async function loadSaved(c) {
    const s = sermonFor(base);
    c.saved = s ? (await sermonItems(s)).filter(it => !it.sub).map(it => ({ ...it, mixed: true })) : [];
  }

  // My resources is for their sermon, so the first impressions there are for its text too.
  function mineParts() {
    const s = sermonFor(base), t = myReading() || { ref: s.text }, fi = impressions.forMine(t, s, base, r);
    const rows = new Set(fi.urls.map(urlKey)); // one they also saved is only listed once
    return { s, fi, saved: s ? ctx.saved.filter(it => !rows.has(markKey(it))) : [] };
  }
  function resources() {
    const tabs = $("tabs"), body = $("resources"), mine = mineParts(), n = mine.fi.n + mine.saved.length;
    const all = loaded ? [...loaded.list, ...loaded.extra] : [];
    ctx.own = new Set(mine.fi.urls.map(urlKey));
    const count = loaded ? ` (${all.length})` : "";
    tabs.textContent = "";
    [`Resources${count}`, `My resources${mine.s || n ? ` (${n})` : ""}`].forEach((text, i) => {
      const b = el("button", null, text);
      b.type = "button";
      b.dataset.key = `tab:${i}`;
      b.setAttribute("aria-pressed", String(held.tab === i));
      b.addEventListener("click", () => openTab(i));
      tabs.append(b);
    });
    // Adding does the same thing from either tab: it's shared and saved. My resources is for their
    // sermon, so from there it goes with that sermon's text, whichever reading is open.
    const to = held.tab === 1 && myReading() || r;
    $("addBtn").hidden = !to.open;
    $("addBtn").onclick = () => askAdd({ base, rkey: to.rkey });
    body.textContent = "";
    const first = impressions.forReading(r, base);
    if (held.tab === 1) { mineHere(body, mine); return; }
    if (first.top) body.append(first.top);
    if (!loaded) { body.append(el("p", "status", failed ? "Couldn't load the resources. Please try again in a moment." : "Loading resources…")); return; }
    body.append(all.length ? linkRows(all, ctx, false, first.hidden) : el("p", "status", "No resources for this reading yet."));
    if (!loaded.indexOk) body.append(el("p", "status", "Links other people have added can't be loaded right now."));
  }
  function mineHere(body, { s, fi, saved }) {
    if (fi.top) body.append(fi.top);
    if (!me) {
      if (fi.rest) body.append(fi.rest);
      if (accountState === "wait") { body.append(el("p", "status", "Loading what you've saved…")); return; }
      const row = el("div", "row addrow");
      row.append(button("main", "Sign in", () => askSignIn("Sign in to keep the resources you're using for this sermon.")));
      body.append(el("p", "say", "Sign in to keep the resources you're using for this sermon."), row);
      return;
    }
    if (!saved.length) body.append(el("p", "say", "Nothing saved yet. Tap + on any resource to keep it here, or Add to share a link of your own."));
    else {
      // These are for their sermon, so what the rows say is about its text, not the open reading.
      // The counts wait for the whole listing, so they never read low.
      const t = credit(), x = myReading();
      if (t && x && !t.listed) t.listing ||= listingOf(x).then(all => { t.listed = all; if (live() && held.tab === 1) keepFocus(resources); },
        e => { console.warn("Save counts can't be loaded right now", e); t.listing = null; });
      body.append(linkRows(saved.map(it => ({ ...it, listed: t?.listed?.get(markKey(it)) })), { ...ctx, ref: t?.ref, logos: t?.logos, recs: t?.recs, uses: t?.listed ? usesOf(sermons, t.ref) : null }, true));
    }
    if (fi.rest) body.append(fi.rest);
    if (!s) return;
    const row = el("div", "row last"), b = button("quiet", "Delete sermon", () => askDelete(() => mySermons().find(x => x.uri === s.uri), text => {
      moreFor = null;
      toast(text);
      redraw("tab:1");
    }));
    b.dataset.key = "drop";
    b.setAttribute("aria-haspopup", "dialog");
    row.append(b);
    body.append(row);
  }
  const draw = () => { top(); outside(); resources(); };

  function showText(still) {
    const box = $("passageText"), put = node => { box.textContent = ""; box.append(node); foldText(); };
    $("sampleNote").hidden = !useSample;
    $("credit").hidden = true;
    if (useSample) { put(samplePassage(r.ref)); return; }
    put(el("p", "status", "Loading the text…"));
    loadPassage(r, base).then(got => {
      if (!still()) return;
      put(drawPassage(got));
      $("credit").hidden = false;
    }, e => {
      console.error(e);
      if (!still()) return;
      const p = el("p", "status", `${why(e)} `);
      p.append(esvOrg(r.ref, "Open this text at ESV.org"), ".");
      put(p);
    });
  }

  // Opens one reading: what's known at once, then its resources as they arrive.
  async function start() {
    const mineCtx = ctx = { base, rkey: r.rkey, uri: r.uri, title: r.ref, ref: r.ref, logos: null, credit, recs: null, uses: null, order: null, saved: ctx?.saved || [], kept: new Set(), canRemove: true,
      keys: () => new Set((loaded?.own || []).map(markKey)) };
    const still = () => live() && ctx === mineCtx;
    loaded = null; failed = false;
    showText(still);
    draw();
    try {
      const [got] = await Promise.all([load(), loadSaved(mineCtx).catch(e => console.warn(e)), loadCredit().catch(e => console.warn(e))]);
      if (!still()) return;
      if (!texts.has(r.uri)) texts.set(r.uri, { ref: r.ref, logos: logosOf(got.own), recs: null });
      mineCtx.logos = texts.get(r.uri).logos;
      // What people use and recommend decides the order, so give it a moment. If it's late, it
      // still shows on the rows but doesn't move them.
      const counts = Promise.all([recsFor(texts.get(r.uri)), usesReady, me?.cardsReady().catch(() => {})])
        .then(([recs]) => Object.assign(mineCtx, { recs, uses: usesOf(sermons, mineCtx.ref) }));
      const extra = counts.then(() => helped(mineCtx, got.list));
      const talked = talk.load(got.list.map(it => it.card.content.url));
      const soon = await Promise.race([extra, new Promise(ok => setTimeout(ok, 2500, null))]);
      // Comment counts load alongside. If they're a little behind, wait so the rows don't shift.
      await Promise.race([talked, new Promise(ok => setTimeout(ok, 600))]);
      if (!still()) return;
      got.extra = soon || [];
      mineCtx.order = popularOrder([...got.list, ...got.extra], mineCtx);
      for (const key of justAdded) mineCtx.order.delete(key); // one they just added goes first
      loaded = got;
      keepFocus(draw);
      loadBeside();
      if (!soon) extra.then(() => helped(mineCtx, loaded.list)).then(x => { if (still()) { addExtra(mineCtx, loaded, x); keepFocus(resources); } });
    } catch (e) {
      if (!still()) return;
      console.error(e);
      failed = true;
      keepFocus(resources);
    }
  }
  // Draw now, then again once anything the person just changed has been read back in.
  renderOpen = () => {
    const c = ctx;
    draw();
    if (!loaded) return;
    Promise.all([load(), loadSaved(c), loadCredit().catch(e => console.warn(e)), impressions.loadPosts()]).then(async ([next]) => {
      const extra = await helped(c, next.list);
      if (!live() || ctx !== c) return;
      addExtra(c, next, extra);
      loaded = next;
      keepFocus(draw);
    }).catch(e => console.warn(e));
  };
  const places = []; // how far down each tab they were when they swiped away from it
  beside = (low, step) => {
    if (!live()) return null;
    if (!low) {
      const x = readings[readings.indexOf(r) + step];
      return x && {
        warm: () => { if (!useSample) loadPassage(x, base).catch(() => {}); },
        open: () => { if (live()) { places.length = 0; openReading(x); intoView($("ref").parentNode); } }
      };
    }
    const to = held.tab + step;
    return to < 0 || to > 1 ? null : {
      open: () => {
        if (!live()) return;
        places[held.tab] = scrollY;
        openTab(to);
        if (places[to] != null) window.scrollTo(0, places[to]); else intoView($("tabs").parentNode);
      }
    };
  };
  $("serviceStatus").hidden = true;
  $("serviceBody").hidden = false;
  if (!keep) window.scrollTo(0, 0);
  start();
  // Saved marks read from the person's cards, which can finish loading later.
  for (const ready of [me?.cardsReady(), me && impressions.loadPosts()]) ready?.then(() => { if (live()) keepFocus(resources); }, () => {});
}

// Redrawing replaces the buttons, so put focus back on the one that had it.
function keepFocus(draw) {
  const key = document.activeElement?.dataset?.key;
  draw();
  if (key) [...document.querySelectorAll("[data-key]")].find(b => b.dataset.key === key && !b.closest("[hidden]"))?.focus({ preventScroll: true });
}

// A collection that isn't part of a service, such as a Bible study pack.
async function showDetail(rkey, keep) {
  const token = ++detailToken;
  renderOpen = null;
  showOnly("detail", null);
  const body = $("cbody");
  if (!keep) {
    window.scrollTo(0, 0);
    $("ctitle").textContent = "Loading…";
    $("cdesc").hidden = true;
    body.textContent = "";
    body.append(el("p", "status", "Loading links…"));
  }
  const collUri = `at://${DID}/${COLL}/${rkey}`;
  try {
    const v = (await getRecord(collUri)).value || {};
    let { items } = await loadItems(collUri);
    if (token !== detailToken) return;
    const title = v.name || "Untitled collection";
    $("ctitle").textContent = title;
    document.title = `${title} · Pericopal`;
    $("cdesc").textContent = cleanDesc(v.description);
    $("cdesc").hidden = !$("cdesc").textContent;
    const ctx = { uri: collUri, title, logos: logosOf(items), credit: () => ({ logos: ctx.logos }), recs: null, canRemove: true, keys: () => new Set(items.map(markKey)) };
    const draw = () => {
      const links = items.filter(it => !it.sub), subs = items.filter(it => it.sub);
      body.textContent = "";
      body.append(links.length ? linkRows(links, ctx) : subs.length ? "" : el("p", "status", "No links in this collection yet."));
      if (subs.length) body.append(section("Collections", subs.map(it => collectionCard(it.sub))));
      if (v.accessType === "OPEN") {
        const row = el("div", "row addrow");
        row.append(button("", "Add a link", () => askAdd(ctx)));
        body.append(row);
      }
    };
    renderOpen = () => {
      draw();
      loadItems(collUri).then(next => { if (token === detailToken) { items = next.items; keepFocus(draw); } }).catch(e => console.warn(e));
    };
    draw();
    if (ctx.logos) loadRecs(ctx.logos).then(recs => { ctx.recs = recs; if (token === detailToken && recs.size) keepFocus(draw); })
      .catch(e => console.warn("Recommendations can't be loaded right now", e));
  } catch (err) {
    if (token !== detailToken) return;
    console.error(err);
    $("ctitle").textContent = "Couldn't load this collection";
    body.textContent = "";
    body.append(el("p", "status", "Please try again in a moment."));
  }
}

// ---- my sermons ----
function signedOutNote(body) {
  if (accountState === "wait") { body.append(el("p", "status", "Loading your sermons…")); return; }
  if (accountState === "error") { body.append(el("p", "status", "Your account didn't load. Open the menu and tap Try again.")); return; }
  const box = el("section", "box"), row = el("div", "row");
  row.append(button("main", "Sign in", () => askSignIn("Sign in to keep track of the sermons you're working on.")));
  box.append(el("p", null, "Sign in to pick the text you're preaching and save the resources you're using, on any device."), row);
  body.append(box);
}

// Where a sermon opens: under the first tab, at its text with the resources below. With no text
// marked, that's the Gospel. One on a typed text, or for a service Pericopal doesn't have, can only
// open on its own page.
function sermonHref(s, colls) {
  const rs = readingsIn(colls, s.base);
  const r = s.text ? rs.find(x => x.ref === s.text) : rs.find(x => x.code === "Go") || rs[0];
  return r ? `#c/${r.rkey}` : `#s/${s.rkey}`;
}
// If Pericopal's collections are slow or won't load, sermons still show, on their own pages.
const collsSoon = () => Promise.race([loadColls(), new Promise(ok => setTimeout(ok, 5000, []))])
  .catch(e => { console.warn(e); return []; });

function showMine() {
  const token = ++detailToken;
  showOnly("mine", "navMine");
  document.title = "My sermons · Pericopal";
  window.scrollTo(0, 0);
  const body = $("mineBody");
  let colls = null; // Pericopal's collections, which say where each sermon opens
  renderOpen = () => {
    $("mineTitle").textContent = "My sermons";
    body.textContent = "";
    if (!me) { signedOutNote(body); if (accountState !== "wait") body.append(...impressions.rest([])); return; }
    if (!colls) { body.append(el("p", "status", "Loading your sermons…")); return; }
    const all = mySermons(), t = today();
    if (!all.length) {
      body.append(el("p", "status", "No sermons yet."));
      const p = el("p");
      p.append(link("Choose a service", "#upcoming"), ", then save a resource or tap the ribbon beside your text.");
      body.append(p, ...impressions.rest(all));
      return;
    }
    const card = s => {
      const li = el("li"), a = el("a");
      a.href = sermonHref(s, colls);
      a.append(el("p", "title", s.label), el("p", "desc", s.text ? `${s.day} · ${fmtService(s.date)}` : fmtService(s.date)),
        el("p", "meta", [savedCount(s) ? `${savedCount(s)} saved` : "", impressions.noteFor(s)].filter(Boolean).join(" · ") || "Nothing saved yet"));
      if (s.text) a.insertAdjacentHTML("beforeend", RIBBON);
      li.append(a);
      return li;
    };
    const now = all.filter(s => s.date >= t).sort((a, b) => a.date.localeCompare(b.date));
    const past = all.filter(s => s.date < t).sort((a, b) => b.date.localeCompare(a.date));
    if (now.length) body.append(section("Current", now.map(card)));
    if (past.length) body.append(section("Past", past.map(card)));
    body.append(...impressions.rest(all));
  };
  renderOpen();
  const again = () => { if (token === detailToken) renderOpen?.(); };
  collsSoon().then(got => { colls = got; again(); });
  me?.cardsReady().then(again, () => {});
}

// A sermon's own page, for the few that have no other. Any other sermon's address leads to its text.
async function showSermon(rkey) {
  const token = ++detailToken;
  renderOpen = null;
  closeRows();
  showOnly("mine", "navMine");
  window.scrollTo(0, 0);
  const body = $("mineBody");
  body.textContent = "";
  if (!me) { $("mineTitle").textContent = "My sermons"; document.title = "My sermons · Pericopal"; return signedOutNote(body); }
  const find = () => mySermons().find(s => s.rkey === rkey);
  if (!find()) {
    $("mineTitle").textContent = "Sermon not found";
    const p = el("p");
    p.append(link("See all my sermons", "#mine"));
    body.append(el("p", "status", "It may have been deleted or renamed."), p);
    return;
  }
  $("mineTitle").textContent = "My sermons";
  body.append(el("p", "status", "Loading…"));
  const href = sermonHref(find(), await collsSoon());
  if (token !== detailToken) return;
  if (!href.startsWith("#s/")) { location.replace(href); return; }
  $("mineBack").hidden = false;
  const ctx = { sermon: find().uri, logos: null, recs: null, credit: () => find()?.text === ctx.ref ? { ref: ctx.ref, logos: ctx.logos } : null };
  let items = [], pack = null, ready = false;
  const draw = () => {
    const s = find();
    if (!s) return;
    $("mineTitle").textContent = s.label;
    document.title = `${s.label} · Pericopal`;
    body.textContent = "";
    const row = el("div", "row addrow");
    const change = button("", s.text ? "Change text" : "Choose text", async () => { await chooseText(find()); await load(); });
    row.append(change, button("quiet", "Delete sermon", () => askDelete(find, text => {
      location.hash = "#mine";
      setTimeout(() => toast(text), 50); // changing pages clears the last message
    })));
    body.append(el("p", "cdesc", s.text ? `${s.day} · ${fmtService(s.date)}` : fmtService(s.date)), row);
    const fi = s.text ? impressions.forMine({ ref: s.text }, s, s.base) : { urls: [] }, first = fi.top || impressions.forSermon(s);
    const rows = new Set(fi.urls.map(urlKey)), saved = items.filter(i => !i.sub && !rows.has(markKey(i))), cards = [];
    if (first) body.append(first);
    if (pack) {
      const li = el("li"), a = el("a");
      a.href = `#c/${rkeyOf(pack.rec.uri)}`;
      a.append(el("p", "site", "Service"), el("p", "title", s.day), el("p", "meta open", "Open the text and its resources →"));
      li.append(a);
      cards.push(li);
    }
    if (saved.length) body.append(linkRows(saved, ctx, true));
    else body.append(el("p", "status", ready ? "No resources saved yet. Open the service and tap + on anything you want to keep." : "Loading what you've saved…"));
    if (fi.rest) body.append(fi.rest);
    if (cards.length) body.append(section("Find more", cards));
    body.append(el("p", "seen", "Your text and saved resources are public. Your first impressions are private unless you post them."));
  };
  async function load() {
    const s = find();
    if (!s) return;
    items = await sermonItems(s);
    if (token !== detailToken) return;
    ready = true;
    keepFocus(draw);
    const reading = (await readingsOf(s.base)).find(x => x.ref === s.text);
    const logos = reading ? logosOf((await loadItems(reading.uri)).items) : null;
    if (token !== detailToken || (logos === ctx.logos && s.text === ctx.ref)) return;
    Object.assign(ctx, { ref: s.text, logos, recs: null });
    keepFocus(draw);
    if (logos) loadRecs(logos).then(recs => { ctx.recs = recs; if (token === detailToken) keepFocus(draw); })
      .catch(e => console.warn("Recommendations can't be loaded right now", e));
  }
  renderOpen = () => { keepFocus(draw); };
  // A resource taken out stays listed until the page is left, so a slip can be undone.
  draw();
  impressions.loadPosts().then(() => { if (token === detailToken) keepFocus(draw); });
  servicePack(find().base).then(p => { pack = p; if (token === detailToken) keepFocus(draw); }).catch(() => {});
  load().catch(e => { console.error(e); ready = true; if (token === detailToken) keepFocus(draw); toast("Some of this sermon couldn't load."); });
}

// ---- first impressions ----
const readingUri = rkey => `at://${DID}/${COLL}/${rkey}`;
async function readingById(rkey) {
  const rec = (await loadColls()).find(r => rkeyOf(r.uri) === rkey), info = rec && readingInfo(rec.value?.name, rec.value?.description);
  return info ? { rkey, ref: info.ref, base: serviceBase(rec.value.name), code: info.code } : null;
}
// Whoever signed in before Pericopal asked to publish posts has to sign in again to allow it. If
// the sign-in can't say, they can try, and a refusal explains itself.
async function mayPost() {
  try {
    const { scope } = await session.getTokenInfo(false);
    return !scope || /site\.standard\.document|transition:generic/.test(scope);
  } catch (e) { console.warn(e); return true; }
}
const impressions = startImpressions({
  $, el, button, link, toast, icon, ICONS, sure, redraw, showOnly, askSignIn, shareLink, useSample,
  today, readingsOf, mySermons, listRecords, call, inLine, readingById,
  readOn, esvOrg, why, linksFor: async t => t.rkey ? (await loadItems(readingUri(t.rkey))).items : [],
  more: (...set) => set.length ? moreFor = set[0] : moreFor,
  me: () => me, accountState: () => accountState, live: token => token === detailToken, again: () => route(),
  sermonFor, mayPost, sharesByMenu, talk,
  // The text someone is recording first impressions on becomes their text for that service, starting
  // the sermon if need be. A text they've already picked stays.
  claimText: (base, ref) => inLine(async () => {
    await me.cardsReady();
    const s = sermonFor(base);
    if (!s) await startSermon(base, ref, true);
    else if (!s.text) await setText(s, ref);
  }),
  passagesFor: async t => useSample ? [{ ref: t.ref, text: sampleRaw(t.ref) }]
    : t.rkey ? (await loadPassage(t, t.base)).passages
    : (await getJson(`${ESV_URL}/text?q=${encodeURIComponent(t.ref)}`, { signal: AbortSignal.timeout(15000) })).passages,
  // Resolves once links can be looked up by address, or straight away for someone signed out.
  cards: async () => { try { await me?.cardsReady(); } catch (e) { console.warn(e); } },
  hasLink: (rkey, url) => linksTo(readingUri(rkey), url).length > 0,
  shareKey: url => `fi:share:${urlKey(url)}`, isBusy: key => busy.has(key),
  toggleShare: async (rkey, url, meta) => {
    if (!me) return askSignIn("Sign in to share this on Pericopal.");
    await tap(`fi:share:${urlKey(url)}`, async () => {
      await me.cardsReady();
      const have = linksTo(readingUri(rkey), url).map(l => l.uri);
      if (have.length) await remove(have); else await addToCollection(await getRecord(readingUri(rkey)), url, meta);
      $("live").textContent = have.length ? "No longer shared on Pericopal" : "Shared on Pericopal";
    });
  },
  // The check mark, for one they also saved to their sermon.
  savedButton: (url, title, base) => {
    const s = sermonFor(base), it = { card: { content: { url } } };
    return s && savedLinks(s, url).length ? actButton("save", it, true, "Saved to my sermon", title, () => toggleSave(it, { base }), ICONS.check) : null;
  },
  addLink: (rkey, url, meta) => inLine(async () => {
    await me.cardsReady();
    if (!linksTo(readingUri(rkey), url).length) await addToCollection(await getRecord(readingUri(rkey)), url, meta);
  }),
  isListed: url => sharedLinks(url).length > 0,
  unlist: url => inLine(async () => { await me.cardsReady(); await remove(sharedLinks(url).map(l => l.uri)); }),
  dropLink: (rkey, url) => inLine(async () => { await me.cardsReady(); await remove(linksTo(readingUri(rkey), url).map(l => l.uri)); })
});
const sampleRaw = ref => sampleVerses(ref).map((n, i) => `${i && i % 4 === 0 ? "\n\n" : ""}[${n}] ${SAMPLE[i % SAMPLE.length]}`).join(" ").replace(/ \n\n/g, "\n\n");

// ---- pages ----
function route() {
  const h = location.hash;
  let m;
  if (ADD_LINK.test(h)) openAddLink(h);
  else if (ADDRESS.test(h)) { renderOpen = null; impressions.show(h, ++detailToken); }
  else if ((m = h.match(/^#c\/([a-z0-9]+)$/i))) openCollection(m[1]);
  else if ((m = h.match(/^#s\/([a-z0-9]+)$/i))) showSermon(m[1]);
  else if (h === "#mine") showMine();
  else if (h === "#upcoming" || h === "#past") showList(h.slice(1));
  else showDefault();
}
// Someone signed in or out: redraw the page they're on, in place.
function refresh() {
  impressions.account();
  if (add?.link) { // it was waiting for them to sign in
    if ($("addErr").textContent === STILL) $("addErr").textContent = "";
    placeAdd();
  }
  // Someone answering questions isn't interrupted; the posting page needs to know who's here.
  if (ADDRESS.test(location.hash) && !location.hash.endsWith("/post")) return;
  const m = location.hash.match(/^#c\/([a-z0-9]+)$/i);
  if (m) openCollection(m[1], true);
  else if (!location.hash && held) openCollection(held.rkey, true);
  else route();
}

// ---- the menu ----
const menu = $("menu"), menuBtn = $("menuBtn");
function openMenu(on) {
  menu.hidden = !on;
  menuBtn.setAttribute("aria-expanded", String(on));
}
menuBtn.addEventListener("click", () => openMenu(menu.hidden));
menu.addEventListener("click", e => { if (e.target.closest("a, button:not(#darkSwitch)")) openMenu(false); });
document.addEventListener("click", e => { if (!menu.hidden && !e.target.closest("#menu, #menuBtn")) openMenu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { openMenu(false); menuBtn.focus(); } });

addEventListener("hashchange", () => {
  if (add) add.done = true; // they've gone somewhere else, so closing the sheet doesn't bring them back
  document.querySelectorAll("dialog[open]").forEach(d => d.close());
  $("toast").textContent = "";
  openMenu(false);
  talk.close();
  route();
});
addEventListener("storage", e => { if (e.key === STORE || e.key === impressions.STORE) renderOpen?.(); });

await startSession();
route();
