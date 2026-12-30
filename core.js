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
