// Personal dictionary: words you've saved (or all you've reviewed), with their
// frequency (times reviewed), accuracy, mastery and last-seen stats.

import { state, statsFor, isSaved } from "./state.js";
import { toTamilScript } from "./transliterate.js";
import { altAttr, starBtn, formalHint } from "./ui.js";

// Escape a string for safe use inside a double-quoted HTML attribute.
const escAttr = (s) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function relTime(ms) {
  if (!ms) return "—";
  const d = Math.floor((Date.now() - ms) / 86400000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d}d ago`;
  return `${Math.round(d / 30)}mo ago`;
}

export function renderDictionary(root) {
  const scope = state._dictScope || "saved";
  const sort = state._dictSort || "freq";
  const query = state._dictQuery || "";

  let cards = state.vocab.filter((c) =>
    scope === "saved" ? isSaved(c.id) : statsFor(c.id).views > 0
  );
  if (query) {
    const q = query.toLowerCase();
    cards = cards.filter(
      (c) => c.tamil.toLowerCase().includes(q) || c.english.toLowerCase().includes(q)
    );
  }
  const st = (c) => statsFor(c.id);
  const sorters = {
    freq: (a, b) => st(b).views - st(a).views,
    acc: (a, b) => (st(b).accuracy ?? -1) - (st(a).accuracy ?? -1),
    recent: (a, b) => (st(b).lastSeen ?? 0) - (st(a).lastSeen ?? 0),
    az: (a, b) => a.tamil.localeCompare(b.tamil),
  };
  cards = [...cards].sort(sorters[sort]);

  const maxViews = Math.max(1, ...cards.map((c) => st(c).views));
  const savedCount = state.vocab.filter((c) => isSaved(c.id)).length;
  const reviewedCount = state.vocab.filter((c) => statsFor(c.id).views > 0).length;
  const totalReviews = state.vocab.reduce((n, c) => n + statsFor(c.id).views, 0);
  const scriptOn = state.settings.script;
  const cat = Object.fromEntries(state.categories.map((c) => [c.id, c]));
  const shortLabel = (l) => l.split(/\s*[&(]/)[0].trim(); // "Money & shopping" -> "Money"

  const rows = cards
    .map((c) => {
      const s = st(c);
      const chips = (c.tags || [])
        .filter((t) => cat[t])
        .map(
          (t) =>
            `<button class="cat-chip" data-gotocat="${t}" title="Practise ${cat[t].label}">${shortLabel(cat[t].label)}</button>`
        )
        .join("");
      return `
        <li class="dict-row">
          ${starBtn(c)}
          <div class="dict-word">
            ${scriptOn ? `<span class="dict-script">${toTamilScript(c.tamil)}</span>` : ""}
            <span class="dict-roman"${altAttr(c)}>${c.tamil}</span>
            <span class="dict-en">${c.english}</span>
            ${formalHint(c)}
          </div>
          <div class="dict-cat">${chips || `<span class="dict-cat-none">—</span>`}</div>
          <div class="dict-freq" title="${s.views} review${s.views === 1 ? "" : "s"}">
            <div class="freq-bar"><div class="freq-fill" style="width:${(s.views / maxViews) * 100}%"></div></div>
            <span>${s.views}×</span>
          </div>
          <div class="dict-acc">${s.accuracy == null ? "—" : s.accuracy + "%"}</div>
          <div class="dict-mastery ${s.mastered ? "on" : ""}">${s.mastered ? "✓ known" : s.views ? "learning" : "new"}</div>
          <div class="dict-seen">${relTime(s.lastSeen)}</div>
        </li>`;
    })
    .join("");

  root.innerHTML = `
    <div class="dictionary">
      <header class="dict-head">
        <h1>Your dictionary</h1>
        <p class="lede">Words you've saved, with how often you've tested them and how well you know them.</p>
      </header>

      <div class="dict-summary">
        <div class="tile"><b>${savedCount}</b><span>saved</span></div>
        <div class="tile"><b>${reviewedCount}</b><span>reviewed</span></div>
        <div class="tile"><b>${totalReviews}</b><span>total reviews</span></div>
      </div>

      <div class="dict-controls">
        <div class="seg">
          <button data-scope="saved" class="${scope === "saved" ? "active" : ""}">Saved (${savedCount})</button>
          <button data-scope="reviewed" class="${scope === "reviewed" ? "active" : ""}">All reviewed (${reviewedCount})</button>
        </div>
        <input class="dict-search" type="search" placeholder="Search…" value="${escAttr(query)}" aria-label="Search dictionary" />
        <select class="dict-sort" aria-label="Sort">
          <option value="freq" ${sort === "freq" ? "selected" : ""}>Most reviewed</option>
          <option value="acc" ${sort === "acc" ? "selected" : ""}>Best known</option>
          <option value="recent" ${sort === "recent" ? "selected" : ""}>Recently seen</option>
          <option value="az" ${sort === "az" ? "selected" : ""}>A–Z</option>
        </select>
      </div>

      ${
        cards.length
          ? `<ul class="dict-list">
               <li class="dict-row dict-head-row">
                 <span></span><span>Word</span><span>Topics</span><span>Reviews</span><span>Accuracy</span><span>Status</span><span>Last</span>
               </li>${rows}</ul>`
          : `<div class="empty-state"><div class="empty-emoji">📓</div>
             <h2>${scope === "saved" ? "No saved words yet" : "Nothing reviewed yet"}</h2>
             <p>${scope === "saved" ? "Tap the ☆ on a card or word to add it here." : "Study some cards and they'll show up here with stats."}</p></div>`
      }
    </div>`;

  root.querySelectorAll("[data-scope]").forEach((b) => {
    b.onclick = () => {
      state._dictScope = b.dataset.scope;
      renderDictionary(root);
    };
  });
  root.querySelectorAll("[data-gotocat]").forEach((b) => {
    b.onclick = () => (location.hash = `#/overview/cat-${b.dataset.gotocat}`);
  });
  const search = root.querySelector(".dict-search");
  search.oninput = () => {
    state._dictQuery = search.value;
    const pos = search.selectionStart;
    renderDictionary(root);
    const s2 = root.querySelector(".dict-search");
    s2.focus();
    s2.setSelectionRange(pos, pos);
  };
  root.querySelector(".dict-sort").onchange = (e) => {
    state._dictSort = e.target.value;
    renderDictionary(root);
  };
}
