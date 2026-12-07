import * as pdfjsLib from "./vendor/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;
const worker = new pdfjsLib.PDFWorker({ name: "schwaerzen" }); // ein Worker für alle Dateien

const PREVIEW_SCALE = 150 / 72;   // Koordinaten: Pixel bei 150 dpi
const THUMB_WIDTH = 120;          // Pixelbreite der Seitenvorschau (Canvas)
const SIZE_TOLERANCE = 3;
const STORAGE_KEY = "pdf-schwaerzen.vorlage.v2";
const COLORS = ["#ff6b6b", "#38c6d9", "#f2b84b", "#a98bff", "#4ccf8a", "#ff8fd1", "#7fb2ff", "#ffa36b"];
const FILL_LABEL = { schwarz: "Schwarz", weiss: "Weiß", platzhalter: "Platzhalter" };
const DEFAULT_TEXT = "[entfernt]";

const $ = (id) => document.getElementById(id);
const filesInput = $("files");
const passwordInput = $("password");
const baseCanvas = $("pdfCanvas");
const overlayCanvas = $("overlayCanvas");
const overlay = overlayCanvas.getContext("2d");
const statusBox = $("status");
const logBox = $("log");
const thumbsBox = $("thumbs");

let selectedFiles = [];
let docs = [];           // { file, name, doc, numPages, sizes: {p: {width,height}} }
let pages = [];          // flache Liste aller Seiten: { fi, p }
let cur = -1;            // Index in pages
let regions = [];        // { id, scope:"alle"|"seite", fi?, page, box:[x1,y1,x2,y2], ref:{width,height}, name, fill, text, color, source? }
let selectedId = null;
let nextId = 1;
let busy = false;
let defaults = { scope: "alle", fill: "schwarz" };
let dragStart = null;
let dragBox = null;
let renderToken = 0;
let thumbObserver = null;
const thumbQueue = [];
let thumbRunning = false;

/* =============== Hilfsfunktionen =============== */

function setStatus(message, type = "") {
  statusBox.textContent = message;
  statusBox.className = `status ${type}`.trim();
}
function log(message) {
  logBox.textContent += `${message}\n`;
  logBox.scrollTop = logBox.scrollHeight;
}
function storageGet() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"); } catch { return null; }
}
function storageSet(value) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); return true; } catch { return false; }
}
const sameSize = (a, b) => a && b && Math.abs(a.width - b.width) <= SIZE_TOLERANCE && Math.abs(a.height - b.height) <= SIZE_TOLERANCE;
const isTyping = (el) => el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

function validBox(r) {
  const b = r.box;
  return Array.isArray(b) && b.length === 4 && b.every(Number.isInteger)
    && b[0] >= 0 && b[1] >= 0 && b[2] <= r.ref.width && b[3] <= r.ref.height && b[2] > b[0] && b[3] > b[1];
}

const FILL_ORDER = { weiss: 0, platzhalter: 1, schwarz: 2 };

/** Bereiche, die auf Seite p der Datei fi wirken (Reihenfolge zum Zeichnen: Weiß, Platzhalter, Schwarz). */
function regionsFor(fi, p) {
  return regions.filter((r) => r.page === p && (r.scope === "alle" || r.fi === fi))
    .sort((a, b) => FILL_ORDER[a.fill] - FILL_ORDER[b.fill]);
}

function canProcess() {
  return docs.length > 0 && regions.length > 0 && regions.every(validBox);
}

function setBusy(value) {
  busy = value;
  for (const id of ["loadPreview", "files", "search", "password"]) $(id).disabled = value || (id === "search" && !docs.length);
  updateButtons();
}

function updateButtons() {
  const has = docs.length > 0 && cur >= 0;
  const fi = has ? pages[cur].fi : 0;
  $("prevPage").disabled = busy || !has || cur <= 0;
  $("nextPage").disabled = busy || !has || cur >= pages.length - 1;
  $("prevFile").disabled = busy || !has || (fi === 0 && pages[cur].p === 1);
  $("nextFile").disabled = busy || !has || fi >= docs.length - 1;
  $("nextMarked").disabled = busy || !has || regions.length === 0;
  $("process").disabled = busy || !canProcess();
  $("search").disabled = busy || !docs.length;
  $("saveTemplate").disabled = busy || !regions.some((r) => r.scope === "alle");
  $("loadTemplate").disabled = busy || !has || !storageGet()?.regions?.length;
  $("clearLocal").disabled = busy || !regions.some((r) => r.scope === "seite");
  $("clearAll").disabled = busy || regions.length === 0;
}

async function pageSize(fi, p) {
  const d = docs[fi];
  if (!d.sizes[p]) {
    const page = await d.doc.getPage(p);
    const vp = page.getViewport({ scale: PREVIEW_SCALE });
    d.sizes[p] = { width: Math.ceil(vp.width), height: Math.ceil(vp.height) };
  }
  return d.sizes[p];
}

/* =============== Füllung zeichnen (Vorschau und Ausgabe) =============== */

