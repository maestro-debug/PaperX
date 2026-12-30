/* PaperX document conversion: Office/text files -> blocks -> PDF, and PDF text -> Word/Excel helpers. */
import { parseXml, kid, kids, all, text, attr, els } from "./xml.js";

/* ================= Layout engine: blocks -> PDF ================= */
/* Block types:
   {type:"heading", level, runs} | {type:"para", runs, align, list:{kind,index,level}} | {type:"pre", text}
   {type:"table", rows:[[ "cell text" | {runs} ]], header:true} | {type:"image", bytes, kind:"png"|"jpg", w, h} | {type:"pagebreak"}
   run = {text, bold, italic, size, color:[r,g,b]} */
export async function renderBlocks(L, blocks, { pageSize = "a4", landscape = false, baseSize = 11, title } = {}) {
  const doc = await L.PDFDocument.create();
  if (title) doc.setTitle(title);
  const F = {
    r: await doc.embedFont(L.StandardFonts.Helvetica), b: await doc.embedFont(L.StandardFonts.HelveticaBold),
    i: await doc.embedFont(L.StandardFonts.HelveticaOblique), bi: await doc.embedFont(L.StandardFonts.HelveticaBoldOblique),
    m: await doc.embedFont(L.StandardFonts.Courier)
  };
  const fontOf = r => r.mono ? F.m : r.bold && r.italic ? F.bi : r.bold ? F.b : r.italic ? F.i : F.r;
  let [PW, PH] = pageSize === "letter" ? [612, 792] : [595.28, 841.89];
  if (landscape) [PW, PH] = [PH, PW];
  const M = 54, CW = PW - 2 * M;
  let page, y;
  const newPage = () => { page = doc.addPage([PW, PH]); y = PH - M; };
  newPage();
  const ensure = h => { if (y - h < M) newPage(); };

  /* Replace characters the standard fonts can't encode */
  const okCache = new Map();
  const clean = (s, font) => [...String(s).replace(/\t/g, "    ").replace(/\r/g, "")].map(ch => {
    if (ch === "\n") return ch;
    const k = ch; if (!okCache.has(k)) { try { font.encodeText(ch); okCache.set(k, true); } catch { okCache.set(k, false); } }
    return okCache.get(k) ? ch : (/\s/.test(ch) ? " " : "?");
  }).join("");

  /* Break runs into lines that fit maxW. Returns [{items:[{text,font,size,color,w}], w, h}] */
  function layout(runs, maxW, defSize) {
    const lines = []; let cur = { items: [], w: 0, h: 0 };
    const push = () => { lines.push(cur); cur = { items: [], w: 0, h: 0 }; };
    for (const r of runs) {
      const font = fontOf(r), size = r.size || defSize, color = r.color || [0.1, 0.1, 0.12];
      const parts = clean(r.text ?? "", font).split(/(\n|\s+)/);
      for (const p of parts) {
        if (p === "") continue;
        if (p === "\n") { cur.h = Math.max(cur.h, size); push(); continue; }
        const isSpace = /^\s+$/.test(p);
        if (isSpace && !cur.items.length) continue;
        let w = font.widthOfTextAtSize(p, size);
        if (!isSpace && cur.w + w > maxW && cur.items.length) {
          while (cur.items.length && /^\s+$/.test(cur.items[cur.items.length - 1].text)) cur.w -= cur.items.pop().w;
          push();
        }
        if (!isSpace && w > maxW) { // very long word: hard-split
          let chunk = "";
          for (const ch of p) {
            const cw = font.widthOfTextAtSize(chunk + ch, size);
            if (cw > maxW && chunk) { cur.items.push({ text: chunk, font, size, color, w: font.widthOfTextAtSize(chunk, size) }); cur.w += cur.items.at(-1).w; cur.h = Math.max(cur.h, size); push(); chunk = ch; }
            else chunk += ch;
          }
          w = font.widthOfTextAtSize(chunk, size); cur.items.push({ text: chunk, font, size, color, w }); cur.w += w; cur.h = Math.max(cur.h, size); continue;
        }
        cur.items.push({ text: p, font, size, color, w }); cur.w += w; cur.h = Math.max(cur.h, size);
      }
    }
    if (cur.items.length || !lines.length) { if (!cur.h) cur.h = defSize; push(); }
    return lines;
  }
  function drawLines(lines, x, maxW, align = "left", lh = 1.3) {
    for (const ln of lines) {
      const h = ln.h * lh; ensure(h);
      let cx = x + (align === "center" ? (maxW - ln.w) / 2 : align === "right" ? maxW - ln.w : 0);
      const base = y - ln.h;
      for (const it of ln.items) { if (!/^\s+$/.test(it.text)) page.drawText(it.text, { x: cx, y: base, size: it.size, font: it.font, color: L.rgb(...it.color) }); cx += it.w; }
      y -= h;
    }
  }
  const HS = [0, 22, 17, 14, 12.5, 11.5, 11];
  for (const b of blocks) {
    if (b.type === "pagebreak") { newPage(); continue; }
    if (b.type === "heading") {
      const size = HS[Math.min(6, Math.max(1, b.level || 1))];
      y -= size * 0.6; ensure(size * 2.4);
      drawLines(layout(b.runs.map(r => ({ ...r, bold: true, size })), CW, size), M, CW, b.align, 1.25);
      y -= size * 0.25; continue;
    }
    if (b.type === "para") {
      const indent = b.list ? 18 * (1 + (b.list.level || 0)) : 0;
      const lines = layout(b.runs, CW - indent, baseSize);
      if (b.list) {
        ensure(lines[0].h * 1.3);
        const mark = b.list.kind === "number" ? `${b.list.index}.` : "•";
        page.drawText(mark, { x: M + indent - 13, y: y - lines[0].h, size: baseSize, font: F.r, color: L.rgb(0.1, 0.1, 0.12) });
      }
      drawLines(lines, M + indent, CW - indent, b.align);
      y -= b.list ? 2 : baseSize * 0.55; continue;
    }
    if (b.type === "pre") {
      const size = Math.max(7, baseSize - 2);
      for (const ln of String(b.text).split("\n")) drawLines(layout([{ text: ln || " ", mono: true, size }], CW, size), M, CW, "left", 1.25);
      y -= baseSize * 0.5; continue;
    }
    if (b.type === "image") {
      let img; try { img = b.kind === "png" ? await doc.embedPng(b.bytes) : await doc.embedJpg(b.bytes); } catch { continue; }
      let w = b.w || img.width, h = b.h || img.height;
      const s = Math.min(1, CW / w, (PH - 2 * M) / h); w *= s; h *= s;
      ensure(h + 6); page.drawImage(img, { x: M + (CW - w) / 2, y: y - h, width: w, height: h }); y -= h + 8; continue;
    }
    if (b.type === "table") {
      const rows = b.rows.filter(r => r.length); if (!rows.length) continue;
      const nc = Math.max(...rows.map(r => r.length)), size = b.size || (nc > 8 ? 7 : nc > 5 ? 8.5 : baseSize - 1), pad = 4;
      // column widths proportional to content length (capped)
      const lens = Array.from({ length: nc }, (_, c) => Math.min(40, Math.max(3, ...rows.map(r => cellText(r[c]).length))));
      const tot = lens.reduce((a, v) => a + v, 0), widths = lens.map(v => CW * v / tot);
      y -= 4;
      rows.forEach((r, ri) => {
        const bold = b.header && ri === 0;
        const cells = widths.map((w, c) => layout(cellRuns(r[c], bold), w - 2 * pad, size));
        const rh = Math.max(...cells.map(ls => ls.reduce((a, l) => a + l.h * 1.25, 0))) + 2 * pad;
        if (y - rh < M) newPage();
        let x = M;
        if (bold) page.drawRectangle({ x: M, y: y - rh, width: CW, height: rh, color: L.rgb(0.93, 0.94, 0.97) });
        cells.forEach((ls, c) => {
          page.drawRectangle({ x, y: y - rh, width: widths[c], height: rh, borderColor: L.rgb(0.75, 0.77, 0.82), borderWidth: 0.5 });
          let ty = y - pad;
          for (const ln of ls) { let cx = x + pad; for (const it of ln.items) { if (!/^\s+$/.test(it.text)) page.drawText(it.text, { x: cx, y: ty - ln.h, size: it.size, font: it.font, color: L.rgb(...it.color) }); cx += it.w; } ty -= ln.h * 1.25; }
          x += widths[c];
        });
        y -= rh;
      });
      y -= baseSize * 0.8; continue;
    }
  }
  return doc.save();
}
const cellText = c => c == null ? "" : typeof c === "string" || typeof c === "number" ? String(c) : (c.runs || []).map(r => r.text).join("");
const cellRuns = (c, bold) => c && c.runs ? c.runs.map(r => ({ ...r, bold: r.bold || bold })) : [{ text: cellText(c), bold }];

