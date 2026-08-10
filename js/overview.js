// Lesson / deck synopsis shown before a study session — a calm "here's what
// you're getting into" screen you can read through before testing yourself.

import {
  state, lessonStats, scheduleFor, pinnedTracks,
  isLessonUnlocked, unlockLesson, gatingLesson, dailyReviewPlan,
  newAllowance, isMastered,
} from "./state.js";
import { isDue, isNew } from "./srs.js";
import { toTamilScript } from "./transliterate.js";
import { speak, ttsSupported } from "./tts.js";
import { playTrackN, currentTrack } from "./player.js";
import { altAttr, annotateHint, formalHint } from "./ui.js";

const PREVIEW_CAP = 150; // cap the rendered word list for the large aggregate decks

// Status of a card for the little dot in the word list.
function status(cardId) {
  const s = state.schedules[cardId];
  if (!s || isNew(s)) return { cls: "new", label: "New" };
  if (isMastered(s)) return { cls: "mastered", label: "Mastered" };
  return { cls: "learning", label: "Learning" };
}

function statBlock(cards) {
  const now = Date.now();
  let neu = 0, learning = 0, mastered = 0, due = 0;
  for (const c of cards) {
    const s = state.schedules[c.id];
    if (!s || isNew(s)) neu++;
    else if (isMastered(s)) mastered++;
    else learning++;
    if (isDue(s, now)) due++;
  }
  return { total: cards.length, neu, learning, mastered, due };
}

// What a real (capped) session will actually serve: due reviews plus however
// many brand-new words today's allowance still permits, up to the session cap.
const SESSION_CAP = 40;
export function honestDueCount(cards) {
  const now = Date.now();
  let dueReviews = 0, dueNew = 0;
  for (const c of cards) {
    const s = state.schedules[c.id];
    if (!isDue(s, now)) continue;
    if (isNew(s)) dueNew++;
    else dueReviews++;
  }
  return Math.min(SESSION_CAP, dueReviews + Math.min(dueNew, newAllowance()));
}

