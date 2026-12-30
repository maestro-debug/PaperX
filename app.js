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
  any2pdf:  { title: "Any file to PDF", desc: "Word, Excel, PowerPoint, OpenDocument, text, Markdown, HTML, RTF, CSV, JSON or images.", accept: ".docx,.odt,.xlsx,.csv,.pptx,.txt,.md,.markdown,.html,.htm,.rtf,.json,.xml,.log," + IMG, btn: "Convert to PDF" },
  /* PaperX Max */
  compare:  { title: "Compare PDFs", desc: "Spot every change between two versions. You get a report of added and removed text, plus each page with changed areas highlighted.", accept: PDF, multiple: true, min: 2, btn: "Compare", hint: "Two PDF files: the original first, then the new version" },
  fillforms:{ title: "Fill & sign forms", desc: "Fill in a PDF form, add your signature and lock the answers.", accept: PDF, btn: "Save filled PDF" },
  flatten:  { title: "Flatten PDF", desc: "Lock form fields so they can't be changed, or flatten everything into the page.", accept: PDF, btn: "Flatten PDF" },
  crop:     { title: "Crop pages", desc: "Trim the margins of every page, or only the pages you choose.", accept: PDF, btn: "Crop PDF" },
  metadata: { title: "Remove metadata", desc: "Strip the author, software, dates and hidden XMP data from a PDF before you share it.", accept: PDF, btn: "Remove metadata" },
  batch:    { title: "Batch processing", desc: "Compress, watermark, number or password-protect many PDFs at once.", accept: PDF, multiple: true, min: 1, btn: "Process all" },
  scan:     { title: "Scan to PDF", desc: "Photograph documents with your camera and turn them into a clean, readable PDF.", accept: IMG, multiple: true, min: 1, btn: "Create PDF", hint: "Photos of documents (JPG, PNG, WebP)" }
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
OPTS.compare = `<label class="field">Sensitivity <select id="o-sens"><option value="24" selected>Normal</option><option value="60">Ignore small differences</option><option value="8">Very sensitive</option></select></label>
    <p class="help">The first file is the original and the second is the new version. Use ↑ ↓ to swap them.</p>`;
OPTS.fillforms = `<p class="help" id="ff-empty">Add a PDF form to see its fields.</p><div class="ffgrid" id="ff-fields"></div><hr>
    <fieldset><legend>Finish</legend>
    <label><input type="checkbox" id="o-ffsig"> Add my signature</label><label><input type="checkbox" id="o-fflock"> Lock answers so they can't be changed</label></fieldset>
    <label class="field">Signature page <select id="o-ffpage"></select></label>
    <label class="field">Signature position <select id="o-ffpos"><option value="right">Bottom right</option><option value="center">Bottom centre</option><option value="left">Bottom left</option></select></label>`;
OPTS.flatten = `<fieldset><legend>Flatten</legend>
    <label><input type="radio" name="fmode" value="forms" checked> Form fields only — keeps text selectable</label>
    <label><input type="radio" name="fmode" value="all"> Everything — comments, annotations and layers become part of the page</label></fieldset>
    <label class="field">Quality for “Everything” <select id="o-fq"><option value="1.6">Smaller file</option><option value="2" selected>High</option><option value="3">Very high</option></select></label>`;
OPTS.crop = `<label class="field">Top (mm) <input id="o-ct" type="number" min="0" max="500" value="10"></label>
    <label class="field">Right (mm) <input id="o-cr" type="number" min="0" max="500" value="10"></label>
    <label class="field">Bottom (mm) <input id="o-cb" type="number" min="0" max="500" value="10"></label>
    <label class="field">Left (mm) <input id="o-cl" type="number" min="0" max="500" value="10"></label>
    <label class="field wide">Pages <input id="o-cpages" type="text" placeholder="All pages, or e.g. 1-3, 5" autocomplete="off"></label>
    <p class="help">Cropping hides content outside the new edges but doesn't delete it. To remove content permanently, use Redact PDF.</p>`;
OPTS.metadata = `<p class="help">PaperX removes the title, author, subject, keywords, creator and producer software, dates and hidden XMP data. Page content isn't changed.</p>`;
OPTS.batch = `<label class="field">Action <select id="o-bact"><option value="compress">Compress</option><option value="watermark">Watermark</option><option value="numbers">Page numbers</option><option value="protect">Password-protect</option></select></label><div class="sub2" id="o-bsub"></div>`;
OPTS.scan = `<label class="field">Clean-up <select id="o-sfilter"><option value="document" selected>Document (whiter paper, sharper text)</option><option value="gray">Greyscale</option><option value="bw">Black &amp; white</option><option value="original">Original photo</option></select></label>
    <label class="field">Page size <select id="o-ssize"><option value="a4">A4</option><option value="letter">US Letter</option><option value="fit">Same as photo</option></select></label>
    <p class="help">On a phone, use <b>Take photo</b> for each page. Pages are added in order; use ↑ ↓ to reorder.</p>`;

