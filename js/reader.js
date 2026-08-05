// Book reader with Drawboard-style annotation.
//
// - The PDF is supplied by the user and cached in IndexedDB (never committed).
// - Pages render lazily (IntersectionObserver) into <canvas>, with a second
//   overlay canvas per page for annotations.
// - Annotations are stored as *vector* strokes in normalised (0..1) coordinates
//   keyed by PDF page, so they persist and scale to any zoom / screen.

import { state } from "./state.js";
import { load as loadLS, save as saveLS, saveBlob, loadBlob } from "./storage.js";

const PDF_KEY = "book.pdf";
// If the book is committed to the repo at this path it loads automatically on
// every device; otherwise the reader falls back to the manual file picker.
const BUNDLED_PDF = "Colloquial%20Tamil.pdf";
const CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build";

let pdfjs = null;
async function getPdfjs() {
  if (!pdfjs) {
    pdfjs = await import(`${CDN}/pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${CDN}/pdf.worker.min.mjs`;
  }
  return pdfjs;
}

// ---- annotation persistence -------------------------------------------------

// All annotations live under one key — `{ [page]: { strokes, texts } }` — so the
// whole set is a single blob that Backup and Cloud sync can carry.
const ANN_KEY = "annotations";
function getAnnotations(page) {
  return loadLS(ANN_KEY, {})[page] || { strokes: [], texts: [] };
}
function setAnnotations(page, data) {
  const all = loadLS(ANN_KEY, {});
  // Stamp the write time so cloud sync can resolve pages by last-write-wins —
  // this is what lets a deletion (a smaller set) beat a stale remote copy.
  data._updatedAt = Date.now();
  all[page] = data;
  saveLS(ANN_KEY, all);
}

// ---- tool state (shared across pages) --------------------------------------

const tool = {
  mode: "cursor", // cursor | pen | highlighter | eraser | text
  color: "#c2402d",
  size: 3,
};

const PALETTE = ["#c2402d", "#d9a441", "#3f7d4f", "#2f6f97", "#2e2a24", "#ffffff"];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---- undo / redo (global, across pages) ------------------------------------

const history = { undo: [], redo: [] }; // [ { page, snap: JSON } ]

function pushUndo(page) {
  history.undo.push({ page, snap: JSON.stringify(getAnnotations(page)) });
  if (history.undo.length > 100) history.undo.shift();
  history.redo = [];
  updateUndoButtons();
}

function redrawPage(page) {
  const shell = document.querySelector(`.page-shell[data-page="${page}"]`);
  const overlay = shell?.querySelector(".page-overlay");
  const textLayer = shell?.querySelector(".page-texts");
  if (overlay) drawOverlay(overlay, page);
  if (overlay && textLayer) renderTexts(textLayer, overlay, page);
}

function step(from, to) {
  const e = from.pop();
  if (!e) return;
  to.push({ page: e.page, snap: JSON.stringify(getAnnotations(e.page)) });
  setAnnotations(e.page, JSON.parse(e.snap));
  redrawPage(e.page);
  // bring the affected page into view so the change is visible
  document.querySelector(`.page-shell[data-page="${e.page}"]`)?.scrollIntoView({ block: "nearest" });
  updateUndoButtons();
}
const undo = () => step(history.undo, history.redo);
const redo = () => step(history.redo, history.undo);

function updateUndoButtons() {
  const ub = document.querySelector(".undo-btn");
  const rb = document.querySelector(".redo-btn");
  if (ub) ub.disabled = !history.undo.length;
  if (rb) rb.disabled = !history.redo.length;
}

// ---- find in book ----------------------------------------------------------

const findState = { query: "", pageText: null, matches: [], current: -1 };

// The PDF text stream uses the book's special transliteration glyphs. Fold both the
// index and the query to plain ASCII so "vaṇakkam" / "vanakkam" / raw "va=akkam" all match.
const GLYPH_ASCII = { "=": "n", "∂": "d", "†": "t", "Ω": "l", "ß": "s", "": "l" };
function fold(s) {
  let out = "";
  for (const ch of s || "") out += GLYPH_ASCII[ch] ?? ch;
  // Drop all spaces/punctuation: the PDF fragments words (and splits special
  // glyphs into their own items), so a space-preserving fold would break matches.
  return out.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
}

// Lazily index every page's plain text (cached) for full-document search.
// Pages are fetched in small parallel batches to keep it reasonably fast.
async function buildFindIndex(pdf, onProgress) {
  if (findState.pageText) return;
  const arr = [];
  const total = pdf.numPages;
  const BATCH = 10;
  for (let n = 1; n <= total; n += BATCH) {
    const jobs = [];
    for (let k = n; k < Math.min(n + BATCH, total + 1); k++) {
      jobs.push(
        pdf.getPage(k)
          .then((p) => p.getTextContent())
          .then((tc) => { arr[k] = fold(tc.items.map((i) => i.str).join(" ")); })
          .catch(() => { arr[k] = ""; })
      );
    }
    await Promise.all(jobs);
    onProgress?.(Math.min(n + BATCH - 1, total), total);
  }
  findState.pageText = arr;
}

// Highlight text-layer spans that contain the (already-folded) query on one page.
function highlightFind(container, query) {
  const q = query || "";
  container.querySelectorAll("span").forEach((s) => {
    s.classList.toggle("find-hit", !!q && fold(s.textContent).includes(q));
  });
}

function computeMatches() {
  findState.matches = [];
  const q = findState.query;
  if (!q || !findState.pageText) return;
  findState.pageText.forEach((txt, page) => {
    if (!txt) return;
    let idx = txt.indexOf(q);
    while (idx !== -1) {
      findState.matches.push(page);
      idx = txt.indexOf(q, idx + q.length);
    }
  });
}

// Resolve the PDF bytes: a user-picked copy (IndexedDB) takes precedence, then a
// copy bundled in the repo, else null (show the picker).
async function loadPdfData() {
  const blob = await loadBlob(PDF_KEY);
  if (blob) return new Uint8Array(await blob.arrayBuffer());
  try {
    const res = await fetch(BUNDLED_PDF);
    if (res.ok) {
      const buf = await res.arrayBuffer();
      const head = new Uint8Array(buf, 0, 5);
      if (String.fromCharCode(...head).startsWith("%PDF")) return new Uint8Array(buf);
    }
  } catch {
    /* no bundled PDF — fall through to the picker */
  }
  return null;
}

// ---- main render ------------------------------------------------------------

export async function renderReader(root, { jumpTo } = {}) {
  teardownReader?.(); // tear down any previous reader session first

  // A different PDF may be loaded below — never search the old book's index.
  findState.query = "";
  findState.pageText = null;
  findState.matches = [];
  findState.current = -1;

  // If the user navigates away during one of the slow awaits below, the resumed
  // render must not clobber the new view.
  const leftReader = () => !location.hash.startsWith("#/read");

  // Paint a loading state immediately — resolving the PDF bytes, importing pdf.js
  // from the CDN, and parsing the document all happen below and can take a moment
  // on first open, during which the previous view would otherwise linger.
  renderReaderLoading(root);

  const data = await loadPdfData();
  if (leftReader()) return;
  if (!data) return renderLoadPrompt(root, () => renderReader(root, { jumpTo }));

  // Load pdf.js + parse the document while the spinner is still up, so the built
  // reader appears in one step rather than an empty toolbar filling in.
  const lib = await getPdfjs();
  if (leftReader()) return;
  let pdf;
  try {
    pdf = await lib.getDocument({ data }).promise;
  } catch {
    // Corrupt/unreadable PDF — fall back to the picker instead of spinning forever.
    if (leftReader()) return;
    return renderLoadPrompt(root, () => renderReader(root, { jumpTo }));
  }
  if (leftReader()) return pdf.destroy();

  history.undo = []; // fresh undo history per reader session
  history.redo = [];

  root.innerHTML = `
    <div class="reader">
      <aside class="reader-nav">
        <div class="reader-nav-head">Lessons</div>
        <ul class="lesson-jump"></ul>
        <div class="reader-nav-head">Reference</div>
        <ul class="lesson-jump ref"></ul>
      </aside>

      <div class="reader-main">
        <div class="reader-toolbar">
          <button class="tool-toggle-nav ghost" title="Lessons">☰</button>
          <div class="tool-group">
            ${toolBtn("cursor", "⤢", "Pan / select")}
            ${toolBtn("pen", "✎", "Pen")}
            ${toolBtn("highlighter", "▬", "Highlighter")}
            ${toolBtn("eraser", "⌫", "Eraser (rubber) — drag over a stroke to remove it")}
            ${toolBtn("text", "T", "Text note")}
          </div>
          <div class="tool-group">
            <button class="tool undo-btn" title="Undo (Ctrl/⌘+Z)" disabled>↶</button>
            <button class="tool redo-btn" title="Redo (Ctrl/⌘+Shift+Z)" disabled>↷</button>
          </div>
          <div class="tool-group palette">
            ${PALETTE.map((c) => `<button class="swatch" data-color="${c}" style="--sw:${c}" aria-label="Colour ${c}"></button>`).join("")}
          </div>
          <div class="tool-group">
            <input type="range" class="size-range" min="1" max="14" value="${tool.size}" title="Brush size" aria-label="Brush size" />
          </div>
          <div class="tool-group right">
            <span class="page-indicator">–</span>
            <button class="ghost answers-btn" title="Show the answer key for this unit">🔑 Answers</button>
            <button class="ghost clear-page" title="Clear annotations on this page">Clear</button>
            <button class="ghost change-pdf" title="Load a different PDF">PDF</button>
          </div>
        </div>
        <div class="answers-panel" hidden>
          <div class="answers-head">
            <span class="answers-title">Answers</span>
            <button class="ghost small answers-close" title="Close" aria-label="Close">✕</button>
          </div>
          <div class="answers-body"></div>
        </div>
        <div class="find-bar" hidden>
          <input class="find-input" type="search" placeholder="Find in book…" aria-label="Find in book" />
          <span class="find-count">0 / 0</span>
          <button class="ghost small find-prev" title="Previous (Shift+Enter)" aria-label="Previous">↑</button>
          <button class="ghost small find-next" title="Next (Enter)" aria-label="Next">↓</button>
          <button class="ghost small find-close" title="Close (Esc)" aria-label="Close">✕</button>
        </div>
        <div class="pages" tabindex="0"></div>
      </div>
    </div>`;

  buildNav(root, jumpTo);
  wireToolbar(root);

  const pagesEl = root.querySelector(".pages");

  const total = pdf.numPages;
  const pageEls = [];
  const rendered = new Set();

  // Build placeholder shells so the scroll height is roughly correct.
  for (let n = 1; n <= total; n++) {
    const shell = document.createElement("div");
    shell.className = "page-shell";
    shell.dataset.page = n;
    shell.style.aspectRatio = "396 / 612";
    shell.innerHTML = `<div class="page-loading">${n}</div>`;
    pagesEl.appendChild(shell);
    pageEls.push(shell);
  }

  const indicator = root.querySelector(".page-indicator");

  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const n = Number(e.target.dataset.page);
        if (e.isIntersecting) {
          if (!rendered.has(n)) {
            rendered.add(n);
            renderPage(pdf, e.target, n);
          }
          root._currentPage = n;
          indicator.textContent = `Page ${n} / ${total}`;
          updateUndoButtons();
          root._answersSync?.();
        }
      }
    },
    { root: pagesEl, rootMargin: "600px 0px" }
  );
  pageEls.forEach((el) => io.observe(el));

  // Jump to a lesson's starting page.
  const goto = (n) => {
    const el = pageEls[n - 1];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  root._gotoPage = goto;
  if (jumpTo) requestAnimationFrame(() => goto(jumpTo));

  root.querySelector(".clear-page").onclick = () => {
    const n = root._currentPage;
    if (!n || !confirm(`Clear all annotations on page ${n}?`)) return;
    pushUndo(n);
    setAnnotations(n, { strokes: [], texts: [] });
    redrawPage(n);
  };

  root.querySelector(".undo-btn").onclick = undo;
  root.querySelector(".redo-btn").onclick = redo;

  wireAnswers(root);

  // ---- find in book ----
  const findBar = root.querySelector(".find-bar");
  const findInput = root.querySelector(".find-input");
  const findCount = root.querySelector(".find-count");
  const setCount = () => {
    findCount.textContent = findState.matches.length
      ? `${findState.current + 1} / ${findState.matches.length}`
      : findState.query
      ? "no matches"
      : "0 / 0";
  };
  const doFind = () => {
    findState.query = fold(findInput.value);
    computeMatches();
    document.querySelectorAll(".page-pdftext").forEach((c) => highlightFind(c, findState.query));
    findState.current = findState.matches.length ? 0 : -1;
    setCount();
    if (findState.current >= 0) goto(findState.matches[0]);
  };
  const stepFind = (d) => {
    if (!findState.matches.length) return;
    findState.current = (findState.current + d + findState.matches.length) % findState.matches.length;
    setCount();
    goto(findState.matches[findState.current]);
  };
  const closeFind = () => {
    findBar.hidden = true;
    findState.query = "";
    findState.matches = [];
    document.querySelectorAll(".page-pdftext").forEach((c) => highlightFind(c, ""));
  };
  const openFind = async () => {
    findBar.hidden = false;
    findInput.focus();
    findInput.select();
    if (!findState.pageText) {
      await buildFindIndex(pdf, (n, total) => {
        findCount.textContent = `indexing ${Math.round((n / total) * 100)}%`;
      });
    }
    findInput.value.trim() ? doFind() : (findCount.textContent = "0 / 0");
  };
  findInput.oninput = doFind;
  findInput.onkeydown = (e) => {
    if (e.key === "Enter") { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
    else if (e.key === "Escape") { e.preventDefault(); closeFind(); }
  };
  root.querySelector(".find-next").onclick = () => stepFind(1);
  root.querySelector(".find-prev").onclick = () => stepFind(-1);
  root.querySelector(".find-close").onclick = closeFind;

  // Keyboard: Ctrl/⌘+F find, +Z undo, +Shift+Z / +Y redo — not while editing a note.
  readerKeys?.abort();
  readerKeys = new AbortController();
  document.addEventListener(
    "keydown",
    (e) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "f") {
        e.preventDefault();
        openFind();
        return;
      }
      if (document.activeElement?.classList?.contains("text-note")) return;
      if (k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (k === "y") { e.preventDefault(); redo(); }
    },
    { signal: readerKeys.signal }
  );

  // Leaving the reader (back button, nav, etc.) tears the session down — see
  // arcade.js: drop the global key handling, stop the lazy page observer and
  // free the pdf.js worker. Aborting readerKeys also removes this hashchange
  // listener itself, so it can't accumulate across visits.
  teardownReader = () => {
    teardownReader = null;
    readerKeys?.abort();
    readerKeys = null;
    io?.disconnect();
    pdf?.destroy();
  };
  window.addEventListener(
    "hashchange",
    () => {
      if (!location.hash.startsWith("#/read")) teardownReader?.();
    },
    { signal: readerKeys.signal }
  );
}