/* ================= Readers ================= */
const td = new TextDecoder();
async function zipText(zip, path) { const f = zip.file(path); return f ? f.async("string") : null; }
function relsMap(xml, base) {
  const m = {}; if (!xml) return m;
  for (const r of all(parseXml(xml), "Relationship")) m[r.attrs.Id] = resolve(base, r.attrs.Target);
  return m;
}
function resolve(base, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/"); parts.pop();
  for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
  return parts.join("/");
}
const imgKind = p => /\.png$/i.test(p) ? "png" : /\.jpe?g$/i.test(p) ? "jpg" : null;

/* ---------- DOCX ---------- */
export async function docxToBlocks(JSZip, bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zipText(zip, "word/document.xml");
  if (!xml) throw new Error("This doesn't look like a Word (.docx) file.");
  const rels = relsMap(await zipText(zip, "word/_rels/document.xml.rels"), "word/document.xml");
  // numbering: numId -> {ilvl -> fmt}
  const numFmt = {};
  const numXml = await zipText(zip, "word/numbering.xml");
  if (numXml) {
    const nx = parseXml(numXml), abs = {};
    for (const a of all(nx, "abstractNum")) { abs[attr(a, "abstractNumId")] = {}; for (const l of kids(a, "lvl")) abs[attr(a, "abstractNumId")][attr(l, "ilvl")] = attr(kid(l, "numFmt"), "val"); }
    for (const n of all(nx, "num")) { const an = kid(n, "abstractNumId"); if (an) numFmt[attr(n, "numId")] = abs[attr(an, "val")] || {}; }
  }
  // style names: styleId -> heading level
  const styleLevel = {}, styleNum = {};
  const stXml = await zipText(zip, "word/styles.xml");
  if (stXml) for (const s of all(parseXml(stXml), "style")) {
    const name = (attr(kid(s, "name"), "val") || "").toLowerCase(), m = name.match(/^heading (\d)/);
    if (m) styleLevel[attr(s, "styleId")] = +m[1]; else if (name === "title") styleLevel[attr(s, "styleId")] = 1;
    const sn = all(s, "numPr")[0]; if (sn) styleNum[attr(s, "styleId")] = { id: attr(kid(sn, "numId"), "val"), lvl: +(attr(kid(sn, "ilvl"), "val") || 0) };
  }
  const counters = {};
  const body = kid(kid(parseXml(xml), "document"), "body");
  const blocks = [];
  const media = async (rid) => { const p = rels[rid]; const k = p && imgKind(p); const f = k && zip.file(p); return f ? { kind: k, bytes: await f.async("uint8array") } : null; };

  async function para(p, out) {
    const pPr = kid(p, "pPr"), styleId = attr(kid(pPr, "pStyle"), "val");
    const jc = attr(kid(pPr, "jc"), "val");
    const runs = [], images = []; let pageBreakAfter = false;
    for (const r of all(p, "r")) {
      const rPr = kid(r, "rPr");
      const on = n => { const e = kid(rPr, n); return !!e && !["0", "false"].includes(attr(e, "val")); };
      const sz = attr(kid(rPr, "sz"), "val"), col = attr(kid(rPr, "color"), "val");
      const style = { bold: on("b"), italic: on("i"), size: sz ? +sz / 2 : undefined, color: col && /^[0-9a-f]{6}$/i.test(col) ? hexRgb(col) : undefined };
      for (const k of els(r)) {
        const ln = k.name.split(":").pop();
        if (ln === "t") runs.push({ ...style, text: text(k) });
        else if (ln === "tab") runs.push({ ...style, text: "\t" });
        else if (ln === "br" || ln === "cr") { if (attr(k, "type") === "page") pageBreakAfter = true; else runs.push({ text: "\n" }); }
        else if (ln === "drawing" || ln === "pict") {
          const blip = all(k, "blip")[0], ext = all(k, "extent")[0];
          const rid = blip && (attr(blip, "embed") || attr(blip, "id"));
          const im = rid && await media(rid);
          if (im) images.push({ type: "image", ...im, w: ext ? +attr(ext, "cx") / 12700 : undefined, h: ext ? +attr(ext, "cy") / 12700 : undefined });
        }
      }
    }
    const numPr = kid(pPr, "numPr"), sNum = styleNum[styleId];
    let list;
    if (numPr || sNum) {
      const id = (numPr && attr(kid(numPr, "numId"), "val")) || sNum?.id, lvl = numPr && kid(numPr, "ilvl") ? +attr(kid(numPr, "ilvl"), "val") : (sNum?.lvl || 0);
      if (id && id !== "0") {
        const fmt = (numFmt[id] || {})[lvl] || "bullet";
        const key = id + ":" + lvl; counters[key] = (counters[key] || 0) + 1;
        Object.keys(counters).forEach(k => { const [i, l] = k.split(":"); if (i === id && +l > lvl) delete counters[k]; });
        list = { kind: fmt === "bullet" ? "bullet" : "number", index: counters[key], level: lvl };
      }
    }
    const align = jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : "left";
    const level = styleLevel[styleId] || ((styleId || "").match(/^Heading(\d)$/i) || [])[1];
    if (runs.some(r => r.text && r.text.trim())) out.push(level ? { type: "heading", level: +level, runs, align } : { type: "para", runs, align, list });
    else if (!images.length) out.push({ type: "para", runs: [{ text: " " }] });
    out.push(...images);
    if (pageBreakAfter) out.push({ type: "pagebreak" });
  }
  for (const node of els(body)) {
    const ln = node.name.split(":").pop();
    if (ln === "p") await para(node, blocks);
    else if (ln === "tbl") {
      const rows = kids(node, "tr").map(tr => kids(tr, "tc").map(tc => ({ runs: [{ text: kids(tc, "p").map(p => all(p, "t").map(text).join("")).join("\n") }] })));
      blocks.push({ type: "table", rows, header: false });
    } else if (ln === "sdt") { for (const p of all(node, "p")) await para(p, blocks); }
  }
  return blocks;
}
const hexRgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