OPTS.compress = `<fieldset><legend>Compression</legend>
    <label><input type="radio" name="clevel" value="light" checked> Light — keeps text selectable</label>
    <label><input type="radio" name="clevel" value="strong"> Strong — smallest file, pages become images</label></fieldset>
    <label class="field">Strong quality <select id="o-cq"><option value="1.6|0.72">Balanced</option><option value="1.2|0.55">Smallest</option><option value="2|0.82">Better quality</option></select></label>`;

const CFG = window.PAPERX || {};
const FREE = new Set(CFG.freeTools || ["merge", "split", "organise", "img2pdf", "pdf2img"]);
const MAXT = new Set(CFG.maxTools || ["compare", "fillforms", "flatten", "crop", "metadata", "batch", "scan"]);
const PLAN = { pro: "PaperX Pro", max: "PaperX Max" };
const tierOf = id => FREE.has(id) ? "free" : MAXT.has(id) ? "max" : "pro";
const LIMIT = { mb: (CFG.freeLimits && CFG.freeLimits.mb) || 10, pages: (CFG.freeLimits && CFG.freeLimits.pages) || 20 };
const MAX_DEVICES = CFG.maxDevices || 5;
const licence = createLicence({ api: CFG.licenceApi, testMode: !!CFG.licenceTestMode, onChange: () => { refreshPro(); setTool(state.tool); } });
const hasTier = tier => tier === "free" || (tier === "pro" && licence.isPro()) || (tier === "max" && licence.isMax());
const isLocked = id => !hasTier(tierOf(id));

const state = { tool: "merge", items: [], pages: [], busy: false, form: [] };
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
  state.tool = id; state.items = []; state.pages = []; state.form = [];
  const t = TOOLS[id];
  document.title = `${t.title} — PaperX`;
  $("t-title").textContent = t.title; $("t-desc").textContent = t.desc;
  $("file").accept = t.accept; $("file").multiple = !!t.multiple; $("file").value = "";
  $("drop-hint").textContent = t.hint || (t.accept === PDF ? (t.multiple ? "PDF files" : "One PDF file") : "JPG, PNG, WebP, GIF or BMP");
  $("camBtn").hidden = id !== "scan";
  $("opts").innerHTML = OPTS[id] || ""; $("opts").hidden = !OPTS[id];
  $("run").textContent = t.btn;
  editor.reset();
  $("editor").dataset.mode = id;
  const locked = isLocked(id);
  $("paywall").hidden = !locked; $("workarea").hidden = locked; $("pw-tool").textContent = t.title;
  if (locked) {
    const max = tierOf(id) === "max", maxPrice = CFG.maxPrice || "$7.99", proPrice = CFG.price || "$4.99";
    $("pw-plan").textContent = max ? PLAN.max : PLAN.pro;
    $("pw-text").textContent = !max ? `Unlock all 21 tools with no file limits. Pay ${proPrice} once and use it on up to 5 devices.`
      : licence.isPro() ? `You have PaperX Pro. ${t.title} is one of the Max tools: ${MAX_NAMES}. PaperX Max is a separate one-time purchase of ${maxPrice} and includes everything in Pro.`
      : `PaperX Max includes every Pro tool plus ${MAX_NAMES}. Pay ${maxPrice} once and use it on up to 5 devices.`;
    $("pw-buy").textContent = max ? `Get PaperX Max · ${maxPrice}` : `Get PaperX Pro · ${proPrice}`;
  }
  if (id === "batch") batchSub();
  $("upsell").hidden = true;
  document.querySelectorAll("#toolnav a").forEach(a => a.setAttribute("aria-current", a.dataset.tool === id ? "page" : "false"));
  requestAnimationFrame(centerToolChip);
  status(""); render();
}
/* On phones the tool list is a horizontal strip: scroll the current tool into view without moving the page. */
function centerToolChip() {
  const nav = $("toolnav"), a = nav && nav.querySelector('[aria-current="page"]');
  if (!a || nav.scrollWidth <= nav.clientWidth + 1) return;
  const left = nav.scrollLeft + a.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - a.offsetWidth) / 2;
  nav.scrollTo({ left: Math.max(0, left), behavior: centerToolChip.ready ? "smooth" : "auto" });
  centerToolChip.ready = true;
});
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
  if (state.tool === "compare" && state.items.length > 2) { state.items = state.items.slice(0, 2); status("Compare uses two files. Only the first two were kept."); }
  if (state.tool === "organise" && state.items[0]) await buildThumbs(state.items[0]);
  if (state.tool === "fillforms" && state.items[0]) { status("Reading form…"); await buildFormUI(state.items[0]); }
  if (t.editor && state.items[0]) {
    status("Opening PDF…");
    try { await editor.load(state.items[0].bytes.slice(0)); }
    catch (e) { console.error(e); state.items = []; status("This PDF couldn't be opened.", "err"); render(); return; }
  }
  if (!(state.tool === "compare" && state.items.length === 2 && files.length > 2)) status(rejected ? `${rejected} file(s) skipped: wrong type.` : "");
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
  if (isLocked(t)) throw new Error(`This tool needs ${PLAN[tierOf(t)] || PLAN.pro}.`);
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
    case "compare": return runCompare(items);
    case "fillforms": return runFillForms(first);
    case "flatten": return runFlatten(first);
    case "crop": return runCrop(first);
    case "metadata": return runMetadata(first);
    case "batch": return runBatch(items);
    case "scan": return runScan(items);
    case "watermark": {
      download(await core.addWatermark(PDFLib, copy(first.bytes), {
        text: val("o-text").trim(), size: clamp(val("o-wsize"), 10, 200, 56), opacity: clamp(val("o-op"), 0.05, 1, 0.18), angle: clamp(val("o-ang"), 0, 90, 45)
      }), `${baseName(first.name)}-watermarked.pdf`);
      return "Watermark added.";
    }
  }
}