export function renderOverview(root, deck, nav) {
  const { cards, title, kind, lesson } = deck;
  const st = statBlock(cards);
  const scriptOn = state.settings.script;
  const locked = kind === "lesson" && lesson && !isLessonUnlocked(lesson.id);
  const gate = locked ? gatingLesson(lesson.id) : null;
  const plan = kind === "due" ? dailyReviewPlan() : null;

  // Hero copy adapts to lesson vs aggregate decks.
  let num, heroScript, heroTamil, heroEn, theme;
  if (kind === "lesson" && lesson) {
    num = lesson.id;
    heroScript = scriptOn ? toTamilScript(lesson.tamil) : "";
    heroTamil = lesson.tamil;
    heroEn = lesson.english;
    theme = lesson.theme;
  } else if (kind === "category") {
    num = deck.category.emoji;
    heroTamil = deck.category.label;
    heroEn = `${st.total} word${st.total === 1 ? "" : "s"} in this topic`;
    theme = "";
  } else if (kind === "weak") {
    num = "🎯";
    heroTamil = "Weak spots";
    heroEn = st.total
      ? `${st.total} word${st.total === 1 ? "" : "s"} you keep missing — worst first`
      : "Nothing to drill yet — miss a few and they'll collect here";
    theme = "";
  } else {
    num = "✦";
    heroTamil = title;
    heroEn =
      kind === "due"
        ? plan.sessionSize === 0
          ? "You're all caught up — nothing due right now"
          : `${plan.sessionSize} to study now · ${plan.due} review${plan.due === 1 ? "" : "s"} + ${plan.newToShow} new`
        : kind === "extra"
        ? "Words from the glossary without a lesson tag"
        : "Every word in the course";
    theme = "";
  }

  // The primary button reflects what a real session will serve: for Daily Review
  // that's the capped plan size; for a lesson it's the honest due count (respecting
  // the daily new-word allowance); weak spots run the whole list.
  const startCount = kind === "due" ? plan.sessionSize : honestDueCount(cards);
  const startLabel =
    kind === "weak" ? "Drill these" : startCount > 0 ? `Start review · ${startCount}` : "Start studying";
  const startHash =
    kind === "weak" || startCount === 0 ? `#/study/${deck.key}/all` : `#/study/${deck.key}`;

  // Book audio pinned to this lesson (if any).
  const tracks = kind === "lesson" ? pinnedTracks(lesson.id) : [];
  const listenStrip =
    kind === "lesson" && state.audio.length
      ? `<div class="ov-listen">
           <span class="ov-listen-label">🎧 Listening</span>
           ${
             tracks.length
               ? tracks
                   .map(
                     (t) =>
                       `<button class="track-chip" data-play="${t.n}">Track ${t.n}</button>`
                   )
                   .join("")
               : `<span class="ov-listen-none">No tracks pinned yet —</span>`
           }
           <a class="ov-listen-link" href="#/listen">${tracks.length ? "manage in Listen" : "pin some in Listen"} →</a>
         </div>`
      : "";

  const rows = cards
    .slice(0, PREVIEW_CAP)
    .map((c) => {
      const s = status(c.id);
      const from = kind !== "lesson" && c.lesson != null ? `<span class="wl-lesson">L${c.lesson}</span>` : "";
      const speakBtn = ttsSupported()
        ? `<button class="wl-speak" data-speak="${c.id}" aria-label="Play pronunciation" title="Play pronunciation">🔊</button>`
        : "";
      return `
        <li class="wl-row">
          <span class="wl-dot ${s.cls}" title="${s.label}"></span>
          <span class="wl-tamil">
            ${scriptOn ? `<span class="wl-script">${toTamilScript(c.tamil)}</span>` : ""}
            <span class="wl-roman"${altAttr(c)}>${c.tamil}</span>
            ${c.hint ? `<span class="wl-hint">${annotateHint(c.hint)}</span>` : ""}
            ${formalHint(c)}
          </span>
          <span class="wl-en">${c.english}</span>
          ${speakBtn}
          ${from}
        </li>`;
    })
    .join("");
  const more = cards.length > PREVIEW_CAP ? `<li class="wl-more">…and ${cards.length - PREVIEW_CAP} more</li>` : "";

  // Grammar notes (the book's "Language points") for this lesson.
  const notes = kind === "lesson" ? state.grammar[lesson.id] || [] : [];
  const isExample = (p) =>
    /^\d+\s/.test(p) || (/[ṭḍṇḷḻṣ]/.test(p) && (p.includes(";") || p.length < 48));
  const grammarBlock = notes.length
    ? `<details class="ov-grammar">
         <summary><span>Grammar notes</span><span class="ov-grammar-count">${notes.length} topic${notes.length === 1 ? "" : "s"}</span></summary>
         <div class="ov-grammar-body">
           ${notes
             .map(
               (s) => `
             <section class="g-section">
               ${s.h ? `<h3>${s.h}</h3>` : ""}
               ${s.body.map((p) => `<p class="${isExample(p) ? "g-eg" : "g-p"}">${p}</p>`).join("")}
             </section>`
             )
             .join("")}
         </div>
       </details>`
    : "";

  root.innerHTML = `
    <div class="overview">
      <button class="ghost small back-btn">← Back</button>

      <section class="ov-hero">
        <div class="ov-num">${num}</div>
        <div class="ov-titles">
          ${heroScript ? `<div class="ov-script">${heroScript}</div>` : ""}
          <h1>${heroTamil}</h1>
          <p class="ov-en">${heroEn}</p>
          ${theme ? `<p class="ov-theme">${theme}</p>` : ""}
        </div>
      </section>

      <div class="ov-stats">
        <div class="ov-stat"><b>${st.total}</b><span>words</span></div>
        <div class="ov-stat"><b class="c-new">${st.neu}</b><span>new</span></div>
        <div class="ov-stat"><b class="c-learn">${st.learning}</b><span>learning</span></div>
        <div class="ov-stat"><b class="c-master">${st.mastered}</b><span>mastered</span></div>
      </div>

      <div class="ov-actions">
        ${
          locked
            ? `<div class="ov-locked">
                 <span class="ov-lock-icon">🔒</span>
                 <p>Locked${gate ? ` — master ~80% of <strong>Lesson ${gate.id}</strong> to open this next` : ""}.</p>
                 <button class="primary big unlock-btn">Unlock anyway</button>
               </div>`
            : `<button class="primary big start-btn">${startLabel}</button>
               ${st.due > 0 ? `<button class="ghost big all-btn">Study all ${st.total} words</button>` : ""}`
        }
        ${
          kind === "lesson" && (state.dialogues[lesson.id] || []).length
            ? `<button class="ghost big dlg-btn">Read the dialogues →</button>`
            : ""
        }
        ${
          kind === "lesson" && state.sentences.some((s) => String(s.lesson) === String(lesson.id))
            ? `<button class="ghost big build-btn">🧩 Build sentences →</button>`
            : ""
        }
      </div>

      ${listenStrip}
      ${grammarBlock}

      <section class="ov-list">
        <div class="ov-list-head">
          <h2>Vocabulary</h2>
          <span class="ov-list-count">${cards.length} word${cards.length === 1 ? "" : "s"}</span>
        </div>
        <p class="ov-list-note">Read through these first — then test yourself.</p>
        <ul class="wordlist">${rows}${more}</ul>
      </section>
    </div>`;

  root.querySelector(".back-btn").onclick = nav.home;
  const startBtn = root.querySelector(".start-btn");
  if (startBtn) startBtn.onclick = () => (location.hash = startHash);
  root.querySelector(".all-btn") && (root.querySelector(".all-btn").onclick = () => (location.hash = `#/study/${deck.key}/all`));
  root.querySelector(".dlg-btn") && (root.querySelector(".dlg-btn").onclick = () => (location.hash = `#/dialogue/${deck.key}`));
  root.querySelector(".build-btn") && (root.querySelector(".build-btn").onclick = () => (location.hash = `#/build/${deck.key}`));
  const unlockBtn = root.querySelector(".unlock-btn");
  if (unlockBtn)
    unlockBtn.onclick = () => {
      unlockLesson(lesson.id);
      renderOverview(root, deck, nav); // re-render now that it's open
    };

  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  root.querySelectorAll("[data-speak]").forEach((b) => {
    b.onclick = () => speak(toTamilScript(byId[b.dataset.speak].tamil));
  });
  root.querySelectorAll(".ov-listen [data-play]").forEach((b) => {
    b.onclick = () => playTrackN(Number(b.dataset.play));
  });
}
