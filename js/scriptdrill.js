// Script drill: a stream of Tamil glyphs the learner romanises by typing.
// Green when the typed answer matches, red when it can't, plus a hint button.

import { scriptGroups } from "./scriptdata.js";
import * as store from "./storage.js";

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function renderScript(root) {
  const scope = store.load("scriptScope", "vowels");
  let cards = shuffle(scriptGroups[scope].cards);
  let i = 0;
  let hintUsed = false;
  let correct = 0;
  let attempts = 0;
  let streak = 0;
  let best = store.load("scriptBestStreak", 0);

  root.innerHTML = `
    <div class="script-drill">
      <header class="sd-head">
        <div>
          <h1>Read the script</h1>
          <p class="lede">A stream of தமிழ் glyphs — type the romanisation. Match to turn it green.</p>
        </div>
        <div class="seg sd-scope">
          ${Object.entries(scriptGroups)
            .map(([k, g]) => `<button data-scope="${k}" class="${k === scope ? "active" : ""}">${g.label}</button>`)
            .join("")}
        </div>
      </header>

      <div class="sd-stats">
        <div class="sd-stat"><b class="sd-streak">0</b><span>streak</span></div>
        <div class="sd-stat"><b class="sd-best">${best}</b><span>best</span></div>
        <div class="sd-stat"><b class="sd-acc">—</b><span>accuracy</span></div>
      </div>

      <div class="sd-stage">
        <div class="sd-queue"></div>
        <div class="sd-current">
          <div class="sd-char"></div>
          <div class="sd-roman"></div>
        </div>
        <input class="sd-input" type="text" inputmode="latin" autocomplete="off"
               autocapitalize="off" spellcheck="false" aria-label="Type the romanisation" />
        <div class="sd-controls">
          <button class="ghost small sd-hint">Hint</button>
          <button class="ghost small sd-skip">Skip →</button>
        </div>
      </div>
    </div>`;

  const el = {
    scope: root.querySelector(".sd-scope"),
    queue: root.querySelector(".sd-queue"),
    current: root.querySelector(".sd-current"),
    char: root.querySelector(".sd-char"),
    roman: root.querySelector(".sd-roman"),
    input: root.querySelector(".sd-input"),
    hint: root.querySelector(".sd-hint"),
    skip: root.querySelector(".sd-skip"),
    streak: root.querySelector(".sd-streak"),
    best: root.querySelector(".sd-best"),
    acc: root.querySelector(".sd-acc"),
  };

  function card() {
    if (i >= cards.length) {
      cards = shuffle(cards); // loop the deck endlessly
      i = 0;
    }
    return cards[i];
  }

  function paint() {
    const c = card();
    el.char.textContent = c.char;
    el.roman.textContent = "";
    el.roman.className = "sd-roman";
    el.input.value = "";
    el.input.className = "sd-input";
    el.input.focus();
    hintUsed = false;
    // upcoming preview ("stream")
    el.queue.innerHTML = [1, 2, 3, 4]
      .map((k) => `<span class="sd-up">${cards[(i + k) % cards.length].char}</span>`)
      .join("");
    updateStats();
  }

  function updateStats() {
    el.streak.textContent = streak;
    el.best.textContent = best;
    el.acc.textContent = attempts ? `${Math.round((correct / attempts) * 100)}%` : "—";
  }

  function advance() {
    i += 1;
    paint();
  }

  function markCorrect() {
    const c = card();
    el.input.classList.remove("wrong");
    el.input.classList.add("correct");
    el.roman.textContent = c.roman;
    el.roman.classList.add("show");
    attempts += 1;
    if (!hintUsed) {
      correct += 1;
      streak += 1;
      if (streak > best) {
        best = streak;
        store.save("scriptBestStreak", best);
      }
    } else {
      streak = 0;
    }
    updateStats();
    setTimeout(advance, 420);
  }

  function onInput() {
    const c = card();
    const val = el.input.value.trim().toLowerCase();
    if (!val) {
      el.input.classList.remove("wrong");
      return;
    }
    if (c.accept.includes(val)) return markCorrect();
    const pending = c.accept.some((a) => a.startsWith(val));
    el.input.classList.toggle("wrong", !pending);
  }

  function onWrongCommit() {
    // Enter on a non-matching answer: count the miss and shake.
    const c = card();
    const val = el.input.value.trim().toLowerCase();
    if (c.accept.includes(val)) return markCorrect();
    attempts += 1;
    streak = 0;
    el.input.classList.add("wrong", "shake");
    setTimeout(() => el.input.classList.remove("shake"), 400);
    updateStats();
  }

  el.input.addEventListener("input", onInput);
  el.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") onWrongCommit();
  });
  el.hint.onclick = () => {
    hintUsed = true;
    const c = card();
    // Show the book's romanisation, plus the typeable form when it differs
    // (e.g. ḻ can't be typed — you type "zh").
    const typeable = c.accept[0];
    const canonical = c.roman.toLowerCase();
    el.roman.textContent = c.accept.includes(canonical)
      ? c.roman
      : `${c.roman} · type “${typeable}”`;
    el.roman.classList.add("show", "hinted");
    el.input.focus();
  };
  el.skip.onclick = () => {
    streak = 0;
    updateStats();
    advance();
  };
  el.scope.querySelectorAll("[data-scope]").forEach((b) => {
    b.onclick = () => {
      store.save("scriptScope", b.dataset.scope);
      renderScript(root);
    };
  });

  paint();
}
