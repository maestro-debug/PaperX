import * as core from "./core.js";
import { createEditor, imageFileToPng, signaturePad } from "./editor.js";
import * as D from "./docs.js";
import { encryptPdf, decryptPdf } from "./pdfcrypt.js";
import { createLicence } from "./licence.js";

const scripts = {};
function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return scripts[src] ||= new Promise((res, rej) => {
    const el = document.createElement("script"); el.src = src; el.async = true;
    el.onload = () => window[globalName] ? res(window[globalName]) : rej(new Error("Couldn't load " + globalName));
    el.onerror = () => { delete scripts[src]; rej(new Error("Couldn't load a required component. Check your internet connection.")); };
    document.head.appendChild(el);
  });
}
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
  sign:     { title: "Sign PDF", desc: "Draw or type your signature and place it on the page.", accept: PDF, btn: "Save signed PDF", editor: true },
  redact:   { title: "Redact PDF", desc: "Black out sensitive content permanently. Redacted pages are flattened so nothing can be recovered.", accept: PDF, btn: "Redact & download", editor: true },
  protect:  { title: "Protect PDF", desc: "Add a password with AES-256 encryption.", accept: PDF, btn: "Protect PDF" },
  unlock:   { title: "Unlock PDF", desc: "Remove a password or restrictions from a PDF you have the right to open.", accept: PDF, btn: "Unlock PDF", noCount: true },
  ocr:      { title: "OCR", desc: "Make scanned PDFs and photos searchable. The OCR engine downloads once; your files stay on your device.", accept: PDF + "," + IMG, btn: "Run OCR" },
  pdf2word: { title: "PDF to Word", desc: "Convert a PDF into an editable Word document.", accept: PDF, btn: "Convert to Word" },
  pdf2excel:{ title: "PDF to Excel", desc: "Pull tables and text from a PDF into a spreadsheet.", accept: PDF, btn: "Convert to Excel" },
  pdf2ppt:  { title: "PDF to PowerPoint", desc: "Turn each PDF page into a slide.", accept: PDF, btn: "Convert to PowerPoint" },
  word2pdf: { title: "Word to PDF", desc: "Convert Word (.docx) and OpenDocument (.odt) files to PDF.", accept: ".docx,.odt", btn: "Convert to PDF" },
  excel2pdf:{ title: "Excel to PDF", desc: "Convert spreadsheets (.xlsx, .csv) to PDF.", accept: ".xlsx,.csv", btn: "Convert to PDF" },
  ppt2pdf:  { title: "PowerPoint to PDF", desc: "Convert presentations (.pptx) to PDF.", accept: ".pptx", btn: "Convert to PDF" },
  any2pdf:  { title: "Any file to PDF", desc: "Word, Excel, PowerPoint, OpenDocument, text, Markdown, HTML, RTF, CSV, JSON or images.", accept: ".docx,.odt,.xlsx,.csv,.pptx,.txt,.md,.markdown,.html,.htm,.rtf,.json,.xml,.log," + IMG, btn: "Convert to PDF" }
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

OPTS.protect = `<label class="field">Password <input id="o-pw1" type="password" autocomplete="new-password"></label>
    <label class="field">Confirm password <input id="o-pw2" type="password" autocomplete="new-password"></label>
    <fieldset><legend>Allow people who open it to</legend>
    <label><input type="checkbox" id="o-print" checked> Print</label><label><input type="checkbox" id="o-copy" checked> Copy text</label>
    <label><input type="checkbox" id="o-modify"> Edit</label><label><input type="checkbox" id="o-annot" checked> Comment and fill forms</label></fieldset>`;
OPTS.unlock = `<label class="field wide">Password <input id="o-upw" type="password" autocomplete="current-password" placeholder="Leave empty if the PDF only has restrictions"></label>`;
OPTS.ocr = `<label class="field">Language <select id="o-lang"><option value="eng">English</option><option value="fra">French</option><option value="deu">German</option><option value="spa">Spanish</option><option value="ita">Italian</option><option value="por">Portuguese</option><option value="nld">Dutch</option></select></label>
    <label class="field">Output <select id="o-out"><option value="pdf">Searchable PDF</option><option value="txt">Text file (.txt)</option></select></label>`;