/* =====================================================================
   PaperX Max tools: Compare, Fill & sign forms, Flatten, Crop, Remove metadata, Batch, Scan
   ===================================================================== */
const MAX_NAMES = "Compare PDFs, Fill & sign forms, Flatten, Crop pages, Remove metadata, Batch processing and Scan to PDF";

async function renderPage(doc, i, scale) {
  const page = await doc.getPage(i), vp1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale });
  const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.floor(vp.width)); cv.height = Math.max(1, Math.floor(vp.height));
  const ctx = cv.getContext("2d", { willReadFrequently: true }); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { cv, ctx, w: vp1.width, h: vp1.height, page };
}
const canvasJpg = async (cv, q = 0.85) => (await new Promise(r => cv.toBlob(r, "image/jpeg", q))).arrayBuffer();

/* ---------- Compare ---------- */
async function pageWords(page) {
  const tc = await page.getTextContent();
  return tc.items.map(i => i.str || "").join(" ").split(/\s+/).filter(Boolean);
}
/* Word-level differences: [{kind:"-"|"+", text}] */
function wordDiff(a, b) {
  const out = [];
  if (a.length * b.length > 4e6) {                       // very long pages: compare word counts instead
    const count = arr => arr.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map());
    const ca = count(a), cb = count(b), rem = [], add = [];
    ca.forEach((n, w) => { if (n > (cb.get(w) || 0)) rem.push(w); });
    cb.forEach((n, w) => { if (n > (ca.get(w) || 0)) add.push(w); });
    if (rem.length) out.push({ kind: "-", text: rem.join(" ") });
    if (add.length) out.push({ kind: "+", text: add.join(" ") });
    return out;
  }
  const n = a.length, m = b.length, dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0, cur = null;
  const push = (kind, w) => { if (cur && cur.kind === kind) cur.words.push(w); else { cur = { kind, words: [w] }; out.push(cur); } };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { i++; j++; cur = null; }
    else if (j >= m || (i < n && dp[i + 1][j] >= dp[i][j + 1])) push("-", a[i++]);
    else push("+", b[j++]);
  }
  return out.map(o => ({ kind: o.kind, text: o.words.join(" ") }));
}
/* Highlights changed areas of B (compared with A) in red. Returns the number of changed cells. */
function highlightDiff(A, B, threshold) {
  const W = B.cv.width, H = B.cv.height, a = document.createElement("canvas"); a.width = W; a.height = H;
  const actx = a.getContext("2d", { willReadFrequently: true }); actx.fillStyle = "#fff"; actx.fillRect(0, 0, W, H); actx.drawImage(A.cv, 0, 0, W, H);
  const da = actx.getImageData(0, 0, W, H).data, db = B.ctx.getImageData(0, 0, W, H).data;
  const S = 8, gw = Math.ceil(W / S), gh = Math.ceil(H / S), hit = new Uint8Array(gw * gh);
  let changed = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 4;
    if (Math.max(Math.abs(da[k] - db[k]), Math.abs(da[k + 1] - db[k + 1]), Math.abs(da[k + 2] - db[k + 2])) > threshold) {
      const c = ((y / S) | 0) * gw + ((x / S) | 0); if (!hit[c]) { hit[c] = 1; changed++; }
    }
  }
  B.ctx.fillStyle = "rgba(239,68,68,0.30)";
  for (let c = 0; c < hit.length; c++) if (hit[c]) B.ctx.fillRect((c % gw) * S, ((c / gw) | 0) * S, S, S);
  a.width = a.height = 0;
  return changed;
}
function labelPage(R, text, rgba) {
  R.ctx.fillStyle = rgba; R.ctx.fillRect(0, 0, R.cv.width, R.cv.height);
  const fs = Math.round(R.cv.width / 28); R.ctx.font = `600 ${fs}px Helvetica, Arial, sans-serif`;
  const tw = R.ctx.measureText(text).width; R.ctx.fillStyle = "rgba(10,10,11,0.85)";
  R.ctx.fillRect(fs * 0.6, fs * 0.6, tw + fs, fs * 1.7); R.ctx.fillStyle = "#fff"; R.ctx.fillText(text, fs * 1.1, fs * 1.85);
}
async function runCompare(items) {
  const [A, B] = items, lib = await getPdfjs(), thr = clamp(val("o-sens"), 4, 120, 24);
  const da = await lib.getDocument({ data: A.bytes.slice(0) }).promise, db = await lib.getDocument({ data: B.bytes.slice(0) }).promise;
  const n = Math.max(da.numPages, db.numPages), pages = [], report = [];
  for (let i = 1; i <= n; i++) {
    status(`Comparing page ${i} of ${n}…`);
    const ra = i <= da.numPages ? await renderPage(da, i, 1.5) : null, rb = i <= db.numPages ? await renderPage(db, i, 1.5) : null;
    let kind = "same", diffs = [];
    if (ra && rb) {
      diffs = wordDiff(await pageWords(ra.page), await pageWords(rb.page));
      const cells = highlightDiff(ra, rb, thr);
      if (cells || diffs.length) kind = "changed";
    } else if (rb) { kind = "added"; labelPage(rb, "Added page", "rgba(34,197,94,0.12)"); }
    else { kind = "removed"; labelPage(ra, "Removed page", "rgba(239,68,68,0.14)"); }
    const R = rb || ra;
    pages.push({ jpg: await canvasJpg(R.cv), width: R.w, height: R.h });
    if (kind !== "same") report.push({ page: i, kind, diffs });
    if (ra) ra.cv.width = ra.cv.height = 0; if (rb) rb.cv.width = rb.cv.height = 0;
  }
  da.destroy(); db.destroy();
  if (!report.length) return "!No differences found. The two PDFs look the same.";
  const cut = s => s.length > 140 ? s.slice(0, 137) + "…" : s;
  const blocks = [
    { type: "heading", level: 1, runs: [{ text: "Comparison report" }] },
    { type: "para", runs: [{ text: "Original: ", bold: true }, { text: A.name }] },
    { type: "para", runs: [{ text: "New version: ", bold: true }, { text: B.name }] },
    { type: "para", runs: [{ text: `Pages compared: ${n}. Pages with changes: ${report.length}.` }] },
    { type: "para", runs: [{ text: "The pages after this report show the new version, with changed areas highlighted in red.", italic: true }] }
  ];
  for (const r of report) {
    blocks.push({ type: "heading", level: 3, runs: [{ text: `Page ${r.page}` + (r.kind === "added" ? " — added" : r.kind === "removed" ? " — removed" : "") }] });
    if (r.kind !== "changed") continue;
    if (!r.diffs.length) { blocks.push({ type: "para", runs: [{ text: "Visual changes only (images, layout or formatting).", italic: true }] }); continue; }
    r.diffs.slice(0, 15).forEach((d, k) => blocks.push({ type: "para", list: { kind: "bullet", index: k + 1, level: 0 }, runs: [
      { text: d.kind === "-" ? "Removed: " : "Added: ", bold: true, color: d.kind === "-" ? [0.75, 0.1, 0.1] : [0.05, 0.45, 0.2] }, { text: "“" + cut(d.text) + "”" }] }));
    if (r.diffs.length > 15) blocks.push({ type: "para", runs: [{ text: `…and ${r.diffs.length - 15} more change(s) on this page.`, italic: true }] });
  }
  const reportPdf = await D.renderBlocks(PDFLib, blocks, { title: "PaperX comparison report" });
  download(await core.mergePdfs(PDFLib, [reportPdf, await core.rasterToPdf(PDFLib, pages)]), `${baseName(B.name)}-comparison.pdf`);
  return `Found changes on ${report.length} of ${n} page(s).`;
}