function paintFill(ctx, x1, y1, x2, y2, fill, text) {
  const w = x2 - x1;
  const h = y2 - y1;
  if (fill === "weiss") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x1, y1, w, h);
    return;
  }
  if (fill === "platzhalter") {
    ctx.fillStyle = "#d5d9df";
    ctx.fillRect(x1, y1, w, h);
    const label = (text || "").trim();
    if (!label) return;
    let size = Math.min(h * 0.62, 64);
    ctx.font = `600 ${size}px Arial, Helvetica, sans-serif`;
    const maxW = w - Math.max(6, h * 0.25);
    while (size > 6 && ctx.measureText(label).width > maxW) {
      size -= 1;
      ctx.font = `600 ${size}px Arial, Helvetica, sans-serif`;
    }
    if (size <= 6) return;
    ctx.fillStyle = "#2b3138";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x1 + w / 2, y1 + h / 2);
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
    return;
  }
  ctx.fillStyle = "#000000";
  ctx.fillRect(x1, y1, w, h);
}

/* =============== Vorschau-Overlay =============== */

function hexToRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function drawOutline(r, boxes, fits) {
  const [x1, y1, x2, y2] = r.box;
  const selected = r.id === selectedId;
  overlay.fillStyle = hexToRgba(fits ? r.color : "#ff3b3b", selected ? 0.28 : 0.15);
  overlay.fillRect(x1, y1, x2 - x1, y2 - y1);
  overlay.strokeStyle = fits ? r.color : "#ff3b3b";
  overlay.lineWidth = selected ? 6 : 4;
  overlay.setLineDash(r.scope === "seite" ? [12, 8] : []);
  overlay.strokeRect(x1 + 2, y1 + 2, x2 - x1 - 4, y2 - y1 - 4);
  overlay.setLineDash([]);
  const label = fits ? r.name : `${r.name} – passt nicht`;
  overlay.font = "bold 20px system-ui, sans-serif";
  const w = overlay.measureText(label).width + 12;
  const h = 24;
  const others = boxes.filter((b) => b !== r.box);
  const hits = (x, y) => others.some((o) => x < o[2] && x + w > o[0] && y < o[3] && y + h > o[1]);
  const fitsCanvas = ([x, y]) => x >= 0 && y >= 0 && x + w <= overlayCanvas.width && y + h <= overlayCanvas.height;
  const cands = [[x1, y1 - h - 2], [x2 + 4, y1], [x1, y2 + 2], [x1 - w - 4, y1], [x1 + 3, y1 + 3]];
  const [lx, ly] = cands.find((c) => fitsCanvas(c) && !hits(...c)) || cands.find(fitsCanvas) || [x1, y1];
  overlay.fillStyle = fits ? r.color : "#ff3b3b";
  overlay.fillRect(lx, ly, w, h);
  overlay.fillStyle = "#000";
  overlay.fillText(label, lx + 6, ly + 18);
}

function drawOverlay() {
  overlay.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  if (cur < 0) return;
  const { fi, p } = pages[cur];
  const size = docs[fi].sizes[p];
  const list = regionsFor(fi, p);
  const boxes = list.map((r) => r.box);
  const result = $("blackPreview").checked;
  for (const r of list) {
    if (!r.box.every(Number.isFinite)) continue;
    const fits = r.scope === "seite" || sameSize(size, r.ref);
    if (result && fits) {
      const sx = overlayCanvas.width / r.ref.width;
      const sy = overlayCanvas.height / r.ref.height;
      paintFill(overlay, r.box[0] * sx, r.box[1] * sy, r.box[2] * sx, r.box[3] * sy, r.fill, r.text);
    } else {
      drawOutline(r, boxes, fits);
    }
  }
  if (dragBox) {
    const [x1, y1, x2, y2] = dragBox;
    overlay.strokeStyle = "#6aa5ff";
    overlay.lineWidth = 4;
    overlay.setLineDash(defaults.scope === "seite" ? [12, 8] : []);
    overlay.strokeRect(x1, y1, x2 - x1, y2 - y1);
    overlay.setLineDash([]);
  }
}

/* =============== Seite anzeigen =============== */

function updatePos() {
  const pos = $("pos");
  if (cur < 0) { pos.innerHTML = "<strong>–</strong><small>&nbsp;</small>"; return; }
  const { fi, p } = pages[cur];
  pos.textContent = "";
  const strong = document.createElement("strong");
  strong.textContent = `Datei ${fi + 1}/${docs.length} · Seite ${p}/${docs[fi].numPages}`;
  const small = document.createElement("small");
  small.textContent = `gesamt ${cur + 1}/${pages.length} · ${docs[fi].name}`;
  small.title = docs[fi].name;
  pos.append(strong, small);
}

