// "Build the sentence": a Duolingo-style translation exercise. You get a sentence
// in one language and assemble the translation by tapping word tiles into place
// (tap a tile to add it, tap a placed tile to send it back). Tap-to-place — rather
// than true drag — is what Duolingo uses on touch and is far more reliable on
// mobile. A couple of distractor tiles keep it honest.
//
// Built from sentences.json (English + romanised Tamil). It doesn't feed the SRS
// (these are whole sentences, not cards) — it's production/word-order practice.

import { state } from "./state.js";
import { speak, ttsSupported } from "./tts.js";
import { toTamilScript } from "./transliterate.js";

const RUN = 10;
const MIN_WORDS = 2;
const MAX_WORDS = 8; // keep tiles to a tappable number

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const tokens = (s) => String(s).trim().split(/\s+/).filter(Boolean);

export function renderBuild(root, { onExit, lessonId, dir } = {}) {
  const scriptOn = state.settings.script;
  let buildTamil = dir !== "ta2en"; // default EN→TA (assemble the Tamil)

  const scoped = lessonId != null ? state.sentences.filter((s) => String(s.lesson) === String(lessonId)) : state.sentences;
  const pool = scoped.filter((s) => {
    const n = tokens(s.t).length;
    const m = tokens(s.e).length;
    return n >= MIN_WORDS && n <= MAX_WORDS && m >= MIN_WORDS && m <= MAX_WORDS + 4;
  });

  if (!pool.length) {
    root.innerHTML = `<div class="bld"><div class="empty-state"><div class="empty-emoji">🧩</div>
      <h2>Nothing to build yet</h2><p>No short sentences are available for this scope.</p>
      <button class="primary back-btn">Back</button></div></div>`;
    root.querySelector(".back-btn").onclick = onExit;
    return;
  }

  let queue = shuffle(pool).slice(0, Math.min(RUN, pool.length));
  let index = 0;
  let correctCount = 0;
  let wrong = 0;
  let answered = false;
  let stopped = false;
  const ac = new AbortController();

  // Per-question state (rebuilt in setup()).
  let target = "";
  let promptText = "";
  let tiles = []; // { id, text }
  let bank = []; // tile ids still available
  let answer = []; // tile ids placed, in order

  function stop() {
    stopped = true;
    ac.abort();
  }
  window.addEventListener("hashchange", stop, { signal: ac.signal });

  function distractors(correct, sameSide) {
    if (correct.length < 3) return [];
    const have = new Set(correct.map((w) => w.toLowerCase()));
    const others = shuffle(pool)
      .flatMap((s) => tokens(sameSide(s)))
      .filter((w) => !have.has(w.toLowerCase()));
    const picked = [];
    const seen = new Set();
    for (const w of others) {
      const k = w.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      picked.push(w);
      if (picked.length >= 2) break;
    }
    return picked;
  }

  function setup() {
    const s = queue[index];
    target = buildTamil ? s.t : s.e;
    promptText = buildTamil ? s.e : s.t;
    const correct = tokens(target);
    const dis = distractors(correct, buildTamil ? (x) => x.t : (x) => x.e);
    tiles = [...correct.map((t, i) => ({ id: `c${i}`, text: t })), ...dis.map((t, i) => ({ id: `d${i}`, text: t }))];
    bank = shuffle(tiles.map((t) => t.id));
    answer = [];
    answered = false;
  }

  const tileText = (id) => tiles.find((t) => t.id === id).text;
  const currentAnswer = () => answer.map(tileText).join(" ");
  const isCorrect = () => currentAnswer() === target;

  function place(id) {
    if (answered) return;
    bank = bank.filter((x) => x !== id);
    answer.push(id);
    render();
  }
  function unplace(id) {
    if (answered) return;
    answer = answer.filter((x) => x !== id);
    bank.push(id);
    render();
  }

  function check() {
    if (answered || !answer.length) return;
    answered = true;
    if (isCorrect()) correctCount += 1;
    else wrong += 1;
    render();
  }

  function next() {
    if (stopped) return;
    index += 1;
    if (index >= queue.length) return end();
    setup();
    render();
  }

  function render() {
    const s = queue[index];
    const promptScript = buildTamil ? "" : scriptOn ? `<div class="bld-prompt-script">${toTamilScript(promptText)}</div>` : "";
    const answerTiles = answer
      .map((id) => `<button class="bld-tile in-answer" data-answer="${id}">${tileText(id)}</button>`)
      .join("");
    const bankTiles = bank
      .map((id) => `<button class="bld-tile" data-bank="${id}">${tileText(id)}</button>`)
      .join("");

    const feedback = answered
      ? isCorrect()
        ? `<div class="bld-feedback ok">✓ Correct!</div>`
        : `<div class="bld-feedback no">✗ Not quite<div class="bld-correct">${
            scriptOn && buildTamil ? `<span class="bld-correct-script">${toTamilScript(target)}</span>` : ""
          }<span>${target}</span></div></div>`
      : "";

    const canSpeak = ttsSupported() && buildTamil;

    root.innerHTML = `
      <div class="bld">
        <header class="bld-hud">
          <button class="ghost small back-btn">← Back</button>
          <button class="ghost small bld-dir">${buildTamil ? "EN → TA" : "TA → EN"}</button>
          <div class="bld-count">${Math.min(index + 1, queue.length)} / ${queue.length}</div>
        </header>

        <div class="bld-ask">Translate this ${buildTamil ? "into Tamil" : "into English"}</div>
        <div class="bld-prompt">${promptScript}<div class="bld-prompt-text">${promptText}</div></div>

        <div class="bld-answer ${answered ? (isCorrect() ? "ok" : "no") : ""}">${answerTiles || `<span class="bld-placeholder">Tap words below…</span>`}</div>
        <div class="bld-bank">${bankTiles}</div>

        ${feedback}

        <div class="bld-actions">
          ${
            answered
              ? `<button class="primary bld-next">${index + 1 >= queue.length ? "Finish" : "Next →"}</button>`
              : `<button class="primary bld-check" ${answer.length ? "" : "disabled"}>Check</button>`
          }
          ${canSpeak && answered ? `<button class="ghost bld-say">🔊 Hear it</button>` : ""}
        </div>
      </div>`;

    root.querySelector(".back-btn").onclick = onExit;
    root.querySelector(".bld-dir").onclick = () => {
      buildTamil = !buildTamil;
      setup();
      render();
    };
    root.querySelectorAll("[data-bank]").forEach((b) => (b.onclick = () => place(b.dataset.bank)));
    root.querySelectorAll("[data-answer]").forEach((b) => (b.onclick = () => unplace(b.dataset.answer)));
    if (answered) {
      root.querySelector(".bld-next").onclick = next;
      root.querySelector(".bld-say")?.addEventListener("click", () => speak(toTamilScript(target)));
    } else {
      root.querySelector(".bld-check").onclick = check;
    }
  }

  function end() {
    stopped = true;
    const total = correctCount + wrong;
    const acc = total ? Math.round((correctCount / total) * 100) : 0;
    root.innerHTML = `
      <div class="bld bld-end">
        <div class="empty-state">
          <div class="empty-emoji">🧩</div>
          <h2>Nice work</h2>
          <div class="arc-final">
            <div class="tile"><b>${correctCount}/${total}</b><span>correct</span></div>
            <div class="tile"><b>${acc}%</b><span>accuracy</span></div>
          </div>
          <div class="finish-actions">
            <button class="primary again-btn">Build more</button>
            <button class="ghost back-btn">Done</button>
          </div>
        </div>
      </div>`;
    root.querySelector(".back-btn").onclick = onExit;
    root.querySelector(".again-btn").onclick = () => {
      ac.abort();
      renderBuild(root, { onExit, lessonId, dir: buildTamil ? "en2ta" : "ta2en" });
    };
  }

  setup();
  render();
}
