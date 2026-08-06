// Tap-a-word lookup for dialogue transcripts. Wraps each romanised word in a
// tappable span; tapping shows a small popover with the word's meaning (matched
// against the vocab deck), pronunciation (TTS), and a one-tap "save to deck" so
// reading a dialogue can flow straight into your study words.
//
// Only works on the app's own clean romanisation (dialogues + vocab share it) —
// the PDF reader uses the book's original font glyphs, which don't match, so
// lookup lives here rather than in the reader.

import { state, isSaved, toggleSaved } from "./state.js";
import { speak, ttsSupported } from "./tts.js";
import { toTamilScript } from "./transliterate.js";

// Fold a romanised token to a match key: lowercase, keep only letters + combining
// marks (drops punctuation, hyphens, digits, the book's parenthetical forms).
function norm(s) {
  return [...(s || "").toLowerCase()].filter((ch) => /\p{L}|\p{M}/u.test(ch)).join("");
}

let index = null; // normalised-word -> card (built once, lazily)
function lookupIndex() {
  if (index) return index;
  index = new Map();
  for (const card of state.vocab) {
    // The base headword is the first token before a space/paren (vocab.tamil can
    // carry inflection hints like "aa(gu) (-r-,").
    const head = norm(String(card.tamil).split(/[\s(]/)[0]);
    if (head && !index.has(head)) index.set(head, card);
  }
  return index;
}

export function findWord(word) {
  return lookupIndex().get(norm(word)) || null;
}

// Wrap each whitespace-separated word of a romanised line in a tappable span.
export function tappableWords(roman) {
  return String(roman)
    .split(/(\s+)/)
    .map((chunk) => (/\s/.test(chunk) || !chunk ? chunk : `<span class="lw" data-w="${encodeURIComponent(chunk)}">${chunk}</span>`))
    .join("");
}

let pop = null;
function closePopup() {
  pop?.remove();
  pop = null;
  document.removeEventListener("pointerdown", onOutside, true);
}
function onOutside(e) {
  if (pop && !pop.contains(e.target) && !e.target.classList?.contains("lw")) closePopup();
}

function openPopup(anchor) {
  closePopup();
  const raw = decodeURIComponent(anchor.dataset.w);
  const card = findWord(raw);
  const scriptOn = state.settings.script;

  pop = document.createElement("div");
  pop.className = "lw-pop";
  if (!card) {
    pop.innerHTML = `<div class="lw-word">${raw}</div><div class="lw-none">No dictionary match</div>`;
  } else {
    const saved = isSaved(card.id);
    pop.innerHTML = `
      <div class="lw-head">
        ${scriptOn ? `<span class="lw-script">${toTamilScript(card.tamil)}</span>` : ""}
        <span class="lw-word">${card.tamil}</span>
        ${ttsSupported() ? `<button class="lw-speak" aria-label="Hear word">🔊</button>` : ""}
      </div>
      <div class="lw-en">${card.english}</div>
      ${card.hint ? `<div class="lw-hint">${card.hint}</div>` : ""}
      <button class="lw-save ${saved ? "on" : ""}">${saved ? "✓ Saved" : "＋ Save to deck"}</button>`;
  }
  document.body.appendChild(pop);

  // Position under the tapped word, clamped to the viewport.
  const r = anchor.getBoundingClientRect();
  const pw = pop.offsetWidth;
  const left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
  let top = r.bottom + 6;
  if (top + pop.offsetHeight > window.innerHeight - 8) top = Math.max(8, r.top - pop.offsetHeight - 6);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;

  if (card) {
    pop.querySelector(".lw-speak")?.addEventListener("click", () => speak(toTamilScript(card.tamil)));
    pop.querySelector(".lw-save").addEventListener("click", (e) => {
      const nowSaved = toggleSaved(card.id);
      e.target.classList.toggle("on", nowSaved);
      e.target.textContent = nowSaved ? "✓ Saved" : "＋ Save to deck";
    });
  }
  document.addEventListener("pointerdown", onOutside, true);
}

// Delegate clicks on any `.lw` word inside `root`. Returns a teardown fn.
export function enableWordLookup(root) {
  const handler = (e) => {
    const w = e.target.closest(".lw");
    if (w) openPopup(w);
  };
  root.addEventListener("click", handler);
  return () => {
    root.removeEventListener("click", handler);
    closePopup();
  };
}