async function showPage(i) {
  if (i < 0 || i >= pages.length) return;
  const token = ++renderToken;
  cur = i;
  updatePos();
  markCurrentThumb();
  updateButtons();
  const { fi, p } = pages[i];
  try {
    const page = await docs[fi].doc.getPage(p);
    if (token !== renderToken) return;
    const viewport = page.getViewport({ scale: PREVIEW_SCALE });
    const off = document.createElement("canvas");
    off.width = Math.ceil(viewport.width);
    off.height = Math.ceil(viewport.height);
    const ctx = off.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, off.width, off.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    if (token !== renderToken) return;
    docs[fi].sizes[p] = { width: off.width, height: off.height };
    baseCanvas.width = off.width;
    baseCanvas.height = off.height;
    baseCanvas.getContext("2d").drawImage(off, 0, 0);
    overlayCanvas.width = off.width;
    overlayCanvas.height = off.height;
    $("pageWrap").style.aspectRatio = `${off.width} / ${off.height}`;
    $("pageWrap").style.setProperty("--ar", off.width / off.height);
    $("pageWrap").style.display = "block";
    $("empty").style.display = "none";
    renderLists();
    drawOverlay();
  } catch (error) {
    if (token === renderToken) setStatus(`Seite konnte nicht angezeigt werden: ${error.message}`, "error");
  }
}

function go(delta) { if (!busy && cur >= 0) showPage(Math.max(0, Math.min(pages.length - 1, cur + delta))); }
function goFile(delta) {
  if (busy || cur < 0) return;
  const { fi, p } = pages[cur];
  let target = fi + delta;
  if (delta < 0 && p > 1) target = fi; // erst an den Anfang der aktuellen Datei
  target = Math.max(0, Math.min(docs.length - 1, target));
  showPage(pages.findIndex((x) => x.fi === target));
}
function goPage(fi, p) {
  const i = pages.findIndex((x) => x.fi === fi && x.p === p);
  if (i >= 0) showPage(i);
}

$("prevPage").addEventListener("click", () => go(-1));
$("nextPage").addEventListener("click", () => go(1));
$("prevFile").addEventListener("click", () => goFile(-1));
$("nextFile").addEventListener("click", () => goFile(1));
$("nextMarked").addEventListener("click", () => {
  for (let k = 1; k <= pages.length; k++) {
    const i = (cur + k) % pages.length;
    if (regionsFor(pages[i].fi, pages[i].p).length) { showPage(i); return; }
  }
});

document.addEventListener("keydown", (e) => {
  if (isTyping(document.activeElement) || busy || cur < 0) return;
  if (e.key === "ArrowLeft") { go(-1); e.preventDefault(); }
  else if (e.key === "ArrowRight") { go(1); e.preventDefault(); }
  else if ((e.key === "Delete" || e.key === "Backspace") && selectedId !== null) { deleteRegion(selectedId); e.preventDefault(); }
});

/* =============== Seitenvorschau-Leiste =============== */

function buildThumbs() {
  thumbsBox.textContent = "";
  if (thumbObserver) thumbObserver.disconnect();
  thumbQueue.length = 0;
  thumbObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting && !entry.target.dataset.done) {
        entry.target.dataset.done = "1";
        thumbQueue.push(entry.target);
      }
    }
    runThumbQueue();
  }, { root: thumbsBox, rootMargin: "0px 400px" });

  docs.forEach((d, fi) => {
    const group = document.createElement("div");
    group.className = "tgroup";
    const label = document.createElement("div");
    label.className = "tlabel";
    label.textContent = `${fi + 1} · ${d.name}`;
    label.title = d.name;
    const row = document.createElement("div");
    row.className = "trow";
    for (let p = 1; p <= d.numPages; p++) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "thumb";
      b.dataset.fi = fi;
      b.dataset.p = p;
      b.title = `Datei ${fi + 1}, Seite ${p}`;
      b.innerHTML = `<span class="ph"></span><span class="no">${p}</span><span class="cnt"></span>`;
      b.addEventListener("click", () => goPage(fi, p));
      row.append(b);
      thumbObserver.observe(b);
    }
    group.append(label, row);
    thumbsBox.append(group);
  });
  updateBadges();
}

async function runThumbQueue() {
  if (thumbRunning) return;
  thumbRunning = true;
  try {
    while (thumbQueue.length) {
      const el = thumbQueue.shift();
      const fi = Number(el.dataset.fi);
      const p = Number(el.dataset.p);
      const d = docs[fi];
      if (!d || !el.isConnected) continue;
      try {
        const page = await d.doc.getPage(p);
        const base = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: THUMB_WIDTH / base.width });
        const c = document.createElement("canvas");
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        el.querySelector(".ph")?.replaceWith(c);
      } catch { /* Vorschau ist nur Komfort */ }
    }
  } finally { thumbRunning = false; }
}

function updateBadges() {
  for (const el of thumbsBox.querySelectorAll(".thumb")) {
    const n = regionsFor(Number(el.dataset.fi), Number(el.dataset.p)).length;
    el.classList.toggle("has", n > 0);
    el.querySelector(".cnt").textContent = n || "";
  }
}