OPTS.pdf2word = `<fieldset><legend>Conversion</legend>
    <label><input type="radio" name="wmode" value="text" checked> Editable text</label>
    <label><input type="radio" name="wmode" value="image"> Exact look (pages as images)</label></fieldset>`;
OPTS.pdf2ppt = `<label class="field">Quality <select id="o-pq"><option value="1.5">Standard</option><option value="2" selected>High</option></select></label>
    <label class="field"><span>Speaker notes</span><select id="o-notes"><option value="1">Add page text as notes</option><option value="0">No notes</option></select></label>`;
OPTS.word2pdf = `<label class="field">Page size <select id="o-psize"><option value="a4">A4</option><option value="letter">US Letter</option></select></label>`;
OPTS.excel2pdf = OPTS.word2pdf + `<label class="field">Orientation <select id="o-orient"><option value="auto">Automatic</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>`;
OPTS.any2pdf = OPTS.excel2pdf;

OPTS.compress = `<fieldset><legend>Compression</legend>
    <label><input type="radio" name="clevel" value="light" checked> Light — keeps text selectable</label>
    <label><input type="radio" name="clevel" value="strong"> Strong — smallest file, pages become images</label></fieldset>
    <label class="field">Strong quality <select id="o-cq"><option value="1.6|0.72">Balanced</option><option value="1.2|0.55">Smallest</option><option value="2|0.82">Better quality</option></select></label>`;

