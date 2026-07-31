// Surprise quizzes: every so often (per the frequency setting) a quick
// multiple-choice pop-up appears to test recall. Answers feed the SRS.

import { state, scheduleFor, commitReview } from "./state.js";
import { review } from "./srs.js";
import { toTamilScript } from "./transliterate.js";

let timer = null;

// Randomised delay window (ms) per frequency setting.
function delay() {
  const min = (m) => m * 60 * 1000;
  if (state.settings.surprise === "frequent") return min(3) + Math.random() * min(4);
  return min(6) + Math.random() * min(8); // "occasional"
}

function canShow() {
  return (
    document.visibilityState === "visible" &&
    !document.querySelector(".modal-overlay") &&
    !/^#\/(study|script|arcade)/.test(location.hash)
  );
}

function pick(n, from) {
  return [...from].sort(() => Math.random() - 0.5).slice(0, n);
}

function chooseWord() {
  // Prefer words already seen (a real test); otherwise any word.
  const seen = state.vocab.filter((c) => {
    const s = state.schedules[c.id];
    return s && s.reps > 0;
  });
  const pool = seen.length >= 4 ? seen : state.vocab;
  return pool[Math.floor(Math.random() * pool.length)];
}

function showQuiz() {
  const card = chooseWord();
  const distractors = pick(
    3,
    state.vocab.filter((c) => c.id !== card.id && c.english !== card.english)
  );
  const options = pick(4, [card, ...distractors]);

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay surprise-overlay";
  overlay.innerHTML = `
    <div class="modal-card surprise" role="dialog" aria-label="Surprise quiz">
      <button class="modal-close" aria-label="Dismiss">✕</button>
      <div class="surprise-eyebrow">✦ Surprise quiz</div>
      <div class="surprise-prompt">
        ${state.settings.script ? `<div class="surprise-script">${toTamilScript(card.tamil)}</div>` : ""}
        <div class="surprise-tamil">${card.tamil}</div>
      </div>
      <p class="surprise-q">What does it mean?</p>
      <div class="surprise-options">
        ${options
          .map((o) => `<button class="surprise-opt" data-id="${o.id}">${o.english}</button>`)
          .join("")}
      </div>
      <div class="surprise-foot">
        <span class="surprise-result"></span>
        <button class="ghost small surprise-next" hidden>Done</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => {
    overlay.remove();
    reschedule();
  };
  overlay.querySelector(".modal-close").onclick = close;
  overlay.querySelector(".surprise-next").onclick = close;
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  let answered = false;
  overlay.querySelectorAll(".surprise-opt").forEach((btn) => {
    btn.onclick = () => {
      if (answered) return;
      answered = true;
      const rightId = card.id;
      const isRight = Number(btn.dataset.id) === rightId;
      overlay.querySelectorAll(".surprise-opt").forEach((b) => {
        b.disabled = true;
        if (Number(b.dataset.id) === rightId) b.classList.add("right");
      });
      if (!isRight) btn.classList.add("wrong");

      // Feed the SRS: correct → Good, wrong → Again.
      commitReview(card.id, review(scheduleFor(card.id), isRight ? 2 : 0), isRight ? 2 : 0);

      const res = overlay.querySelector(".surprise-result");
      res.textContent = isRight ? "Correct — nice." : `It's “${card.english}”.`;
      res.className = `surprise-result ${isRight ? "ok" : "no"}`;
      overlay.querySelector(".surprise-next").hidden = false;
    };
  });
}

export function reschedule() {
  clearTimeout(timer);
  if (state.settings.surprise === "off") return;
  timer = setTimeout(function tick() {
    if (canShow()) showQuiz();
    else timer = setTimeout(tick, 45 * 1000); // busy right now — try again soon
  }, delay());
}

export function initSurprise() {
  reschedule();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.settings.surprise !== "off" && !timer) {
      reschedule();
    }
  });
}

// Exposed for manual testing from the console.
export function showSurpriseNow() {
  if (!document.querySelector(".modal-overlay")) showQuiz();
}