function markCurrentThumb() {
  for (const el of thumbsBox.querySelectorAll(".thumb.cur")) el.classList.remove("cur");
  if (cur < 0) return;
  const { fi, p } = pages[cur];
  const el = thumbsBox.querySelector(`.thumb[data-fi="${fi}"][data-p="${p}"]`);
  if (el) {
    el.classList.add("cur");
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/* =============== Bereichslisten =============== */

function regionCard(r) {
  const card = document.createElement("div");
  card.className = `region${r.scope === "seite" ? " local" : ""}${r.id === selectedId ? " sel" : ""}`;
  card.style.setProperty("--c", r.color);
  card.dataset.id = r.id;
  card.addEventListener("pointerdown", () => selectRegion(r.id));

  const head = document.createElement("div");
  head.className = "regionhead";
  const name = document.createElement("input");
  name.type = "text";
  name.value = r.name;
  name.setAttribute("aria-label", "Name des Bereichs (nur zur Übersicht)");
  name.addEventListener("input", () => { r.name = name.value.trim() || "Bereich"; drawOverlay(); });
  const tag = document.createElement("button");
  tag.type = "button";
  tag.className = "pagetag";
  tag.textContent = r.scope === "alle" ? `S. ${r.page}` : `D. ${r.fi + 1} · S. ${r.page}`;
  tag.title = "Zu dieser Seite springen";
  tag.addEventListener("click", () => goPage(r.scope === "alle" ? (cur >= 0 ? pages[cur].fi : 0) : r.fi, r.page));
  const del = document.createElement("button");
  del.type = "button";
  del.className = "ghost";
  del.textContent = "✕";
  del.title = "Bereich löschen";
  del.addEventListener("click", (e) => { e.stopPropagation(); deleteRegion(r.id); });
  head.append(name, tag, del);

  const fillRow = document.createElement("div");
  fillRow.className = "fillrow";
  const sel = document.createElement("select");
  sel.setAttribute("aria-label", "Füllung");
  for (const [value, label] of Object.entries(FILL_LABEL)) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = label;
    sel.append(o);
  }
  sel.value = r.fill;
  const text = document.createElement("input");
  text.type = "text";
  text.value = r.text;
  text.placeholder = "Text im Platzhalter";
  text.setAttribute("aria-label", "Text im Platzhalter");
  text.style.display = r.fill === "platzhalter" ? "" : "none";
  sel.addEventListener("change", () => {
    r.fill = sel.value;
    text.style.display = r.fill === "platzhalter" ? "" : "none";
    drawOverlay();
  });
  text.addEventListener("input", () => { r.text = text.value; drawOverlay(); });
  fillRow.append(sel, text);

  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Koordinaten";
  const grid = document.createElement("div");
  grid.className = "coordgrid";
  ["Links", "Oben", "Rechts", "Unten"].forEach((labelText, i) => {
    const label = document.createElement("label");
    label.textContent = labelText;
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.value = r.box[i];
    input.addEventListener("input", () => {
      r.box[i] = input.value === "" ? NaN : Number(input.value);
      if (!validBox(r)) setStatus(`„${r.name}“: Koordinaten müssen innerhalb der Seite liegen (rechts > links, unten > oben).`, "error");
      else setStatus("Koordinaten übernommen.");
      drawOverlay();
      updateButtons();
    });
    label.append(input);
    grid.append(label);
  });
  details.append(summary, grid);

  card.append(head, fillRow, details);

  if (r.scope === "alle" && cur >= 0) {
    const { fi } = pages[cur];
    const s = docs[fi].sizes[r.page];
    if (r.page > docs[fi].numPages) {
      const w = document.createElement("div");
      w.className = "warnline";
      w.textContent = `⚠ Diese Datei hat keine Seite ${r.page}.`;
      card.append(w);
    } else if (s && !sameSize(s, r.ref)) {
      const w = document.createElement("div");
      w.className = "warnline";
      w.textContent = "⚠ Seitenformat dieser Datei weicht ab – Bereich passt hier nicht.";
      card.append(w);
    }
  }
  return card;
}

function renderLists() {
  const globalList = $("globalList");
  const localList = $("localList");
  globalList.textContent = "";
  localList.textContent = "";
  const globals = regions.filter((r) => r.scope === "alle");
  if (!globals.length) {
    const e = document.createElement("div");
    e.className = "noregions";
    e.textContent = "Keine. Mit „alle Dateien“ ein Rechteck ziehen.";
    globalList.append(e);
  } else for (const r of globals) globalList.append(regionCard(r));

  let locals = [];
  if (cur >= 0) {
    const { fi, p } = pages[cur];
    locals = regions.filter((r) => r.scope === "seite" && r.fi === fi && r.page === p);
  }
  if (!locals.length) {
    const e = document.createElement("div");
    e.className = "noregions";
    e.textContent = "Keine auf dieser Seite.";
    localList.append(e);
  } else for (const r of locals) localList.append(regionCard(r));

  const allLocal = regions.filter((r) => r.scope === "seite");
  const pagesWith = new Set(allLocal.map((r) => `${r.fi}:${r.page}`)).size;
  $("localSummary").textContent = allLocal.length
    ? `Insgesamt ${allLocal.length} Einzelbereich${allLocal.length === 1 ? "" : "e"} auf ${pagesWith} Seite${pagesWith === 1 ? "" : "n"}. Mit „Nächste markierte Seite“ springst du sie der Reihe nach an.`
    : "";
  updateBadges();
  updateButtons();
}

function selectRegion(id) {
  if (selectedId === id) return;
  selectedId = id;
  for (const card of document.querySelectorAll(".region")) card.classList.toggle("sel", Number(card.dataset.id) === id);
  drawOverlay();
}

function deleteRegion(id) {
  regions = regions.filter((r) => r.id !== id);
  if (selectedId === id) selectedId = null;
  renderLists();
  drawOverlay();
  setStatus("Bereich gelöscht.");
}

function makeRegion(props) {
  const r = {
    id: nextId++, fill: defaults.fill, text: DEFAULT_TEXT,
    color: COLORS[(nextId - 2) % COLORS.length], ...props,
  };
  regions.push(r);
  return r;
}

/* =============== Zeichnen mit Maus / Touch =============== */

function pixelPoint(event) {
  const rect = overlayCanvas.getBoundingClientRect();
  return [
    Math.max(0, Math.min(overlayCanvas.width, Math.round((event.clientX - rect.left) * overlayCanvas.width / rect.width))),
    Math.max(0, Math.min(overlayCanvas.height, Math.round((event.clientY - rect.top) * overlayCanvas.height / rect.height))),
  ];
}
const orderedBox = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];

