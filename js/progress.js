// Progress view: an activity calendar (with a per-day breakdown) and a study
// planner that works out the pace needed to hit a goal by a target date.

import { state, dayStat, activityStats, currentStreak, lessonStats } from "./state.js";
import { isNew } from "./srs.js";
import { timeStats, timeOnDay, humanizeDuration, ACTIVITY_LABELS } from "./timetrack.js";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

const key = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmtDate = (k) => {
  const [y, m, d] = k.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

function level(r) {
  if (!r) return 0;
  if (r < 5) return 1;
  if (r < 15) return 2;
  if (r < 30) return 3;
  return 4;
}

// Words seen / mastered across the whole course.
function counts() {
  let seen = 0, mastered = 0;
  for (const c of state.vocab) {
    const s = state.schedules[c.id];
    if (s && !isNew(s)) seen += 1;
    if (s && s.interval >= 7) mastered += 1;
  }
  return { total: state.vocab.length, seen, mastered };
}

export function renderProgress(root) {
  const today = new Date();
  const view = state._progMonth ? new Date(state._progMonth) : new Date(today.getFullYear(), today.getMonth(), 1);
  const sel = state._progSel || key(today);
  const goal = state._progGoal || "seen";
  const days = state._progDays || 30;

  const act = activityStats();
  const c = counts();
  const streak = currentStreak();
  const ts = timeStats();

  // Per-activity time breakdown, largest first, as labelled rows with a bar.
  const timeRows = Object.entries(ts.byActivity)
    .filter(([, ms]) => ms > 0)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([bucket, ms]) => `
        <li class="time-row">
          <span class="time-label">${ACTIVITY_LABELS[bucket] || bucket}</span>
          <span class="time-bar"><span class="time-fill" style="width:${ts.total ? (ms / ts.total) * 100 : 0}%"></span></span>
          <b class="time-val">${humanizeDuration(ms)}</b>
        </li>`
    )
    .join("");

  // ---- calendar grid ----
  const y = view.getFullYear(), m = view.getMonth();
  const first = new Date(y, m, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday-first
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(`<div class="cal-cell empty"></div>`);
  for (let d = 1; d <= daysInMonth; d++) {
    const k = key(new Date(y, m, d));
    const r = dayStat(k).r;
    const isToday = k === key(today);
    const isSel = k === sel;
    const future = Date.parse(k) > Date.parse(key(today));
    cells.push(`
      <button class="cal-cell lvl${level(r)} ${isToday ? "today" : ""} ${isSel ? "sel" : ""} ${future ? "future" : ""}"
              data-day="${k}" ${future ? "disabled" : ""} title="${r} review${r === 1 ? "" : "s"}">
        <span class="cal-num">${d}</span>
      </button>`);
  }

  // ---- selected-day breakdown ----
  const ds = dayStat(sel);
  const lessonLines = Object.entries(ds.L)
    .sort((a, b) => b[1] - a[1])
    .map(([lid, n]) => {
      const l = state.lessons.find((x) => String(x.id) === String(lid));
      return `<li><span>${l ? `Lesson ${l.id} · ${l.english}` : "Extra"}</span><b>${n}</b></li>`;
    })
    .join("");
  const dayTime = timeOnDay(sel);
  const breakdown = ds.r || dayTime
    ? `<div class="day-stats">
         <div class="ds-tile"><b>${ds.r}</b><span>reviews</span></div>
         <div class="ds-tile"><b>${ds.r ? Math.round((ds.c / ds.r) * 100) : 0}%</b><span>correct</span></div>
         <div class="ds-tile"><b>${ds.n}</b><span>new words</span></div>
         <div class="ds-tile"><b>${humanizeDuration(dayTime)}</b><span>time</span></div>
       </div>
       ${lessonLines ? `<ul class="day-lessons">${lessonLines}</ul>` : ""}`
    : `<p class="day-empty">No study on this day.</p>`;

  // ---- planner ----
  const remaining = c.total - (goal === "seen" ? c.seen : c.mastered);
  const perDay = days > 0 ? Math.ceil(remaining / days) : 0;
  const finish = new Date(today.getTime() + days * 86400000);
  const doneLessons = state.lessons.filter((l) => {
    const s = lessonStats(l.id);
    return goal === "seen" ? s.seen >= s.total : s.mastered >= s.total;
  }).length;
  const remLessons = state.lessons.length - doneLessons;
  const lessonsPerWk = remLessons ? (remLessons / days) * 7 : 0;
  const pace = act.recentPace;
  const paceDays = pace > 0 ? Math.ceil(remaining / pace) : null;
  const onTrack = pace >= perDay && perDay > 0;

  const planner =
    remaining === 0
      ? `<div class="plan-done">🎉 You've ${goal === "seen" ? "seen" : "mastered"} every word. Set a bigger goal!</div>`
      : `
      <div class="plan-remaining">
        <b>${remaining}</b> words${remLessons ? ` across <b>${remLessons}</b> lesson${remLessons === 1 ? "" : "s"}` : ""} left to ${goal === "seen" ? "see" : "master"}.
      </div>
      <label class="plan-days-label">Finish in <b class="plan-days-val">${days}</b> days</label>
      <input type="range" class="plan-days" min="5" max="180" step="1" value="${days}" aria-label="Finish in ${days} days" />
      <div class="plan-out">
        <div class="plan-out-tile"><b>${perDay}</b><span>new words / day</span></div>
        <div class="plan-out-tile"><b>${lessonsPerWk.toFixed(1)}</b><span>lessons / week</span></div>
        <div class="plan-out-tile"><b>${finish.toLocaleDateString(undefined, { day: "numeric", month: "short" })}</b><span>finish by</span></div>
      </div>
      <p class="plan-pace ${onTrack ? "ok" : "behind"}">
        ${
          pace > 0
            ? `Your recent pace is <b>${pace.toFixed(1)}</b> new words/day — ${onTrack ? "on track! 👍" : `at that rate you'd finish in ~${paceDays} days.`}`
            : `Study a few cards and your pace will show here.`
        }
      </p>
      ${goal === "mastered" ? `<p class="plan-note">Mastering words needs several reviews spread over days, so also budget time for reviews — not just new words.</p>` : ""}`;

  root.innerHTML = `
    <div class="progress-view">
      <button class="ghost small back-btn">← Back</button>
      <header class="prog-head"><h1>Your progress</h1></header>

      <div class="prog-summary">
        <div class="tile"><b>${streak}</b><span>day streak ${streak ? "🔥" : ""}</span></div>
        <div class="tile"><b>${act.longest}</b><span>longest streak</span></div>
        <div class="tile"><b>${act.daysStudied}</b><span>days studied</span></div>
        <div class="tile"><b>${state.progress.reviews}</b><span>total reviews</span></div>
      </div>

      <section class="time-section">
        <div class="section-head"><h2>Time on task</h2></div>
        <div class="time-summary">
          <div class="tile"><b>${humanizeDuration(ts.total)}</b><span>total learning</span></div>
          <div class="tile"><b>${humanizeDuration(ts.today)}</b><span>today</span></div>
          <div class="tile"><b>${humanizeDuration(ts.week)}</b><span>last 7 days</span></div>
          <div class="tile"><b>${humanizeDuration(ts.avgPerDay)}</b><span>avg / active day</span></div>
        </div>
        ${timeRows ? `<ul class="time-list">${timeRows}</ul>` : `<p class="day-empty">No time tracked yet — start reading or studying and it'll show here.</p>`}
      </section>

      <section class="cal-section">
        <div class="cal-nav">
          <button class="ghost small cal-prev" aria-label="Previous month">←</button>
          <h2>${MONTHS[m]} ${y}</h2>
          <button class="ghost small cal-next" aria-label="Next month">→</button>
        </div>
        <div class="cal-grid">
          ${DOW.map((d) => `<div class="cal-dow">${d}</div>`).join("")}
          ${cells.join("")}
        </div>
        <div class="cal-legend">Less ${[0, 1, 2, 3, 4].map((l) => `<span class="lg lvl${l}"></span>`).join("")} More</div>
      </section>

      <section class="day-section">
        <h2>${fmtDate(sel)}</h2>
        ${breakdown}
      </section>

      <section class="plan-section">
        <div class="plan-head">
          <h2>Planner</h2>
          <div class="seg plan-goal">
            <button data-goal="seen" class="${goal === "seen" ? "active" : ""}">See every word</button>
            <button data-goal="mastered" class="${goal === "mastered" ? "active" : ""}">Master every word</button>
          </div>
        </div>
        ${planner}
      </section>
    </div>`;

  const rerender = () => renderProgress(root);
  root.querySelector(".back-btn").onclick = () => (location.hash = "#/");
  root.querySelector(".cal-prev").onclick = () => { state._progMonth = new Date(y, m - 1, 1); rerender(); };
  root.querySelector(".cal-next").onclick = () => { state._progMonth = new Date(y, m + 1, 1); rerender(); };
  root.querySelectorAll("[data-day]").forEach((b) => {
    b.onclick = () => { state._progSel = b.dataset.day; rerender(); };
  });
  root.querySelectorAll("[data-goal]").forEach((b) => {
    b.onclick = () => { state._progGoal = b.dataset.goal; rerender(); };
  });
  const slider = root.querySelector(".plan-days");
  if (slider) {
    slider.oninput = () => {
      root.querySelector(".plan-days-val").textContent = slider.value;
      slider.setAttribute("aria-label", `Finish in ${slider.value} days`);
    };
    slider.onchange = () => { state._progDays = Number(slider.value); rerender(); };
  }
}