let readerKeys = null;
let teardownReader = null; // set per reader session; runs on leaving the reader

function toolBtn(mode, glyph, title) {
  return `<button class="tool ${tool.mode === mode ? "active" : ""}" data-tool="${mode}" title="${title}">${glyph}</button>`;
}

function buildNav(root, jumpTo) {
  const ul = root.querySelector(".lesson-jump");
  ul.innerHTML = state.lessons
    .map(
      (l) =>
        `<li><button class="jump ${jumpTo === l.pdfStart ? "active" : ""}" data-page="${l.pdfStart}">
           <span class="jn">${l.id}</span>
           <span class="jt"><em>${l.tamil}</em><small>${l.english}</small></span>
         </button></li>`
    )
    .join("");
  const ref = root.querySelector(".lesson-jump.ref");
  const refs = [
    { p: 234, t: "The Tamil alphabet" },
    { p: 236, t: "Grammatical summary" },
    { p: 245, t: "Key to exercises" },
    { p: 284, t: "Tamil–English glossary" },
    { p: 313, t: "English–Tamil glossary" },
  ];
  ref.innerHTML = refs
    .map((r) => `<li><button class="jump" data-page="${r.p}"><span class="jt"><em>${r.t}</em></span></button></li>`)
    .join("");

  root.querySelectorAll(".jump").forEach((b) => {
    b.onclick = () => {
      root.querySelectorAll(".jump").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      root._gotoPage?.(Number(b.dataset.page));
      root.querySelector(".reader-nav")?.classList.remove("open");
    };
  });

  root.querySelector(".tool-toggle-nav").onclick = () =>
    root.querySelector(".reader-nav").classList.toggle("open");
}

