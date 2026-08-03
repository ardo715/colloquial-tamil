// Passive time-on-task tracking. Accrues wall-clock time into per-activity and
// per-day buckets while a *learning* view is active and the tab is visible.
//
// Idle gaps — tab hidden, laptop asleep, or just a long pause between ticks — are
// discarded rather than counted, so totals reflect real time studying, not time
// with the app left open in a background tab. Stored locally under one "time" key.

import { load as loadLS, save as saveLS } from "./storage.js";

const KEY = "time";
const TICK_MS = 15000; // how often we fold elapsed time into the running totals
const IDLE_GAP_MS = 60000; // any gap longer than this is treated as idle, not counted

// Router sections that count as learning, each mapped to a display bucket.
const ACTIVITY = {
  read: "reading",
  dialogue: "reading",
  study: "flashcards",
  overview: "flashcards",
  arcade: "arcade",
  listen: "listening",
  script: "script",
};

export const ACTIVITY_LABELS = {
  reading: "Reading",
  flashcards: "Flashcards",
  arcade: "Arcade",
  listening: "Listening",
  script: "Script drills",
};

let data = null;
let current = null; // active bucket, or null when the current view isn't tracked
let lastTs = 0; // timestamp of the last accrual checkpoint
let wasVisible = !document.hidden; // visibility at the last checkpoint (not the flipped live value)

function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function ensure() {
  if (!data) data = loadLS(KEY, null) || { byActivity: {}, byDay: {} };
  return data;
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveLS(KEY, data), 1000);
}

function add(bucket, ms) {
  ensure();
  data.byActivity[bucket] = (data.byActivity[bucket] || 0) + ms;
  const day = (data.byDay[todayKey()] ||= {});
  day[bucket] = (day[bucket] || 0) + ms;
  scheduleSave();
}

// Fold the time since the last checkpoint into the active bucket — unless we've
// been idle/hidden, in which case discard the gap and just move the checkpoint.
function accrue() {
  const now = Date.now();
  const delta = now - lastTs;
  lastTs = now;
  if (!current || !wasVisible) return; // was the elapsed span actually visible?
  if (delta > 0 && delta <= IDLE_GAP_MS) add(current, delta);
}

// Switch the tracked bucket when the route changes (call with the URL section).
export function setActivity(section) {
  accrue(); // close out whatever was running before switching
  current = ACTIVITY[section] || null;
  lastTs = Date.now();
}

export function initTimeTracking() {
  ensure();
  lastTs = Date.now();
  setInterval(accrue, TICK_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      accrue(); // just went hidden — flush the visible time before pausing
      wasVisible = false;
    } else {
      lastTs = Date.now(); // just returned — restart the checkpoint, credit nothing
      wasVisible = true;
    }
  });
  // Persist promptly when the page is being backgrounded or closed.
  const flush = () => {
    accrue();
    if (data) saveLS(KEY, data);
  };
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", flush);
}

// ---- read API ---------------------------------------------------------------

function sumDay(k) {
  const d = ensure().byDay[k];
  return d ? Object.values(d).reduce((a, b) => a + b, 0) : 0;
}

export function timeStats() {
  accrue(); // include the in-progress session so the figures are live
  const byActivity = { ...ensure().byActivity };
  const total = Object.values(byActivity).reduce((a, b) => a + b, 0);
  let week = 0;
  for (let i = 0; i < 7; i++) week += sumDay(todayKey(new Date(Date.now() - i * 86400000)));
  const daysLearned = Object.keys(data.byDay).filter((k) => sumDay(k) > 0).length;
  return {
    total,
    today: sumDay(todayKey()),
    week,
    byActivity,
    daysLearned,
    avgPerDay: daysLearned ? total / daysLearned : 0,
  };
}

// Total tracked time on a given day (yyyy-mm-dd), for the calendar breakdown.
export function timeOnDay(k) {
  return sumDay(k);
}

// "3h 24m" / "12m" / "45s" / "0m".
export function humanizeDuration(ms) {
  if (!ms || ms < 1000) return "0m";
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  if (m) return `${m}m`;
  return `${s}s`;
}
