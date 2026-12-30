/* PaperX core: pure PDF operations (no DOM). Works in the browser and in Node for testing. */

export function parseRanges(text, pageCount) {
  const out = [];
  const parts = String(text || "").split(",").map(s => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error("Enter at least one page or range, e.g. 1-3, 5");
  for (const p of parts) {
    const m = p.match(/^(\d+)\s*(?:-\s*(\d+|end))?$/i);
    if (!m) throw new Error(`"${p}" isn't a valid page or range.`);
    const a = parseInt(m[1], 10);
    const b = m[2] === undefined ? a : (/end/i.test(m[2]) ? pageCount : parseInt(m[2], 10));
    if (a < 1 || b < 1 || a > pageCount || b > pageCount) throw new Error(`"${p}" is outside 1–${pageCount}.`);
    if (b < a) throw new Error(`"${p}" goes backwards.`);
    out.push([a, b]);
  }
  return out;
}

async function load(PDFLib, bytes) {
  try { return await PDFLib.PDFDocument.load(bytes); }
  catch (e) {
    if (/encrypt/i.test(e && e.message)) throw new Error("This PDF is password-protected. Unlock it first.");
    throw new Error("This file couldn't be read as a PDF.");
  }
}

export async function mergePdfs(PDFLib, buffers) {
  const out = await PDFLib.PDFDocument.create();
  for (const b of buffers) {
    const src = await load(PDFLib, b);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach(p => out.addPage(p));
  }
  return out.save();
}

export async function extractPages(PDFLib, bytes, indices) {
  const src = await load(PDFLib, bytes);
  const out = await PDFLib.PDFDocument.create();
  const pages = await out.copyPages(src, indices);
  pages.forEach(p => out.addPage(p));
  return out.save();
}

export async function pageCount(PDFLib, bytes) {
  return (await load(PDFLib, bytes)).getPageCount();
}

/* order: [{src: zeroBasedIndex, rot: 0|90|180|270}] */
export async function organisePdf(PDFLib, bytes, order) {
  if (!order.length) throw new Error("No pages left. Keep at least one page.");
  const src = await load(PDFLib, bytes);
  const out = await PDFLib.PDFDocument.create();
  const pages = await out.copyPages(src, order.map(o => o.src));
  pages.forEach((p, i) => {
    const base = p.getRotation().angle || 0;
    p.setRotation(PDFLib.degrees(((base + order[i].rot) % 360 + 360) % 360));
    out.addPage(p);
  });
  return out.save();
}

export async function addPageNumbers(PDFLib, bytes, { position = "bottom-center", format = "n", start = 1, size = 11 } = {}) {
  const doc = await load(PDFLib, bytes);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const pages = doc.getPages(), total = pages.length, margin = 28;
  pages.forEach((page, i) => {
    const n = start + i, last = start + total - 1;
    const label = format === "page" ? `Page ${n}` : format === "pageof" ? `Page ${n} of ${last}` : `${n}`;
    const { width, height } = page.getSize();
    const tw = font.widthOfTextAtSize(label, size);
    const [v, h] = position.split("-");
    const x = h === "left" ? margin : h === "right" ? width - margin - tw : (width - tw) / 2;
    const y = v === "top" ? height - margin - size : margin;
    page.drawText(label, { x, y, size, font, color: PDFLib.rgb(0.25, 0.25, 0.3) });
  });
  return doc.save();
}

export async function addWatermark(PDFLib, bytes, { text = "CONFIDENTIAL", size = 56, opacity = 0.18, angle = 45 } = {}) {
  if (!String(text).trim()) throw new Error("Enter watermark text.");
  const doc = await load(PDFLib, bytes);
  const font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  const rad = angle * Math.PI / 180;
  doc.getPages().forEach(page => {
    const { width, height } = page.getSize();
    const tw = font.widthOfTextAtSize(text, size);
    const x = width / 2 - (tw / 2) * Math.cos(rad) + (size / 3) * Math.sin(rad);
    const y = height / 2 - (tw / 2) * Math.sin(rad) - (size / 3) * Math.cos(rad);
    page.drawText(text, { x, y, size, font, color: PDFLib.rgb(0.4, 0.4, 0.45), opacity, rotate: PDFLib.degrees(angle) });
  });
  return doc.save();
}

/* images: [{bytes, kind: "jpg"|"png"}]; pageSize: "fit" | "a4" | "letter" */
export async function imagesToPdf(PDFLib, images, { pageSize = "a4", margin = 36 } = {}) {
  const doc = await PDFLib.PDFDocument.create();
  const sizes = { a4: [595.28, 841.89], letter: [612, 792] };
  for (const im of images) {
    const img = im.kind === "png" ? await doc.embedPng(im.bytes) : await doc.embedJpg(im.bytes);
    if (pageSize === "fit") {
      const page = doc.addPage([img.width, img.height]);
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    } else {
      let [pw, ph] = sizes[pageSize] || sizes.a4;
      if (img.width > img.height) [pw, ph] = [ph, pw];
      const page = doc.addPage([pw, ph]);
      const s = Math.min((pw - 2 * margin) / img.width, (ph - 2 * margin) / img.height, 1);
      const w = img.width * s, h = img.height * s;
      page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    }
  }
  return doc.save();
}

/* ---------- Stage 2 ---------- */

/* Light compression: rewrite the file with compact object streams (keeps text selectable). */
export async function lightCompress(PDFLib, bytes) {
  const doc = await load(PDFLib, bytes);
  return doc.save({ useObjectStreams: true });
}

/* Strong compression / flattening: pages: [{jpg: bytes, width, height}] in PDF points */
export async function rasterToPdf(PDFLib, pages) {
  const doc = await PDFLib.PDFDocument.create();
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpg);
    const page = doc.addPage([p.width, p.height]);
    page.drawImage(img, { x: 0, y: 0, width: p.width, height: p.height });
  }
  return doc.save({ useObjectStreams: true });
}

