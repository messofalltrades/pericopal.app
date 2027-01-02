// Shared by the pages Pericopal makes itself for a reading: parallels/ and concord/.
// The ESV text comes from the Worker in esv-worker/ and is kept only in memory. AI tools must add
// ?sample to the address: Crossway's terms bar them from reading the text.
const ESV_URL = "https://pericopal-esv.joelwerner10.workers.dev";
const SAMPLE = new URLSearchParams(location.search).has("sample");

const $ = id => document.getElementById(id);
const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter(k => k !== null && k !== undefined));
  return n;
};
const link = (href, text) => { const a = el("a", null, text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; };
const shape = (tag, attrs) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
const CLOSE = "M6 6l12 12M18 6L6 18";
const icon = d => { const n = shape("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }); n.append(shape("path", { d })); return n; };
const act = (cls, name, face, run) => {
  const b = el("button", cls, face);
  b.type = "button";
  if (name) b.setAttribute("aria-label", name);
  b.addEventListener("click", run);
  return b;
};
const chapter = id => Math.floor(id / 1000) % 1000, verse = id => id % 1000;

// The reading, verse by verse, from the Worker. ?v= or ?b= asks for its parallel passages.
async function esv(query = "", wait = 20000) {
  const r = await fetch(`${ESV_URL}/p/${location.pathname.split("/")[2]}${query}`, { signal: AbortSignal.timeout(wait) });
  const body = await r.json();
  if (!r.ok) throw Object.assign(new Error(body.error || "The text can't be loaded right now."), { status: r.status });
  return body;
}
// Why there are no words, said simply. 429 is the Worker holding back to stay within Crossway's limits.
const why = e => e?.status === 429 ? "Pericopal is experiencing heavy traffic at the moment." : "The text can't be shown at the moment.";
// A verse or passage at ESV.org: beside its words, or in their place when they can't be shown.
const atEsvOrg = (ref, text) => link(`https://www.esv.org/${encodeURIComponent(ref.replace("–", "-"))}/`, text);
// Crossway's text with its "[41]" verse numbers, or without them for a single verse.
function words(node, raw, numbers) {
  raw.split(/\[(\d+(?::\d+)?)\]\s*/).forEach((x, i) => {
    if (i % 2) { if (numbers) node.append(el("sup", null, `${x}\u00a0`)); } else if (x) node.append(x);
  });
  return node;
}

// The line under the title, and a short word in its place, such as "Link copied".
let subtitle = $("sub").textContent, telling = 0;
function setSub(text) { subtitle = text; if (!telling) $("sub").textContent = text; }
function tell(text) {
  $("sub").textContent = text;
  clearTimeout(telling);
  telling = setTimeout(() => { telling = 0; $("sub").textContent = subtitle; }, 2000);
}

// The reading's name stays on one line if it can, in smaller type if it must.
const head = $("head");
function fit() {
  head.classList.remove("long");
  head.classList.toggle("long", head.clientHeight > parseFloat(getComputedStyle(head).lineHeight) * 1.5);
}
new ResizeObserver(fit).observe(head.parentNode);
document.fonts.ready.then(fit);
fit();

// Back: to the reading's resources, if that's where they came from. Someone who opened a shared
// link has no page to go back to, so for them it's the home page. A page can step back itself first.
let stepBack = null;
$("back").addEventListener("click", e => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  if (stepBack) { e.preventDefault(); stepBack(); return; }
  if (history.length > 1 && document.referrer.startsWith(`${location.origin}/`)) { e.preventDefault(); history.back(); }
});
$("share").addEventListener("click", async () => {
  const url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ title: document.title, url });
    else { await navigator.clipboard.writeText(url); tell("Link copied"); }
  } catch (e) { console.warn(e); }
});
$("sheet").addEventListener("click", e => { if (e.target === $("sheet")) $("sheet").close(); });