overlayCanvas.addEventListener("pointerdown", (event) => {
  if (busy || cur < 0) return;
  dragStart = pixelPoint(event);
  overlayCanvas.setPointerCapture(event.pointerId);
});
overlayCanvas.addEventListener("pointermove", (event) => {
  if (!dragStart) return;
  dragBox = orderedBox(dragStart, pixelPoint(event));
  drawOverlay();
});
overlayCanvas.addEventListener("pointerup", (event) => {
  if (!dragStart) return;
  const box = orderedBox(dragStart, pixelPoint(event));
  dragStart = null;
  dragBox = null;
  const { fi, p } = pages[cur];
  if (box[2] - box[0] >= 4 && box[3] - box[1] >= 4) {
    const count = regions.filter((r) => r.scope === defaults.scope).length + 1;
    const r = makeRegion({
      scope: defaults.scope, fi: defaults.scope === "seite" ? fi : undefined, page: p, box,
      ref: { ...docs[fi].sizes[p] }, name: defaults.scope === "alle" ? `Bereich ${count}` : `Einzelbereich ${count}`,
    });
    selectedId = r.id;
    renderLists();
    setStatus(r.scope === "alle"
      ? `„${r.name}“ gilt für Seite ${p} in allen Dateien.`
      : `„${r.name}“ gilt nur für Datei ${fi + 1}, Seite ${p}.`);
  } else {
    const hit = regionsFor(fi, p).reverse().find((r) => box[0] >= r.box[0] && box[0] <= r.box[2] && box[1] >= r.box[1] && box[1] <= r.box[3]);
    selectRegion(hit ? hit.id : null);
  }
  drawOverlay();
});
overlayCanvas.addEventListener("pointercancel", () => { dragStart = null; dragBox = null; drawOverlay(); });

for (const b of document.querySelectorAll(".seg button")) {
  b.addEventListener("click", () => {
    defaults.scope = b.dataset.scope;
    for (const x of document.querySelectorAll(".seg button")) x.classList.toggle("on", x === b);
  });
}
$("defaultFill").addEventListener("change", (e) => { defaults.fill = e.target.value; });
$("blackPreview").addEventListener("change", drawOverlay);
$("fitWidth").addEventListener("change", (e) => $("previewArea").classList.toggle("fitw", e.target.checked));

/* =============== Dateien öffnen =============== */