/* edits: [{page, type:"text"|"rect"|"image", x, y, w, h, lines, size, color:[r,g,b], opacity, png}]
   x/y = bottom-left corner in PDF points; for text, y = baseline of the first line. */
export async function applyEdits(PDFLib, bytes, edits) {
  if (!edits.length) throw new Error("Add something to the page first.");
  const doc = await load(PDFLib, bytes);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const pages = doc.getPages();
  const imgCache = new Map();
  for (const e of edits) {
    const page = pages[e.page]; if (!page) continue;
    const color = PDFLib.rgb(...(e.color || [0, 0, 0]));
    if (e.type === "rect") {
      page.drawRectangle({ x: e.x, y: e.y, width: e.w, height: e.h, color, opacity: e.opacity ?? 1 });
    } else if (e.type === "image") {
      let img = imgCache.get(e.png);
      if (!img) { img = await doc.embedPng(e.png); imgCache.set(e.png, img); }
      page.drawImage(img, { x: e.x, y: e.y, width: e.w, height: e.h });
    } else if (e.type === "text") {
      e.lines.forEach((line, i) => {
        if (!line) return;
        try { page.drawText(line, { x: e.x, y: e.y - i * e.size * 1.2, size: e.size, font, color }); }
        catch { throw new Error(`Some characters in "${line.slice(0, 20)}" aren't supported yet. Use standard Latin letters.`); }
      });
    }
  }
  return doc.save();
}

/* ---------- Stage 3 ---------- */

/* Redaction: pages listed in `raster` (Map pageIndex -> {jpg, width, height}) are replaced by flattened images.
   Other pages are copied unchanged. Document metadata is cleared. */
export async function buildRedacted(PDFLib, bytes, raster) {
  const src = await load(PDFLib, bytes);
  const out = await PDFLib.PDFDocument.create();
  const n = src.getPageCount();
  const copies = await out.copyPages(src, [...Array(n).keys()].filter(i => !raster.has(i)));
  let c = 0;
  for (let i = 0; i < n; i++) {
    if (raster.has(i)) {
      const r = raster.get(i), img = await out.embedJpg(r.jpg);
      const page = out.addPage([r.width, r.height]);
      page.drawImage(img, { x: 0, y: 0, width: r.width, height: r.height });
    } else out.addPage(copies[c++]);
  }
  out.setTitle(""); out.setAuthor(""); out.setSubject(""); out.setKeywords([]); out.setCreator("PaperX"); out.setProducer("PaperX");
  return out.save();
}

/* OCR: add invisible, searchable text. pagesWords: [[{text, x, y, w, h}]] in PDF points (x,y = bottom-left). */
export async function ocrOverlay(PDFLib, bytes, pagesWords) {
  const doc = await load(PDFLib, bytes);
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  const ok = new Map();
  const clean = t => [...t].filter(ch => { if (!ok.has(ch)) { try { font.encodeText(ch); ok.set(ch, true); } catch { ok.set(ch, false); } } return ok.get(ch); }).join("");
  const pages = doc.getPages();
  pagesWords.forEach((words, i) => {
    const page = pages[i]; if (!page || !words) return;
    for (const w of words) {
      const t = clean(w.text || "").trim(); if (!t || w.w <= 0 || w.h <= 0) continue;
      const unit = font.widthOfTextAtSize(t, 1);
      const size = Math.max(1, Math.min(w.h * 1.15, unit ? w.w / unit : w.h));
      page.drawText(t + " ", { x: w.x, y: w.y + w.h * 0.12, size, font, opacity: 0 });
    }
  });
  return doc.save();
}
