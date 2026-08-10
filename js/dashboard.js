// Dashboard: greeting, streak, overall progress, and the lesson grid.

import {
  state, lessonStats, overallStats, currentStreak, reviewsToday, weakCards, breakdown, newToday,
  dailyReviewPlan, isLessonUnlocked,
} from "./state.js";
import { isDue } from "./srs.js";
import { honestDueCount } from "./overview.js";
import { timeStats, humanizeDuration } from "./timetrack.js";
import { toTamilScript } from "./transliterate.js";

function ring(pct, label, sub) {
  const r = 34;
  const circ = 2 * Math.PI * r;
  const off = circ * (1 - pct / 100);
  return `
    <div class="ring">
      <svg viewBox="0 0 80 80">
        <circle class="ring-bg" cx="40" cy="40" r="${r}"></circle>
        <circle class="ring-fg" cx="40" cy="40" r="${r}"
                stroke-dasharray="${circ}" stroke-dashoffset="${off}"></circle>
      </svg>
      <div class="ring-label"><strong>${label}</strong><span>${sub}</span></div>
    </div>`;
}

export function renderDashboard(root, nav) {
  const o = overallStats();
  const streak = currentStreak();
  const today = reviewsToday();
  const plan = dailyReviewPlan(); // reviews due + new-word allowance, unlocked lessons only
  const totalDue = plan.sessionSize;
  const weakCount = weakCards().length;
  const ts = timeStats();

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Kaalai vaṇakkam" : hour < 17 ? "Vaṇakkam" : "Maalai vaṇakkam";

  root.innerHTML = `
    <div class="dashboard">
      <section class="hero">
        <div class="hero-text">
          <p class="eyebrow">${greeting} · Colloquial Tamil</p>
          <h1>Learn Tamil, one dialogue at a time.</h1>
          <p class="lede">Sixteen lessons from Asher &amp; Annamalai's course, turned into
             spaced-repetition flashcards and an annotatable reader.</p>
          <div class="hero-actions">
            <button class="primary big" id="daily">
              Daily review ${totalDue ? `<span class="badge">${totalDue}</span>` : ""}
            </button>
            <button class="ghost big" id="study-all">Study all vocabulary</button>
            <button class="ghost big" id="arcade">⚡ Arcade</button>
            <button class="ghost big" id="build">🧩 Build sentences</button>
            ${weakCount ? `<button class="ghost big" id="drill-weak">🎯 Drill weak spots <span class="badge warn">${weakCount}</span></button>` : ""}
          </div>
        </div>
        <div class="hero-stats">
          ${ring(o.masteryPct, `${o.masteryPct}%`, "mastered")}
          <div class="stat-tiles">
            <div class="tile"><b>${streak}</b><span>day streak ${streak ? "🔥" : ""}</span></div>
            <div class="tile"><b>${today}</b><span>reviewed today</span></div>
            <div class="tile"><b>${newToday()}${state.settings.newPerDay ? ` / ${state.settings.newPerDay}` : ""}</b><span>new today</span></div>
            <div class="tile"><b>${o.seen}</b><span>of ${o.total} words seen</span></div>
            <div class="tile"><b>${humanizeDuration(ts.total)}</b><span>time learning</span></div>
            <a href="#/progress" class="stat-link" id="open-progress">Calendar &amp; planner →</a>
          </div>
        </div>
      </section>

      <section class="lessons collapsed">
        <div class="section-head">
          <h2>Lessons</h2>
          <div class="section-head-actions">
            <button class="ghost small" id="toggle-lessons" aria-expanded="false"></button>
            <button class="ghost small" id="open-reader">Open the book →</button>
          </div>
        </div>
        <div class="lesson-grid"></div>
      </section>

      ${
        state.categories.length
          ? `<section class="topics">
               <div class="section-head"><h2>Topics</h2><span class="section-note">practice words by theme</span></div>
               <div class="topic-grid"></div>
             </section>`
          : ""
      }
    </div>`;

  const grid = root.querySelector(".lesson-grid");
  grid.innerHTML = state.lessons.map((l) => lessonCard(l)).join("");
  const extra = state.byLesson.extra || [];
  if (extra.length) grid.insertAdjacentHTML("beforeend", extraCard(extra.length));

  const topicGrid = root.querySelector(".topic-grid");
  if (topicGrid) {
    topicGrid.innerHTML = state.categories.map((c) => topicCard(c)).join("");
    topicGrid.querySelectorAll("[data-cat]").forEach((el) => {
      el.onclick = () => (location.hash = `#/overview/cat-${el.dataset.cat}`);
    });
  }

  root.querySelector("#daily").onclick = () => nav.studyDue();
  root.querySelector("#study-all").onclick = () => nav.studyAll();
  root.querySelector("#arcade").onclick = () => nav.arcade();
  root.querySelector("#build").onclick = () => (location.hash = `#/build`);
  const drillBtn = root.querySelector("#drill-weak");
  if (drillBtn) drillBtn.onclick = () => (location.hash = `#/study/weak/all`);
  root.querySelector("#open-reader").onclick = () => nav.read();

  // Collapse the lesson grid to the first few cards so Topics stays reachable;
  // a toggle expands the full list. CSS hides the overflow cards when collapsed.
  const lessonsSection = root.querySelector(".lessons");
  const toggleLessons = root.querySelector("#toggle-lessons");
  const totalCards = grid.children.length;
  const COLLAPSED_COUNT = 6;
  if (totalCards > COLLAPSED_COUNT) {
    const syncToggle = () => {
      const collapsed = lessonsSection.classList.contains("collapsed");
      toggleLessons.textContent = collapsed ? `Show all ${totalCards} ▾` : "Show fewer ▴";
      toggleLessons.setAttribute("aria-expanded", String(!collapsed));
    };
    toggleLessons.onclick = () => {
      lessonsSection.classList.toggle("collapsed");
      syncToggle();
    };
    syncToggle();
  } else {
    lessonsSection.classList.remove("collapsed");
    toggleLessons.remove();
  }
  root.querySelector("#open-progress").onclick = (e) => {
    e.preventDefault();
    nav.progress();
  };
  grid.querySelectorAll("[data-lesson]").forEach((el) => {
    el.onclick = () => nav.studyLesson(el.dataset.lesson);
  });
}

