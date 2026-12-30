import * as core from "./core.js";
import { createEditor, imageFileToPng, signaturePad } from "./editor.js";
const PDFLib = window.PDFLib;
const $ = id => document.getElementById(id);

let pdfjs;
async function getPdfjs() {
  if (!pdfjs) {
    pdfjs = await import("./vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;
  }
  return pdfjs;
}

const PDF = ".pdf", IMG = ".jpg,.jpeg,.png,.webp,.gif,.bmp";
const TOOLS = {
  merge:    { title: "Merge PDF", desc: "Combine PDFs in the order you want.", accept: PDF, multiple: true, min: 2, btn: "Merge PDFs" },
  split:    { title: "Split PDF", desc: "Pull out pages or split a PDF into several files.", accept: PDF, btn: "Split PDF" },
  organise: { title: "Organise pages", desc: "Reorder, rotate and delete pages.", accept: PDF, btn: "Save PDF" },
  img2pdf:  { title: "Images to PDF", desc: "Turn JPG, PNG and other images into one PDF.", accept: IMG, multiple: true, min: 1, btn: "Create PDF" },
  pdf2img:  { title: "PDF to images", desc: "Save every page as a JPG or PNG image.", accept: PDF, btn: "Convert to images" },
  numbers:  { title: "Page numbers", desc: "Add page numbers to every page.", accept: PDF, btn: "Add numbers" },
  watermark:{ title: "Watermark", desc: "Stamp text across every page.", accept: PDF, btn: "Add watermark" },
  compress: { title: "Compress PDF", desc: "Make PDFs smaller for email and upload.", accept: PDF, btn: "Compress PDF" },
  edit:     { title: "Edit PDF", desc: "Add text, images, white-out and highlights.", accept: PDF, btn: "Save PDF", editor: true },
  sign:     { title: "Sign PDF", desc: "Draw or type your signature and place it on the page.", accept: PDF, btn: "Save signed PDF", editor: true }
};

const OPTS = {
  split: `<fieldset><legend>Split mode</legend>
    <label><input type="radio" name="smode" value="ranges" checked> Each range as a separate PDF</label>
    <label><input type="radio" name="smode" value="one"> Selected pages into one PDF</label>
    <label><input type="radio" name="smode" value="every"> Every page as its own PDF</label></fieldset>
    <label class="field">Pages or ranges <input id="o-ranges" type="text" placeholder="e.g. 1-3, 5, 8-end" autocomplete="off"></label>`,
  img2pdf: `<label class="field">Page size <select id="o-size"><option value="a4">A4</option><option value="letter">US Letter</option><option value="fit">Same as image</option></select></label>`,
  pdf2img: `<label class="field">Format <select id="o-fmt"><option value="jpg">JPG</option><option value="png">PNG</option></select></label>
    <label class="field">Quality <select id="o-scale"><option value="1.5">Standard</option><option value="2" selected>High</option><option value="3">Very high</option></select></label>`,
  numbers: `<label class="field">Position <select id="o-pos"><option value="bottom-center">Bottom centre</option><option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option><option value="top-center">Top centre</option><option value="top-right">Top right</option></select></label>
    <label class="field">Format <select id="o-fmtn"><option value="n">1</option><option value="page">Page 1</option><option value="pageof">Page 1 of N</option></select></label>
    <label class="field">Start at <input id="o-start" type="number" min="1" max="99999" value="1"></label>
    <label class="field">Size <input id="o-fsize" type="number" min="6" max="48" value="11"></label>`,
  watermark: `<label class="field wide">Text <input id="o-text" type="text" value="CONFIDENTIAL" maxlength="60"></label>
    <label class="field">Size <input id="o-wsize" type="number" min="10" max="200" value="56"></label>
    <label class="field">Opacity <select id="o-op"><option value="0.1">Light</option><option value="0.18" selected>Medium</option><option value="0.35">Strong</option></select></label>
    <label class="field">Angle <select id="o-ang"><option value="45" selected>Diagonal</option><option value="0">Horizontal</option></select></label>`
};

OPTS.compress = `<fieldset><legend>Compression</legend>
    <label><input type="radio" name="clevel" value="light" checked> Light — keeps text selectable</label>
    <label><input type="radio" name="clevel" value="strong"> Strong — smallest file, pages become images</label></fieldset>
    <label class="field">Strong quality <select id="o-cq"><option value="1.6|0.72">Balanced</option><option value="1.2|0.55">Smallest</option><option value="2|0.82">Better quality</option></select></label>`;

const state = { tool: "merge", items: [], pages: [], busy: false };
let uid = 0;

const fmtSize = b => b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(0) + " KB" : (b / 1048576).toFixed(1) + " MB";
const baseName = n => n.replace(/\.[^.]+$/, "");
const clamp = (v, a, b, d) => { v = parseFloat(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
const status = (msg, kind = "") => { const s = $("status"); s.textContent = msg; s.className = "status " + kind; };

function download(data, name, type = "application/pdf") {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function zipAndDownload(files, name) {
  const zip = new window.JSZip();
  files.forEach(f => zip.file(f.name, f.data));
  download(await zip.generateAsync({ type: "blob" }), name, "application/zip");
}

/* ---------- Tool switching ---------- */
function setTool(id) {
  if (!TOOLS[id]) id = "merge";
  state.tool = id; state.items = []; state.pages = [];
  const t = TOOLS[id];
  document.title = `${t.title} — PaperX`;
  $("t-title").textContent = t.title; $("t-desc").textContent = t.desc;
  $("file").accept = t.accept; $("file").multiple = !!t.multiple; $("file").value = "";
  $("drop-hint").textContent = t.accept === PDF ? (t.multiple ? "PDF files" : "One PDF file") : "JPG, PNG, WebP, GIF or BMP";
  $("opts").innerHTML = OPTS[id] || ""; $("opts").hidden = !OPTS[id];
  $("run").textContent = t.btn;
  editor.reset();
  $("editor").dataset.mode = id;
  document.querySelectorAll("#toolnav a").forEach(a => a.setAttribute("aria-current", a.dataset.tool === id ? "page" : "false"));
  status(""); render();
}

/* ---------- Adding files ---------- */
function acceptsFile(f) {
  const ext = "." + (f.name.split(".").pop() || "").toLowerCase();
  return TOOLS[state.tool].accept.split(",").includes(ext);
}
async function addFiles(list) {
  const t = TOOLS[state.tool];
  let files = [...list].filter(acceptsFile);
  const rejected = list.length - files.length;
  if (!files.length) { status(rejected ? `That file type isn't supported by ${t.title}.` : "", "err"); return; }
  if (!t.multiple) { files = files.slice(0, 1); state.items = []; state.pages = []; }
  status("Reading files…");
  for (const f of files) {
    const item = { id: ++uid, file: f, name: f.name, size: f.size, bytes: await f.arrayBuffer(), info: "" };
    if (t.accept === PDF) {
      try { item.count = await core.pageCount(PDFLib, item.bytes.slice(0)); item.info = item.count + (item.count === 1 ? " page" : " pages"); }
      catch (e) { status(`${f.name}: ${e.message}`, "err"); continue; }
    }
    state.items.push(item);
  }
  if (state.tool === "organise" && state.items[0]) await buildThumbs(state.items[0]);
  if (t.editor && state.items[0]) {
    status("Opening PDF…");
    try { await editor.load(state.items[0].bytes.slice(0)); }
    catch (e) { console.error(e); state.items = []; status("This PDF couldn't be opened.", "err"); render(); return; }
  }
  status(rejected ? `${rejected} file(s) skipped: wrong type.` : "");
  render();
}

async function buildThumbs(item) {
  status("Rendering pages…");
  const lib = await getPdfjs();
  const doc = await lib.getDocument({ data: item.bytes.slice(0) }).promise;
  state.pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 160 / Math.max(vp1.width, vp1.height) });
    const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
    await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
    state.pages.push({ src: i - 1, rot: 0, url: cv.toDataURL("image/jpeg", 0.8) });
  }
  doc.destroy();
}

/* ---------- Rendering ---------- */
function btn(label, title, fn, disabled) {
  const b = document.createElement("button"); b.type = "button"; b.className = "icon"; b.textContent = label;
  b.title = title; b.setAttribute("aria-label", title); b.disabled = !!disabled; b.addEventListener("click", fn); return b;
}
function render() {
  const list = $("list"); list.innerHTML = "";
  const t = TOOLS[state.tool];
  $("drop").classList.toggle("compact", state.items.length > 0);

  if (state.tool === "organise" && state.pages.length) {
    list.className = "pages";
    state.pages.forEach((p, i) => {
      const card = document.createElement("div"); card.className = "thumb";
      const img = document.createElement("img"); img.src = p.url; img.alt = "Page " + (p.src + 1); img.style.transform = `rotate(${p.rot}deg)`;
      const lab = document.createElement("small"); lab.textContent = `${i + 1}` + (p.src !== i ? ` (was ${p.src + 1})` : "");
      const bar = document.createElement("div"); bar.className = "bar";
      bar.append(
        btn("←", "Move left", () => { [state.pages[i - 1], state.pages[i]] = [state.pages[i], state.pages[i - 1]]; render(); }, i === 0),
        btn("⟲", "Rotate left", () => { p.rot = (p.rot + 270) % 360; render(); }),
        btn("⟳", "Rotate right", () => { p.rot = (p.rot + 90) % 360; render(); }),
        btn("✕", "Delete page", () => { state.pages.splice(i, 1); render(); }),
        btn("→", "Move right", () => { [state.pages[i + 1], state.pages[i]] = [state.pages[i], state.pages[i + 1]]; render(); }, i === state.pages.length - 1)
      );
      const fig = document.createElement("div"); fig.className = "img"; fig.appendChild(img);
      card.append(fig, lab, bar); list.appendChild(card);
    });
  } else {
    list.className = "files";
    state.items.forEach((it, i) => {
      const row = document.createElement("div"); row.className = "row";
      const ic = document.createElement("span"); ic.className = "ext"; ic.textContent = (it.name.split(".").pop() || "").toUpperCase().slice(0, 4);
      const nm = document.createElement("div"); nm.className = "nm";
      const b = document.createElement("b"); b.textContent = it.name;
      const s = document.createElement("small"); s.textContent = [fmtSize(it.size), it.info].filter(Boolean).join(" · ");
      nm.append(b, s); row.append(ic, nm);
      if (t.multiple) row.append(
        btn("↑", "Move up", () => { [state.items[i - 1], state.items[i]] = [state.items[i], state.items[i - 1]]; render(); }, i === 0),
        btn("↓", "Move down", () => { [state.items[i + 1], state.items[i]] = [state.items[i], state.items[i + 1]]; render(); }, i === state.items.length - 1));
      row.append(btn("✕", "Remove", () => { state.items.splice(i, 1); if (!state.items.length) { state.pages = []; if (t.editor) editor.reset(); } render(); }));
      list.appendChild(row);
    });
  }
  const need = t.min || 1;
  $("run").disabled = state.busy || state.items.length < need || (state.tool === "organise" && !state.pages.length) || (!!t.editor && !editor.count());
  $("clear").hidden = !state.items.length;
  $("hint").textContent = t.multiple && state.items.length === 1 && need > 1 ? `Add at least ${need} files.` : "";
}

/* ---------- Running tools ---------- */
const val = id => $(id) ? $(id).value : undefined;
async function run() {
  const t = state.tool, items = state.items, first = items[0];
  const copy = b => b.slice(0);
  switch (t) {
    case "merge": {
      download(await core.mergePdfs(PDFLib, items.map(i => copy(i.bytes))), "paperx-merged.pdf");
      return "Merged " + items.length + " files.";
    }
    case "split": {
      const mode = document.querySelector('input[name="smode"]:checked').value, n = first.count, name = baseName(first.name);
      if (mode === "every") {
        const files = [];
        for (let p = 0; p < n; p++) { status(`Splitting page ${p + 1} of ${n}…`); files.push({ name: `${name}-page-${p + 1}.pdf`, data: await core.extractPages(PDFLib, copy(first.bytes), [p]) }); }
        await zipAndDownload(files, `${name}-pages.zip`); return `Split into ${n} files.`;
      }
      const ranges = core.parseRanges(val("o-ranges"), n);
      const idx = r => Array.from({ length: r[1] - r[0] + 1 }, (_, k) => r[0] - 1 + k);
      if (mode === "one") {
        download(await core.extractPages(PDFLib, copy(first.bytes), ranges.flatMap(idx)), `${name}-extract.pdf`); return "Pages extracted.";
      }
      const files = [];
      for (const r of ranges) files.push({ name: `${name}-${r[0] === r[1] ? r[0] : r[0] + "-" + r[1]}.pdf`, data: await core.extractPages(PDFLib, copy(first.bytes), idx(r)) });
      if (files.length === 1) download(files[0].data, files[0].name); else await zipAndDownload(files, `${name}-split.zip`);
      return `Created ${files.length} file(s).`;
    }
    case "organise": {
      download(await core.organisePdf(PDFLib, copy(first.bytes), state.pages.map(p => ({ src: p.src, rot: p.rot }))), `${baseName(first.name)}-organised.pdf`);
      return "Saved.";
    }
    case "img2pdf": {
      const images = [];
      for (const it of items) { status(`Preparing ${it.name}…`); images.push(await toEmbeddable(it)); }
      download(await core.imagesToPdf(PDFLib, images, { pageSize: val("o-size") }), "paperx-images.pdf");
      return `Created a PDF with ${images.length} page(s).`;
    }
    case "pdf2img": {
      const lib = await getPdfjs(), fmt = val("o-fmt"), scale = clamp(val("o-scale"), 1, 3, 2), name = baseName(first.name);
      const doc = await lib.getDocument({ data: copy(first.bytes) }).promise, files = [];
      for (let i = 1; i <= doc.numPages; i++) {
        status(`Rendering page ${i} of ${doc.numPages}…`);
        const page = await doc.getPage(i), vp = page.getViewport({ scale });
        const cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
        const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const blob = await new Promise(r => cv.toBlob(r, fmt === "png" ? "image/png" : "image/jpeg", 0.92));
        files.push({ name: `${name}-page-${String(i).padStart(3, "0")}.${fmt}`, data: blob });
        cv.width = cv.height = 0;
      }
      doc.destroy();
      if (files.length === 1) download(files[0].data, files[0].name); else await zipAndDownload(files, `${name}-images.zip`);
      return `Converted ${files.length} page(s).`;
    }
    case "numbers": {
      download(await core.addPageNumbers(PDFLib, copy(first.bytes), {
        position: val("o-pos"), format: val("o-fmtn"), start: Math.round(clamp(val("o-start"), 1, 99999, 1)), size: clamp(val("o-fsize"), 6, 48, 11)
      }), `${baseName(first.name)}-numbered.pdf`);
      return "Page numbers added.";
    }
    case "compress": {
      const level = document.querySelector('input[name="clevel"]:checked').value, before = first.size, name = baseName(first.name);
      let out;
      if (level === "light") out = await core.lightCompress(PDFLib, copy(first.bytes));
      else {
        const [sc, q] = (val("o-cq") || "1.6|0.72").split("|").map(Number);
        const lib = await getPdfjs(), doc = await lib.getDocument({ data: copy(first.bytes) }).promise, pages = [];
        for (let i = 1; i <= doc.numPages; i++) {
          status(`Compressing page ${i} of ${doc.numPages}…`);
          const page = await doc.getPage(i), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: sc });
          const cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
          const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", q));
          pages.push({ jpg: await blob.arrayBuffer(), width: vp1.width, height: vp1.height });
          cv.width = cv.height = 0;
        }
        doc.destroy();
        out = await core.rasterToPdf(PDFLib, pages);
      }
      const after = out.byteLength, pct = Math.round((1 - after / before) * 100);
      if (after >= before) return "!" + `This PDF is already well compressed (${fmtSize(before)}). ` + (level === "light" ? "Try Strong for a smaller file." : "No smaller file could be made.");
      download(out, `${name}-compressed.pdf`);
      return `${fmtSize(before)} → ${fmtSize(after)} (${pct}% smaller).`;
    }
    case "edit":
    case "sign": {
      status("Saving…");
      download(await core.applyEdits(PDFLib, copy(first.bytes), await editor.exportEdits()), `${baseName(first.name)}-${t === "sign" ? "signed" : "edited"}.pdf`);
      return "Saved.";
    }
    case "watermark": {
      download(await core.addWatermark(PDFLib, copy(first.bytes), {
        text: val("o-text").trim(), size: clamp(val("o-wsize"), 10, 200, 56), opacity: clamp(val("o-op"), 0.05, 1, 0.18), angle: clamp(val("o-ang"), 0, 90, 45)
      }), `${baseName(first.name)}-watermarked.pdf`);
      return "Watermark added.";
    }
  }
}

