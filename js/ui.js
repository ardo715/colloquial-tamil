// Shared bits: register-alternate hints (hover/tap) and the "save to dictionary"
// star. The tooltip and star clicks are wired once, globally, via delegation.

import { alternatesFor } from "./examples.js";
import { isSaved, toggleSaved, formalFor } from "./state.js";

// "written: ulagam (உலகம்)" note for words whose spoken (book) spelling differs
// from the formal/dictionary form. Empty string when there's no divergence.
export function formalHint(card) {
  const f = formalFor(card);
  if (!f) return "";
  return `<span class="formal-hint" title="Formal / written Tamil (dictionary form)">written: <b>${f.roman}</b> <span class="formal-script">${f.script}</span></span>`;
}

// data-alt attribute (HTML shown in the hover tooltip) for a word's alternates.
export function altAttr(card) {
  const alts = alternatesFor(card);
  if (!alts.length) return "";
  const sense = card.english.replace(/\([^)]*\)/g, "").split(/[;,]/)[0].trim();
  const items = alts
    .map((a) => `<span class='alt-word'>${a.tamil}</span> — ${a.english}`)
    .join("<br>");
  const html = `<div class='alt-head'>Also for “${sense}”</div>${items}`;
  return ` class="altable" data-alt="${html.replace(/"/g, "&quot;")}" tabindex="0"`;
}

// Inline "Also: x, y" (used on the flashcard reveal where the word is the focus).
export function altInline(card) {
  const alts = alternatesFor(card);
  if (!alts.length) return "";
  const list = alts.map((a) => `<span class="alt-word">${a.tamil}</span>`).join(", ");
  return `<span class="alt-inline">Also: ${list}</span>`;
}

// Annotate the book's linguistic notation in a verb hint so it isn't cryptic.
// Currently: ∅ (zero present-tense marker).
const ZERO_NOTE =
  "∅ = zero present-tense marker: this verb takes a neuter subject and has no present-tense suffix";
export function annotateHint(hint) {
  if (!hint) return "";
  return hint.replace(
    /∅/g,
    `<span class="gloss-mark altable" data-alt="${ZERO_NOTE}" tabindex="0">∅</span>`
  );
}

export function starBtn(card) {
  const on = isSaved(card.id);
  return `<button class="star-btn ${on ? "on" : ""}" data-star="${card.id}"
    aria-label="${on ? "Remove from" : "Add to"} your dictionary" title="Save to your dictionary">${on ? "★" : "☆"}</button>`;
}

export function initUI() {
  // Save-star toggling (works on any surface).
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-star]");
    if (!b) return;
    e.stopPropagation();
    const on = toggleSaved(Number(b.dataset.star));
    b.classList.toggle("on", on);
    b.textContent = on ? "★" : "☆";
    b.setAttribute("aria-label", (on ? "Remove from" : "Add to") + " your dictionary");
  });

  // Alternates tooltip.
  const tip = document.createElement("div");
  tip.className = "alt-tooltip";
  tip.hidden = true;
  document.body.appendChild(tip);
  let current = null;

  const show = (el) => {
    tip.innerHTML = el.getAttribute("data-alt");
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let top = r.top - tr.height - 8;
    if (top < 4) top = r.bottom + 8;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - tr.width / 2), window.innerWidth - tr.width - 8);
    tip.style.top = `${top + window.scrollY}px`;
    tip.style.left = `${left + window.scrollX}px`;
    current = el;
  };
  const hide = () => {
    tip.hidden = true;
    current = null;
  };

  document.addEventListener("pointerover", (e) => {
    const el = e.target.closest("[data-alt]");
    if (el && e.pointerType !== "touch") show(el);
  });
  document.addEventListener("pointerout", (e) => {
    const el = e.target.closest("[data-alt]");
    if (el && !el.contains(e.relatedTarget)) hide();
  });
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-alt]");
    if (el) (current === el ? hide() : show(el));
    else if (!e.target.closest(".alt-tooltip")) hide();
  });
  document.addEventListener("focusin", (e) => {
    const el = e.target.closest("[data-alt]");
    if (el) show(el);
  });
  window.addEventListener("scroll", hide, true);
}
