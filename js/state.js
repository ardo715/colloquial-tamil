// Central application state: loads the vocabulary + lesson data, owns the
// per-card SRS schedules, user settings, and study progress/streaks.

import * as store from "./storage.js";
import { newCard, isNew } from "./srs.js";

export const state = {
  vocab: [],       // [{ id, tamil, hint, english, lesson }]
  lessons: [],     // [{ id, tamil, english, pdfStart, pdfEnd, theme }]
  byLesson: {},    // lessonId -> [cards]
  byId: {},        // cardId -> card (stable-id lookup)
  categories: [],  // [{ id, label, emoji, count }]
  byTag: {},       // tag -> [cards]
  schedules: {},   // cardId -> schedule
  audio: [],       // [{ n, file, cd, cdTrack }]
  sentences: [],   // [{ lesson, t, e }] example sentences from the dialogues
  grammar: {},     // lessonId -> [{ h, body[] }] "Language points" notes
  dialogues: {},   // lessonId -> [ [ {s,t,e}, ... ] ] structured dialogues
  formal: {},      // colloquial head -> { roman, script } written/formal form
  pins: {},        // trackN -> lessonId (user-assigned track↔lesson links)
  saved: {},       // cardId -> true  (personal dictionary)
  unlocked: {},    // lessonId -> true  (lessons skipped/unlocked ahead of mastery)
  stats: {},       // cardId -> { v: views, c: correct, t: lastSeen ms }
  settings: {
    script: false,       // show Tamil script alongside romanisation
    direction: "t2e",    // t2e | e2t
    answerMode: "flip",  // flip | type | cloze — how you answer a card
    theme: "light",      // light | dark
    invertPdf: true,     // invert the PDF page in dark mode (reader)
    speakOnFlip: false,  // auto-pronounce the answer when a card flips
    surprise: "occasional", // off | occasional | frequent — surprise quiz pop-ups
    newPerDay: 15,       // cap new words introduced per day (0 = unlimited)
  },
  progress: {
    reviews: 0,
    lastStudy: null,     // ISO date string (yyyy-mm-dd)
    streak: 0,
    history: {},         // yyyy-mm-dd -> review count
  },
};

// Fold the old per-page annotation keys (`annotations:<n>`) into one `annotations`
// object, so notes become a single syncable/backup-able blob. Runs once.
function migrateAnnotations() {
  const prefix = "colloquial-tamil:annotations:";
  const legacy = Object.keys(localStorage).filter((k) => k.startsWith(prefix));
  if (!legacy.length) return;
  const map = store.load("annotations", {});
  for (const full of legacy) {
    const page = full.slice(prefix.length);
    try {
      map[page] = JSON.parse(localStorage.getItem(full));
    } catch {
      /* skip unparseable */
    }
    localStorage.removeItem(full);
  }
  store.save("annotations", map);
}

// Local calendar date (not UTC) so day boundaries match the user's clock.
function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export async function init() {
  const [vocab, lessons, audio, sentences, grammar, dialogues, categories, formal] = await Promise.all([
    fetch("js/data/vocab.json").then((r) => r.json()),
    fetch("js/data/lessons.json").then((r) => r.json()),
    fetch("js/data/audio.json").then((r) => r.json()).catch(() => []),
    fetch("js/data/sentences.json").then((r) => r.json()).catch(() => []),
    fetch("js/data/grammar.json").then((r) => r.json()).catch(() => ({})),
    fetch("js/data/dialogues.json").then((r) => r.json()).catch(() => ({})),
    fetch("js/data/categories.json").then((r) => r.json()).catch(() => []),
    fetch("js/data/formal.json").then((r) => r.json()).catch(() => ({})),
  ]);

  // Cards carry an explicit, stable `id` from vocab.json. All progress (schedules,
  // stats, saved, and cloud sync) is keyed by that id, so reordering or inserting
  // rows never remaps a learner's history. A row missing an id gets a fresh unique
  // one (max+1) — never a positional index — so it can't collide with existing ids.
  let maxId = -1;
  for (const v of vocab) if (typeof v.id === "number") maxId = Math.max(maxId, v.id);
  let nextId = maxId + 1;
  let missingIds = 0;
  state.vocab = vocab.map((v) => {
    if (v.id != null) return { ...v };
    missingIds += 1;
    return { ...v, id: nextId++ };
  });
  if (missingIds) console.warn(`vocab: ${missingIds} entries had no id — assigned fresh ids`);

  state.byId = {};
  for (const card of state.vocab) {
    if (state.byId[card.id] != null) console.warn("vocab: duplicate id", card.id);
    state.byId[card.id] = card;
  }

  state.lessons = lessons;
  state.audio = audio;
  state.sentences = sentences;
  state.grammar = grammar;
  state.dialogues = dialogues;
  state.formal = formal;

  state.byLesson = {};
  for (const l of lessons) state.byLesson[l.id] = [];
  state.byLesson.extra = []; // untagged words live here
  for (const card of state.vocab) {
    (state.byLesson[card.lesson] || state.byLesson.extra).push(card);
  }

  state.categories = categories;
  state.byTag = {};
  for (const card of state.vocab) {
    for (const tag of card.tags || []) (state.byTag[tag] ||= []).push(card);
  }

  migrateAnnotations();
  state.schedules = store.load("schedules", {});
  state.pins = store.load("pins", {});
  state.saved = store.load("saved", {});
  state.unlocked = store.load("unlocked", {});
  state.stats = store.load("stats", {});
  Object.assign(state.settings, store.load("settings", {}));
  Object.assign(state.progress, store.load("progress", {}));
  applyTheme();
}

