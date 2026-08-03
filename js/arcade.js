// Arcade mode: a timed, multiple-choice sprint. Each card gets a short countdown;
// beat the clock to score (time bonus + combo multiplier), miss or time out and
// your combo resets. Answers auto-grade into the SRS — a correct-in-time counts
// as "Good", a miss/timeout as "Again" (so it lands in your weak spots).

import { state, scheduleFor, commitReview } from "./state.js";
import { review } from "./srs.js";
import { toTamilScript } from "./transliterate.js";

const RUN = 20; // cards per run
const TIME = 8000; // ms per card

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Four options: the answer plus distractors from the same topic (then lesson,
// then anywhere) so it stays a real discrimination test even at speed.
function buildChoices(card, answerIsEnglish) {
  const label = (c) => (answerIsEnglish ? c.english : c.tamil);
  const tags = new Set(card.tags || []);
  const eligible = (c) => c.id !== card.id && label(c) !== label(card);
  const tiers = [
    state.vocab.filter((c) => eligible(c) && (c.tags || []).some((t) => tags.has(t))),
    state.vocab.filter((c) => eligible(c) && c.lesson === card.lesson),
    state.vocab.filter((c) => eligible(c)),
  ];
  const picked = [];
  const seen = new Set([label(card)]);
  for (const tier of tiers) {
    for (const c of shuffle(tier)) {
      if (picked.length >= 3) break;
      if (!seen.has(label(c))) {
        seen.add(label(c));
        picked.push(c);
      }
    }
  }
  return shuffle([card, ...picked]).map((c) => ({ id: c.id, label: label(c), correct: c.id === card.id }));
}

export function renderArcade(root, { onExit }) {
  const answerIsEnglish = state.settings.direction === "t2e";
  const scriptOn = state.settings.script;

  // Prefer words you've actually seen (a fair test); fall back to everything.
  const seenPool = state.vocab.filter((c) => {
    const s = state.schedules[c.id];
    return s && s.reps > 0;
  });
  const pool = seenPool.length >= 8 ? seenPool : state.vocab;
  const queue = shuffle(pool).slice(0, Math.min(RUN, pool.length));

  let index = 0;
  let score = 0;
  let combo = 0;
  let bestCombo = 0;
  let correctCount = 0;
  let missed = 0;
  let answered = false;
  let choices = null;
  let result = null; // { pickId, correct, gained }
  let deadline = 0;
  let timeout = null;
  let raf = null;
  let stopped = false;
  const ac = new AbortController();

  function clearTimers() {
    clearTimeout(timeout);
    cancelAnimationFrame(raf);
    timeout = null;
    raf = null;
  }
  function stop() {
    stopped = true;
    clearTimers();
    ac.abort();
  }
  // Leaving the arcade (back button, nav, surprise, etc.) tears the run down.
  window.addEventListener("hashchange", stop, { signal: ac.signal });

  function optionFace(o) {
    if (answerIsEnglish) return o.label; // English options
    return `${scriptOn ? `<span class="arc-opt-script">${toTamilScript(o.label)}</span>` : ""}<span>${o.label}</span>`;
  }

  function promptFace(card) {
    if (answerIsEnglish) {
      return `${scriptOn ? `<div class="arc-prompt-script">${toTamilScript(card.tamil)}</div>` : ""}
              <div class="arc-prompt-word">${card.tamil}</div>`;
    }
    return `<div class="arc-prompt-word">${card.english}</div>`;
  }

  function tickBar() {
    if (stopped) return;
    const el = root.querySelector(".arc-timer-fill");
    if (!el) return;
    const remain = Math.max(0, deadline - performance.now());
    el.style.width = `${(remain / TIME) * 100}%`;
    el.classList.toggle("low", remain < 2500);
    if (remain > 0) raf = requestAnimationFrame(tickBar);
  }

  function answer(pickId) {
    if (answered || stopped) return;
    answered = true;
    clearTimers();
    const card = queue[index];
    const chosen = pickId == null ? null : choices.find((o) => String(o.id) === String(pickId));
    const correct = !!(chosen && chosen.correct);
    const remain = Math.max(0, deadline - performance.now());

    let gained = 0;
    if (correct) {
      const timeBonus = Math.round((remain / TIME) * 100);
      const mult = 1 + Math.floor(combo / 3) * 0.5; // ramps every 3-combo
      gained = Math.round((100 + timeBonus) * mult);
      score += gained;
      combo += 1;
      bestCombo = Math.max(bestCombo, combo);
      correctCount += 1;
    } else {
      combo = 0;
      missed += 1;
    }
    commitReview(card.id, review(scheduleFor(card.id), correct ? 2 : 0), correct ? 2 : 0);

    result = { pickId: chosen ? chosen.id : null, correct, gained, timedOut: pickId == null };
    render();
    timeout = setTimeout(next, correct ? 700 : 1200);
  }

  function next() {
    if (stopped) return;
    index += 1;
    answered = false;
    result = null;
    choices = null;
    if (index >= queue.length) return end();
    render();
  }

  function render() {
    const card = queue[index];
    if (!choices) choices = buildChoices(card, answerIsEnglish);

    const opts = choices
      .map((o) => {
        let cls = "";
        if (answered) {
          if (o.correct) cls = "right";
          else if (result && o.id === result.pickId) cls = "wrong";
        }
        return `<button class="arc-opt ${cls}" data-choice="${o.id}" ${answered ? "disabled" : ""}>${optionFace(o)}</button>`;
      })
      .join("");

    const feedback = answered
      ? `<div class="arc-feedback ${result.correct ? "ok" : "no"}">${
          result.correct
            ? `✓ +${result.gained}${combo >= 2 ? ` · 🔥 ${combo}` : ""}`
            : result.timedOut
            ? "⏱ Time's up"
            : "✗ Missed"
        }</div>`
      : `<div class="arc-timer"><div class="arc-timer-fill"></div></div>`;

    root.innerHTML = `
      <div class="arcade">
        <header class="arc-hud">
          <button class="ghost small back-btn">← Back</button>
          <div class="arc-score"><b>${score.toLocaleString()}</b><span>score</span></div>
          <div class="arc-combo ${combo >= 3 ? "hot" : ""}">${combo >= 2 ? `🔥 ${combo}` : ""}</div>
          <div class="arc-count">${Math.min(index + 1, queue.length)} / ${queue.length}</div>
        </header>

        <div class="arc-card ${answered ? (result.correct ? "ok" : "no") : ""}">
          <div class="arc-ask">What does this mean?</div>
          <div class="arc-prompt">${promptFace(card)}</div>
          ${feedback}
        </div>

        <div class="arc-grid">${opts}</div>
      </div>`;

    root.querySelector(".back-btn").onclick = onExit;
    if (!answered) {
      root.querySelectorAll(".arc-opt").forEach((b) => {
        b.onclick = () => answer(b.dataset.choice);
      });
      deadline = performance.now() + TIME;
      raf = requestAnimationFrame(tickBar);
      timeout = setTimeout(() => answer(null), TIME);
    }
  }

  function end() {
    stopped = true;
    clearTimers();
    const total = correctCount + missed;
    const acc = total ? Math.round((correctCount / total) * 100) : 0;
    root.innerHTML = `
      <div class="arcade arc-end">
        <div class="empty-state">
          <div class="empty-emoji">⚡</div>
          <h2>Run complete</h2>
          <div class="arc-final">
            <div class="tile"><b>${score.toLocaleString()}</b><span>score</span></div>
            <div class="tile"><b>🔥 ${bestCombo}</b><span>best combo</span></div>
            <div class="tile"><b>${acc}%</b><span>accuracy</span></div>
          </div>
          <p>${correctCount} right · ${missed} missed${missed ? " (now in your weak spots)" : ""}.</p>
          <div class="finish-actions">
            <button class="primary again-btn">Play again</button>
            <button class="ghost back-btn">Back to dashboard</button>
          </div>
        </div>
      </div>`;
    root.querySelector(".back-btn").onclick = onExit;
    root.querySelector(".again-btn").onclick = () => {
      ac.abort();
      renderArcade(root, { onExit });
    };
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (answered || stopped) return;
      // Don't grade cards while the settings drawer or a modal overlay is on top.
      if (document.querySelector("#settings-drawer.open, .modal-overlay")) return;
      if (document.activeElement?.closest("#settings-drawer, .modal-overlay")) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 4 && choices && choices[n - 1]) answer(choices[n - 1].id);
    },
    { signal: ac.signal }
  );

  if (!queue.length) {
    root.innerHTML = `<div class="arcade"><div class="empty-state"><div class="empty-emoji">⚡</div>
      <h2>Nothing to play yet</h2><p>Study a few cards first, then come back for a timed run.</p>
      <button class="primary back-btn">Back</button></div></div>`;
    root.querySelector(".back-btn").onclick = onExit;
    return;
  }
  render();
}
