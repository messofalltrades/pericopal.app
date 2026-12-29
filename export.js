// Word and PDF versions of a finished First impressions page. Loaded only when someone asks for one.

const xml = s => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---- a zip file with nothing compressed, which is all Word needs ----
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }
function zip(files) {
  const parts = [], index = [], when = new Date();
  const time = when.getHours() << 11 | when.getMinutes() << 5 | when.getSeconds() >> 1, day = (when.getFullYear() - 1980) << 9 | (when.getMonth() + 1) << 5 | when.getDate();
  let at = 0;
  const num = (...pairs) => { // [value, size] pairs, smallest byte first
    const out = [];
    for (const [v, size] of pairs) for (let i = 0; i < size; i++) out.push((v >>> (8 * i)) & 255);
    return Uint8Array.from(out);
  };
  for (const [name, text] of Object.entries(files)) {
    const data = new TextEncoder().encode(text), n = new TextEncoder().encode(name), sum = crc32(data);
    const same = [[20, 2], [0x0800, 2], [0, 2], [time, 2], [day, 2], [sum, 4], [data.length, 4], [data.length, 4], [n.length, 2], [0, 2]];
    parts.push(num([0x04034b50, 4], ...same), n, data);
    index.push(num([0x02014b50, 4], [20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), n);
    at += 30 + n.length + data.length;
  }
  const size = index.reduce((s, x) => s + x.length, 0), count = Object.keys(files).length;
  return new Blob([...parts, ...index, num([0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [at, 4], [0, 2])],
    { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

export function docx(o, credit, italics) {
  const run = (t, props) => t ? `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${xml(t)}</w:t></w:r>` : "";
  const p = (style, inner) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${inner}</w:p>`;
  const bit = b => (b.n ? run(`${b.n}\u00a0`, '<w:vertAlign w:val="superscript"/>') : "") + run(b.text, o.marks.has(b.v) ? '<w:u w:val="thick" w:color="C9A23A"/>' : "");
  let body = p("Title", run(o.title)) + p("Subtitle", run(o.line));
  for (const t of o.text) {
    if (o.text.length > 1) body += p("BibleText", run(t.ref, "<w:b/>"));
    for (const b of t.blocks) body += p("BibleText", b.lines.map((l, i) => (i ? "<w:r><w:br/></w:r>" : "") + run("\u2003".repeat(l.depth)) + l.bits.map(bit).join(run(" "))).join(""));
  }
  if (o.esv) body += p("BibleText", run("(ESV) ") + `<w:hyperlink r:id="rId2">${run("www.esv.org", '<w:color w:val="2F4A8A"/><w:u w:val="single"/>')}</w:hyperlink>`);
  for (const s of o.sections) {
    if (s.head) body += p("Heading1", run(s.head));
    for (const x of s.items) body += (x.q ? p("Heading2", run(x.q)) : "") + x.paras.map(t => p("", italics(t).map(w => run(w.text, w.italic ? "<w:i/>" : "")).join(""))).join("");
  }
  if (o.esv) body += p("Credit", run(credit));
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const style = (id, name, ppr, rpr, more = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>${more}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const size = n => `<w:sz w:val="${n * 2}"/><w:szCs w:val="${n * 2}"/>`, next = '<w:next w:val="Normal"/>';
  return zip({
    "[Content_Types].xml": `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    "_rels/.rels": `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "docProps/core.xml": `${head}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(o.title)}</dc:title></cp:coreProperties>`,
    "word/_rels/document.xml.rels": `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://www.esv.org/" TargetMode="External"/></Relationships>`,
    "word/styles.xml": `${head}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>${size(12)}<w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`
      + style("Title", "Title", '<w:spacing w:after="200" w:line="240" w:lineRule="auto"/>', `<w:b/>${size(20)}`, next)
      + style("Subtitle", "Subtitle", '<w:spacing w:after="240"/>', `<w:color w:val="5C574E"/>${size(12)}`, next)
      + style("Heading1", "heading 1", '<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="C9A23A"/></w:pBdr><w:spacing w:before="360" w:after="200"/><w:outlineLvl w:val="0"/>', `<w:b/>${size(16)}`, next)
      + style("Heading2", "heading 2", '<w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/>', `<w:b/>${size(12)}`, next)
      + style("BibleText", "Bible Text", '<w:spacing w:after="160" w:line="300" w:lineRule="auto"/><w:ind w:left="360" w:right="360"/>', `<w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/>${size(12)}`)
      + style("Credit", "Credit", '<w:spacing w:before="480"/>', `<w:color w:val="5C574E"/>${size(9)}`) + "</w:styles>",
    "word/document.xml": `${head}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  });
}

// ---- PDF ----
// The site's two typefaces, plus one for Hebrew. Space Mono has no Greek, so Literata covers it.
const FONTS = ["mono", "mono-bold", "mono-italic", "book", "hebrew"];
let ready = null;
function tools() {
  ready ||= Promise.all([import("./pdf/jspdf.js"), ...FONTS.map(async f => {
    const r = await fetch(new URL(`./pdf/${f}.ttf`, import.meta.url));
    if (!r.ok) throw new Error(`Font ${f}: ${r.status}`);
    let s = "";
    const b = new Uint8Array(await r.arrayBuffer());
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return btoa(s);
  })]);
  ready.catch(() => { ready = null; });
  return ready;
}
export async function pdf(o, credit, italics) {
  const [{ jsPDF }, ...data] = await tools();
  const doc = new jsPDF({ unit: "pt", format: "letter", compress: true, putOnlyUsedFonts: true });
  FONTS.forEach((f, i) => { doc.addFileToVFS(`${f}.ttf`, data[i]); doc.addFont(`${f}.ttf`, f, "normal", "normal", "Identity-H"); });
  doc.setProperties({ title: o.title });
  const covers = {};
  for (const f of FONTS) { doc.setFont(f, "normal"); covers[f] = doc.getFont().metadata.cmap.unicode.codeMap; }
  const L = 72, R = 540, TOP = 72, BOTTOM = 720;
  let y = TOP;

  // Cuts a piece of text wherever its typeface has to change.
  const pieces = (text, font) => {
    const out = [];
    for (const ch of text.normalize("NFC")) {
      const c = ch.codePointAt(0), last = out[out.length - 1];
      let f = [font, "book", "hebrew"].find(x => covers[x][c]) || (/\p{M}|\s/u.test(ch) && last?.f) || font;
      if (/\s/.test(ch) && last) f = covers[last.f][c] ? last.f : f;
      if (last?.f === f) last.t += ch; else out.push({ f, t: ch });
    }
    // Hebrew runs right to left, and the PDF draws letters in the order it's given. A vowel point
    // has no width and sits over the letter drawn after it, so everything is simply turned round.
    for (const x of out) if (x.f === "hebrew") x.t = [...x.t].reverse().join("");
    return out;
  };
  const wide = (t, f, size) => { doc.setFont(f, "normal"); doc.setFontSize(size); return doc.getTextWidth(t); };
  // runs: [{ text, font, size, rise, line, color }], wrapped between the margins.
  function para(runs, { lead, after = 0, before = 0, left = L, hang = 0, keep = 0, right = R }) {
    const words = [];
    for (const r of runs) for (const w of r.text.split(/(\s+)/)) if (w) words.push({ ...r, text: w.replace(/\n/g, " "), gap: /^[^\S\u00a0]+$/.test(w) });
    // Runs that touch, such as a verse number and its first word, stay on one line.
    const units = [];
    for (const w of words) {
      const part = { ...w, bits: pieces(w.text, w.font).map(x => ({ ...x, w: wide(x.t, x.f, w.size) })) };
      part.w = part.bits.reduce((s, x) => s + x.w, 0);
      const last = units[units.length - 1];
      if (last && !last.gap && !w.gap) { last.parts.push(part); last.w += part.w; } else units.push({ gap: w.gap, parts: [part], w: part.w });
    }
    const lines = [];
    let line = [], used = 0;
    const room = () => right - left - (lines.length ? hang : 0);
    const flush = () => { while (line.length && line[line.length - 1].gap) line.pop(); lines.push(line); line = []; used = 0; };
    for (const u of units) {
      if (u.gap && !line.length) continue;
      if (!u.gap && used + u.w > room() && line.length) flush();
      if (u.w > room()) { // one very long word, such as a web address
        for (const part of u.parts) for (const b of part.bits) for (const ch of b.t) {
          const w = wide(ch, b.f, part.size);
          if (used + w > room()) flush();
          line.push({ parts: [{ ...part, bits: [{ f: b.f, t: ch, w }] }], w });
          used += w;
        }
        continue;
      }
      line.push(u);
      used += u.w;
    }
    flush();
    y += before;
    if (y + lead * Math.min(lines.length, 2) + keep > BOTTOM) { doc.addPage(); y = TOP; }
    // Each line as the pieces to draw, left to right. The words of a Hebrew phrase swap ends too,
    // while a bracket or comma outside the phrase stays where it is.
    const flip = { "(": ")", ")": "(", "[": "]", "]": "[" }, heb = a => a.f === "hebrew" && /\p{L}/u.test(a.t);
    const drawn = lines.map(l => {
      const atoms = l.flatMap(u => u.parts.flatMap(p => p.bits.map(b => ({ ...p, bits: null, f: b.f, t: b.t, w: b.w }))));
      for (let i = 0; i < atoms.length; i++) {
        if (!heb(atoms[i])) continue;
        let end = i;
        for (let k = i + 1; k < atoms.length && (heb(atoms[k]) || !/[\p{L}\p{N}]/u.test(atoms[k].t)); k++) if (heb(atoms[k])) end = k;
        const phrase = atoms.slice(i, end + 1).reverse().map(a => heb(a) ? a : { ...a, t: [...a.t].reverse().map(c => flip[c] || c).join("") });
        atoms.splice(i, phrase.length, ...phrase);
        i = end;
      }
      return atoms;
    });
    drawn.forEach((l, i) => {
      if (y + lead > BOTTOM) { doc.addPage(); y = TOP; }
      y += lead;
      let x = left + (i ? hang : 0);
      for (const a of l) {
        doc.setFont(a.f, "normal");
        doc.setFontSize(a.size);
        doc.setTextColor(a.color || "#131a2c");
        doc.text(a.t, x, y - (a.rise || 0));
        if (a.line) { doc.setDrawColor("#c9a23a"); doc.setLineWidth(1.6); doc.line(x, y + 3.5, x + a.w, y + 3.5); }
        if (a.href) doc.link(x, y - a.size, a.w, a.size + 3, { url: a.href });
        x += a.w;
      }
    });
    y += after;
  }
  const mono = (text, size = 11, more) => [{ text, font: "mono", size, ...more }], bold = (text, size) => [{ text, font: "mono-bold", size }];

  para(bold(o.title, 17), { lead: 22, after: 3 });
  para(mono(o.line, 11, { color: "#5c574e" }), { lead: 16, after: 12 });
  for (const t of o.text) {
    if (o.text.length > 1) para(bold(t.ref, 10), { lead: 15, after: 2, keep: 40 });
    for (const b of t.blocks) {
      b.lines.forEach((l, i) => para(l.bits.flatMap((x, j) => [
        ...(j ? [{ text: " ", font: "book", size: 12.5 }] : []),
        ...(x.n ? [{ text: `${x.n}\u00a0`, font: "book", size: 8, rise: 4, color: "#2f4a8a" }] : []),
        ...(x.text ? [{ text: x.text, font: "book", size: 12.5, line: o.marks.has(x.v) }] : [])
      ]), { lead: 20, left: L + (b.poem ? 16 * l.depth : 0), hang: b.poem ? 20 : 0, after: i === b.lines.length - 1 ? 8 : 0 }));
    }
  }
  if (o.esv) para([...mono("(ESV) ", 9, { color: "#5c574e" }), ...mono("www.esv.org", 9, { color: "#2f4a8a", href: "https://www.esv.org/" })], { lead: 14, after: 6 });
  for (const s of o.sections) {
    if (s.head) {
      para(bold(s.head, 14), { lead: 19, before: 14, keep: 70 });
      doc.setDrawColor("#c9a23a"); doc.setLineWidth(2); doc.line(L, y + 8, R, y + 8);
      y += 20;
    }
    for (const x of s.items) {
      if (x.q) para(bold(x.q, 11), { lead: 16.5, before: 4, after: 3, keep: 18 });
      x.paras.forEach((t, i) => para(italics(t).map(w => ({ text: w.text, font: w.italic ? "mono-italic" : "mono", size: 11 })), { lead: 17, after: i === x.paras.length - 1 ? 12 : 7 }));
    }
  }
  if (o.esv) para(mono(credit, 8, { color: "#5c574e" }), { lead: 12, before: 16 });
  const pages = doc.getNumberOfPages();
  if (pages > 1) for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("mono", "normal"); doc.setFontSize(8); doc.setTextColor("#5c574e");
    doc.text(`${i} of ${pages}`, R, 756, { align: "right" });
  }
  return doc.output("blob");
}