function wireToolbar(root) {
  const syncActive = () => {
    root.querySelectorAll(".tool").forEach((b) =>
      b.classList.toggle("active", b.dataset.tool === tool.mode)
    );
    root.querySelectorAll(".swatch").forEach((b) =>
      b.classList.toggle("active", b.dataset.color === tool.color)
    );
    root.querySelector(".pages").dataset.tool = tool.mode;
  };

  root.querySelectorAll(".tool").forEach((b) => {
    b.onclick = () => {
      tool.mode = b.dataset.tool;
      syncActive();
    };
  });
  root.querySelectorAll(".swatch").forEach((b) => {
    b.onclick = () => {
      tool.color = b.dataset.color;
      syncActive();
    };
  });
  root.querySelector(".size-range").oninput = (e) => {
    tool.size = Number(e.target.value);
  };
  root.querySelector(".change-pdf").onclick = async () => {
    if (confirm("Load a different PDF? Your annotations are kept.")) {
      await saveBlob(PDF_KEY, null);
      renderLoadPrompt(root.closest("#view") || root, () => renderReader(root.closest("#view") || root));
    }
  };
  syncActive();
}

// ---- answer key -------------------------------------------------------------

// Lazily-loaded { [unit]: { [exercise]: text } }, parsed from the book's
// "Key to exercises" section. Cached across reader sessions.
let answersData = null;
async function getAnswers() {
  if (!answersData) {
    answersData = await fetch("js/data/answers.json")
      .then((r) => r.json())
      .catch(() => ({}));
  }
  return answersData;
}

