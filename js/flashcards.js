// Flashcard study sessions driven by the SRS scheduler.

import { state, scheduleFor, commitReview, statsFor, newAllowance } from "./state.js";
import { review, isDue, isNew, previewInterval } from "./srs.js";
import { toTamilScript } from "./transliterate.js";
import { speak, ttsSupported } from "./tts.js";
import { examplesFor, breakdownChipsHTML } from "./examples.js";
import { starBtn, altInline, annotateHint, formalHint } from "./ui.js";

// Save-to-dictionary + register alternates, shown when a card is revealed.
function wordFooter(card) {
  return `<div class="word-footer">${starBtn(card)}${altInline(card)}</div>`;
}

const shortLabel = (l) => l.split(/\s*[&(]/)[0].trim();

// Topic chips for the revealed word (mirrors the dictionary's Topics column).
function tagChips(card) {
  const cat = Object.fromEntries(state.categories.map((c) => [c.id, c]));
  const chips = (card.tags || [])
    .filter((t) => cat[t])
    .map((t) => `<span class="ac-chip">${cat[t].emoji} ${shortLabel(cat[t].label)}</span>`)
    .join("");
  return chips ? `<div class="ac-chips">${chips}</div>` : "";
}

// A compact "how well do I know this" line: frequency, accuracy, mastery state.
function statLine(card) {
  const s = statsFor(card.id);
  const stateCls = s.mastered ? "known" : s.views ? "learning" : "new";
  const stateLabel = s.mastered ? "known" : s.views ? "learning" : "new";
  return `<div class="ac-stats">
      <span>${s.views || 0}× reviewed</span>
      <span>${s.accuracy == null ? "—" : s.accuracy + "% accurate"}</span>
      <span class="ac-state ${stateCls}">${stateLabel}</span>
    </div>`;
}

// Highlight tokens in a sentence that are (inflected forms of) `word`.
function highlight(sentence, word) {
  const w = word.split("/")[0].replace(/[()]/g, "").trim().toLowerCase();
  return sentence
    .split(/(\s+)/)
    .map((tok) => {
      const bare = tok.replace(/[.,?!]/g, "").toLowerCase();
      const hit = bare === w || (w.length >= 3 && bare.startsWith(w));
      return hit && tok.trim() ? `<strong>${tok}</strong>` : tok;
    })
    .join("");
}

function examplePanel(card) {
  const ex = examplesFor(card.tamil, 1)[0];
  if (!ex) return "";
  const chips = breakdownChipsHTML(ex.t);
  return `
    <div class="example-panel">
      <div class="ex-label">Used in a sentence</div>
      <div class="ex-tamil">${highlight(ex.t, card.tamil)}</div>
      <div class="ex-en">${ex.e}</div>
      <details class="breakdown">
        <summary>Grammar breakdown <span class="approx">approx.</span></summary>
        <div class="bd-chips">${chips}</div>
      </details>
    </div>`;
}

const RATINGS = [
  { key: 0, label: "Again", cls: "again" },
  { key: 1, label: "Hard", cls: "hard" },
  { key: 2, label: "Good", cls: "good" },
  { key: 3, label: "Easy", cls: "easy" },
];

// Only the most recent session should listen for keyboard ratings.
let keyController = null;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Keep a single sitting digestible; "Study more" starts the next batch.
const SESSION_CAP = 40;

// Build a study queue. Normal sessions: clear the most-overdue reviews first,
// then introduce new words up to the day's remaining allowance. "Study ahead"
// ignores both the cap and the due-date (you asked to plough on).
function buildQueue(cards, { studyAhead }) {
  if (studyAhead) return shuffle(cards).slice(0, SESSION_CAP);

  const due = cards.filter((c) => isDue(scheduleFor(c.id)));
  const reviews = due
    .filter((c) => !isNew(scheduleFor(c.id)))
    .sort((a, b) => scheduleFor(a.id).due - scheduleFor(b.id).due); // most overdue first
  const fresh = shuffle(due.filter((c) => isNew(scheduleFor(c.id))));

  const allowance = newAllowance();
  const chosenNew = allowance === Infinity ? fresh : fresh.slice(0, allowance);
  return [...reviews, ...chosenNew].slice(0, SESSION_CAP);
}

// True when there are new words left in this deck but the daily cap is spent —
// so the "all caught up" screen can explain why and offer to study ahead.
function cappedByNewLimit(cards) {
  if (newAllowance() > 0) return false;
  return cards.some((c) => isDue(scheduleFor(c.id)) && isNew(scheduleFor(c.id)));
}

export function renderStudy(root, { cards, title, onExit, studyAhead = false }) {
  keyController?.abort(); // tear down any previous session's key handler
  keyController = new AbortController();
  const queue = buildQueue(cards, { studyAhead });
  let index = 0;
  let flipped = false;
  let done = 0;

  if (queue.length === 0) {
    root.innerHTML = `
      <div class="study empty">
        <button class="ghost back-btn">← Back</button>
        <div class="empty-state">
          <div class="empty-emoji">✦</div>
          <h2>All caught up</h2>
          <p>${
            cappedByNewLimit(cards)
              ? `You've hit today's new-word limit (<strong>${state.settings.newPerDay}</strong>/day). Reviews are clear — study ahead to keep going, or raise the limit in Settings.`
              : `No cards are due in <strong>${title}</strong> right now. Come back later, or study ahead.`
          }</p>
          <button class="primary ahead-btn">Study ahead</button>
        </div>
      </div>`;
    root.querySelector(".back-btn").onclick = onExit;
    root.querySelector(".ahead-btn").onclick = () =>
      renderStudy(root, { cards, title, onExit, studyAhead: true });
    return;
  }

  const promptSide = state.settings.direction; // t2e -> show tamil first
  const setMode = state.settings.answerMode || "flip";
  const isRandom = setMode === "random";
  const MODE_POOL = ["flip", "type", "cloze", "choice"];
  let modeForIndex = -1;
  let currentMode = null;
  // Effective mode for the current card: the fixed session mode, or a fresh roll
  // per card when "random" is selected.
  function effMode() {
    if (!isRandom) return setMode;
    if (modeForIndex !== index) {
      currentMode = MODE_POOL[Math.floor(Math.random() * MODE_POOL.length)];
      modeForIndex = index;
    }
    return currentMode;
  }
  let lastCorrect = null; // for graded feedback after reveal
  let lastPick = null; // chosen option id in choice mode (to mark it wrong)
  let streak = 0; // consecutive correct answers this session (graded modes)
  let bestStreak = 0;
  let choiceForIndex = -1; // cache multiple-choice options per queue position
  let currentChoices = null;

  // Build 4 options for choice mode: the answer plus distractors drawn from the
  // same topic where possible (then same lesson, then anywhere) so misses teach
  // you to tell confusable words apart.
  function buildChoices(card) {
    const answerIsEnglish = promptSide === "t2e";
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
    return shuffle([card, ...picked]).map((c) => ({
      id: c.id,
      label: label(c),
      correct: c.id === card.id,
    }));
  }

  // The enriched "fact card" shown once a word is revealed — same panel whether
  // you got it right or wrong, so every card doubles as a mini-lesson.
  function answerCard(card, task, front) {
    const missNote =
      lastCorrect === false
        ? `<div class="ac-note">↺ Added to your weak spots — you'll see this one again soon.</div>`
        : "";
    // In flip mode the 3D card hides the prompt once turned, so restate it here —
    // now the reveal shows both the word and its meaning together. The other modes
    // keep the prompt on screen already, so they don't need this.
    const promptHeader =
      task.kind === "flip" ? `<div class="ac-prompt">${front}</div>` : "";
    return `
      <div class="answer-card ${lastCorrect === false ? "miss" : lastCorrect === true ? "hit" : ""}">
        ${promptHeader}
        ${wordFooter(card)}
        ${formalHint(card) ? `<div class="ac-formal">${formalHint(card)}</div>` : ""}
        ${tagChips(card)}
        ${task.kind !== "cloze" ? examplePanel(card) : ""}
        ${statLine(card)}
        ${missNote}
      </div>`;
  }

  // Fold romanised Tamil to bare ASCII so learners can type without diacritics
  // ("vaṇakkam" ≈ "vanakkam").
  const fold = (s) =>
    s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  const checkTamil = (typed, card) => {
    const t = fold(typed);
    return t.length > 0 && card.tamil.split("/").some((v) => fold(v) === t);
  };
  function checkEnglish(typed, card) {
    const t = typed.trim().toLowerCase().replace(/[^a-z ]/g, "").trim();
    if (!t) return false;
    return card.english
      .toLowerCase()
      .split(/[;,]/)
      .map((s) => s.replace(/\([^)]*\)/g, "").trim())
      .filter(Boolean)
      .some((sn) => sn === t || sn.split(/\s+/).includes(t) || (t.length >= 4 && sn.includes(t)));
  }
  // Blank the target word in an example sentence for cloze practice.
  function clozeParts(card) {
    const ex = examplesFor(card.tamil, 1)[0];
    if (!ex) return null;
    const w = fold(card.tamil.split("/")[0]);
    let answer = null;
    const html = ex.t
      .split(/(\s+)/)
      .map((tok) => {
        const bare = tok.replace(/[.,?!]/g, "");
        if (!answer && bare && (fold(bare) === w || (w.length >= 3 && fold(bare).startsWith(w)))) {
          answer = bare;
          return tok.replace(bare, `<span class="cloze-gap">?</span>`);
        }
        return tok;
      })
      .join("");
    return answer ? { ex, html, answer } : null;
  }

  function frontBack(card) {
    const speakBtn = ttsSupported()
      ? `<button class="speak-btn" data-speak aria-label="Play pronunciation" title="Play pronunciation">🔊</button>`
      : "";
    const tamilBlock = `
      <div class="face-tamil">
        ${state.settings.script ? `<div class="script">${toTamilScript(card.tamil)}</div>` : ""}
        <div class="roman">${card.tamil} ${speakBtn}</div>
        ${card.hint ? `<div class="hint">${annotateHint(card.hint)}</div>` : ""}
      </div>`;
    const englishBlock = `<div class="face-english">${card.english}</div>`;
    return promptSide === "t2e"
      ? { front: tamilBlock, back: englishBlock }
      : { front: englishBlock, back: tamilBlock };
  }

  // What is being asked of the current card, given the mode.
  function taskFor(card) {
    const mode = effMode();
    if (mode === "choice") {
      if (choiceForIndex !== index) {
        currentChoices = buildChoices(card);
        choiceForIndex = index;
      }
      return { kind: "choice", options: currentChoices };
    }
    if (mode === "cloze") {
      const cz = clozeParts(card);
      if (cz) return { kind: "cloze", cz, check: (t) => fold(t) === fold(cz.answer) || checkTamil(t, card) };
    }
    if (mode === "type" || mode === "cloze") {
      return promptSide === "t2e"
        ? { kind: "type", lang: "English meaning", check: (t) => checkEnglish(t, card) }
        : { kind: "type", lang: "Tamil (romanised)", check: (t) => checkTamil(t, card) };
    }
    return { kind: "flip" };
  }

  function choiceStage(task, front, lessonTag) {
    const opts = task.options
      .map((o) => {
        const cls = flipped ? (o.correct ? "right" : o.id === lastPick ? "wrong" : "") : "";
        return `<button class="choice-opt ${cls}" data-choice="${o.id}" ${flipped ? "disabled" : ""}>${o.label}</button>`;
      })
      .join("");
    return `
      <div class="card-stage">
        <div class="prompt-card choice-card ${flipped ? (lastCorrect ? "ok" : "no") : ""}">
          <div class="card-corner">${lessonTag}</div>
          <div class="prompt-content"><div class="prompt-side">${front}</div></div>
          ${flipped ? `<div class="reveal-banner ${lastCorrect ? "ok" : "no"}">${lastCorrect ? "✓ Correct" : "✗ Not quite"}</div>` : ""}
          <div class="choice-grid">${opts}</div>
        </div>
      </div>`;
  }

  function flipStage(front, back, lessonTag) {
    return `
      <div class="card-stage">
        <div class="flashcard ${flipped ? "flipped" : ""}" role="button" tabindex="0" aria-label="Flashcard, activate to reveal">
          <div class="card-inner">
            <div class="card-face card-front">
              <div class="card-corner">${lessonTag}</div>
              <div class="face-content">${front}</div>
              <div class="tap-hint">tap / space to flip</div>
            </div>
            <div class="card-face card-back">
              <div class="card-corner">${lessonTag}</div>
              <div class="face-content">${back}</div>
            </div>
          </div>
        </div>
      </div>`;
  }

  function promptStage(task, front, back, lessonTag) {
    const prompt =
      task.kind === "cloze"
        ? `<div class="cloze-sentence">${
            flipped ? task.cz.html.replace(/<span class="cloze-gap">\?<\/span>/, `<strong>${task.cz.answer}</strong>`) : task.cz.html
          }</div><div class="cloze-en">${task.cz.ex.e}</div>`
        : `<div class="prompt-side">${front}</div>`;
    const ask = task.kind === "cloze" ? "the missing word" : `the ${task.lang}`;
    const body = flipped
      ? `<div class="reveal-banner ${lastCorrect ? "ok" : "no"}">${lastCorrect ? "✓ Correct" : "Answer"}</div>
         <div class="answer-reveal">${back}</div>`
      : `<form class="answer-form">
           <input class="answer-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
                  placeholder="Type ${ask}…" aria-label="Your answer" />
           <button class="primary check-btn" type="submit">Check</button>
         </form>`;
    return `
      <div class="card-stage">
        <div class="prompt-card ${flipped ? (lastCorrect ? "ok" : "no") : ""}">
          <div class="card-corner">${lessonTag}</div>
          <div class="prompt-content">${prompt}</div>
          ${body}
        </div>
      </div>`;
  }

  function render() {
    const card = queue[index];
    const graded = effMode() !== "flip";
    const { front, back } = frontBack(card);
    const task = taskFor(card);
    const lessonTag =
      card.lesson != null
        ? `<span class="chip">Lesson ${card.lesson}</span>`
        : `<span class="chip muted">Extra</span>`;

    const stage =
      task.kind === "flip"
        ? flipStage(front, back, lessonTag)
        : task.kind === "choice"
        ? choiceStage(task, front, lessonTag)
        : promptStage(task, front, back, lessonTag);

    root.innerHTML = `
      <div class="study">
        <header class="study-head">
          <button class="ghost back-btn">← Back</button>
          <div class="study-title">${title}</div>
          <div class="study-meta">
            ${graded && streak > 0 ? `<span class="study-streak ${streak >= 3 ? "hot" : ""}">🔥 ${streak}</span>` : ""}
            <span class="study-count">${done} / ${queue.length}</span>
          </div>
        </header>
        <div class="progress-track"><div class="progress-fill" style="width:${Math.min(100, (done / queue.length) * 100)}%"></div></div>

        ${stage}
        ${flipped ? answerCard(card, task, front) : ""}

        <div class="rating ${flipped ? "" : "hidden"}">
          ${RATINGS.map(
            (r) =>
              `<button class="rate ${r.cls}" data-rate="${r.key}">
                 <span class="rate-label">${r.label}</span>
                 <span class="rate-int">${previewInterval(scheduleFor(card.id), r.key)}</span>
               </button>`
          ).join("")}
        </div>
      </div>`;

    root.querySelector(".back-btn").onclick = onExit;

    if (task.kind === "flip") {
      const cardEl = root.querySelector(".flashcard");
      cardEl.onclick = flip;
      cardEl.onkeydown = (e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          flip();
        }
      };
      if (!flipped) cardEl.focus();
    } else if (task.kind === "choice") {
      if (!flipped) {
        root.querySelectorAll(".choice-opt").forEach((b) => {
          b.onclick = () => {
            const opt = task.options.find((o) => String(o.id) === b.dataset.choice);
            lastPick = opt.id;
            lastCorrect = opt.correct;
            reveal();
          };
        });
      }
    } else {
      const form = root.querySelector(".answer-form");
      if (form) {
        const input = form.querySelector(".answer-input");
        form.onsubmit = (e) => {
          e.preventDefault();
          lastCorrect = task.check(input.value);
          reveal();
        };
        input.focus();
      }
    }

    root.querySelectorAll(".rate").forEach((b) => {
      b.onclick = () => rate(Number(b.dataset.rate));
    });
    root.querySelectorAll("[data-speak]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        speak(toTamilScript(queue[index].tamil));
      };
    });
  }

  function reveal() {
    if (flipped) return;
    flipped = true;
    render();
    if (state.settings.speakOnFlip) speak(toTamilScript(queue[index].tamil));
  }
  const flip = reveal; // flip cards reveal the same way

  function rate(rating) {
    if (!flipped) return;
    const card = queue[index];
    const graded = effMode() !== "flip";
    // In graded modes (type/cloze/choice) a wrong answer forces "Again".
    const effective = lastCorrect === false ? 0 : rating;
    commitReview(card.id, review(scheduleFor(card.id), effective), effective);

    if (graded) {
      if (lastCorrect) {
        streak += 1;
        bestStreak = Math.max(bestStreak, streak);
      } else {
        streak = 0;
      }
    }

    if (effective === 0) queue.push(card); // return later this session
    done += 1;
    index += 1;
    flipped = false;
    lastCorrect = null;
    lastPick = null;

    if (index >= queue.length) return finish();
    render();
  }

  function finish() {
    root.innerHTML = `
      <div class="study">
        <div class="empty-state">
          <div class="empty-emoji">🌾</div>
          <h2>Session complete</h2>
          <p>You reviewed <strong>${done}</strong> cards in ${title}.${
            bestStreak >= 3 ? ` Best streak: <strong>🔥 ${bestStreak}</strong>.` : ""
          }</p>
          <div class="finish-actions">
            <button class="primary again-btn">Study more</button>
            <button class="ghost back-btn">Back to dashboard</button>
          </div>
        </div>
      </div>`;
    root.querySelector(".back-btn").onclick = onExit;
    root.querySelector(".again-btn").onclick = () =>
      renderStudy(root, { cards, title, onExit, studyAhead: true });
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (flipped && ["1", "2", "3", "4"].includes(e.key)) rate(Number(e.key) - 1);
    },
    { signal: keyController.signal }
  );

  render();
}