/* ---------- Fill & sign forms ---------- */
function fieldLabel(f) {
  try { const tu = f.acroField.dict.lookup(PDFLib.PDFName.of("TU")); if (tu && tu.decodeText) { const t = tu.decodeText().trim(); if (t) return t; } } catch {}
  const n = f.getName(), last = n.split(".").pop().replace(/\[\d+\]$/, "").replace(/[_-]+/g, " ").trim();
  return last || n;
}
async function buildFormUI(item) {
  const box = $("ff-fields"); if (!box) return;
  box.innerHTML = ""; state.form = [];
  let doc;
  try { doc = await PDFLib.PDFDocument.load(item.bytes.slice(0)); }
  catch (e) { $("ff-empty").textContent = /encrypt/i.test(e.message) ? "This PDF is password-protected. Unlock it first." : "This PDF couldn't be read."; return; }
  const pageSel = $("o-ffpage"); pageSel.innerHTML = "";
  for (let i = 1; i <= doc.getPageCount(); i++) pageSel.add(new Option("Page " + i, i - 1, false, i === doc.getPageCount()));
  const L = PDFLib;
  for (const f of doc.getForm().getFields()) {
    let type, el;
    if (f instanceof L.PDFTextField) {
      type = "text"; el = document.createElement(f.isMultiline() ? "textarea" : "input");
      if (!f.isMultiline()) el.type = "text"; else el.rows = 2;
      el.value = f.getText() || ""; const ml = f.getMaxLength(); if (ml) el.maxLength = ml;
    } else if (f instanceof L.PDFCheckBox) {
      type = "check"; el = document.createElement("input"); el.type = "checkbox"; el.checked = f.isChecked();
    } else if (f instanceof L.PDFDropdown || f instanceof L.PDFOptionList || f instanceof L.PDFRadioGroup) {
      type = "select"; el = document.createElement("select"); el.add(new Option("—", ""));
      const sel = f.getSelected(), cur = Array.isArray(sel) ? sel[0] : sel;
      f.getOptions().forEach(o => el.add(new Option(o, o, false, o === cur)));
    } else continue;                                    // buttons and signature fields
    const label = fieldLabel(f), wrap = document.createElement("label");
    wrap.className = "field" + (type === "check" ? " check" : "") + (el.tagName === "TEXTAREA" ? " wide" : "");
    if (f.isReadOnly()) el.disabled = true;
    if (type === "check") wrap.append(el, label); else wrap.append(label, el);
    box.appendChild(wrap); state.form.push({ name: f.getName(), type, el, label });
  }
  $("ff-empty").textContent = state.form.length
    ? `${state.form.length} field(s) found. Fill them in, then save.`
    : "This PDF has no fillable fields. You can still add your signature below, or use Edit PDF to type anywhere on the page.";
}
async function runFillForms(first) {
  const doc = await PDFLib.PDFDocument.load(first.bytes.slice(0)), form = doc.getForm();
  const wantSig = $("o-ffsig").checked;
  if (!state.form.length && !wantSig) throw new Error("This PDF has no form fields. Tick “Add my signature” to sign it, or use Edit PDF.");
  let filled = 0;
  for (const f of state.form) {
    if (f.el.disabled) continue;
    const fld = form.getField(f.name);
    try {
      if (f.type === "text") { fld.setText(f.el.value); if (f.el.value) filled++; }
      else if (f.type === "check") { f.el.checked ? fld.check() : fld.uncheck(); if (f.el.checked) filled++; }
      else if (f.el.value) { fld.select(f.el.value); filled++; } else if (fld.clear) fld.clear();
    } catch (e) {
      throw new Error(`“${f.label}”: ` + (/WinAnsi|encode|character/i.test(e.message) ? "some characters aren't supported by this form's font. Use standard Latin letters." : e.message));
    }
  }
  if (wantSig) {
    const sig = await getSignature();
    if (!sig) return "!Signature cancelled. Nothing was saved.";
    const png = await doc.embedPng(await (await fetch(sig.url)).arrayBuffer());
    const page = doc.getPage(Math.min(doc.getPageCount() - 1, +val("o-ffpage") || 0)), { width } = page.getSize();
    const w = Math.min(170, width * 0.35), h = w * sig.h / sig.w, pos = val("o-ffpos");
    page.drawImage(png, { x: pos === "left" ? 40 : pos === "center" ? (width - w) / 2 : width - w - 40, y: 48, width: w, height: h });
  }
  if ($("o-fflock").checked && state.form.length) {
    try { form.flatten(); } catch { throw new Error("This form couldn't be locked. Untick “Lock answers” and try again."); }
  }
  download(await doc.save(), `${baseName(first.name)}-filled.pdf`);
  return [`Filled ${filled} field(s)`, wantSig ? "signed" : "", $("o-fflock").checked && state.form.length ? "answers locked" : ""].filter(Boolean).join(", ") + ".";
}

