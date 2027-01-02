// Where the Book of Concord cites a reading, one verse at a time. The cited verses run across the
// top, with a dot for each place. Under them are the verse, and each place that cites it. Sliding
// left or right, or tapping a number, goes to another verse.
// The places are found by tools/build_concord.py (data.json). The ESV text, the header and the
// small helpers come from guide.js.

let data, at = 0, going = null; // going: the verse a tap is sliding to
const box = $("pages"), strip = $("verses");
const still = matchMedia("(prefers-reduced-motion: reduce)");

// A piece of a paragraph with its citations of this verse marked.
function marked(node, text, from, to, marks) {
  let i = from;
  for (const [a, z] of marks) {
    if (a < i || z > to) continue;
    node.append(text.slice(i, a), el("mark", null, text.slice(a, z)));
    i = z;
  }
  node.append(text.slice(i, to));
  return node;
}
const number = n => typeof n === "number" ? el("sup", null, String(n)) : null;

function show(i) {
  at = i;
  [...strip.children].forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
  [...box.children].forEach((p, k) => { p.inert = k !== i; });
}
function go(i) {
  if (!data.c[i]) return;
  const near = Math.abs(i - at) === 1;
  show(i);
  going = i;
  box.scrollTo({ left: i * box.clientWidth, behavior: near && !still.matches ? "smooth" : "instant" });
}
box.addEventListener("scroll", () => {
  const i = Math.round(box.scrollLeft / box.clientWidth);
  if (going !== null) { if (Math.abs(box.scrollLeft - going * box.clientWidth) < 2) going = null; }
  else if (i !== at && data?.c[i]) show(i);
}, { passive: true });
for (const start of ["pointerdown", "touchstart", "wheel"]) box.addEventListener(start, () => { going = null; }, { passive: true });
addEventListener("keydown", e => {
  if ($("sheet").open || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "ArrowLeft") go(at - 1); else if (e.key === "ArrowRight") go(at + 1); else return;
  e.preventDefault();
});

// The whole paragraph with the one after it, and the one before it a tap away.
function open(place, marks) {
  const sheet = $("sheet"), body = el("div", "scroll"), named = n => typeof n === "number" ? `Paragraph ${n}` : n;
  if (place.before) {
    const up = act("up", null, icon("M6 15l6-6 6 6"), () => {
      up.replaceWith(el("p", null, number(place.before[0]), place.before[1]));
      body.scrollTop = 0;
    });
    up.append(named(place.before[0]));
    body.append(up);
  }
  body.append(marked(el("p", "here", number(place.n)), place.text, 0, place.text.length, marks));
  if (place.after) body.append(el("p", null, number(place.after[0]), place.after[1]));
  sheet.replaceChildren(el("div", "top", el("h2", null, place.cite, el("small", null, place.where)), act("icon", "Close", icon(CLOSE), () => sheet.close())),
    body, el("div", "site", link(place.url, "Open at bookofconcord.org")));
  sheet.showModal();
  body.scrollTop = 0;
}

function page({ i, at: places }, label) {
  const id = data.v[i], ref = `${data.ref.match(/^(?:\d )?\D+(?= \d)/)[0]} ${chapter(id)}:${verse(id)}`;
  const own = el("p", null, el("sup", null, label), el("span", "wait", "Loading…"));
  const terms = el("a", null, "Copyright");
  terms.href = "/copyright.html";
  const list = el("div", "list", ...places.map(({ p, x: [from, to], m }) => {
    const place = data.p[p], text = place.text + (place.rest ? ` ${place.rest}` : "");
    const words = el("p", null, from ? "… " : /^[a-z]/.test(text) ? "…" : "");
    marked(words, text, from, to, m);
    if (to < text.length) words.append(" …");
    return el("article", "cited", el("h2", null, place.cite, el("small", null, place.where)), words,
      act("more", `Read ${place.cite} in context`, "Read in context", () => open(place, m)));
  }), el("p", "credit", "Book of Concord: the Concordia Triglotta (1921), in the public domain. ",
    ...(SAMPLE ? ["The verse is sample text, not the ESV."] : ["The verse is from the ESV® Bible, © Crossway. ", terms, "."])));
  const section = el("section", "page", el("div", "own", own), list);
  section.setAttribute("aria-label", `Verse ${label}`);
  section.fill = (text, trouble) => {
    own.lastChild.remove();
    if (!text) return own.append(el("span", "wait", `${trouble} `), atEsvOrg(ref, "Open this verse at ESV.org"));
    words(own, text, false);
    own.append(" ", SAMPLE ? el("span", "wait", "(sample)") : atEsvOrg(ref, "(ESV)"));
  };
  return section;
}

async function start() {
  data = await (await fetch("data.json")).json();
  const many = new Set(data.v.map(chapter)).size > 1, label = id => many ? `${chapter(id)}:${verse(id)}` : `${verse(id)}`;
  strip.classList.toggle("long", many);
  strip.style.setProperty("--cols", Math.max(many ? 7 : 8, data.c.length));
  strip.replaceChildren(...data.c.map(({ i, at: places }, k) => {
    const name = label(data.v[i]), n = places.length, dots = el("span", "dots", ...places.map(() => el("i")));
    dots.setAttribute("aria-hidden", "true");
    const b = act(null, `Verse ${name}, ${n} place${n === 1 ? "" : "s"}`, name, () => go(k));
    b.append(dots);
    return b;
  }));
  box.replaceChildren(...data.c.map(c => page(c, label(data.v[c.i]))));
  show(0);
  // Android takes a slide to the right on the first verse as leaving the page, so that's stopped here.
  const first = box.children[0];
  let from = null;
  first.addEventListener("touchstart", e => { from = e.touches[0]; }, { passive: true });
  first.addEventListener("touchmove", e => {
    const x = e.touches[0].clientX - from.clientX, y = e.touches[0].clientY - from.clientY;
    if (e.cancelable && box.scrollLeft <= 0 && x > Math.abs(y)) e.preventDefault();
  }, { passive: false });
  new ResizeObserver(() => box.scrollTo({ left: at * box.clientWidth, behavior: "instant" })).observe(box);
  let text = [], trouble = "The text can't be shown at the moment.";
  try { text = SAMPLE ? data.v.map(() => "This is sample text standing in for a verse of the reading, about as long as most verses are.") : (await esv()).verses.map(v => v.text); }
  catch (e) { console.warn(e); trouble = why(e); }
  data.c.forEach(({ i }, k) => box.children[k].fill(text[i], trouble));
}
start().catch(e => { console.warn(e); box.replaceChildren(el("p", "status", "This page can't be loaded right now.")); });