/* ---------- XLSX ---------- */
export async function xlsxToSheets(JSZip, bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const wb = await zipText(zip, "xl/workbook.xml");
  if (!wb) throw new Error("This doesn't look like an Excel (.xlsx) file.");
  const rels = relsMap(await zipText(zip, "xl/_rels/workbook.xml.rels"), "xl/workbook.xml");
  const ss = [], ssXml = await zipText(zip, "xl/sharedStrings.xml");
  if (ssXml) for (const si of all(parseXml(ssXml), "si")) ss.push(all(si, "t").map(text).join(""));
  const sheets = [];
  for (const s of all(parseXml(wb), "sheet")) {
    const path = rels[attr(s, "id")]; const x = path && await zipText(zip, path); if (!x) continue;
    const grid = [];
    for (const c of all(parseXml(x), "c")) {
      const ref = c.attrs.r || "", m = ref.match(/^([A-Z]+)(\d+)$/); if (!m) continue;
      const col = [...m[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1, row = +m[2] - 1;
      const t = c.attrs.t, v = text(kid(c, "v"));
      let val = t === "s" ? ss[+v] ?? "" : t === "inlineStr" ? all(c, "t").map(text).join("") : t === "b" ? (v === "1" ? "TRUE" : "FALSE") : v;
      if (!t || t === "n") { const num = parseFloat(v); if (Number.isFinite(num)) val = Math.abs(num) < 1e15 ? +num.toPrecision(12) + "" : v; }
      (grid[row] ||= [])[col] = val;
    }
    const rows = []; for (let r = 0; r < grid.length; r++) rows.push(Array.from({ length: Math.max(0, ...grid.map(g => g ? g.length : 0)) }, (_, c) => grid[r]?.[c] ?? ""));
    // trim empty trailing columns
    let maxC = 0; rows.forEach(r => r.forEach((v, c) => { if (v !== "") maxC = Math.max(maxC, c + 1); }));
    sheets.push({ name: attr(s, "name") || "Sheet", rows: rows.map(r => r.slice(0, maxC)).filter(r => r.some(v => v !== "")) });
  }
  return sheets;
}
export function sheetsToBlocks(sheets) {
  const blocks = [];
  sheets.forEach((s, i) => { if (i) blocks.push({ type: "pagebreak" }); blocks.push({ type: "heading", level: 3, runs: [{ text: s.name }] }); if (s.rows.length) blocks.push({ type: "table", rows: s.rows, header: true }); });
  return blocks;
}
export function csvToRows(t) {
  const rows = []; let row = [], cell = "", q = false;
  const sep = (t.split("\n")[0].match(/;/g) || []).length > (t.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}

/* ---------- PPTX -> PDF (direct drawing) ---------- */
export async function pptxToPdf(L, JSZip, bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const pres = await zipText(zip, "ppt/presentation.xml");
  if (!pres) throw new Error("This doesn't look like a PowerPoint (.pptx) file.");
  const px = parseXml(pres), sz = all(px, "sldSz")[0];
  const W = sz ? +sz.attrs.cx / 12700 : 720, H = sz ? +sz.attrs.cy / 12700 : 405;
  const prels = relsMap(await zipText(zip, "ppt/_rels/presentation.xml.rels"), "ppt/presentation.xml");
  const slidePaths = all(px, "sldId").map(s => prels[s.attrs["r:id"] || attr(s, "id")]).filter(Boolean);
  const doc = await L.PDFDocument.create();
  const F = { r: await doc.embedFont(L.StandardFonts.Helvetica), b: await doc.embedFont(L.StandardFonts.HelveticaBold), i: await doc.embedFont(L.StandardFonts.HelveticaOblique), bi: await doc.embedFont(L.StandardFonts.HelveticaBoldOblique) };
  const okCache = new Map();
  const clean = (s, f) => [...s].map(ch => { if (!okCache.has(ch)) { try { f.encodeText(ch); okCache.set(ch, true); } catch { okCache.set(ch, false); } } return okCache.get(ch) ? ch : "?"; }).join("");
  const E = v => (+v || 0) / 12700;

  async function phMap(path) { // placeholder positions from a layout or master
    const map = {}; const x = path && await zipText(zip, path); if (!x) return map;
    for (const sp of all(parseXml(x), "sp")) {
      const ph = all(sp, "ph")[0], off = all(kid(sp, "spPr"), "off")[0], ext = all(kid(sp, "spPr"), "ext")[0];
      if (ph && off && ext) { const box = [E(off.attrs.x), E(off.attrs.y), E(ext.attrs.cx), E(ext.attrs.cy)]; map["t:" + (ph.attrs.type || "body")] ??= box; if (ph.attrs.idx) map["i:" + ph.attrs.idx] ??= box; }
    }
    return map;
  }
  for (const sp of slidePaths) {
    const xml = await zipText(zip, sp); if (!xml) continue;
    const page = doc.addPage([W, H]);
    const srels = relsMap(await zipText(zip, sp.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels")), sp);
    const layoutPath = Object.values(srels).find(p => /slideLayouts\//.test(p));
    const lrels = layoutPath ? relsMap(await zipText(zip, layoutPath.replace(/slideLayouts\/(.+)$/, "slideLayouts/_rels/$1.rels")), layoutPath) : {};
    const masterPath = Object.values(lrels).find(p => /slideMasters\//.test(p));
    const lay = await phMap(layoutPath), mas = await phMap(masterPath);
    const tree = all(parseXml(xml), "spTree")[0];
    const bg = all(parseXml(xml), "bg")[0], bgc = bg && all(bg, "srgbClr")[0];
    if (bgc) page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: L.rgb(...hexRgb(bgc.attrs.val)) });
    await drawTree(tree, 0, 0, 1, 1);

    async function drawTree(node, ox, oy, sx, sy) {
      for (const el of els(node)) {
        const ln = el.name.split(":").pop();
        if (ln === "grpSp") {
          const x = all(kid(el, "grpSpPr"), "xfrm")[0];
          const off = kid(x, "off"), ext = kid(x, "ext"), co = kid(x, "chOff"), ce = kid(x, "chExt");
          if (off && ext && co && ce && +ce.attrs.cx && +ce.attrs.cy) {
            const nsx = sx * (+ext.attrs.cx / +ce.attrs.cx), nsy = sy * (+ext.attrs.cy / +ce.attrs.cy);
            await drawTree(el, ox + E(off.attrs.x) * sx - E(co.attrs.x) * nsx, oy + E(off.attrs.y) * sy - E(co.attrs.y) * nsy, nsx, nsy);
          } else await drawTree(el, ox, oy, sx, sy);
          continue;
        }
        if (ln !== "sp" && ln !== "pic") continue;
        const spPr = kid(el, "spPr"), xf = kid(spPr, "xfrm");
        let box;
        if (xf && kid(xf, "off") && kid(xf, "ext")) { const o = kid(xf, "off"), e = kid(xf, "ext"); box = [ox + E(o.attrs.x) * sx, oy + E(o.attrs.y) * sy, E(e.attrs.cx) * sx, E(e.attrs.cy) * sy]; }
        else { const ph = all(el, "ph")[0]; if (ph) box = (ph.attrs.idx && (lay["i:" + ph.attrs.idx] || mas["i:" + ph.attrs.idx])) || lay["t:" + (ph.attrs.type || "body")] || mas["t:" + (ph.attrs.type || "body")]; }
        if (!box) continue;
        const [bx, by, bw, bh] = box;
        if (ln === "pic") {
          const blip = all(el, "blip")[0], p = blip && srels[attr(blip, "embed")], k = p && imgKind(p), f = k && zip.file(p);
          if (f) { try { const b = await f.async("uint8array"); const img = k === "png" ? await doc.embedPng(b) : await doc.embedJpg(b); page.drawImage(img, { x: bx, y: H - by - bh, width: bw, height: bh }); } catch {} }
          continue;
        }
        const fill = kid(spPr, "solidFill"), fc = fill && kid(fill, "srgbClr");
        if (fc) page.drawRectangle({ x: bx, y: H - by - bh, width: bw, height: bh, color: L.rgb(...hexRgb(fc.attrs.val)) });
        const tx = kid(el, "txBody"); if (!tx) continue;
        const ph = all(el, "ph")[0], phType = ph ? (ph.attrs.type || "body") : "";
        const isTitle = phType === "title" || phType === "ctrTitle", centred = phType === "ctrTitle" || phType === "subTitle";
        const defSize = phType === "ctrTitle" ? 44 : isTitle ? 40 : ph ? 24 : 18;
        let cy = by + 7.2;
        for (const p of kids(tx, "p")) {
          const algn = attr(kid(p, "pPr"), "algn") || (centred ? "ctr" : undefined);
          const runs = kids(p, "r").map(r => { const rp = kid(r, "rPr") || { attrs: {} }; const c = all(rp, "srgbClr")[0]; return { text: text(kid(r, "t")), size: rp.attrs.sz ? +rp.attrs.sz / 100 : defSize, bold: rp.attrs.b === "1" || isTitle, italic: rp.attrs.i === "1", color: c ? hexRgb(c.attrs.val) : [0.1, 0.1, 0.12] }; });
          const size = runs[0]?.size || defSize;
          const bullet = !isTitle && !centred && ph && runs.length && !kid(kid(p, "pPr"), "buNone") ? "• " : "";
          // wrap words
          const words = []; runs.forEach(r => r.text.split(/(\s+)/).forEach(w => w && words.push({ ...r, text: w })));
          if (bullet) words.unshift({ ...(runs[0] || {}), text: bullet, bold: false });
          const lines = []; let line = [], lw = 0, maxW = bw - 14;
          for (const w of words) {
            const f = w.bold && w.italic ? F.bi : w.bold ? F.b : w.italic ? F.i : F.r, t = clean(w.text, f), ww = f.widthOfTextAtSize(t, w.size || size);
            if (lw + ww > maxW && line.length && !/^\s+$/.test(t)) { lines.push([line, lw]); line = []; lw = 0; if (/^\s+$/.test(t)) continue; }
            line.push({ t, f, s: w.size || size, c: w.color, w: ww }); lw += ww;
          }
          if (line.length || !words.length) lines.push([line, lw]);
          for (const [items, w] of lines) {
            const lh = (items[0]?.s || size) * 1.2;
            let x = bx + 7 + (algn === "ctr" ? (maxW - w) / 2 : algn === "r" ? maxW - w : 0);
            for (const it of items) { if (!/^\s+$/.test(it.t)) page.drawText(it.t, { x, y: H - cy - it.s, size: it.s, font: it.f, color: L.rgb(...it.c) }); x += it.w; }
            cy += lh;
          }
          cy += size * 0.25;
        }
      }
    }
  }
  if (!doc.getPageCount()) throw new Error("No slides found.");
  return doc.save();
}

/* ---------- ODT ---------- */
export async function odtToBlocks(JSZip, bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const x = await zipText(zip, "content.xml"); if (!x) throw new Error("This doesn't look like an OpenDocument text file.");
  const blocks = [];
  const walk = (node, listLevel) => {
    for (const el of els(node)) {
      const ln = el.name.split(":").pop();
      if (ln === "h") blocks.push({ type: "heading", level: +(el.attrs["text:outline-level"] || 1), runs: [{ text: odtText(el) }] });
      else if (ln === "p") blocks.push({ type: "para", runs: [{ text: odtText(el) || " " }], list: listLevel >= 0 ? { kind: "bullet", level: listLevel } : undefined });
      else if (ln === "list") walk(el, listLevel + 1);
      else if (ln === "table") blocks.push({ type: "table", rows: all(el, "table-row").map(r => kids(r, "table-cell").map(c => odtText(c))) });
      else walk(el, listLevel);
    }
  };
  walk(all(parseXml(x), "text")[0] || parseXml(x), -1);
  return blocks;
}
const odtText = el => el.kids.map(k => typeof k === "string" ? k : /:(s)$/.test(k.name) ? " ".repeat(+(k.attrs["text:c"] || 1)) : /:(tab)$/.test(k.name) ? "\t" : /:(line-break)$/.test(k.name) ? "\n" : odtText(k)).join("");

/* ---------- Text, Markdown, RTF ---------- */
export function textToBlocks(t) { return t.replace(/\r\n?/g, "\n").split("\n").map(l => ({ type: "para", runs: [{ text: l || " " }] })); }
export function mdToBlocks(t) {
  const out = []; const lines = t.replace(/\r\n?/g, "\n").split("\n"); let code = null, n = 0;
  const inline = s => { const runs = []; s.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/).forEach(p => { if (!p) return; if (/^\*\*.+\*\*$/.test(p)) runs.push({ text: p.slice(2, -2), bold: true }); else if (/^\*.+\*$/.test(p)) runs.push({ text: p.slice(1, -1), italic: true }); else if (/^`.+`$/.test(p)) runs.push({ text: p.slice(1, -1), mono: true }); else runs.push({ text: p.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") }); }); return runs.length ? runs : [{ text: " " }]; };
  for (const l of lines) {
    if (/^```/.test(l)) { if (code !== null) { out.push({ type: "pre", text: code.join("\n") }); code = null; } else code = []; continue; }
    if (code !== null) { code.push(l); continue; }
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.*)/))) { out.push({ type: "heading", level: m[1].length, runs: inline(m[2]) }); n = 0; }
    else if ((m = l.match(/^(\s*)[-*+]\s+(.*)/))) out.push({ type: "para", runs: inline(m[2]), list: { kind: "bullet", level: Math.floor(m[1].length / 2) } });
    else if ((m = l.match(/^(\s*)\d+[.)]\s+(.*)/))) out.push({ type: "para", runs: inline(m[2]), list: { kind: "number", index: ++n, level: Math.floor(m[1].length / 2) } });
    else if (/^\s*(---|\*\*\*)\s*$/.test(l)) out.push({ type: "para", runs: [{ text: " " }] });
    else if (l.trim()) { out.push({ type: "para", runs: inline(l.replace(/^>\s?/, "")) }); n = 0; }
  }
  if (code) out.push({ type: "pre", text: code.join("\n") });
  return out;
}
export function rtfToText(r) {
  let s = r.replace(/\{\\\*[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "").replace(/\{\\(fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\s*\}/g, "");
  s = s.replace(/\\par[d]?\b ?/g, "\n").replace(/\\line\b ?/g, "\n").replace(/\\tab\b ?/g, "\t")
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode((+n + 65536) % 65536))
    .replace(/\\[a-z]+-?\d* ?/gi, "").replace(/\\([{}\\])/g, "$1").replace(/[{}]/g, "");
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

/* ================= PDF text -> structure ================= */
/* items: pdf.js textContent items mapped to {str, x, y, w, h} in PDF space (y up). Returns lines top->bottom. */
export function itemsToLines(items) {
  const its = items.filter(i => i.str && i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of its) {
    const ln = lines.find(l => Math.abs(l.y - it.y) < Math.max(2, Math.min(l.h, it.h) * 0.5));
    if (ln) ln.items.push(it); else lines.push({ y: it.y, h: it.h, items: [it] });
  }
  lines.forEach(l => { l.items.sort((a, b) => a.x - b.x); l.h = Math.max(...l.items.map(i => i.h)); l.x = l.items[0].x; });
  lines.sort((a, b) => b.y - a.y);
  return lines;
}
export function lineText(l) {
  let s = "", end = null;
  for (const it of l.items) { if (end !== null && it.x - end > it.h * 0.15 && !s.endsWith(" ") && !it.str.startsWith(" ")) s += " "; s += it.str; end = it.x + it.w; }
  return s.replace(/\s+/g, " ").trim();
}
/* Paragraphs from lines: [{text, size, heading}] */
export function linesToParagraphs(lines) {
  if (!lines.length) return [];
  const sizes = lines.map(l => l.h).sort((a, b) => a - b), body = sizes[Math.floor(sizes.length / 2)] || 11;
  const out = []; let cur = null, prev = null;
  for (const l of lines) {
    const t = lineText(l); if (!t) continue;
    const heading = l.h > body * 1.25;
    const gap = prev ? prev.y - l.y - prev.h : 0;
    const newPara = !cur || heading !== cur.heading || Math.abs(l.h - cur.size) > 1 || gap > body * 0.9 || /^[•\-–*]\s|^\d+[.)]\s/.test(t);
    if (newPara) { cur = { text: t, size: l.h, heading }; out.push(cur); }
    else cur.text += (cur.text.endsWith("-") ? "" : " ") + t;
    prev = l;
  }
  return out;
}
/* Table from lines: split items into cells by gaps, then align to column anchors */
export function linesToTable(lines) {
  const rows = lines.map(l => {
    const cells = []; let cur = null;
    for (const it of l.items) {
      const gap = cur ? it.x - (cur.x + cur.w) : Infinity;
      if (!cur || gap > Math.max(6, it.h * 0.9)) { cur = { x: it.x, w: it.w, str: it.str }; cells.push(cur); }
      else { cur.str += (gap > it.h * 0.15 ? " " : "") + it.str; cur.w = it.x + it.w - cur.x; }
    }
    return cells.map(c => ({ x: c.x, str: c.str.trim() }));
  });
  const xs = rows.flat().map(c => c.x).sort((a, b) => a - b), anchors = [];
  for (const x of xs) { if (!anchors.length || x - anchors[anchors.length - 1].x > 12) anchors.push({ x, n: 1 }); else anchors[anchors.length - 1].n++; }
  const A = anchors.map(a => a.x);
  return rows.map(cells => {
    const out = new Array(A.length).fill("");
    for (const c of cells) { let k = 0; for (let i = 0; i < A.length; i++) if (A[i] <= c.x + 6) k = i; out[k] = out[k] ? out[k] + " " + c.str : c.str; }
    return out;
  });
}

/* ================= XLSX writer ================= */
const xmlEsc = s => String(s).replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
const colName = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
export async function writeXlsx(JSZip, sheets) {
  const zip = new JSZip();
  const names = [];
  sheets.forEach((s, i) => { let n = (s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, " ").slice(0, 31); while (names.includes(n)) n = n.slice(0, 28) + "_" + i; names.push(n); });
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`);
  sheets.forEach((s, i) => {
    const widths = []; s.rows.forEach(r => r.forEach((v, c) => { widths[c] = Math.min(60, Math.max(widths[c] || 8, String(v).length + 2)); }));
    const cols = widths.length ? `<cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, c) => {
      if (v === "" || v == null) return "";
      const ref = colName(c) + (ri + 1), t = String(v).trim(), num = t.replace(/,/g, "");
      if (/^-?\d+(\.\d+)?$/.test(num) && num.length < 16 && !/^0\d/.test(num)) return `<c r="${ref}"><v>${num}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }).join("")}</row>`).join("");
    zip.file(`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rows}</sheetData></worksheet>`);
  });
  return zip.generateAsync({ type: "uint8array" });
}

/* ================= Builders for PDF -> Office ================= */
/* pages: [{paras:[{text,size,heading}], image?:{data:Uint8Array(png), w, h}}] ; mode "text" | "image" */
export async function buildDocx(docx, pages, mode) {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun, PageBreak } = docx;
  const children = [];
  pages.forEach((pg, i) => {
    if (mode === "image" && pg.image) {
      const maxW = 600, s = Math.min(1, maxW / pg.image.w);
      children.push(new Paragraph({ children: [new ImageRun({ type: "png", data: pg.image.data, transformation: { width: Math.round(pg.image.w * s), height: Math.round(pg.image.h * s) } })] }));
    } else {
      const sizes = pg.paras.map(p => p.size).sort((a, b) => b - a);
      for (const p of pg.paras) {
        if (p.heading) { const h1 = p.size >= (sizes[0] || 0) * 0.95; children.push(new Paragraph({ heading: h1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, spacing: { before: 200, after: 120 }, children: [new TextRun({ text: p.text, bold: true, size: h1 ? 36 : 28 })] })); }
        else children.push(new Paragraph({ children: [new TextRun({ text: p.text, size: Math.round(Math.min(Math.max(p.size, 8), 14) * 2) })], spacing: { after: 120 } }));
      }
      if (!pg.paras.length) children.push(new Paragraph(""));
    }
    if (i < pages.length - 1) children.push(new Paragraph({ children: [new PageBreak()] }));
  });
  const doc = new Document({ creator: "PaperX", sections: [{ children }] });
  return typeof Packer.toBlob === "function" && typeof Blob !== "undefined" && typeof window !== "undefined" ? Packer.toBlob(doc) : Packer.toBuffer(doc);
}
/* slides: [{dataUrl, w, h, notes}] — w/h in points; slide size taken from the first page */
export async function buildPptx(PptxGenJS, slides) {
  const pptx = new PptxGenJS();
  const w = slides[0].w / 72, h = slides[0].h / 72;
  pptx.defineLayout({ name: "PAPERX", width: w, height: h }); pptx.layout = "PAPERX";
  for (const s of slides) {
    const sl = pptx.addSlide();
    const k = Math.min(w / (s.w / 72), h / (s.h / 72)), iw = s.w / 72 * k, ih = s.h / 72 * k;
    sl.addImage({ data: s.dataUrl, x: (w - iw) / 2, y: (h - ih) / 2, w: iw, h: ih });
    if (s.notes) sl.addNotes(s.notes);
  }
  return pptx.write({ outputType: typeof window !== "undefined" ? "blob" : "nodebuffer" });
}