const pdfOptions = (data, password) => ({
  data: new Uint8Array(data), password, worker,
  cMapUrl: new URL("./vendor/cmaps/", import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL("./vendor/standard_fonts/", import.meta.url).href,
  wasmUrl: new URL("./vendor/wasm/", import.meta.url).href,
  isEvalSupported: false,
  enableXfa: false,
});

filesInput.addEventListener("change", () => {
  selectedFiles = [...filesInput.files].filter((file) => file.name.toLowerCase().endsWith(".pdf"));
  $("fileCount").textContent = selectedFiles.length
    ? `${selectedFiles.length} PDF-Datei${selectedFiles.length === 1 ? "" : "en"} ausgewählt – jetzt öffnen.`
    : "Noch keine PDF-Dateien ausgewählt";
});

async function closeAll() {
  renderToken++;
  for (const d of docs) { try { await d.doc.destroy(); } catch { /* egal */ } }
  docs = [];
  pages = [];
  cur = -1;
}

$("loadPreview").addEventListener("click", async () => {
  if (!selectedFiles.length) { setStatus("Bitte zuerst PDF-Dateien auswählen.", "error"); return; }
  setBusy(true);
  logBox.textContent = "";
  const keepGlobals = regions.filter((r) => r.scope === "alle");
  try {
    await closeAll();
    regions = [];
    selectedId = null;
    const password = passwordInput.value;
    let failed = 0;
    for (let i = 0; i < selectedFiles.length; i++) {
      setStatus(`Öffne Datei ${i + 1}/${selectedFiles.length} …`);
      const file = selectedFiles[i];
      try {
        const doc = await pdfjsLib.getDocument(pdfOptions(await file.arrayBuffer(), password)).promise;
        docs.push({ file, name: file.name, doc, numPages: doc.numPages, sizes: {} });
      } catch (error) {
        failed++;
        log(`✗ ${file.name}: ${error?.name === "PasswordException" ? "Kennwort fehlt oder ist falsch" : error.message}`);
      }
    }
    if (!docs.length) throw new Error("Keine Datei ließ sich öffnen.");
    pages = docs.flatMap((d, fi) => Array.from({ length: d.numPages }, (_, k) => ({ fi, p: k + 1 })));
    // Bisherige „alle Dateien“-Bereiche übernehmen, wenn sie zur ersten Datei passen
    let kept = 0;
    for (const r of keepGlobals) {
      if (r.page <= docs[0].numPages && sameSize(await pageSize(0, r.page), r.ref)) { regions.push(r); kept++; }
    }
    buildThumbs();
    await showPage(0);
    renderLists();
    let msg = `${docs.length} Datei${docs.length === 1 ? "" : "en"} mit ${pages.length} Seiten geöffnet.`;
    if (failed) msg += ` ${failed} Datei(en) ließen sich nicht öffnen (siehe unten).`;
    if (kept) msg += ` ${kept} vorhandene Bereiche übernommen.`;
    else if (storageGet()?.regions?.length) msg += " Tipp: „Gemerkte laden“ holt deine gespeicherten Bereiche zurück.";
    setStatus(msg, failed ? "error" : "");
  } catch (error) {
    await closeAll();
    thumbsBox.textContent = "";
    $("pageWrap").style.display = "none";
    $("empty").style.display = "block";
    updatePos();
    renderLists();
    setStatus(`Dateien konnten nicht geöffnet werden: ${error.message}`, "error");
  } finally { setBusy(false); }
});

/* =============== Bereiche merken / löschen =============== */

$("saveTemplate").addEventListener("click", () => {
  const data = {
    saved: new Date().toISOString(),
    regions: regions.filter((r) => r.scope === "alle" && validBox(r))
      .map(({ name, page, box, ref, fill, text }) => ({ name, page, box: box.slice(), ref, fill, text })),
  };
  if (storageSet(data)) setStatus(`${data.regions.length} Bereich(e) für alle Dateien in diesem Browser gemerkt.`, "success");
  else setStatus("Der Browser erlaubt hier kein Speichern (z. B. privater Modus).", "error");
  updateButtons();
});

$("loadTemplate").addEventListener("click", async () => {
  const saved = storageGet();
  if (!saved?.regions?.length || !docs.length) return;
  regions = regions.filter((r) => r.scope !== "alle");
  let taken = 0;
  let skipped = 0;
  for (const item of saved.regions) {
    const page = Number(item.page);
    if (!Number.isInteger(page) || page < 1 || page > docs[0].numPages || !sameSize(await pageSize(0, page), item.ref)) { skipped++; continue; }
    const r = makeRegion({
      scope: "alle", page, box: item.box.map(Number), ref: { ...item.ref },
      name: String(item.name || "Bereich").slice(0, 60),
      fill: FILL_LABEL[item.fill] ? item.fill : "schwarz", text: String(item.text ?? DEFAULT_TEXT).slice(0, 80),
    });
    if (!validBox(r)) { regions.pop(); skipped++; continue; }
    taken++;
  }
  renderLists();
  drawOverlay();
  setStatus(`${taken} gemerkte Bereich(e) geladen${skipped ? `, ${skipped} passten nicht zur ersten Datei` : ""}. Bitte in der Vorschau prüfen.`, skipped ? "error" : "");
});

$("clearLocal").addEventListener("click", () => {
  const n = regions.filter((r) => r.scope === "seite").length;
  if (!window.confirm(`Alle ${n} Einzelbereiche löschen?`)) return;
  regions = regions.filter((r) => r.scope !== "seite");
  selectedId = null;
  renderLists();
  drawOverlay();
  setStatus("Einzelbereiche gelöscht.");
});

$("clearAll").addEventListener("click", () => {
  if (!window.confirm("Wirklich alle Bereiche löschen?")) return;
  regions = [];
  selectedId = null;
  renderLists();
  drawOverlay();
  setStatus("Alle Bereiche gelöscht.");
});

/* =============== Suchbegriffe =============== */

const LETTER = /[\p{L}\p{N}]/u;
const measureCtx = document.createElement("canvas").getContext("2d");

/** Anteil der Textbreite vor Zeichen a und bis Zeichen b (gemessen mit ähnlicher Schrift). */
function widthRatio(str, a, b, family) {
  measureCtx.font = `100px ${family || "sans-serif"}`;
  const full = measureCtx.measureText(str).width;
  if (!full) return [a / str.length, b / str.length];
  const wa = measureCtx.measureText(str.slice(0, a)).width;
  const wb = measureCtx.measureText(str.slice(0, b)).width;
  return [Math.min(wa / full, a / str.length), Math.max(wb / full, b / str.length)];
}

/** Findet Begriffe auf einer Seite und liefert Rechtecke in Vorschau-Pixeln. */
async function findOnPage(page, terms, wholeWords) {
  const vp = page.getViewport({ scale: PREVIEW_SCALE });
  const tc = await page.getTextContent();
  // Kompakte Zeichenkette ohne Leerraum, mit Herkunft jedes Zeichens
  let text = "";
  const origin = [];      // { idx, off }
  const boundary = [];    // true, wenn vor dem Zeichen Leerraum oder ein Elementwechsel lag
  let pendingBoundary = true;
  tc.items.forEach((item, idx) => {
    if (typeof item.str !== "string") return;
    pendingBoundary = true;
    for (let k = 0; k < item.str.length; k++) {
      const ch = item.str[k];
      if (/\s/u.test(ch)) { pendingBoundary = true; continue; }
      const low = ch.toLocaleLowerCase("de");
      for (const c of low) {  // Kleinschreibung kann selten mehrere Zeichen ergeben
        text += c;
        origin.push({ idx, off: k });
        boundary.push(pendingBoundary);
        pendingBoundary = false;
      }
    }
  });
  const hasText = text.length > 0;
  const boxes = [];
  for (const term of terms) {
    let from = 0;
    while (true) {
      const s = text.indexOf(term.key, from);
      if (s < 0) break;
      const e = s + term.key.length;
      from = s + 1;
      if (wholeWords) {
        const okStart = s === 0 || boundary[s] || !LETTER.test(text[s - 1]);
        const okEnd = e === text.length || boundary[e] || !LETTER.test(text[e]);
        if (!okStart || !okEnd) continue;
      }
      // Treffer nach Textelement gruppieren
      const groups = new Map();
      for (let k = s; k < e; k++) {
        const { idx, off } = origin[k];
        const g = groups.get(idx) || { min: off, max: off };
        g.min = Math.min(g.min, off);
        g.max = Math.max(g.max, off);
        groups.set(idx, g);
      }
      for (const [idx, g] of groups) {
        const item = tc.items[idx];
        if (!item.str.length) continue;
        const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
        const fontH = Math.hypot(tx[2], tx[3]) || 10;
        const itemW = (item.width || fontH * 0.5 * item.str.length) * vp.scale;
        const x0 = tx[4];
        const base = tx[5];
        const pad = fontH * 0.3 + 2;   // großzügig: Breiten sind nur geschätzt
        const [r0, r1] = widthRatio(item.str, g.min, g.max + 1, tc.styles[item.fontName]?.fontFamily);
        let x1 = x0 + itemW * r0 - pad;
        let x2 = x0 + itemW * r1 + pad;
        let y1 = base - fontH * 1.05 - 2;
        let y2 = base + fontH * 0.32 + 2;
        x1 = Math.max(0, Math.floor(x1));
        y1 = Math.max(0, Math.floor(y1));
        x2 = Math.min(Math.ceil(vp.width), Math.ceil(x2));
        y2 = Math.min(Math.ceil(vp.height), Math.ceil(y2));
        if (x2 - x1 >= 2 && y2 - y1 >= 2) boxes.push({ term: term.label, box: [x1, y1, x2, y2] });
      }
    }
  }
  // Doppelte oder in anderen Treffern enthaltene Rechtecke entfernen
  const inside = (a, b) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
  const unique = boxes.filter((h, i) => !boxes.some((o, j) => j !== i && inside(h.box, o.box)
    && (!inside(o.box, h.box) || j < i)));
  return { hasText, boxes: unique };
}

$("search").addEventListener("click", async () => {
  const raw = $("terms").value.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  const terms = [...new Set(raw)].map((label) => ({ label, key: label.replace(/\s+/gu, "").toLocaleLowerCase("de") }))
    .filter((t) => t.key.length >= 2);
  if (!terms.length) { setStatus("Bitte mindestens einen Suchbegriff (mind. 2 Zeichen) eingeben.", "error"); return; }
  if (!docs.length) return;
  setBusy(true);
  const before = regions.filter((r) => r.source === "suche").length;
  regions = regions.filter((r) => r.source !== "suche");
  let found = 0;
  const filesHit = new Set();
  const noText = [];
  try {
    for (let fi = 0; fi < docs.length; fi++) {
      let fileHasText = false;
      for (let p = 1; p <= docs[fi].numPages; p++) {
        setStatus(`Suche in Datei ${fi + 1}/${docs.length}, Seite ${p}/${docs[fi].numPages} …`);
        const page = await docs[fi].doc.getPage(p);
        const ref = await pageSize(fi, p);
        const { hasText, boxes } = await findOnPage(page, terms, $("wholeWords").checked);
        fileHasText ||= hasText;
        const covering = regions.filter((r) => r.scope === "alle" && r.page === p && sameSize(ref, r.ref)).map((r) => r.box);
        for (const hit of boxes) {
          const [a, b, c, d] = hit.box;
          if (covering.some((g) => a >= g[0] && b >= g[1] && c <= g[2] && d <= g[3])) continue; // schon abgedeckt
          makeRegion({ scope: "seite", fi, page: p, box: hit.box, ref: { ...ref }, name: `Treffer: ${hit.term}`, source: "suche" });
          found++;
          filesHit.add(fi);
        }
      }
      if (!fileHasText) noText.push(docs[fi].name);
    }
    renderLists();
    drawOverlay();
    let msg = `${found} Fundstelle${found === 1 ? "" : "n"} in ${filesHit.size} Datei${filesHit.size === 1 ? "" : "en"} markiert`;
    if (before) msg += ` (vorherige ${before} Suchtreffer ersetzt)`;
    msg += ". Bitte mit „Nächste markierte Seite“ durchsehen – die Lage ist geschätzt und etwas großzügiger als der Text.";
    if (noText.length) {
      msg += ` ${noText.length} Datei(en) enthalten keinen lesbaren Text (vermutlich Scans) – dort bitte von Hand markieren.`;
      for (const n of noText) log(`⚠ Kein Text gefunden: ${n}`);
    }
    setStatus(msg, noText.length ? "error" : "success");
  } catch (error) {
    setStatus(`Suche abgebrochen: ${error.message}`, "error");
  } finally { setBusy(false); }
});

/* =============== Ausgabe =============== */

function canvasPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Seitenbild konnte nicht erstellt werden")), "image/png");
  });
}