/* ---------- Flatten ---------- */
async function runFlatten(first) {
  const mode = document.querySelector('input[name="fmode"]:checked').value;
  if (mode === "forms") {
    const doc = await PDFLib.PDFDocument.load(first.bytes.slice(0)), form = doc.getForm(), n = form.getFields().length;
    if (!n) return "!This PDF has no form fields to lock. Choose “Everything” to flatten comments, annotations and layers into the page.";
    form.flatten();
    download(await doc.save(), `${baseName(first.name)}-flattened.pdf`);
    return `Locked ${n} form field(s). The answers can no longer be edited.`;
  }
  const lib = await getPdfjs(), doc = await lib.getDocument({ data: first.bytes.slice(0) }).promise, pages = [], sc = clamp(val("o-fq"), 1.2, 3, 2);
  for (let i = 1; i <= doc.numPages; i++) {
    status(`Flattening page ${i} of ${doc.numPages}…`);
    const r = await renderPage(doc, i, sc); pages.push({ jpg: await canvasJpg(r.cv, 0.88), width: r.w, height: r.h }); r.cv.width = r.cv.height = 0;
  }
  doc.destroy();
  download(await core.rasterToPdf(PDFLib, pages), `${baseName(first.name)}-flattened.pdf`);
  return `Flattened ${pages.length} page(s). Text is no longer selectable; run OCR if you need it searchable.`;
}

