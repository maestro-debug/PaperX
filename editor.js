/* PaperX page editor: place text, signatures, images, white-out and highlights on PDF pages.
   Positions are stored as fractions of the page so they survive zoom/resizing. */
export function createEditor({ root, getPdfjs, onChange }) {
  const $ = s => root.querySelector(s);
  const stage = $(".stage"), canvas = $(".stage canvas"), layer = $(".stage .layer");
  const props = $(".props");
  let doc = null, pageIdx = 0, scale = 1, vpW = 1, vpH = 1, els = [], sel = null, uid = 0, renderTask = null;

  const pageSize = () => ({ w: vpW, h: vpH });   // page size at scale 1 (points)
  const changed = () => onChange && onChange();

  async function load(bytes) {
    reset();
    const lib = await getPdfjs();
    doc = await lib.getDocument({ data: bytes }).promise;
    root.hidden = false;
    await show(0);
  }
  function reset() {
    if (doc) doc.destroy();
    doc = null; els = []; sel = null; pageIdx = 0;
    layer.innerHTML = ""; props.hidden = true;
    canvas.width = canvas.height = 0; root.hidden = true; changed();
  }
  async function show(i) {
    if (!doc) return;
    pageIdx = Math.max(0, Math.min(doc.numPages - 1, i));
    const page = await doc.getPage(pageIdx + 1);
    const vp1 = page.getViewport({ scale: 1 });
    vpW = vp1.width; vpH = vp1.height;
    const avail = Math.max(260, stage.parentElement.clientWidth - 2);
    scale = Math.min(1.6, avail / vpW);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale: scale * dpr });
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
    canvas.style.width = Math.floor(vpW * scale) + "px"; canvas.style.height = Math.floor(vpH * scale) + "px";
    stage.style.width = canvas.style.width; stage.style.height = canvas.style.height;
    if (renderTask) { try { renderTask.cancel(); } catch {} }
    renderTask = page.render({ canvasContext: canvas.getContext("2d"), viewport: vp });
    try { await renderTask.promise; } catch (e) { if (e && e.name === "RenderingCancelledException") return; throw e; }
    $(".pg").textContent = `Page ${pageIdx + 1} of ${doc.numPages}`;
    $(".prev").disabled = pageIdx === 0; $(".next").disabled = pageIdx === doc.numPages - 1;
    drawEls();
  }

  /* ---------- Elements ---------- */
  function add(el) {
    el.id = ++uid; el.page = pageIdx;
    els.push(el); select(el); drawEls(); changed();
  }
  function addText() { add({ type: "text", x: 0.1, y: 0.1, w: 0, h: 0, text: "Type here", size: 14, color: "#111111" }); }
  function addBox(kind) {
    add(kind === "white"
      ? { type: "rect", kind, x: 0.3, y: 0.3, w: 0.3, h: 0.05, color: "#ffffff", opacity: 1 }
      : kind === "redact" ? { type: "rect", kind, x: 0.3, y: 0.3, w: 0.3, h: 0.03, color: "#000000", opacity: 1 }
      : { type: "rect", kind, x: 0.3, y: 0.3, w: 0.3, h: 0.025, color: "#ffeb3b", opacity: 0.4 });
  }
  function addImage(dataUrl, natW, natH, kind = "image") {
    const w = kind === "sig" ? 0.3 : 0.4;
    const h = w * vpW * (natH / natW) / vpH;
    add({ type: "image", kind, x: 0.5 - w / 2, y: 0.6, w, h: Math.min(h, 0.8), src: dataUrl, ratio: natH / natW });
  }
  function remove(el) { els = els.filter(e => e !== el); if (sel === el) select(null); drawEls(); changed(); }
  function select(el) { sel = el; drawProps(); layer.querySelectorAll(".el").forEach(d => d.classList.toggle("sel", +d.dataset.id === (el && el.id))); }

  function drawEls() {
    layer.innerHTML = "";
    const W = vpW * scale, H = vpH * scale;
    els.filter(e => e.page === pageIdx).forEach(e => {
      const d = document.createElement("div");
      d.className = "el el-" + (e.kind || e.type) + (e === sel ? " sel" : "");
      d.dataset.id = e.id; d.tabIndex = 0;
      d.style.left = e.x * W + "px"; d.style.top = e.y * H + "px";
      if (e.type === "text") {
        d.style.fontSize = e.size * scale + "px"; d.style.color = e.color; d.textContent = e.text;
      } else {
        d.style.width = e.w * W + "px"; d.style.height = e.h * H + "px";
        if (e.type === "rect") { d.style.background = e.color; d.style.opacity = e.kind === "highlight" ? e.opacity : 1; }
        else { const im = document.createElement("img"); im.src = e.src; im.alt = ""; im.draggable = false; d.appendChild(im); }
        const hdl = document.createElement("span"); hdl.className = "handle"; hdl.setAttribute("aria-hidden", "true"); d.appendChild(hdl);
      }
      d.addEventListener("pointerdown", ev => startDrag(ev, e, d, ev.target.classList.contains("handle")));
      d.addEventListener("keydown", ev => {
        if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); remove(e); }
        const step = ev.shiftKey ? 0.02 : 0.005, k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
        if (k) { ev.preventDefault(); e.x = clamp01(e.x + k[0]); e.y = clamp01(e.y + k[1]); drawEls(); layer.querySelector(`[data-id="${e.id}"]`)?.focus(); }
      });
      layer.appendChild(d);
    });
  }
  const clamp01 = v => Math.max(0, Math.min(0.98, v));

  function startDrag(ev, e, d, resizing) {
    ev.preventDefault(); ev.stopPropagation(); select(e);
    d.setPointerCapture(ev.pointerId);
    const W = vpW * scale, H = vpH * scale, sx = ev.clientX, sy = ev.clientY, ox = e.x, oy = e.y, ow = e.w, oh = e.h;
    const move = m => {
      const dx = (m.clientX - sx) / W, dy = (m.clientY - sy) / H;
      if (resizing) {
        e.w = Math.max(0.02, Math.min(1 - e.x, ow + dx));
        e.h = e.ratio ? e.w * W * e.ratio / H : Math.max(0.008, Math.min(1 - e.y, oh + dy));
        d.style.width = e.w * W + "px"; d.style.height = e.h * H + "px";
      } else {
        e.x = clamp01(ox + dx); e.y = clamp01(oy + dy);
        d.style.left = e.x * W + "px"; d.style.top = e.y * H + "px";
      }
    };
    const up = () => { d.removeEventListener("pointermove", move); d.removeEventListener("pointerup", up); d.removeEventListener("pointercancel", up); };
    d.addEventListener("pointermove", move); d.addEventListener("pointerup", up); d.addEventListener("pointercancel", up);
  }

  /* ---------- Properties panel ---------- */
  function drawProps() {
    props.innerHTML = ""; props.hidden = !sel;
    if (!sel) return;
    const e = sel;
    const field = (label, input) => { const l = document.createElement("label"); l.className = "field"; l.append(label, input); props.appendChild(l); return input; };
    if (e.type === "text") {
      const ta = document.createElement("textarea"); ta.rows = 2; ta.value = e.text;
      ta.addEventListener("input", () => { e.text = ta.value; drawEls(); });
      field("Text", ta).parentElement.classList.add("wide");
      const sz = document.createElement("input"); sz.type = "number"; sz.min = 6; sz.max = 96; sz.value = e.size;
      sz.addEventListener("input", () => { const v = parseFloat(sz.value); if (v >= 6 && v <= 96) { e.size = v; drawEls(); } });
      field("Size", sz);
    }
    if (e.type === "text" || e.kind === "highlight") {
      const c = document.createElement("input"); c.type = "color"; c.value = e.color;
      c.addEventListener("input", () => { e.color = c.value; drawEls(); });
      field("Colour", c);
    }
    const del = document.createElement("button"); del.type = "button"; del.className = "btn ghost"; del.textContent = "Delete";
    del.addEventListener("click", () => remove(e)); props.appendChild(del);
  }

  /* ---------- Export to PDF coordinates ---------- */
  const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  async function dataUrlToBytes(u) { return new Uint8Array(await (await fetch(u)).arrayBuffer()); }
  async function exportEdits() {
    const out = [];
    for (const e of els) {
      const page = await doc.getPage(e.page + 1);
      const vp = page.getViewport({ scale: 1 });
      const P = (fx, fy) => vp.convertToPdfPoint(fx * vp.width, fy * vp.height);
      if (e.type === "text") {
        const [x, y] = P(e.x, e.y + (e.size * 0.92) / vp.height);
        out.push({ page: e.page, type: "text", x, y, size: e.size, lines: e.text.split("\n"), color: hexToRgb(e.color) });
      } else {
        const [x1, y1] = P(e.x, e.y + e.h), [x2, y2] = P(e.x + e.w, e.y);
        const box = { page: e.page, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
        if (e.type === "rect") out.push({ ...box, type: "rect", color: hexToRgb(e.color), opacity: e.opacity });
        else out.push({ ...box, type: "image", png: await dataUrlToBytes(e.src) });
      }
    }
    return out;
  }

  /* Fractions (top-left origin) for boxes of one kind, e.g. redactions */
  function exportBoxes(kind) { return els.filter(e => e.kind === kind).map(e => ({ page: e.page, x: e.x, y: e.y, w: e.w, h: e.h })); }

  /* Find text on every page and add redaction boxes over each match */
  async function markText(term) {
    if (!doc) return 0;
    const lib = await getPdfjs(); let n = 0;
    for (let p = 0; p < doc.numPages; p++) {
      for (const b of await findTextBoxes(lib, await doc.getPage(p + 1), term)) {
        els.push({ id: ++uid, page: p, type: "rect", kind: "redact", color: "#000000", opacity: 1, ...b }); n++;
      }
    }
    drawEls(); changed();
    return n;
  }

  /* ---------- Toolbar wiring ---------- */
  $(".add-redact").addEventListener("click", () => addBox("redact"));
  $(".prev").addEventListener("click", () => show(pageIdx - 1));
  $(".next").addEventListener("click", () => show(pageIdx + 1));
  $(".add-text").addEventListener("click", addText);
  $(".add-white").addEventListener("click", () => addBox("white"));
  $(".add-hl").addEventListener("click", () => addBox("highlight"));
  stage.addEventListener("pointerdown", ev => { if (ev.target === canvas || ev.target === layer) select(null); });
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => doc && show(pageIdx), 200); });

  async function exportEditsSafe() { return exportEdits(); }
  return { load, reset, addImage, count: () => els.length, exportEdits: exportEditsSafe, exportBoxes, markText, hasDoc: () => !!doc };
}

