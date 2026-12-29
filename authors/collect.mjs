// Fills in authors.json. Pericopal's 1517 cards come without an author, but every 1517 page
// names its contributors in the block it writes for search engines, so this reads them there.
// No AI. It runs on GitHub (.github/workflows/authors.yml). It only adds names: anything
// already in authors.json, an empty name included, stays as it is.
import { readFile, writeFile } from "node:fs/promises";

const PDS = "https://brittlegill.us-west.host.bsky.network"; // the same as KNOWN_PDS in app.js
const DID = "did:plc:try6z4oskna2c5b6t3prmayd";
const FILE = new URL("../authors.json", import.meta.url);
const MOST = 400; // pages in one run
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = url => fetch(url, { signal: AbortSignal.timeout(20000),
  headers: { "user-agent": "Pericopal author names (https://pericopal.app/about.html)" } });

// The same page however it's written, as urlKey does in app.js.
const pageOf = u => { const x = new URL(u); return x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, ""); };

async function links() {
  const found = new Map();
  for (let cursor = ""; ;) {
    const r = await get(`${PDS}/xrpc/com.atproto.repo.listRecords?repo=${DID}&collection=network.cosmik.card&limit=100${cursor && `&cursor=${cursor}`}`);
    if (!r.ok) throw new Error(`Pericopal's links: HTTP ${r.status}`);
    const { records, cursor: next } = await r.json();
    for (const { value } of records) {
      const url = value?.type === "URL" && value.content?.url;
      if (url && /^https:\/\/(www\.)?1517\.org\/(articles|videos|podcast-overview)\/[\w%.~-]+\/?$/.test(url)) found.set(pageOf(url), url);
    }
    if (!next || !records.length) return found;
    cursor = next;
  }
}

const ENTITIES = { amp: "&", quot: '"', apos: "'", nbsp: " ", lt: "<", gt: ">" };
const plain = s => String(s).replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, d, x, n) =>
  d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ENTITIES[n.toLowerCase()] ?? all).replace(/\s+/g, " ").trim();
// Only something that looks like a person's name gets in, whatever a page says.
const isName = s => s.length > 2 && s.length <= 60 && /^\p{Lu}[\p{L}\p{M} .,'’-]+$/u.test(s) && s.includes(" ");

// Everyone listed as a contributor to this page, in 1517's order.
export function authors(html) {
  const names = new Set();
  const look = x => {
    if (!x || typeof x !== "object") return;
    if (x["@type"] === "Person" && /\/contributors\//.test(x.url || "") && isName(plain(x.name))) names.add(plain(x.name));
    Object.values(x).forEach(look);
  };
  for (const [, json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi))
    try { look(JSON.parse(json)); } catch (e) { console.log("  (a block on this page couldn't be read)"); }
  const all = [...names];
  if (all.length > 3) return `${all[0]} and others`;
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : all[0] || "";
}

const data = JSON.parse(await readFile(FILE, "utf8"));
const have = new Set(Object.keys(data.authors).map(pageOf)), added = [], none = [], failed = [];
const todo = [...await links()].filter(([page]) => !have.has(page));
console.log(`${todo.length} 1517 pages without a name`);
for (const [, url] of todo.slice(0, MOST)) {
  try {
    const r = await get(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const who = authors(await r.text());
    if (who) { data.authors[url] = who; added.push(`${who} | ${url}`); } else none.push(url);
  } catch (e) { failed.push(`${url} (${e.message})`); }
  await sleep(1000); // go easy on 1517
}
if (added.length) await writeFile(FILE, JSON.stringify(data, null, 2) + "\n");
console.log(`Added ${added.length}\n${added.join("\n")}\nNo contributor listed: ${none.length}\n${none.join("\n")}\nCouldn't be opened: ${failed.length}\n${failed.join("\n")}`);
