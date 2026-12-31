// Fills in authors.json. Pericopal's 1517 cards come without an author, but every 1517 page
// names its contributors in the block it writes for search engines, so this reads them there.
// 1517's videos and podcasts, and everything from Mockingbird, also come without a date, so this
// reads the one printed on the page. No AI. It runs on GitHub (.github/workflows/authors.yml).
// It only adds: anything already in authors.json, an empty name included, stays as it is.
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
      if (!url) continue;
      const name = /^https:\/\/(www\.)?1517\.org\/(articles|videos|podcast-overview)\/[\w%.~-]+\/?$/.test(url);
      if (name || /^https:\/\/(www\.)?mbird\.com\/[\w%.~\/-]+$/.test(url))
        found.set(pageOf(url), { url, name, date: !value.content.metadata?.publishedDate });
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

// The date printed under the page's title: "January 14, 2024" on 1517, "12.29.25" on Mockingbird.
// It has to stand by itself, so a date in a sentence doesn't count.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function posted(html, url) {
  const page = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ""), body = page.slice(Math.max(0, page.search(/<h1\b/i)));
  const x = url.includes("mbird.com") ? body.match(/>\s*(\d{1,2})\.(\d{1,2})\.(\d\d)\s*</) : body.match(new RegExp(`>\\s*(${MONTHS.join("|")}) (\\d{1,2}), (\\d{4})\\s*<`));
  if (!x) return "";
  const month = MONTHS.indexOf(x[1]) + 1 || +x[1], year = x[3].length === 2 ? 2000 + +x[3] : +x[3];
  const day = `${year}-${String(month).padStart(2, "0")}-${x[2].padStart(2, "0")}`, at = new Date(day);
  return !isNaN(at) && at.toISOString().startsWith(day) && year >= 2000 && year <= new Date().getFullYear() + 1 ? day : "";
}

const data = JSON.parse(await readFile(FILE, "utf8"));
data.dates ??= {};
const pages = list => new Set(Object.keys(list).map(pageOf)), names = pages(data.authors), dates = pages(data.dates);
const added = [], none = [], failed = [];
const todo = [...await links()].map(([page, x]) => ({ url: x.url, name: x.name && !names.has(page), date: x.date && !dates.has(page) })).filter(x => x.name || x.date);
console.log(`${todo.filter(x => x.name).length} pages without a name, ${todo.filter(x => x.date).length} without a date`);
for (const { url, name, date } of todo.slice(0, MOST)) {
  try {
    const r = await get(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text(), who = name && authors(html), day = date && posted(html, url);
    if (who) data.authors[url] = who;
    if (day) data.dates[url] = day;
    if (who || day) added.push(`${[who, day].filter(Boolean).join(", ")} | ${url}`);
    if ((name && !who) || (date && !day)) none.push(`${[name && !who && "name", date && !day && "date"].filter(Boolean).join(" and ")} | ${url}`);
  } catch (e) { failed.push(`${url} (${e.message})`); }
  await sleep(1000); // go easy on them
}
if (added.length) await writeFile(FILE, JSON.stringify(data, null, 2) + "\n");
console.log(`Added ${added.length}\n${added.join("\n")}\nNot on the page: ${none.length}\n${none.join("\n")}\nCouldn't be opened: ${failed.length}\n${failed.join("\n")}`);