/* ---------- Helpers shared with the app ---------- */

/* Convert any image file to a PNG data URL (max 2000 px on the long side). */
export async function imageFileToPng(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  return { url: cv.toDataURL("image/png"), w: cv.width, h: cv.height };
}

/* Signature pad inside a <dialog>. Resolves with {url,w,h} or null. */
export function signaturePad(dlg) {
  const cv = dlg.querySelector("canvas"), ctx = cv.getContext("2d");
  const typed = dlg.querySelector(".sig-type input"), tabs = dlg.querySelectorAll("[data-tab]");
  let mode = "draw", drawing = false, inked = false, color = "#111111";
  const W = 900, H = 300; cv.width = W; cv.height = H;
  const clear = () => { ctx.clearRect(0, 0, W, H); inked = false; };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  cv.addEventListener("pointerdown", e => { if (mode !== "draw") return; drawing = true; cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); });
  cv.addEventListener("pointermove", e => { if (!drawing) return; ctx.lineTo(...pos(e)); ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineCap = ctx.lineJoin = "round"; ctx.stroke(); inked = true; });
  ["pointerup", "pointercancel"].forEach(t => cv.addEventListener(t, () => drawing = false));
  const drawTyped = () => {
    clear(); const t = typed.value.trim(); if (!t) return;
    let size = 130; ctx.fillStyle = color; ctx.textBaseline = "middle";
    do { ctx.font = `${size}px "Segoe Script","Brush Script MT","Snell Roundhand","Apple Chancery",cursive`; size -= 6; } while (ctx.measureText(t).width > W - 40 && size > 30);
    ctx.fillText(t, 20, H / 2); inked = true;
  };
  typed.addEventListener("input", drawTyped);
  tabs.forEach(b => b.addEventListener("click", () => {
    mode = b.dataset.tab; tabs.forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    dlg.querySelector(".sig-type").hidden = mode !== "type"; clear(); if (mode === "type") { drawTyped(); typed.focus(); }
  }));
  dlg.querySelectorAll("[data-ink]").forEach(b => b.addEventListener("click", () => { color = b.dataset.ink; mode === "type" ? drawTyped() : clear(); }));
  dlg.querySelector(".sig-clear").addEventListener("click", () => { clear(); if (mode === "type") typed.value = ""; });

  function trim() {
    const d = ctx.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 <= x0 || y1 <= y0) return null;
    const pad = 6, w = x1 - x0 + pad * 2, h = y1 - y0 + pad * 2, out = document.createElement("canvas");
    out.width = w; out.height = h; out.getContext("2d").drawImage(cv, x0 - pad, y0 - pad, w, h, 0, 0, w, h);
    return { url: out.toDataURL("image/png"), w, h };
  }
  return () => new Promise(resolve => {
    clear(); typed.value = ""; dlg.showModal();
    const done = dlg.querySelector(".sig-done"), cancel = dlg.querySelector(".sig-cancel");
    const finish = r => { done.onclick = cancel.onclick = dlg.oncancel = null; dlg.close(); resolve(r); };
    done.onclick = () => { if (!inked) return; finish(trim()); };
    cancel.onclick = () => finish(null);
    dlg.oncancel = () => finish(null);
  });
}

