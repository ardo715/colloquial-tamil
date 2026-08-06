// Listening quiz: you hear a word (TTS, Tamil script) and pick its meaning. It's
// an *audio-first* recall test — the word is never shown until you answer — and it
// grades into the SRS just like a flashcard (correct → "Good", wrong → "Again"),
// so listening practice counts toward your reviews and surfaces weak spots.

import { state, scheduleFor, commitReview } from "./state.js";
import { review } from "./srs.js";
import { speak, ttsSupported } from "./tts.js";
import { toTamilScript } from "./transliterate.js";

const RUN = 12; // words per quiz

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Four meanings: the answer plus distractors from the same topic, then lesson,
// then anywhere — so it stays a real discrimination test.
function buildChoices(card) {
  const tags = new Set(card.tags || []);
  const eligible = (c) => c.id !== card.id && c.english !== card.english;
  const tiers = [
    state.vocab.filter((c) => eligible(c) && (c.tags || []).some((t) => tags.has(t))),
    state.vocab.filter((c) => eligible(c) && c.lesson === card.lesson),
    state.vocab.filter((c) => eligible(c)),
  ];
  const picked = [];
  const seen = new Set([card.english]);
  for (const tier of tiers) {
    for (const c of shuffle(tier)) {
      if (picked.length >= 3) break;
      if (!seen.has(c.english)) {
        seen.add(c.english);
        picked.push(c);
      }
    }
  }
  return shuffle([card, ...picked]).map((c) => ({ id: c.id, label: c.english, correct: c.id === card.id }));
}

export function renderListenQuiz(root, { onExit, lessonId } = {}) {
  if (!ttsSupported()) {
    root.innerHTML = `<div class="lq"><div class="empty-state"><div class="empty-emoji">🔇</div>
      <h2>Audio not available</h2><p>This device's browser has no speech synthesis, so the
      listening quiz can't play words. Try a different browser.</p>
      <button class="primary back-btn">Back</button></div></div>`;
    root.querySelector(".back-btn").onclick = onExit;
    return;
  }

  const scriptOn = state.settings.script;
  const scoped = lessonId != null ? state.byLesson[lessonId] || [] : null;
  const base = scoped && scoped.length ? scoped : state.vocab;
  // Prefer words you've actually seen (a fair listening test); else use the pool.
  const seenPool = base.filter((c) => {
    const s = state.schedules[c.id];
    return s && s.reps > 0;
  });
  const pool = seenPool.length >= 8 ? seenPool : base;
  const queue = shuffle(pool).slice(0, Math.min(RUN, pool.length));

  let index = 0;
  let correctCount = 0;
  let missed = 0;
  let answered = false;
  let choices = null;
  let result = null; // { pickId, correct }
  let stopped = false;
  const ac = new AbortController();

  function stop() {
    stopped = true;
    ac.abort();
  }
  // Leaving the quiz (back button, nav, surprise, etc.) tears the run down.
  window.addEventListener("hashchange", stop, { signal: ac.signal });

  // Guard against a queued auto-play firing after the quiz advanced or ended.
  const say = () => {
    const card = queue[index];
    if (card && !stopped) speak(toTamilScript(card.tamil));
  };

  function answer(pickId) {
    if (answered || stopped) return;
    answered = true;
    const card = queue[index];
    const chosen = pickId == null ? null : choices.find((o) => String(o.id) === String(pickId));
    const correct = !!(chosen && chosen.correct);
    if (correct) correctCount += 1;
    else missed += 1;
    commitReview(card.id, review(scheduleFor(card.id), correct ? 2 : 0), correct ? 2 : 0);
    result = { pickId: chosen ? chosen.id : null, correct };
    render();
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
    if (!choices) choices = buildChoices(card);

    const opts = choices
      .map((o) => {
        let cls = "";
        if (answered) {
          if (o.correct) cls = "right";
          else if (result && o.id === result.pickId) cls = "wrong";
        }
        return `<button class="lq-opt ${cls}" data-choice="${o.id}" ${answered ? "disabled" : ""}>${o.label}</button>`;
      })
      .join("");

    const reveal = answered
      ? `<div class="lq-reveal">
           ${scriptOn ? `<div class="lq-script">${toTamilScript(card.tamil)}</div>` : ""}
           <div class="lq-word">${card.tamil}</div>
         </div>`
      : `<div class="lq-hint">Listen, then choose the meaning</div>`;

    root.innerHTML = `
      <div class="lq">
        <header class="lq-hud">
          <button class="ghost small back-btn">← Back</button>
          <div class="lq-count">${Math.min(index + 1, queue.length)} / ${queue.length}</div>
        </header>

        <div class="lq-card ${answered ? (result.correct ? "ok" : "no") : ""}">
          <button class="lq-play" aria-label="Play word">🔊</button>
          ${reveal}
        </div>

        <div class="lq-grid">${opts}</div>

        ${answered ? `<button class="primary lq-next">${index + 1 >= queue.length ? "Finish" : "Next →"}</button>` : ""}
      </div>`;

    root.querySelector(".back-btn").onclick = onExit;
    root.querySelector(".lq-play").onclick = say;
    if (!answered) {
      root.querySelectorAll(".lq-opt").forEach((b) => {
        b.onclick = () => answer(b.dataset.choice);
      });
      setTimeout(say, 200); // auto-play each new word once its card mounts
    } else {
      root.querySelector(".lq-next").onclick = next;
    }
  }

  function end() {
    stopped = true;
    const total = correctCount + missed;
    const acc = total ? Math.round((correctCount / total) * 100) : 0;
    root.innerHTML = `
      <div class="lq lq-end">
        <div class="empty-state">
          <div class="empty-emoji">🎧</div>
          <h2>Quiz complete</h2>
          <div class="arc-final">
            <div class="tile"><b>${correctCount}/${total}</b><span>correct</span></div>
            <div class="tile"><b>${acc}%</b><span>accuracy</span></div>
          </div>
          <p>${missed ? `${missed} to review — now in your weak spots.` : "Perfect ear! 🎉"}</p>
          <div class="finish-actions">
            <button class="primary again-btn">Quiz again</button>
            <button class="ghost back-btn">Done</button>
          </div>
        </div>
      </div>`;
    root.querySelector(".back-btn").onclick = onExit;
    root.querySelector(".again-btn").onclick = () => {
      ac.abort();
      renderListenQuiz(root, { onExit, lessonId });
    };
  }

  // Number keys 1–4 pick an option; space/R replays the word.
  document.addEventListener(
    "keydown",
    (e) => {
      if (stopped) return;
      if (document.querySelector("#settings-drawer.open, .modal-overlay")) return;
      if (e.key === " " || e.key.toLowerCase() === "r") {
        e.preventDefault();
        say();
        return;
      }
      if (answered) {
        if (e.key === "Enter") next();
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= 4 && choices && choices[n - 1]) answer(choices[n - 1].id);
    },
    { signal: ac.signal }
  );

  if (!queue.length) {
    root.innerHTML = `<div class="lq"><div class="empty-state"><div class="empty-emoji">🎧</div>
      <h2>Nothing to quiz yet</h2><p>Study a few words first, then come back to test your ear.</p>
      <button class="primary back-btn">Back</button></div></div>`;
    root.querySelector(".back-btn").onclick = onExit;
    return;
  }
  render(); // render() auto-plays each new word (a click brought us here, so audio is allowed)
}