/* ---------- Crop ---------- */
async function runCrop(first) {
  const mm = id => clamp(val(id), 0, 500, 0) * 72 / 25.4;
  const t = mm("o-ct"), r = mm("o-cr"), b = mm("o-cb"), l = mm("o-cl");
  if (!t && !r && !b && !l) throw new Error("Enter at least one margin to trim.");
  const doc = await PDFLib.PDFDocument.load(first.bytes.slice(0)), all = doc.getPages();
  const sel = (val("o-cpages") || "").trim() ? core.parseRanges(val("o-cpages"), all.length).flatMap(([a, z]) => Array.from({ length: z - a + 1 }, (_, k) => a - 1 + k)) : all.map((_, i) => i);
  for (const i of new Set(sel)) {
    const p = all[i], box = p.getCropBox(), rot = ((p.getRotation().angle % 360) + 360) % 360;
    // Margins are as you see the page; convert them to the unrotated page.
    const [T, R, B, Lm] = rot === 90 ? [r, b, l, t] : rot === 180 ? [b, l, t, r] : rot === 270 ? [l, t, r, b] : [t, r, b, l];
    const w = box.width - Lm - R, h = box.height - T - B;
    if (w < 36 || h < 36) throw new Error(`Page ${i + 1} would be too small after cropping. Use smaller margins.`);
    p.setMediaBox(box.x + Lm, box.y + B, w, h); p.setCropBox(box.x + Lm, box.y + B, w, h);
  }
  download(await doc.save(), `${baseName(first.name)}-cropped.pdf`);
  return `Cropped ${new Set(sel).size} page(s).`;
}

