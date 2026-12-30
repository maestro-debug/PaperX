(() => {
  const c = window.PAPERX || {};
  const $ = id => document.getElementById(id);

  /* Config wiring */
  document.querySelectorAll("[data-cfg]").forEach(el => { const v = c[el.dataset.cfg]; if (v) el.textContent = v; });
  document.querySelectorAll("[data-mail]").forEach(el => { if (c.supportEmail) { el.href = "mailto:" + c.supportEmail; el.textContent = c.supportEmail; } });
  document.querySelectorAll("[data-app]").forEach(el => { if (c.appUrl) el.href = c.appUrl; });
  if ($("year")) $("year").textContent = new Date().getFullYear();

  /* Paddle checkout */
  const isPlaceholder = v => !v || /REPLACE_ME|PASTE_|x{6,}/i.test(v);
  let paddleReady = false;
  if (window.Paddle && !isPlaceholder(c.paddleToken)) {
    try {
      if (c.paddleEnv === "sandbox") Paddle.Environment.set("sandbox");
      Paddle.Initialize({
        token: c.paddleToken,
        eventCallback: ev => {   // after payment, go to the page that shows the licence key
          if (ev && ev.name === "checkout.completed" && ev.data && ev.data.transaction_id) {
            setTimeout(() => { location.href = "success.html?txn=" + encodeURIComponent(ev.data.transaction_id); }, 1200);
          }
        }
      });
      paddleReady = true;
    } catch (err) { console.error("Paddle failed to initialise:", err); }
  }
  /* data-buy = Pro, data-buy="max" = Max */
  document.querySelectorAll("[data-buy]").forEach(el => {
    el.href = "#";
    el.addEventListener("click", e => {
      e.preventDefault();
      const max = el.dataset.buy === "max", priceId = max ? c.paddleMaxPriceId : c.paddlePriceId;
      if (!paddleReady || isPlaceholder(priceId)) { alert(`Checkout is not configured yet. Add your Paddle token and ${max ? "PaperX Max " : ""}price ID in config.js.`); return; }
      Paddle.Checkout.open({ items: [{ priceId, quantity: 1 }] });
    });
  });

  /* Tool catalogue */
  const icons = {
    merge:'<path d="M4 4h7v7H4zM13 13h7v7h-7zM11 7h4a2 2 0 0 1 2 2v4"/>',
    split:'<path d="M4 4h16v16H4zM12 4v16"/>',
    compress:'<path d="M8 3v5H3M16 3v5h5M8 21v-5H3M16 21v-5h5"/>',
    edit:'<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
    sign:'<path d="M3 17c3-6 5-6 6-3s3 3 5-1 4-2 7 1M3 21h18"/>',
    redact:'<path d="M4 5h16M4 10h6M14 10h6M4 15h16M4 20h10"/><rect x="9" y="8" width="6" height="4"/>',
    lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    rotate:'<path d="M20 12a8 8 0 1 1-3-6.2M20 4v5h-5"/>',
    ocr:'<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8"/>',
    convert:'<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
    image:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16l5-5 5 5 3-3 5 5"/><circle cx="16" cy="9" r="1.5"/>',
    pages:'<path d="M7 3h10v18H7zM10 8h4M10 12h4M10 16h2"/>',
    water:'<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
    compare:'<path d="M4 4h7v16H4zM13 4h7v16h-7M7 9h1M7 13h1M16 9h1M16 13h1"/>',
    form:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16l2 2 4-4"/>',
    flatten:'<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>',
    crop:'<path d="M6 2v16h16M2 6h16v16"/>',
    meta:'<path d="M4 7h16M4 12h10M4 17h7M17 15l4 4M21 15l-4 4"/>',
    batch:'<rect x="7" y="3" width="13" height="15" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/>',
    scan:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11h14V8M10 12h4"/>'
  };
  const tools = [
    ["Merge PDF","Combine several PDFs into one.","merge","organise","merge"],
    ["Split PDF","Extract pages or split into files.","split","organise","split"],
    ["Organise pages","Reorder, rotate or delete pages.","pages","organise","organise"],
    ["Compress","Shrink file size for email and upload.","compress","optimise","compress"],
    ["Edit PDF","Add text, images, white-out and highlights.","edit","edit","edit"],
    ["Sign","Draw or type your signature.","sign","edit","sign"],
    ["Watermark","Stamp text across every page.","water","edit","watermark"],
    ["Page numbers","Number every page.","pages","edit","numbers"],
    ["Redact","Permanently remove sensitive content.","redact","security","redact"],
    ["Protect","Add a password (AES-256).","lock","security","protect"],
    ["Unlock","Remove a password or restrictions.","lock","security","unlock"],
    ["OCR","Make scans and photos searchable.","ocr","optimise","ocr"],
    ["PDF → Word","Editable .docx from any PDF.","convert","convert","pdf2word"],
    ["Word → PDF",".docx and .odt to PDF.","convert","convert","word2pdf"],
    ["PDF → Excel","Tables into a spreadsheet.","convert","convert","pdf2excel"],
    ["Excel → PDF",".xlsx and .csv to PDF.","convert","convert","excel2pdf"],
    ["PDF → PowerPoint","Every page as a slide.","convert","convert","pdf2ppt"],
    ["PowerPoint → PDF",".pptx to PDF.","convert","convert","ppt2pdf"],
    ["Images → PDF","JPG, PNG and more into one PDF.","image","convert","img2pdf"],
    ["PDF → Images","Every page as JPG or PNG.","image","convert","pdf2img"],
    ["Any file → PDF","Text, Markdown, HTML, RTF and more.","convert","convert","any2pdf"],
    ["Compare PDFs","Spot every change between two versions.","compare","optimise","compare"],
    ["Fill & sign forms","Complete PDF forms, sign and lock them.","form","edit","fillforms"],
    ["Flatten PDF","Lock form fields and annotations.","flatten","optimise","flatten"],
    ["Crop pages","Trim margins from any page.","crop","organise","crop"],
    ["Remove metadata","Strip author and edit history.","meta","security","metadata"],
    ["Batch processing","Compress or watermark many files at once.","batch","optimise","batch"],
    ["Scan to PDF","Turn phone photos into a clean PDF.","scan","convert","scan"],
    ["PDF → PDF/A","Archive-ready PDFs.","archive","convert"]
  ];

  const grid = $("tools");
  const render = cat => {
    grid.innerHTML = "";
    tools.filter(t => cat === "all" || t[3] === cat).forEach(([name, desc, ic, cat2, id]) => {
      const d = document.createElement(id ? "a" : "div"); d.className = "tool" + (id ? "" : " soon");
      if (id) d.href = "app.html#" + id;
      d.innerHTML = `<span class="tag"></span><svg viewBox="0 0 24 24" aria-hidden="true">${icons[ic]}</svg><b></b><p></p>`;
      const freeIds = c.freeTools || ["merge","split","organise","img2pdf","pdf2img"];
      const maxIds = c.maxTools || ["compare","fillforms","flatten","crop","metadata","batch","scan"];
      const tier = !id ? "soon" : freeIds.includes(id) ? "free" : maxIds.includes(id) ? "max" : "pro";
      const tag = d.querySelector(".tag"); tag.textContent = { soon: "Max · Soon", free: "Free", pro: "Pro", max: "Max" }[tier];
      if (tier !== "free") tag.classList.add(tier === "soon" ? "max" : tier); d.querySelector("b").textContent = name; d.querySelector("p").textContent = desc;
      grid.appendChild(d);
    });
  };
  if (grid) {
    render("all");
    document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
      document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-pressed", "false"));
      b.setAttribute("aria-pressed", "true"); render(b.dataset.cat);
    }));
  }

  /* Drop zone: suggests tools for the file type (file stays on the device, nothing is uploaded) */
  const drop = $("drop"), input = $("file"), out = $("suggest");
  const suggestFor = name => {
    const ext = (name.split(".").pop() || "").toLowerCase();
    if (ext === "pdf") return ["Edit|edit", "Sign|sign", "Fill & sign forms|fillforms", "Compress|compress", "Merge|merge", "Split|split", "Compare|compare", "Redact|redact", "Protect|protect", "Remove metadata|metadata", "PDF → Word|pdf2word", "PDF → Excel|pdf2excel", "OCR|ocr"];
    if (["docx","odt"].includes(ext)) return ["Word → PDF|word2pdf"];
    if (["xlsx","csv"].includes(ext)) return ["Excel → PDF|excel2pdf"];
    if (ext === "pptx") return ["PowerPoint → PDF|ppt2pdf"];
    if (["doc","xls","ppt"].includes(ext)) return ["Save as .docx, .xlsx or .pptx first"];
    if (["jpg","jpeg","png","webp","gif","bmp"].includes(ext)) return ["Images → PDF|img2pdf", "Scan to PDF|scan", "OCR|ocr"];
    if (["txt","md","markdown","html","htm","rtf","json","xml","log"].includes(ext)) return ["Any file → PDF|any2pdf"];
    return [];
  };
  const show = file => {
    if (!file) return;
    const s = suggestFor(file.name); out.innerHTML = "";
    const lbl = document.createElement("div"); lbl.className = "small"; lbl.style.width = "100%";
    lbl.textContent = s.length ? `“${file.name}” — PaperX can:` : `“${file.name}” isn't a supported type yet.`;
    out.appendChild(lbl);
    s.forEach(t => {
      const [label, id] = t.split("|");
      const el = document.createElement(id ? "a" : "span"); el.textContent = label; if (id) el.href = "app.html#" + id;
      out.appendChild(el);
    });
  };
  if (drop) {
    ["dragenter","dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave","drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", e => show(e.dataTransfer.files[0]));
    input.addEventListener("change", () => show(input.files[0]));
  }
})();