const CFG = window.PAPERX || {};
const FREE = new Set(CFG.freeTools || ["merge", "split", "organise", "img2pdf", "pdf2img"]);
const LIMIT = { mb: (CFG.freeLimits && CFG.freeLimits.mb) || 10, pages: (CFG.freeLimits && CFG.freeLimits.pages) || 20 };
const MAX_DEVICES = CFG.maxDevices || 5;
const licence = createLicence({ api: CFG.licenceApi, testMode: !!CFG.licenceTestMode, onChange: () => { refreshPro(); setTool(state.tool); } });
const isLocked = id => !FREE.has(id) && !licence.isPro();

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
  const locked = isLocked(id);
  $("paywall").hidden = !locked; $("workarea").hidden = locked; $("pw-tool").textContent = t.title;
  $("upsell").hidden = true;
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
  if (!files.length) {
    const legacy = [...list].some(f => /\.(doc|xls|ppt)$/i.test(f.name));
    status(legacy ? "Older Office files (.doc, .xls, .ppt) aren't supported. Open them in Office and save as .docx, .xlsx or .pptx first."
      : rejected ? `That file type isn't supported by ${t.title}.` : "", "err");
    return;
  }
  if (isLocked(state.tool)) return;
  if (!t.multiple) { files = files.slice(0, 1); state.items = []; state.pages = []; }
  const free = !licence.isPro();
  let limited = 0;
  if (free) {
    const big = files.filter(f => f.size > LIMIT.mb * 1048576);
    limited += big.length; files = files.filter(f => !big.includes(f));
    if (state.tool === "img2pdf" && state.items.length + files.length > LIMIT.pages) { limited += state.items.length + files.length - LIMIT.pages; files = files.slice(0, Math.max(0, LIMIT.pages - state.items.length)); }
  }
  $("upsell").hidden = true;
  status("Reading files…");
  for (const f of files) {
    const item = { id: ++uid, file: f, name: f.name, size: f.size, bytes: await f.arrayBuffer(), info: "" };
    if (/\.pdf$/i.test(f.name) && !t.noCount) {
      try { item.count = await core.pageCount(PDFLib, item.bytes.slice(0)); item.info = item.count + (item.count === 1 ? " page" : " pages"); }
      catch (e) { status(`${f.name}: ${e.message}`, "err"); continue; }
      if (free && item.count > LIMIT.pages) { limited++; continue; }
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
  if (limited) showLimit(limited);
  render();
}
function showLimit(n) {
  status(`${n} file(s) skipped. The free version handles files up to ${LIMIT.mb} MB and ${LIMIT.pages} pages${state.tool === "img2pdf" ? ` (or ${LIMIT.pages} images)` : ""}.`, "err");
  const u = $("upsell"); u.hidden = false;
  u.innerHTML = `PaperX Pro removes these limits. <a href="index.html#pricing">Get Pro for ${esc(CFG.price || "$4.99")}</a> or <button type="button" class="linkbtn" data-open-lic>enter your key</button>.`;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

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
  if (isLocked(t)) throw new Error("This tool needs PaperX Pro.");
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
    case "redact": {
      const boxes = editor.exportBoxes("redact");
      const lib = await getPdfjs(), doc = await lib.getDocument({ data: copy(first.bytes) }).promise, raster = new Map();
      const byPage = new Map(); boxes.forEach(b => { if (!byPage.has(b.page)) byPage.set(b.page, []); byPage.get(b.page).push(b); });
      let k = 0;
      for (const [pi, list] of byPage) {
        status(`Redacting page ${++k} of ${byPage.size}…`);
        const page = await doc.getPage(pi + 1), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 2.2 });
        const cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
        const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        ctx.fillStyle = "#000"; list.forEach(b => ctx.fillRect(Math.floor(b.x * cv.width) - 1, Math.floor(b.y * cv.height) - 1, Math.ceil(b.w * cv.width) + 2, Math.ceil(b.h * cv.height) + 2));
        const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.9));
        raster.set(pi, { jpg: await blob.arrayBuffer(), width: vp1.width, height: vp1.height });
        cv.width = cv.height = 0;
      }
      doc.destroy();
      download(await core.buildRedacted(PDFLib, copy(first.bytes), raster), `${baseName(first.name)}-redacted.pdf`);
      return `Redacted ${boxes.length} area(s) on ${raster.size} page(s).`;
    }
    case "protect": {
      const p1 = val("o-pw1"), p2 = val("o-pw2");
      if (!p1) throw new Error("Enter a password.");
      if (p1 !== p2) throw new Error("The passwords don't match.");
      const out = await encryptPdf(PDFLib, copy(first.bytes), { userPassword: p1, perms: { print: $("o-print").checked, copy: $("o-copy").checked, modify: $("o-modify").checked, annotate: $("o-annot").checked } });
      download(out, `${baseName(first.name)}-protected.pdf`);
      return "Protected with AES-256. Keep your password safe: it can't be recovered.";
    }
    case "unlock": {
      download(await decryptPdf(PDFLib, copy(first.bytes), val("o-upw") || ""), `${baseName(first.name)}-unlocked.pdf`);
      return "Unlocked.";
    }
    case "ocr": {
      status("Loading the OCR engine (first time only)…");
      const T = await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js", "Tesseract");
      let label = "";
      const worker = await T.createWorker(val("o-lang") || "eng", 1, { logger: m => { if (m.status === "recognizing text") status(`${label} ${Math.round(m.progress * 100)}%`); } });
      try {
        const isPdf = /\.pdf$/i.test(first.name), pagesWords = [], texts = [];
        let base;
        if (isPdf) {
          const lib = await getPdfjs(), doc = await lib.getDocument({ data: copy(first.bytes) }).promise;
          for (let i = 1; i <= doc.numPages; i++) {
            label = `Reading page ${i} of ${doc.numPages}…`; status(label);
            const page = await doc.getPage(i), vp = page.getViewport({ scale: 2.5 });
            const cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
            const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            const { data } = await worker.recognize(cv);
            texts.push(data.text);
            pagesWords.push((data.words || []).map(w => { const [x1, y1] = vp.convertToPdfPoint(w.bbox.x0, w.bbox.y1), [x2, y2] = vp.convertToPdfPoint(w.bbox.x1, w.bbox.y0); return { text: w.text, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }; }));
            cv.width = cv.height = 0;
          }
          doc.destroy(); base = copy(first.bytes);
        } else {
          label = "Reading image…"; status(label);
          const im = await toEmbeddable(first);
          const bmp = await createImageBitmap(first.file);
          const { data } = await worker.recognize(first.file);
          texts.push(data.text);
          base = await core.imagesToPdf(PDFLib, [im], { pageSize: "fit" });
          const H = bmp.height;
          pagesWords.push((data.words || []).map(w => ({ text: w.text, x: w.bbox.x0, y: H - w.bbox.y1, w: w.bbox.x1 - w.bbox.x0, h: w.bbox.y1 - w.bbox.y0 })));
        }
        if (val("o-out") === "txt") { download(new Blob([texts.join("\n\n— — —\n\n")], { type: "text/plain" }), `${baseName(first.name)}.txt`); return "Text extracted."; }
        download(await core.ocrOverlay(PDFLib, base, pagesWords), `${baseName(first.name)}-searchable.pdf`);
        return "Your PDF is now searchable.";
      } finally { await worker.terminate(); }
    }
    case "pdf2word": {
      const mode = document.querySelector('input[name="wmode"]:checked').value;
      const docxLib = await loadScript("vendor/docx.iife.js", "docx");
      const lib = await getPdfjs(), doc = await lib.getDocument({ data: copy(first.bytes) }).promise, pages = [];
      let textFound = false;
      for (let i = 1; i <= doc.numPages; i++) {
        status(`Reading page ${i} of ${doc.numPages}…`);
        const page = await doc.getPage(i);
        if (mode === "image") {
          const vp = page.getViewport({ scale: 1.6 }), cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
          const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          const blob = await new Promise(r => cv.toBlob(r, "image/png"));
          pages.push({ paras: [], image: { data: new Uint8Array(await blob.arrayBuffer()), w: cv.width / 1.6 * 1.33, h: cv.height / 1.6 * 1.33 } });
          textFound = true;
        } else {
          const paras = D.linesToParagraphs(D.itemsToLines(await pageItems(page)));
          if (paras.length) textFound = true;
          pages.push({ paras });
        }
      }
      doc.destroy();
      if (!textFound) throw new Error("No text found. This looks like a scanned PDF: run OCR first, or choose “Exact look”.");
      download(await D.buildDocx(docxLib, pages, mode), `${baseName(first.name)}.docx`, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      return "Converted to Word.";
    }
    case "pdf2excel": {
      const lib = await getPdfjs(), doc = await lib.getDocument({ data: copy(first.bytes) }).promise, sheets = [];
      for (let i = 1; i <= doc.numPages; i++) {
        status(`Reading page ${i} of ${doc.numPages}…`);
        const rows = D.linesToTable(D.itemsToLines(await pageItems(await doc.getPage(i))));
        if (rows.length) sheets.push({ name: "Page " + i, rows });
      }
      doc.destroy();
      if (!sheets.length) throw new Error("No text found. This looks like a scanned PDF: run OCR first.");
      download(await D.writeXlsx(window.JSZip, sheets), `${baseName(first.name)}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      return `Converted ${sheets.length} page(s) to sheets.`;
    }
    case "pdf2ppt": {
      const Pptx = await loadScript("vendor/pptxgen.bundle.js", "PptxGenJS");
      const sc = clamp(val("o-pq"), 1, 3, 2), notes = val("o-notes") === "1";
      const lib = await getPdfjs(), doc = await lib.getDocument({ data: copy(first.bytes) }).promise, slides = [];
      for (let i = 1; i <= doc.numPages; i++) {
        status(`Rendering page ${i} of ${doc.numPages}…`);
        const page = await doc.getPage(i), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: sc });
        const cv = document.createElement("canvas"); cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
        const ctx = cv.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const text = notes ? D.linesToParagraphs(D.itemsToLines(await pageItems(page))).map(p => p.text).join("\n") : "";
        slides.push({ dataUrl: cv.toDataURL("image/jpeg", 0.9), w: vp1.width, h: vp1.height, notes: text });
        cv.width = cv.height = 0;
      }
      doc.destroy();
      download(await D.buildPptx(Pptx, slides), `${baseName(first.name)}.pptx`, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
      return `Created ${slides.length} slide(s).`;
    }
    case "word2pdf": case "excel2pdf": case "ppt2pdf": case "any2pdf": {
      status("Converting…");
      download(await toPdf(first), `${baseName(first.name)}.pdf`);
      return "Converted to PDF.";
    }
    case "watermark": {
      download(await core.addWatermark(PDFLib, copy(first.bytes), {
        text: val("o-text").trim(), size: clamp(val("o-wsize"), 10, 200, 56), opacity: clamp(val("o-op"), 0.05, 1, 0.18), angle: clamp(val("o-ang"), 0, 90, 45)
      }), `${baseName(first.name)}-watermarked.pdf`);
      return "Watermark added.";
    }
  }
}

/* pdf.js text items in PDF space */
async function pageItems(page) {
  const tc = await page.getTextContent();
  return tc.items.filter(it => it.str !== undefined).map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.hypot(it.transform[2], it.transform[3]) || it.height || 10 }));
}

/* Office / text / image file -> PDF bytes */
async function toPdf(it) {
  const ext = it.name.split(".").pop().toLowerCase(), size = val("o-psize") || "a4", orient = val("o-orient") || "auto";
  const opts = { pageSize: size, title: baseName(it.name) }, bytes = it.bytes.slice(0), JSZip = window.JSZip;
  const asText = () => new TextDecoder().decode(it.bytes);
  const sheetOpts = sheets => ({ ...opts, landscape: orient === "landscape" || (orient === "auto" && Math.max(0, ...sheets.map(s => Math.max(0, ...s.rows.map(r => r.length)))) > 6) });
  if (ext === "docx") return D.renderBlocks(PDFLib, await D.docxToBlocks(JSZip, bytes), { ...opts, landscape: orient === "landscape" });
  if (ext === "odt") return D.renderBlocks(PDFLib, await D.odtToBlocks(JSZip, bytes), { ...opts, landscape: orient === "landscape" });
  if (ext === "xlsx") { const sh = await D.xlsxToSheets(JSZip, bytes); if (!sh.length) throw new Error("This workbook has no data."); return D.renderBlocks(PDFLib, D.sheetsToBlocks(sh), sheetOpts(sh)); }
  if (ext === "csv") { const sh = [{ name: baseName(it.name), rows: D.csvToRows(asText()) }]; return D.renderBlocks(PDFLib, D.sheetsToBlocks(sh), sheetOpts(sh)); }
  if (ext === "pptx") return D.pptxToPdf(PDFLib, JSZip, bytes);
  if (ext === "md" || ext === "markdown") return D.renderBlocks(PDFLib, D.mdToBlocks(asText()), opts);
  if (ext === "html" || ext === "htm") return D.renderBlocks(PDFLib, htmlToBlocks(asText()), opts);
  if (ext === "rtf") return D.renderBlocks(PDFLib, D.textToBlocks(D.rtfToText(asText())), opts);
  if (ext === "json" || ext === "xml") { let t = asText(); if (ext === "json") { try { t = JSON.stringify(JSON.parse(t), null, 2); } catch {} } return D.renderBlocks(PDFLib, [{ type: "pre", text: t }], opts); }
  if (ext === "txt" || ext === "log") return D.renderBlocks(PDFLib, D.textToBlocks(asText()), opts);
  if (IMG.split(",").includes("." + ext)) return core.imagesToPdf(PDFLib, [await toEmbeddable(it)], { pageSize: size });
  throw new Error("This file type isn't supported.");
}

function htmlToBlocks(html) {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,style,noscript,template,svg").forEach(e => e.remove());
  const out = [];
  const runsOf = el => {
    const runs = [];
    const walk = (n, b, i) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) { const t = c.textContent.replace(/\s+/g, " "); if (t.trim() || runs.length) runs.push({ text: t, bold: b, italic: i }); }
        else if (c.nodeType === 1) { const tg = c.tagName; if (tg === "BR") runs.push({ text: "\n" }); else if (!["UL", "OL", "TABLE"].includes(tg)) walk(c, b || tg === "B" || tg === "STRONG", i || tg === "I" || tg === "EM"); }
      }
    };
    walk(el, false, false);
    return runs.length ? runs : [{ text: " " }];
  };
  const walk = (el, level) => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, " ").trim(); if (t) out.push({ type: "para", runs: [{ text: t }] }); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) out.push({ type: "heading", level: +tag[1], runs: [{ text: n.textContent.trim() }] });
      else if (tag === "p" || tag === "blockquote" || tag === "figcaption") out.push({ type: "para", runs: runsOf(n) });
      else if (tag === "ul" || tag === "ol") { let i = 0; for (const li of n.children) if (li.tagName === "LI") { out.push({ type: "para", runs: runsOf(li), list: { kind: tag === "ol" ? "number" : "bullet", index: ++i, level } }); li.querySelectorAll(":scope > ul, :scope > ol").forEach(sub => walk({ childNodes: [sub] }, level + 1)); } }
      else if (tag === "table") out.push({ type: "table", rows: [...n.querySelectorAll("tr")].map(tr => [...tr.children].map(c => c.textContent.trim())), header: !!n.querySelector("th") });
      else if (tag === "pre") out.push({ type: "pre", text: n.textContent });
      else if (tag !== "br" && tag !== "hr" && tag !== "img") walk(n, level);
    }
  };
  walk(d.body, 0);
  return out.length ? out : [{ type: "para", runs: [{ text: d.body.textContent.trim() || " " }] }];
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
$("findForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const term = $("findText").value.trim(); if (!term) return;
  status("Searching…");
  try { const n = await editor.markText(term); status(n ? `Marked ${n} match(es). Review them, then press “Redact & download”.` : `No matches for “${term}”. Scanned pages need OCR first, or mark areas by hand.`, n ? "ok" : ""); }
  catch (e) { console.error(e); status("Search failed.", "err"); }
});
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
Object.entries(TOOLS).forEach(([id, t]) => {
  const a = document.createElement("a"); a.href = "#" + id; a.dataset.tool = id; a.textContent = t.title;
  if (!FREE.has(id)) { const l = document.createElement("span"); l.className = "lock"; l.setAttribute("aria-label", " (Pro)"); l.textContent = "Pro"; a.appendChild(l); }
  nav.appendChild(a);
});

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

/* ---------- Licence UI ---------- */
const dlg = $("licDlg");
const ERR = {
  format: "That doesn't look like a PaperX key. It should look like PAPERX-XXXX-XXXX-XXXX.",
  invalid: "We couldn't find that key. Check it against your purchase email.",
  revoked: "This key is no longer active, usually because the order was refunded. Contact us if you think this is a mistake.",
  limit: `This key is already active on ${MAX_DEVICES} devices.`,
  email: "Enter a valid email address.",
  noemail: `We can't email keys automatically yet. Email ${CFG.supportEmail || "support"} with the email address you used at checkout and we'll send your key.`
};
const msg = (id, text, kind = "") => { const el = $(id); el.textContent = text; el.className = "licmsg " + kind; };
const ago = iso => { const d = Math.round((Date.now() - new Date(iso)) / 864e5); return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 60 ? d + " days ago" : new Date(iso).toLocaleDateString(); };

function refreshPro() {
  const pro = licence.isPro(), b = $("licBtn");
  b.textContent = pro ? "✓ Pro" : "Enter key"; b.classList.toggle("pro", pro);
  b.setAttribute("aria-label", pro ? "PaperX Pro is active. Manage licence" : "Enter licence key");
  document.querySelectorAll("#toolnav .lock").forEach(l => l.hidden = pro);
}
function renderDevices(listEl, devices, onRemove) {
  listEl.innerHTML = "";
  devices.slice().sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen)).forEach(d => {
    const li = document.createElement("li"), me = d.id === licence.deviceId();
    const nm = document.createElement("div"); nm.innerHTML = `<b></b><small></small>`;
    nm.querySelector("b").textContent = d.name + (me ? " · this browser" : "");
    nm.querySelector("small").textContent = "Last used " + ago(d.lastSeen);
    const rm = document.createElement("button"); rm.type = "button"; rm.className = "btn ghost sm"; rm.textContent = "Remove";
    rm.setAttribute("aria-label", "Remove " + d.name);
    rm.addEventListener("click", () => onRemove(d, rm));
    li.append(nm, rm); listEl.appendChild(li);
  });
}
async function loadDevices() {
  const list = $("devList"); msg("devMsg", "");
  try {
    const r = await licence.devices();
    if (!r.ok) { msg("devMsg", "Couldn't load your devices.", "err"); return; }
    $("devCount").textContent = `(${r.devices.length} of ${r.max || MAX_DEVICES})`;
    renderDevices(list, r.devices, async (d, b) => {
      const me = d.id === licence.deviceId();
      if (me && !confirm("Remove PaperX Pro from this browser? You can enter your key again later.")) return;
      b.disabled = true;
      try { await licence.removeDevice(d.id); if (me) { showView(); msg("licMsg", "PaperX Pro was removed from this browser."); } else loadDevices(); }
      catch (e) { b.disabled = false; msg("devMsg", e.message, "err"); }
    });
  } catch (e) { list.innerHTML = ""; msg("devMsg", e.message, "err"); }
}
function showView() {
  const pro = licence.isPro();
  dlg.querySelector('[data-view="enter"]').hidden = pro;
  dlg.querySelector('[data-view="pro"]').hidden = !pro;
  $("limitBox").hidden = true;
  if (pro) { const k = licence.key(); $("licShown").textContent = k.slice(0, 7) + "••••-••••-" + k.slice(-4); loadDevices(); }
}
function openLicence() {
  msg("licMsg", ""); msg("resendMsg", ""); $("testNote").hidden = !licence.testMode;
  showView();
  if (!dlg.open) dlg.showModal();
  if (!licence.isPro()) $("licKey").focus();
}
async function tryActivate() {
  const go = $("licGo"); go.disabled = true; msg("licMsg", "Checking…"); $("limitBox").hidden = true;
  try {
    const r = await licence.activate($("licKey").value);
    if (r.ok) { $("licKey").value = ""; showView(); msg("devMsg", "✓ Unlocked. All tools are ready.", "ok"); return; }
    msg("licMsg", ERR[r.error] || "That key couldn't be activated.", "err");
    if (r.error === "limit") {
      $("limitBox").hidden = false;
      renderDevices($("limitList"), r.devices || [], async (d, b) => {
        b.disabled = true;
        try { await licence.removeDevice(d.id, r.key); await tryActivate(); } catch (e) { b.disabled = false; msg("licMsg", e.message, "err"); }
      });
    }
  } catch (e) { msg("licMsg", e.message, "err"); }
  finally { go.disabled = false; }
}
$("licForm").addEventListener("submit", ev => { ev.preventDefault(); tryActivate(); });
$("resendForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  try {
    const r = await licence.resend($("resendEmail").value);
    if (!r.ok) msg("resendMsg", ERR[r.error] || "Couldn't send right now.", "err");
    else msg("resendMsg", "If that email has a PaperX purchase, we've sent the key to it. Check your spam folder too.", "ok");
  } catch (e) { msg("resendMsg", e.message, "err"); }
});
$("licBtn").addEventListener("click", openLicence);
$("licClose").addEventListener("click", () => dlg.close());
document.addEventListener("click", e => { if (e.target.closest("[data-open-lic]")) openLicence(); });
document.querySelectorAll("[data-cfg=price]").forEach(el => el.textContent = CFG.price || "$4.99");

refreshPro();
const fromSuccess = location.hash.startsWith("#key=") ? decodeURIComponent(location.hash.slice(5)) : "";
if (fromSuccess) history.replaceState(null, "", location.pathname + "#merge");
setTool(location.hash.slice(1));
if (fromSuccess && !licence.isPro()) { openLicence(); $("licKey").value = fromSuccess; tryActivate(); }
licence.revalidate().then(r => { if (r && r.ok === false && r.error) { setTool(state.tool); status(ERR[r.error] || "Your licence is no longer active on this browser.", "err"); } });