// A lesson's `id` is its unit number; find the unit whose PDF page range covers
// the page currently in view.
function unitForPage(page) {
  const lesson = state.lessons.find((l) => page >= l.pdfStart && page <= l.pdfEnd);
  return lesson ? lesson.id : null;
}

function wireAnswers(root) {
  const panel = root.querySelector(".answers-panel");
  const body = panel.querySelector(".answers-body");
  const title = panel.querySelector(".answers-title");
  let shownUnit = null;

  const render = (unit) => {
    shownUnit = unit;
    const lesson = state.lessons.find((l) => l.id === unit);
    title.textContent = unit ? `Answers · Unit ${unit}` : "Answers";
    const exercises = (answersData && answersData[unit]) || null;
    if (!exercises) {
      body.innerHTML = `<p class="answers-empty">No answer key for this page.${
        lesson ? "" : " Open a lesson unit to see exercise answers."
      }</p>`;
      return;
    }
    body.innerHTML = Object.keys(exercises)
      .sort((a, b) => Number(a) - Number(b))
      .map(
        (ex) => `
          <div class="answer-item">
            <button class="answer-reveal ghost small" data-ex="${ex}">Exercise ${ex}</button>
            <div class="answer-text" hidden>${escapeHtml(exercises[ex])}</div>
          </div>`
      )
      .join("");
    body.querySelectorAll(".answer-reveal").forEach((b) => {
      b.onclick = () => {
        const txt = b.nextElementSibling;
        txt.hidden = !txt.hidden;
        b.classList.toggle("revealed", !txt.hidden);
      };
    });
  };

  // Keep the panel in sync when the reader scrolls into a different unit — but
  // only while it's open, and only when the unit actually changes.
  root._answersSync = () => {
    if (panel.hidden) return;
    const unit = unitForPage(root._currentPage);
    if (unit !== shownUnit) render(unit);
  };

  root.querySelector(".answers-btn").onclick = async () => {
    if (!panel.hidden) {
      panel.hidden = true;
      return;
    }
    await getAnswers();
    render(unitForPage(root._currentPage));
    panel.hidden = false;
  };
  panel.querySelector(".answers-close").onclick = () => {
    panel.hidden = true;
  };
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// ---- per-page rendering + drawing ------------------------------------------

async function renderPage(pdf, shell, pageNum) {
  const page = await pdf.getPage(pageNum);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssWidth = shell.clientWidth || 700;
  const unscaled = page.getViewport({ scale: 1 });
  const scale = (cssWidth / unscaled.width) * dpr;
  const viewport = page.getViewport({ scale });

  shell.style.aspectRatio = `${unscaled.width} / ${unscaled.height}`;
  shell.innerHTML = "";

  const canvas = document.createElement("canvas");
  canvas.className = "page-canvas";
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d");
  shell.appendChild(canvas);

  // Selectable text layer (CSS-pixel scale) — sits above the canvas so text can be
  // selected/copied in cursor mode, and searched by Find.
  const cssScale = cssWidth / unscaled.width;
  const cssViewport = page.getViewport({ scale: cssScale });
  const pdfText = document.createElement("div");
  pdfText.className = "page-pdftext";
  pdfText.style.setProperty("--scale-factor", cssScale);
  pdfText.style.width = `${cssViewport.width}px`;
  pdfText.style.height = `${cssViewport.height}px`;
  shell.appendChild(pdfText);

  const overlay = document.createElement("canvas");
  overlay.className = "page-overlay";
  overlay.width = viewport.width;
  overlay.height = viewport.height;
  shell.appendChild(overlay);

  const textLayer = document.createElement("div");
  textLayer.className = "page-texts";
  shell.appendChild(textLayer);

  await page.render({ canvasContext: ctx, viewport }).promise;
  try {
    const lib = await getPdfjs();
    const tl = new lib.TextLayer({
      textContentSource: page.streamTextContent(),
      container: pdfText,
      viewport: cssViewport,
    });
    await tl.render();
    if (findState.query) highlightFind(pdfText, findState.query);
  } catch (e) {
    /* text layer is best-effort — drawing/reading still work without it */
  }

  drawOverlay(overlay, pageNum);
  renderTexts(textLayer, overlay, pageNum);
  attachDrawing(overlay, textLayer, pageNum);
}

function drawOverlay(overlay, pageNum) {
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const { strokes } = getAnnotations(pageNum);
  for (const s of strokes) drawStroke(ctx, overlay, s);
}

function drawStroke(ctx, overlay, s) {
  if (s.points.length < 1) return;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.size * overlay.width;
  if (s.tool === "highlighter") {
    ctx.globalAlpha = 0.35;
    ctx.globalCompositeOperation = "multiply";
  }
  ctx.beginPath();
  ctx.moveTo(s.points[0].x * overlay.width, s.points[0].y * overlay.height);
  for (const p of s.points.slice(1)) ctx.lineTo(p.x * overlay.width, p.y * overlay.height);
  ctx.stroke();
  ctx.restore();
}

function attachDrawing(overlay, textLayer, pageNum) {
  let drawing = false;
  let current = null;
  let textDrag = null; // { start, preview } while dragging out a text box

  const pos = (e) => {
    const r = overlay.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const placePreview = (el, a, b) => {
    el.style.left = `${Math.min(a.x, b.x) * 100}%`;
    el.style.top = `${Math.min(a.y, b.y) * 100}%`;
    el.style.width = `${Math.abs(b.x - a.x) * 100}%`;
    el.style.height = `${Math.abs(b.y - a.y) * 100}%`;
  };

  overlay.addEventListener("pointerdown", (e) => {
    if (tool.mode === "cursor") return;
    if (!e.isPrimary) return; // ignore extra fingers (e.g. a pinch-zoom gesture)
    e.preventDefault();
    try { overlay.setPointerCapture(e.pointerId); } catch {}
    if (tool.mode === "text") {
      // Start dragging out the text box's size (a plain click = default size).
      const preview = document.createElement("div");
      preview.className = "text-preview";
      textLayer.appendChild(preview);
      textDrag = { start: pos(e), preview };
      placePreview(preview, textDrag.start, textDrag.start);
      return;
    }
    drawing = true;
    if (tool.mode === "eraser") {
      eraseAt(overlay, pageNum, pos(e)); // eraseAt pushes undo only if it removes
      return;
    }
    // Store size as a fraction of page width so strokes scale with any zoom.
    current = {
      tool: tool.mode,
      color: tool.color,
      size: tool.size / (overlay.clientWidth || 700),
      points: [pos(e)],
    };
  });

  overlay.addEventListener("pointermove", (e) => {
    if (!e.isPrimary) return; // only track the finger that started the stroke
    if (textDrag) return placePreview(textDrag.preview, textDrag.start, pos(e));
    if (!drawing) return;
    const p = pos(e);
    if (tool.mode === "eraser") return eraseAt(overlay, pageNum, p);
    current.points.push(p);
    const ctx = overlay.getContext("2d");
    drawStroke(ctx, overlay, current); // live preview of the in-progress stroke
  });

  const end = (e) => {
    if (textDrag) {
      const b = pos(e);
      const x = Math.min(textDrag.start.x, b.x);
      const y = Math.min(textDrag.start.y, b.y);
      const w = Math.abs(b.x - textDrag.start.x);
      textDrag.preview.remove();
      textDrag = null;
      addText(textLayer, overlay, pageNum, { x, y }, w > 0.03 ? w : null);
      return;
    }
    if (!drawing) return;
    drawing = false;
    if (current) {
      pushUndo(pageNum);
      const data = getAnnotations(pageNum);
      data.strokes.push(current);
      setAnnotations(pageNum, data);
      current = null;
      drawOverlay(overlay, pageNum); // re-render from saved state (correct highlighter alpha)
    }
  };
  overlay.addEventListener("pointerup", end);
  overlay.addEventListener("pointercancel", end);
  overlay.addEventListener("pointerleave", end);
}

function eraseAt(overlay, pageNum, p) {
  const data = getAnnotations(pageNum);
  const before = data.strokes.length;
  const thr = 0.02;
  data.strokes = data.strokes.filter(
    (s) => !s.points.some((pt) => Math.hypot(pt.x - p.x, pt.y - p.y) < thr)
  );
  if (data.strokes.length !== before) {
    pushUndo(pageNum); // snapshot the pre-erase state before persisting the removal
    setAnnotations(pageNum, data);
    drawOverlay(overlay, pageNum);
  }
}

// ---- text notes -------------------------------------------------------------

function renderTexts(layer, overlay, pageNum) {
  const data = getAnnotations(pageNum);
  let changed = false;
  for (const t of data.texts) if (!t.id) { t.id = uid(); changed = true; } // migrate old notes
  if (changed) setAnnotations(pageNum, data);
  layer.innerHTML = "";
  data.texts.forEach((t) => layer.appendChild(makeTextEl(layer, overlay, pageNum, t)));
}

// Notes are authored against this reference page width; font-size is then scaled
// to the page's actual rendered width so notes stay proportionate on any screen
// (position + width already scale via %, only the font was fixed in px).
const NOTE_REF_WIDTH = 700;
function styleNote(el, t, layer) {
  el.style.color = t.color;
  const base = (t.size || 3) * 6; // px at NOTE_REF_WIDTH
  const scale = (layer?.clientWidth || NOTE_REF_WIDTH) / NOTE_REF_WIDTH;
  el.style.fontSize = `${Math.max(8, base * scale)}px`;
  if (t.w) el.style.width = `${t.w * 100}%`; // stored resized width (fraction of page)
}
const widthFrac = (el, layer) => el.offsetWidth / (layer.clientWidth || 1);

function makeTextEl(layer, overlay, pageNum, t) {
  const el = document.createElement("div");
  el.className = "text-note";
  el.textContent = t.text;
  el.style.left = `${t.x * 100}%`;
  el.style.top = `${t.y * 100}%`;
  styleNote(el, t, layer);
  // Notes stay non-editable at rest — an always-`contentEditable` element crashes
  // mobile browsers when pinch-zoomed over. Tap (in cursor/text mode) to edit.
  const beginEdit = () => {
    if (el.isContentEditable) return;
    if (tool.mode !== "cursor" && tool.mode !== "text") return;
    el.contentEditable = "true";
    el.classList.add("editing");
    el.focus();
  };
  el.addEventListener("click", beginEdit);
  el.addEventListener("blur", () => {
    el.contentEditable = "false";
    el.classList.remove("editing");
    const text = el.textContent.trim();
    const w = widthFrac(el, layer);
    const data = getAnnotations(pageNum);
    const idx = data.texts.findIndex((x) => x.id === t.id);
    if (idx < 0) return;
    const resized = Math.abs((data.texts[idx].w || 0) - w) > 0.005;
    if (text === t.text && !resized) return; // nothing changed
    pushUndo(pageNum);
    if (!text) data.texts.splice(idx, 1);
    else Object.assign(data.texts[idx], { text, w });
    setAnnotations(pageNum, data);
    renderTexts(layer, overlay, pageNum);
  });
  return el;
}

// A new note lives only in the DOM until it's committed (given text) on blur, so
// an empty/cancelled placement leaves nothing behind.
function addText(layer, overlay, pageNum, p, w) {
  const el = document.createElement("div");
  el.className = "text-note editing";
  el.contentEditable = "true"; // a fresh note starts in edit mode so you can type
  el.style.left = `${p.x * 100}%`;
  el.style.top = `${p.y * 100}%`;
  styleNote(el, { color: tool.color, size: tool.size, w }, layer); // drag width becomes the box width
  layer.appendChild(el);
  el.addEventListener(
    "blur",
    () => {
      const text = el.textContent.trim();
      const w = widthFrac(el, layer);
      el.remove();
      if (!text) return; // cancelled — nothing placed
      pushUndo(pageNum);
      const data = getAnnotations(pageNum);
      data.texts.push({ id: uid(), x: p.x, y: p.y, text, color: tool.color, size: tool.size, w });
      setAnnotations(pageNum, data);
      renderTexts(layer, overlay, pageNum);
    },
    { once: true }
  );
  requestAnimationFrame(() => el.focus()); // let the placement click settle first
}

// ---- loading / load prompt --------------------------------------------------

function renderReaderLoading(root) {
  root.innerHTML = `
    <div class="reader-loading">
      <div class="reader-spinner" aria-hidden="true"></div>
      <p>Opening the book…</p>
    </div>`;
}

function renderLoadPrompt(root, onLoaded) {
  root.innerHTML = `
    <div class="load-prompt">
      <div class="load-card">
        <div class="empty-emoji">📖</div>
        <h2>Open your book</h2>
        <p>Select your <strong>Colloquial Tamil.pdf</strong>. It is stored privately in
           this browser (IndexedDB) and never uploaded anywhere.</p>
        <label class="primary file-label">
          Choose PDF
          <input type="file" accept="application/pdf" hidden />
        </label>
        <p class="fineprint">Your highlights and notes are saved per page, on this device.<br>
           Tip: commit <code>Colloquial&nbsp;Tamil.pdf</code> to the repo to skip this step everywhere.</p>
      </div>
    </div>`;
  const input = root.querySelector("input[type=file]");
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    root.querySelector(".load-card").innerHTML = `<div class="empty-emoji">⏳</div><h2>Opening…</h2>`;
    await saveBlob(PDF_KEY, file);
    onLoaded();
  };
}