/* Boxes (fractions of the page, top-left origin) covering every match of `term` on a pdf.js page.
   Matches can span several text items on the same line. */
export async function findTextBoxes(lib, page, term) {
  term = (term || "").trim().toLowerCase().replace(/\s+/g, " "); if (!term) return [];
  const vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent(), lines = [];
  for (const it of tc.items) {
    if (!it.str) continue;
    const tx = lib.Util.transform(vp.transform, it.transform), fh = Math.hypot(tx[2], tx[3]) || 10;
    const w = (it.width || 0) * vp.scale, it2 = { str: it.str, x: tx[4], y: tx[5], w, fh };
    let ln = lines.find(l => Math.abs(l.y - it2.y) < Math.max(1.5, Math.min(l.fh, fh) * 0.5));
    if (!ln) { ln = { y: it2.y, fh, items: [] }; lines.push(ln); }
    ln.items.push(it2); ln.fh = Math.max(ln.fh, fh);
  }
  const out = [];
  for (const ln of lines) {
    ln.items.sort((a, b) => a.x - b.x);
    let str = "", x0 = [], x1 = [], end = null;
    for (const it of ln.items) {
      if (end !== null && it.x - end > it.fh * 0.15 && !/\s$/.test(str) && !/^\s/.test(it.str)) { str += " "; x0.push(end); x1.push(it.x); }
      const L = it.str.length;
      for (let k = 0; k < L; k++) { str += it.str[k]; x0.push(it.x + it.w * k / L); x1.push(it.x + it.w * (k + 1) / L); }
      end = it.x + it.w;
    }
    // collapse whitespace while keeping the index map
    let norm = "", map = [];
    for (let i = 0; i < str.length; i++) { const ch = /\s/.test(str[i]) ? " " : str[i].toLowerCase(); if (ch === " " && norm.endsWith(" ")) continue; norm += ch; map.push(i); }
    let idx = norm.indexOf(term);
    while (idx >= 0) {
      const a = map[idx], b = map[idx + term.length - 1];
      const left = x0[a] - 1, right = x1[b] + 1, top = ln.y - ln.fh * 0.9, h = ln.fh * 1.15;
      out.push({ x: Math.max(0, left / vp.width), y: Math.max(0, top / vp.height), w: (right - left) / vp.width, h: h / vp.height });
      idx = norm.indexOf(term, idx + term.length);
    }
  }
  return out;
}