// ---- colloquial → written/formal form ---------------------------------------

// The book romanises *spoken* Tamil, so some words diverge from their written
// dictionary form (spoken `olagam` = written `ulagam` / உலகம்). Return the
// formal form for a card, if we have a verified one, else null.
export function formalFor(card) {
  const head = card.tamil.split(/[ /(]/)[0].trim();
  return state.formal[head] || null;
}

// ---- audio track pinning ----------------------------------------------------

// Effective lesson for a track: the user's explicit pin if set, otherwise the
// mapping auto-seeded from the book's detected dialogue-icon distribution.
export function lessonForTrack(n) {
  if (n in state.pins) return state.pins[n];
  return state.audio.find((t) => t.n === n)?.lesson ?? null;
}

export function pinnedTracks(lessonId) {
  return state.audio.filter((t) => String(lessonForTrack(t.n)) === String(lessonId));
}

export function setPin(trackN, lessonId) {
  if (lessonId == null || lessonId === "") delete state.pins[trackN];
  else state.pins[trackN] = lessonId;
  store.save("pins", state.pins);
}

// ---- settings ---------------------------------------------------------------

export function setSetting(key, value) {
  state.settings[key] = value;
  store.save("settings", state.settings);
  store.save("settingsTouched", true); // this device has explicitly chosen settings
  if (key === "theme" || key === "invertPdf") applyTheme();
}

// Whether the user has explicitly changed a setting on *this* device (sync uses
// this to decide whether local settings should win over remote ones).
export function settingsExplicit() {
  return store.load("settingsTouched", false) === true;
}

export function applyTheme() {
  document.documentElement.dataset.theme = state.settings.theme;
  document.documentElement.dataset.invert = state.settings.invertPdf ? "on" : "off";
}

// ---- schedules --------------------------------------------------------------

export function scheduleFor(cardId) {
  return state.schedules[cardId] || newCard();
}

export function commitReview(cardId, updated, rating = 2) {
  const wasNew = !(state.stats[cardId] && state.stats[cardId].v > 0);
  const lessonId = state.byId[cardId] ? state.byId[cardId].lesson : null;
  state.schedules[cardId] = updated;
  store.save("schedules", state.schedules);
  recordReview({ rating, wasNew, lessonId });
  recordCardStat(cardId, rating);
}

// ---- per-card stats & personal dictionary ----------------------------------

function recordCardStat(cardId, rating) {
  const s = state.stats[cardId] || { v: 0, c: 0, t: 0 };
  s.v += 1; // total times reviewed (frequency)
  if (rating >= 2) s.c += 1; // Good/Easy counts as correct
  s.t = Date.now();
  state.stats[cardId] = s;
  store.save("stats", state.stats);
}

export function statsFor(cardId) {
  const s = state.stats[cardId] || { v: 0, c: 0, t: 0 };
  const sched = state.schedules[cardId];
  return {
    views: s.v,
    correct: s.c,
    accuracy: s.v ? Math.round((s.c / s.v) * 100) : null,
    lastSeen: s.t || null,
    interval: sched ? sched.interval : 0,
    mastered: sched ? sched.interval >= 7 : false,
  };
}

export function isSaved(cardId) {
  return state.saved[cardId] === true;
}

export function toggleSaved(cardId) {
  // Unsaving writes a `false` tombstone (not a delete) so sync doesn't resurrect it.
  state.saved[cardId] = state.saved[cardId] !== true;
  store.save("saved", state.saved);
  return state.saved[cardId] === true;
}

// ---- progress & streak ------------------------------------------------------

// A day's history entry is { r: reviews, c: correct, n: new words, L: {lessonId: n} }.
// Legacy entries were plain review counts, so normalise on read.
export function dayStat(key, progress = state.progress) {
  const e = (progress.history || {})[key];
  if (e == null) return { r: 0, c: 0, n: 0, L: {} };
  if (typeof e === "number") return { r: e, c: 0, n: 0, L: {} };
  return { r: e.r || 0, c: e.c || 0, n: e.n || 0, L: e.L || {} };
}

function recordReview(info) {
  const t = todayKey();
  const p = state.progress;
  p.reviews += 1;
  const day = dayStat(t);
  day.r += 1;
  if (info.rating >= 2) day.c += 1;
  if (info.wasNew) day.n += 1;
  if (info.lessonId != null) day.L[info.lessonId] = (day.L[info.lessonId] || 0) + 1;
  p.history[t] = day;

  if (p.lastStudy !== t) {
    const yesterday = todayKey(new Date(Date.now() - 86400000));
    p.streak = p.lastStudy === yesterday ? p.streak + 1 : 1;
    p.lastStudy = t;
  }
  store.save("progress", p);
}

export function currentStreak() {
  const p = state.progress;
  if (!p.lastStudy) return 0;
  const t = todayKey();
  const y = todayKey(new Date(Date.now() - 86400000));
  return p.lastStudy === t || p.lastStudy === y ? p.streak : 0;
}

export function reviewsToday() {
  return dayStat(todayKey()).r;
}

// New words already introduced today, and how many more the daily cap allows.
export function newToday() {
  return dayStat(todayKey()).n;
}

export function newAllowance() {
  const limit = state.settings.newPerDay || 0; // 0 = unlimited
  if (!limit) return Infinity;
  return Math.max(0, limit - newToday());
}

// Days studied, longest streak, and recent new-words-per-day pace.
export function activityStats() {
  const days = Object.keys(state.progress.history).filter((k) => dayStat(k).r > 0).sort();
  let longest = 0, run = 0, prev = null;
  for (const k of days) {
    run = prev && Date.parse(k) - Date.parse(prev) === 86400000 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = k;
  }
  // average new words/day over the last 7 calendar days
  let recentNew = 0;
  for (let i = 0; i < 7; i++) {
    recentNew += dayStat(todayKey(new Date(Date.now() - i * 86400000))).n;
  }
  return { daysStudied: days.length, longest, recentPace: recentNew / 7 };
}

// ---- lesson stats -----------------------------------------------------------

// Mastered = in the review phase with a week-plus interval, so a lapsed card
// (back in relearning) stops counting. Legacy schedules may lack `phase`; fall
// back to the interval alone for those.
export function isMastered(sched) {
  if (!sched) return false;
  if (sched.phase === undefined) return sched.interval >= 7;
  return sched.phase === "review" && sched.interval >= 7;
}

export function lessonStats(lessonId) {
  const cards = state.byLesson[lessonId] || [];
  let seen = 0;
  let mastered = 0;
  let due = 0;
  const now = Date.now();
  for (const c of cards) {
    const s = state.schedules[c.id];
    if (s && !isNew(s)) seen += 1;
    if (isMastered(s)) mastered += 1;
    if (!s || isNew(s) || s.due <= now) due += 1;
  }
  const total = cards.length;
  return {
    total,
    seen,
    mastered,
    due,
    masteryPct: total ? Math.round((mastered / total) * 100) : 0,
    seenPct: total ? Math.round((seen / total) * 100) : 0,
  };
}

export function overallStats() {
  let total = 0;
  let mastered = 0;
  let seen = 0;
  for (const l of state.lessons) {
    const s = lessonStats(l.id);
    total += s.total;
    mastered += s.mastered;
    seen += s.seen;
  }
  return { total, mastered, seen, masteryPct: total ? Math.round((mastered / total) * 100) : 0 };
}

// ---- lesson unlocking -------------------------------------------------------
//
// Lessons unlock in order so a new learner isn't handed all ~950 words at once:
// the first lesson is always open, and each next one unlocks when the previous
// is ~80% mastered — or when the learner explicitly skips ahead (unlockLesson).

const UNLOCK_MASTERY = 0.8;

export function lessonComplete(lessonId) {
  const s = lessonStats(lessonId);
  return s.total > 0 && s.mastered / s.total >= UNLOCK_MASTERY;
}

export function isLessonUnlocked(lessonId) {
  const idx = state.lessons.findIndex((l) => String(l.id) === String(lessonId));
  if (idx <= 0) return true; // first lesson (or anything off the ordered list) is open
  if (state.unlocked[lessonId]) return true; // explicitly skipped into
  if (lessonComplete(state.lessons[idx - 1].id)) {
    unlockLesson(lessonId); // ratchet: persist so a later mastery dip never re-locks it
    return true;
  }
  return false;
}

// The lesson that gates this one (the previous in order), or null for the first.
export function gatingLesson(lessonId) {
  const idx = state.lessons.findIndex((l) => String(l.id) === String(lessonId));
  return idx > 0 ? state.lessons[idx - 1] : null;
}

export function unlockLesson(lessonId) {
  state.unlocked[lessonId] = true;
  store.save("unlocked", state.unlocked);
}

export function unlockedLessons() {
  return state.lessons.filter((l) => isLessonUnlocked(l.id));
}

// Cards eligible for Daily Review: everything in the lessons unlocked so far
// (untagged "extra" glossary words are studied on their own, not here).
export function dailyReviewCards() {
  const out = [];
  for (const l of unlockedLessons()) out.push(...(state.byLesson[l.id] || []));
  return out;
}

// The *honest* size of today's review: reviews actually due now, plus however
// many brand-new words the daily cap still allows — not every unseen word.
const SESSION_CAP = 40; // max cards per session — mirrors SESSION_CAP in flashcards.js

export function dailyReviewPlan() {
  const now = Date.now();
  const cards = dailyReviewCards();
  let due = 0;
  let newAvail = 0;
  for (const c of cards) {
    const s = state.schedules[c.id];
    if (!s || isNew(s)) newAvail += 1;
    else if (s.due <= now) due += 1;
  }
  const newToShow = Math.min(newAllowance(), newAvail);
  return { total: cards.length, due, newAvail, newToShow, sessionSize: Math.min(due + newToShow, SESSION_CAP) };
}

// ---- weak spots -------------------------------------------------------------

// Words you keep missing: reviewed at least once and either below the accuracy
// threshold or with a lapse on record. Worst-known first so a drill front-loads
// the shakiest words.
const WEAK_ACCURACY = 0.7;

export function weakCards() {
  const scored = [];
  for (const c of state.vocab) {
    const s = state.stats[c.id];
    if (!s || s.v === 0) continue;
    const acc = s.c / s.v;
    const lapses = state.schedules[c.id]?.lapses || 0;
    if (acc < WEAK_ACCURACY || lapses > 0) {
      scored.push({ card: c, acc, lapses, last: s.t || 0 });
    }
  }
  scored.sort((a, b) => a.acc - b.acc || b.lapses - a.lapses || b.last - a.last);
  return scored.map((o) => o.card);
}

// new / learning / mastered split for a set of cards (for the topic tiles).
export function breakdown(cards) {
  let neu = 0, learning = 0, mastered = 0;
  for (const c of cards) {
    const s = state.schedules[c.id];
    if (!s || isNew(s)) neu++;
    else if (isMastered(s)) mastered++;
    else learning++;
  }
  return { neu, learning, mastered };
}

// ---- backup / restore -------------------------------------------------------

const PERSIST_KEYS = ["schedules", "pins", "saved", "unlocked", "stats", "settings", "progress", "annotations", "time"];

export function exportData() {
  const data = {};
  for (const k of PERSIST_KEYS) data[k] = store.load(k, null);
  return { app: "colloquial-tamil", version: 1, exported: new Date().toISOString(), data };
}

export function importData(payload) {
  const data = payload && payload.data ? payload.data : payload;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("that doesn't look like a Colloquial Tamil backup");
  }
  const known = PERSIST_KEYS.filter((k) => data[k] != null);
  if (!known.length) throw new Error("no recognised progress data in that file");
  for (const k of known) store.save(k, data[k]);

  state.schedules = store.load("schedules", {});
  state.pins = store.load("pins", {});
  state.saved = store.load("saved", {});
  state.unlocked = store.load("unlocked", {});
  state.stats = store.load("stats", {});
  Object.assign(state.settings, store.load("settings", {}));
  Object.assign(state.progress, store.load("progress", {}));
  applyTheme();
}