async function processDoc(fi, dpi, index, total) {
  const d = docs[fi];
  // Vorab prüfen: passen alle „alle Dateien“-Bereiche zu dieser Datei?
  for (const r of regions.filter((x) => x.scope === "alle")) {
    if (r.page > d.numPages) throw new Error(`Seite ${r.page} fehlt (Bereich „${r.name}“)`);
    if (!sameSize(await pageSize(fi, r.page), r.ref)) throw new Error(`Seite ${r.page} hat ein anderes Format als die Vorlage (Bereich „${r.name}“)`);
  }
  const output = await window.PDFLib.PDFDocument.create();
  output.setTitle("Geschwärztes Dokument");
  output.setAuthor("");
  output.setSubject("");
  output.setKeywords([]);
  output.setProducer("");
  output.setCreator("");
  for (let p = 1; p <= d.numPages; p++) {
    setStatus(`Datei ${index}/${total}, Seite ${p}/${d.numPages} wird verarbeitet …`);
    const page = await d.doc.getPage(p);
    const scale = dpi / 72;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser konnte keine Bildfläche anlegen");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    for (const r of regionsFor(fi, p)) {
      const sx = canvas.width / r.ref.width;
      const sy = canvas.height / r.ref.height;
      paintFill(ctx, Math.floor(r.box[0] * sx), Math.floor(r.box[1] * sy), Math.ceil(r.box[2] * sx), Math.ceil(r.box[3] * sy), r.fill, r.text);
    }
    const png = await canvasPng(canvas);
    const image = await output.embedPng(new Uint8Array(await png.arrayBuffer()));
    const width = viewport.width / scale;
    const height = viewport.height / scale;
    output.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
    canvas.width = 0;
    canvas.height = 0;
  }
  return output.save({ useObjectStreams: true });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