/* ---------- Remove metadata ---------- */
async function runMetadata(first) {
  const L = PDFLib, doc = await L.PDFDocument.load(first.bytes.slice(0), { updateMetadata: false }), ctx = doc.context, found = [];
  const N = k => L.PDFName.of(k);
  const drop = (dict, k) => { const v = dict.get(N(k)); if (!v) return false; if (v instanceof L.PDFRef) ctx.delete(v); dict.delete(N(k)); return true; };
  const infoRef = ctx.trailerInfo.Info, info = infoRef ? ctx.lookup(infoRef) : null;
  if (info instanceof L.PDFDict) {
    for (const [k, v] of info.entries()) { found.push(k.asString().replace(/^\//, "")); if (v instanceof L.PDFRef) ctx.delete(v); }
    if (infoRef instanceof L.PDFRef) ctx.delete(infoRef);
  }
  ctx.trailerInfo.Info = ctx.register(ctx.obj({}));
  if (drop(doc.catalog, "Metadata")) found.push("XMP metadata");
  if (drop(doc.catalog, "PieceInfo")) found.push("Application data");
  let pageData = 0;
  doc.getPages().forEach(p => ["Metadata", "PieceInfo", "LastModified"].forEach(k => { if (drop(p.node, k)) pageData++; }));
  if (pageData) found.push(`page-level data (${pageData})`);
  if (!found.length) return "!This PDF has no document metadata to remove.";
  download(await doc.save(), `${baseName(first.name)}-clean.pdf`);
  return `Removed: ${found.join(", ")}. Photos inside the PDF may still carry their own camera data.`;
}

/* ---------- Batch ---------- */
function batchSub() {
  const el = $("o-bsub"); if (!el) return;
  const a = val("o-bact");
  el.innerHTML = a === "watermark" ? OPTS.watermark : a === "numbers" ? OPTS.numbers : a === "protect" ? OPTS.protect
    : `<p class="help">Light compression keeps text selectable. Files that can't be made smaller are kept as they are.</p>`;
}
async function runBatch(items) {
  const act = val("o-bact"), out = [], fails = [];
  if (act === "protect") { if (!val("o-pw1")) throw new Error("Enter a password."); if (val("o-pw1") !== val("o-pw2")) throw new Error("The passwords don't match."); }
  for (const [i, it] of items.entries()) {
    status(`Processing ${i + 1} of ${items.length}: ${it.name}…`);
    try {
      let data, suffix;
      if (act === "compress") { data = await core.lightCompress(PDFLib, it.bytes.slice(0)); suffix = "compressed"; if (data.byteLength >= it.size) data = new Uint8Array(it.bytes.slice(0)); }
      else if (act === "watermark") { data = await core.addWatermark(PDFLib, it.bytes.slice(0), { text: (val("o-text") || "").trim(), size: clamp(val("o-wsize"), 10, 200, 56), opacity: clamp(val("o-op"), 0.05, 1, 0.18), angle: clamp(val("o-ang"), 0, 90, 45) }); suffix = "watermarked"; }
      else if (act === "numbers") { data = await core.addPageNumbers(PDFLib, it.bytes.slice(0), { position: val("o-pos"), format: val("o-fmtn"), start: Math.round(clamp(val("o-start"), 1, 99999, 1)), size: clamp(val("o-fsize"), 6, 48, 11) }); suffix = "numbered"; }
      else { data = await encryptPdf(PDFLib, it.bytes.slice(0), { userPassword: val("o-pw1"), perms: { print: $("o-print").checked, copy: $("o-copy").checked, modify: $("o-modify").checked, annotate: $("o-annot").checked } }); suffix = "protected"; }
      out.push({ name: `${baseName(it.name)}-${suffix}.pdf`, data });
    } catch (e) { fails.push(`${it.name} (${e.message})`); }
  }
  if (!out.length) throw new Error("None of the files could be processed: " + fails.join("; "));
  if (out.length === 1) download(out[0].data, out[0].name); else await zipAndDownload(out, `paperx-batch-${act}.zip`);
  return `Processed ${out.length} of ${items.length} file(s).` + (fails.length ? ` Skipped: ${fails.join("; ")}.` : "");
}

/* ---------- Scan to PDF ---------- */
function percentile(hist, total, p) { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * p) return v; } return 255; }
function cleanScan(ctx, W, H, mode) {
  if (mode === "original") return;
  const img = ctx.getImageData(0, 0, W, H), d = img.data, n = W * H, gray = new Uint8ClampedArray(n), hist = new Uint32Array(256);
  for (let i = 0, k = 0; i < n; i++, k += 4) { const g = (d[k] * 0.299 + d[k + 1] * 0.587 + d[k + 2] * 0.114) | 0; gray[i] = g; hist[g]++; }
  const bp = percentile(hist, n, 0.02), wp = Math.max(bp + 30, percentile(hist, n, 0.7)), s = 255 / (wp - bp);
  const lv = v => (v - bp) * s;
  if (mode === "bw") {
    // Bradley adaptive threshold on the levelled grey image
    const G = new Uint8ClampedArray(n); for (let i = 0; i < n; i++) G[i] = lv(gray[i]);
    const ii = new Uint32Array((W + 1) * (H + 1)), S = Math.max(16, (Math.max(W, H) / 16) | 0), half = S >> 1;
    for (let y = 1; y <= H; y++) { let row = 0; for (let x = 1; x <= W; x++) { row += G[(y - 1) * W + x - 1]; ii[y * (W + 1) + x] = ii[(y - 1) * (W + 1) + x] + row; } }
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - half), y1 = Math.min(H, y + half + 1);
      for (let x = 0; x < W; x++) {
        const x0 = Math.max(0, x - half), x1 = Math.min(W, x + half + 1), cnt = (x1 - x0) * (y1 - y0);
        const sum = ii[y1 * (W + 1) + x1] - ii[y0 * (W + 1) + x1] - ii[y1 * (W + 1) + x0] + ii[y0 * (W + 1) + x0];
        const v = G[y * W + x] * cnt <= sum * 0.85 ? 0 : 255, k = (y * W + x) * 4; d[k] = d[k + 1] = d[k + 2] = v;
      }
    }
  } else if (mode === "gray") {
    for (let i = 0, k = 0; i < n; i++, k += 4) d[k] = d[k + 1] = d[k + 2] = lv(gray[i]);
  } else {
    // Colour: level each channel on its own, so tinted paper becomes white (simple white balance)
    const ch = [0, 1, 2].map(c => { const h = new Uint32Array(256); for (let k = c; k < d.length; k += 4) h[d[k]]++; const b0 = percentile(h, n, 0.02); return [b0, 255 / (Math.max(b0 + 30, percentile(h, n, 0.7)) - b0)]; });
    for (let k = 0; k < d.length; k += 4) for (let c = 0; c < 3; c++) d[k + c] = (d[k + c] - ch[c][0]) * ch[c][1];
  }
  ctx.putImageData(img, 0, 0);
}
async function runScan(items) {
  const mode = val("o-sfilter") || "document", images = [];
  for (const [i, it] of items.entries()) {
    status(`Cleaning up page ${i + 1} of ${items.length}…`);
    let bmp;
    try { bmp = await createImageBitmap(it.file); } catch { throw new Error(`${it.name} couldn't be read as an image.`); }
    const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height)), W = Math.round(bmp.width * k), H = Math.round(bmp.height * k);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d", { willReadFrequently: true }); ctx.drawImage(bmp, 0, 0, W, H); bmp.close && bmp.close();
    cleanScan(ctx, W, H, mode);
    images.push({ kind: "jpg", bytes: await canvasJpg(cv, mode === "bw" ? 0.9 : 0.85) }); cv.width = cv.height = 0;
  }
  download(await core.imagesToPdf(PDFLib, images, { pageSize: val("o-ssize") || "a4", margin: 0 }), "paperx-scan.pdf");
  return `Created a ${images.length}-page PDF.`;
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
  const tier = tierOf(id);
  if (tier !== "free") { const l = document.createElement("span"); l.className = "lock" + (tier === "max" ? " max" : ""); l.dataset.tier = tier; l.setAttribute("aria-label", tier === "max" ? " (Max)" : " (Pro)"); l.textContent = tier === "max" ? "Max" : "Pro"; a.appendChild(l); }
  nav.appendChild(a);
});