function lessonCard(l) {
  const s = lessonStats(l.id);
  const scriptOn = state.settings.script;
  const locked = !isLessonUnlocked(l.id);
  const due = honestDueCount(state.byLesson[l.id] || []);
  const topRight = locked
    ? `<span class="lc-lock" title="Locked — master the previous lesson, or unlock it">🔒</span>`
    : due
    ? `<span class="lc-due">${due} due</span>`
    : `<span class="lc-done">✓</span>`;
  return `
    <button class="lesson-card ${locked ? "locked" : ""}" data-lesson="${l.id}">
      <div class="lc-top">
        <span class="lc-num">${l.id}</span>
        ${topRight}
      </div>
      <div class="lc-title">
        ${scriptOn ? `<div class="lc-script">${toTamilScript(l.tamil)}</div>` : ""}
        <em>${l.tamil}</em>
      </div>
      <div class="lc-en">${l.english}</div>
      <div class="lc-theme">${l.theme}</div>
      <div class="lc-foot">
        <div class="bar"><div class="bar-fill" style="width:${s.masteryPct}%"></div></div>
        <span class="lc-count">${s.mastered}/${s.total}</span>
      </div>
    </button>`;
}

function topicCard(c) {
  const cards = state.byTag[c.id] || [];
  const now = Date.now();
  const { neu, learning, mastered } = breakdown(cards);
  let due = 0;
  for (const card of cards) {
    if (isDue(state.schedules[card.id], now)) due += 1;
  }
  const pct = cards.length ? Math.round((mastered / cards.length) * 100) : 0;
  return `
    <button class="topic-card" data-cat="${c.id}">
      <span class="tc-emoji">${c.emoji}</span>
      <span class="tc-body">
        <span class="tc-label">${c.label}</span>
        <span class="tc-count">${c.count} words${due ? ` · ${due} due` : ""}</span>
        <span class="bar"><span class="bar-fill" style="width:${pct}%"></span></span>
        <span class="tc-mastery"><b class="c-master">${mastered}</b> known · <b class="c-learn">${learning}</b> learning · <b class="c-new">${neu}</b> new</span>
      </span>
    </button>`;
}

function extraCard(count) {
  return `
    <button class="lesson-card extra" data-lesson="extra">
      <div class="lc-top"><span class="lc-num">✦</span></div>
      <div class="lc-title"><em>Extra vocabulary</em></div>
      <div class="lc-en">Words from the glossary without a lesson tag</div>
      <div class="lc-foot"><span class="lc-count">${count} words</span></div>
    </button>`;
}