$("process").addEventListener("click", async () => {
  if (!canProcess() || busy) { setStatus("Bitte mindestens einen gültigen Bereich markieren.", "error"); return; }
  const dpi = Number($("dpi").value);
  if (!Number.isInteger(dpi) || dpi < 100 || dpi > 300) { setStatus("Bitte eine Auflösung zwischen 100 und 300 dpi wählen.", "error"); return; }
  const zip = new window.JSZip();
  let success = 0;
  let errors = 0;
  logBox.textContent = "";
  setBusy(true);
  try {
    for (let fi = 0; fi < docs.length; fi++) {
      const nr = String(fi + 1).padStart(4, "0");
      try {
        zip.file(`geschwaerzt_${nr}.pdf`, await processDoc(fi, dpi, fi + 1, docs.length));
        success++;
        log(`✓ ${nr} ← ${docs[fi].name}`);
      } catch (error) {
        errors++;
        log(`✗ ${docs[fi].name}: ${error.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (success) {
      setStatus("ZIP-Datei wird erstellt …");
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      downloadBlob(blob, "geschwaerzte_pdfs.zip");
      setStatus(`${success} PDF${success === 1 ? "" : "s"} erstellt und heruntergeladen. ${errors ? `${errors} Datei(en) übersprungen – siehe Liste unten.` : "Bitte alle Ergebnisse vor der Weitergabe prüfen."}`, errors ? "error" : "success");
    } else {
      setStatus("Keine PDF konnte verarbeitet werden – siehe Liste unten.", "error");
    }
  } catch (error) {
    setStatus(`Verarbeitung abgebrochen: ${error.message}`, "error");
  } finally {
    passwordInput.value = "";
    setBusy(false);
  }
});

renderLists();
updateButtons();
