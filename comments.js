// Comments people have left on a Leaflet post, read here on the post's row: a count under the three
// dots, and the thread it opens. The comments are public records in each person's own account
// (pub.leaflet.comment). The public index finds them, so nothing here needs a sign-in, and
// Pericopal keeps no copies. A post with no comments yet has "Comment on Leaflet" behind the dots.
//
// Only Leaflet has comments like these so far. For another service, teach postOf() how to find the
// post behind an address, and commentsOn() where its comments are.

const COMMENT = "pub.leaflet.comment", DOC = "site.standard.document", OLD_DOC = "pub.leaflet.document",
  PUB = "site.standard.publication", HIDES = "pub.leaflet.interactions.commentAuthorModeration";
const BUBBLE = '<path d="M4 4.5h16v11.5h-8.5L7.5 20v-4H4z"/>';
const RECHECK = 15000; // an opened thread is looked up again if it's older than this

export function comments(site) {
  const { el, link, icon, urlKey, webUrl, getJson, getRecord, listRecords, identity, backlinks } = site;
  const threads = new Map(); // a post's address -> its thread
  let openKey = null; // the post whose thread is open
  let asked = null; // the post they went to Leaflet to comment on first

  const hostOf = url => (webUrl(url)?.hostname || "").toLowerCase();
  const isPost = url => /(^|\.)leaflet\.pub$/.test(hostOf(url));
  const quiet = p => p.catch(() => null);
  const last = path => (path || "").split("/").filter(Boolean).pop();

  // ---- the post behind an address ----
  // A single post says whose it is: leaflet.pub/p/(account)/(post). One in a publication is at the
  // publication's own address, name.leaflet.pub/(post), so the index is asked whose that is.
  async function postOf(url) {
    const u = new URL(url), parts = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (hostOf(url) === "leaflet.pub") {
      const [who, post] = parts[0] === "p" ? [parts[1], parts[2]] : parts[0] === "lish" ? [parts[1], parts[3]] : [];
      if (!who || !post) return null;
      const did = who.startsWith("did:") ? who
        : (await getJson(`${site.HANDLE_RESOLVER}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(who)}`)).did;
      return quiet(getRecord(`at://${did}/${DOC}/${post}`));
    }
    if (!parts.length) return null;
    const found = (await Promise.all((await backlinks(`https://${hostOf(url)}`, PUB, ".url")).slice(0, 10).map(pub => postIn(pub, parts[0])))).filter(Boolean);
    // Anyone can write a publication that claims an address. If two of them have this post, show neither.
    return found.length === 1 ? found[0] : null;
  }
  async function postIn(pub, name) {
    const did = pub.split("/")[2], fits = r => r?.value?.site === pub && last(r.value.path || r.uri) === name;
    const post = await quiet(getRecord(`at://${did}/${DOC}/${name}`));
    if (fits(post)) return post;
    if (/^[2-7a-z]{13}$/.test(name)) return null; // Leaflet's own kind of name, so there's no other to look for
    return (await quiet(identity(did).then(id => listRecords(id.pds, did, DOC))))?.find(fits) || null;
  }

  // ---- its comments ----
  // Left out: anything on Joel's hide list, what the post's author hid on Leaflet, and every comment
  // if the author has turned them off. Null means they're off, or can't be checked.
  async function commentsOn(post) {
    const { site: home, preferences } = post.value, [, , did, , rkey] = post.uri.split("/");
    const shown = preferences?.showComments ?? (/^at:/.test(home) ? (await quiet(getRecord(home)))?.value?.preferences?.showComments : null);
    if (shown === false) return null;
    // Comments from before Leaflet changed formats point at the post's old address.
    const uris = [...new Set((await Promise.all([DOC, OLD_DOC].map(type => backlinks(`at://${did}/${type}/${rkey}`, COMMENT, ".subject")))).flat())];
    if (!uris.length) return [];
    const [hidden, theirs] = await Promise.all([site.hidden, quiet(getRecord(`at://${did}/${HIDES}/${rkey}`))]);
    if (!hidden) return null; // the hide list didn't load, so nothing shows unchecked
    const off = new Set([].concat(theirs?.value?.hidden || []));
    return uris.filter(u => !off.has(u) && !hidden.comments.has(u) && !hidden.accounts.has(u.split("/")[2]));
  }

  function threadOf(url) {
    const key = urlKey(url);
    if (!threads.has(key)) {
      const t = { key, url, post: null, uris: null, takes: false, said: null, at: 0, ready: null };
      threads.set(key, t);
      look(t);
    }
    return threads.get(key);
  }
  // If the index is down, the row goes without a count, and the next page asks again.
  function look(t) {
    return t.ready = (async () => {
      t.post ||= await postOf(t.url);
      const found = t.post ? await commentsOn(t.post) : null, uris = found || [];
      t.takes = !!found;
      if (t.said && uris.join() !== t.uris.join()) t.said = null;
      t.uris = uris;
      t.at = Date.now();
    })().catch(e => {
      console.warn("Comments can't be loaded right now", e);
      if (!t.uris) threads.delete(t.key);
    });
  }
  async function read(t) {
    const { uris } = t, got = await Promise.allSettled(uris.map(async uri => ({ uri, did: uri.split("/")[2], v: (await getRecord(uri)).value })));
    const said = got.filter(r => r.status === "fulfilled" && typeof r.value.v?.plaintext === "string").map(r => r.value)
      .sort((a, b) => String(a.v.createdAt).localeCompare(String(b.v.createdAt)));
    if (t.uris === uris) t.said = said;
  }

  // ---- on the page ----
  const total = t => (t.said || t.uris || []).length;
  // Puts the count on a post's row, and the thread under it if that's open. A row drawn before the
  // count is in gets it when it comes.
  function onRow(li, side, url, title) {
    if (!url || !isPost(url)) return;
    li.dataset.talk = urlKey(url);
    const t = threadOf(url), draw = () => { if (li.isConnected) place(t, li, side, title); };
    if (t.uris) place(t, li, side, title); else t.ready.then(draw);
  }
  function place(t, li, side, title) {
    const had = side.querySelector(".count"), focused = had && had === document.activeElement;
    had?.remove();
    li.querySelector(":scope > .thread")?.remove();
    const n = total(t);
    if (!n) return;
    const first = li.querySelector(":scope > .acts > .first"), onIt = first && first === document.activeElement;
    first?.remove(); // the count takes its place
    const open = openKey === t.key, b = site.button("count", null, () => {
      openKey = open ? null : t.key;
      place(t, li, side, title);
      side.querySelector(".count")?.focus({ preventScroll: true });
      if (!open && Date.now() - t.at > RECHECK) again(t, li, side, title);
    });
    b.append(el("span", null, n > 99 ? "99+" : String(n)));
    b.insertAdjacentHTML("beforeend", icon(BUBBLE));
    b.dataset.key = `talk:${t.key}`;
    b.setAttribute("aria-label", `${site.plural(n, "comment")}: ${title}`);
    b.setAttribute("aria-expanded", String(open));
    side.append(b);
    if (focused || onIt) b.focus({ preventScroll: true });
    if (!open) return;
    const box = el("div", "thread");
    li.append(box);
    t.show = () => place(t, li, side, title);
    if (t.said) box.append(...talk(t), onLeaflet(t));
    else {
      box.append(el("p", "status", "Loading comments…"));
      const uris = t.uris;
      read(t).then(() => { if (box.isConnected && t.uris === uris) place(t, li, side, title); });
    }
  }
  async function again(t, li, side, title) {
    const before = t.uris;
    await look(t);
    if (li.isConnected && before.join() !== t.uris.join()) place(t, li, side, title);
  }
  // The way in for a post nobody has commented on: a button behind its three dots, after Share.
  function firstOn(share, url, title) {
    if (!url || !isPost(url)) return;
    const t = threadOf(url), draw = () => {
      if (!t.takes || total(t)) return;
      const a = link("Comment on Leaflet", leafletAt(t), true);
      a.className = "btn first";
      a.setAttribute("aria-label", `Comment on Leaflet: ${title}`);
      a.addEventListener("click", () => { asked = t; });
      share.after(a);
    };
    if (t.uris) draw(); else t.ready.then(() => { if (share.isConnected) draw(); });
  }
  // Back from Leaflet: the index can be a few seconds behind, so it's asked up to four times.
  async function firstIn() {
    const t = asked;
    for (let i = 0; i < 4 && asked === t && !document.hidden; i++) {
      if (i) await new Promise(r => setTimeout(r, 3000));
      await look(t);
      if (!total(t)) continue;
      if (asked === t) asked = null;
      for (const li of document.querySelectorAll("[data-talk]")) if (li.dataset.talk === t.key)
        place(t, li, li.querySelector(":scope > .side"), li.querySelector(".title").textContent);
    }
  }
  // Someone who went to Leaflet to reply sees it here when they come back.
  document.addEventListener("visibilitychange", async () => {
    if (!document.hidden && asked) firstIn();
    const t = openKey && threads.get(openKey);
    if (document.hidden || !t?.uris) return;
    const before = t.uris;
    await look(t);
    if (openKey === t.key && before.join() !== t.uris.join()) t.show?.();
  });

  // Oldest first, with every reply under the comment that started it. A reply to a reply says who
  // it's for, so the lines never step in more than once.
  function talk(t) {
    const byUri = new Map(t.said.map(c => [c.uri, c])), groups = new Map();
    const parent = c => typeof c.v.reply?.parent === "string" ? c.v.reply.parent : null;
    const first = c => {
      const seen = new Set();
      while (parent(c) && byUri.has(parent(c)) && !seen.has(c.uri)) { seen.add(c.uri); c = byUri.get(parent(c)); }
      return parent(c) || c.uri; // a parent that's gone still holds its replies together
    };
    for (const c of t.said) {
      const top = first(c);
      if (!groups.has(top)) groups.set(top, []);
      if (top !== c.uri) groups.get(top).push(c);
    }
    return [...groups].map(([top, replies]) => {
      const box = el("section", "said"), c = byUri.get(top);
      box.append(c ? one(c) : el("p", "status", "This comment isn't here anymore."));
      for (const r of replies) box.append(one(r, parent(r) === top ? null : byUri.get(parent(r)), true));
      return box;
    });
  }
  function one(c, to, isReply) {
    const box = el("article", isReply ? "reply" : ""), head = el("p", "head"), at = new Date(c.v.createdAt);
    site.byline(head, [c.did]);
    if (to) { head.append(" to "); site.byline(head, [to.did]); }
    if (!isNaN(at)) head.append(` · ${site.fmtDate(at)}`);
    if (c.v.attachment) head.append(" · on part of the post");
    box.append(head, words(c.v));
    return box;
  }
  // The comment as written, with its links, bold and italics. Leaflet counts positions in bytes.
  function words({ plaintext, facets }) {
    const p = el("p", "words"), bytes = new TextEncoder().encode(plaintext), cut = (a, b) => new TextDecoder().decode(bytes.slice(a, b));
    let done = 0;
    for (const f of (Array.isArray(facets) ? facets : []).filter(f => f?.index).sort((a, b) => a.index.byteStart - b.index.byteStart)) {
      const { byteStart: from, byteEnd: to } = f.index;
      if (!(from >= done && to > from && to <= bytes.length)) continue;
      let node = document.createTextNode(cut(from, to));
      for (const x of Array.isArray(f.features) ? f.features : []) {
        const kind = String(x?.$type).split("#")[1], href = kind === "link" && webUrl(x.uri)?.href;
        const wrap = href ? link(null, href, true) : kind === "bold" ? el("b") : kind === "italic" ? el("em") : null;
        if (wrap) { if (href) wrap.rel = "noopener nofollow"; wrap.append(node); node = wrap; }
      }
      p.append(cut(done, from), node);
      done = to;
    }
    p.append(cut(done, bytes.length));
    return p;
  }
  function onLeaflet(t) {
    const p = el("p", "join");
    p.append(link("Comment or reply on Leaflet", leafletAt(t), true));
    return p;
  }
  function leafletAt(t) {
    const u = new URL(t.url);
    u.searchParams.set("interactionDrawer", "comments"); // Leaflet opens its own comments with this
    return u.href;
  }

  return {
    onRow,
    firstOn,
    // Finds the counts for a whole list before it's drawn, so the rows don't shift.
    load: urls => Promise.all(urls.filter(isPost).map(u => threadOf(u).ready)),
    close: () => { openKey = null; }
  };
}