const drop = $("drop"), input = $("file");
["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => addFiles(e.dataTransfer.files));
drop.addEventListener("click", e => { if (!e.target.closest("label,input,button,a")) input.click(); });
if (matchMedia("(pointer:coarse)").matches) { const s = drop.querySelector("strong"); if (s) s.textContent = "Tap to choose files"; }
input.addEventListener("change", () => { addFiles(input.files); input.value = ""; });
$("camInput").addEventListener("change", ev => { addFiles(ev.target.files); ev.target.value = ""; });
$("opts").addEventListener("change", e => { if (e.target.id === "o-bact") batchSub(); });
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
  const pro = licence.isPro(), max = licence.isMax(), b = $("licBtn"), name = max ? PLAN.max : PLAN.pro;
  b.textContent = pro ? (max ? "✓ Max" : "✓ Pro") : "Enter key"; b.classList.toggle("pro", pro);
  b.setAttribute("aria-label", pro ? `${name} is active. Manage licence` : "Enter licence key");
  document.querySelectorAll("#toolnav .lock").forEach(l => l.hidden = hasTier(l.dataset.tier));
  $("proLine").textContent = `✓ ${name} is active in this browser`;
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
      if (me && !confirm("Remove your PaperX licence from this browser? You can enter your key again later.")) return;
      b.disabled = true;
      try { await licence.removeDevice(d.id); if (me) { showView(); msg("licMsg", "Your licence was removed from this browser."); } else loadDevices(); }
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
    if (r.ok) { $("licKey").value = ""; showView(); msg("devMsg", licence.isMax() ? "✓ PaperX Max unlocked. Every tool is ready." : "✓ PaperX Pro unlocked. All Pro tools are ready.", "ok"); return; }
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
document.querySelectorAll("[data-cfg]").forEach(el => { const v = CFG[el.dataset.cfg]; if (v) el.textContent = v; });

refreshPro();
const fromSuccess = location.hash.startsWith("#key=") ? decodeURIComponent(location.hash.slice(5)) : "";
if (fromSuccess) history.replaceState(null, "", location.pathname + "#merge");
setTool(location.hash.slice(1));
if (fromSuccess && !licence.isPro()) { openLicence(); $("licKey").value = fromSuccess; tryActivate(); }
licence.revalidate().then(r => { if (r && r.ok === false && r.error) { setTool(state.tool); status(ERR[r.error] || "Your licence is no longer active on this browser.", "err"); } });