/* JPG/PNG embed directly; other formats are redrawn to PNG via canvas */
async function toEmbeddable(it) {
  const ext = it.name.split(".").pop().toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return { kind: "jpg", bytes: it.bytes.slice(0) };
  if (ext === "png") return { kind: "png", bytes: it.bytes.slice(0) };
  const bmp = await createImageBitmap(it.file);
  const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
  cv.getContext("2d").drawImage(bmp, 0, 0);
  const blob = await new Promise(r => cv.toBlob(r, "image/png"));
  return { kind: "png", bytes: await blob.arrayBuffer() };
}

/* ---------- Wiring ---------- */
const editor = createEditor({ root: $("editor"), getPdfjs, onChange: () => render() });
const getSignature = signaturePad($("sigDlg"));
$("editor").querySelector(".add-sig").addEventListener("click", async () => {
  const sig = await getSignature(); if (sig) editor.addImage(sig.url, sig.w, sig.h, "sig");
});
$("editor").querySelector(".add-img-input").addEventListener("change", async ev => {
  const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
  try { const im = await imageFileToPng(f); editor.addImage(im.url, im.w, im.h, "image"); }
  catch { status("That image couldn't be read.", "err"); }
});
const nav = $("toolnav");
Object.entries(TOOLS).forEach(([id, t]) => { const a = document.createElement("a"); a.href = "#" + id; a.dataset.tool = id; a.textContent = t.title; nav.appendChild(a); });

const drop = $("drop"), input = $("file");
["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => addFiles(e.dataTransfer.files));
input.addEventListener("change", () => { addFiles(input.files); input.value = ""; });
$("clear").addEventListener("click", () => { state.items = []; state.pages = []; editor.reset(); status(""); render(); });
$("run").addEventListener("click", async () => {
  state.busy = true; render(); status("Working…");
  try {
    const msg = await run();
    if (msg.startsWith("!")) status(msg.slice(1)); else status("✓ " + msg + " Your download has started.", "ok");
  }
  catch (e) { console.error(e); status(e.message || "Something went wrong.", "err"); }
  finally { state.busy = false; render(); }
});
window.addEventListener("hashchange", () => setTool(location.hash.slice(1)));
setTool(location.hash.slice(1));
