// App entry point: data init, hash routing, header + settings wiring.

import { init, state, setSetting, weakCards, exportData, importData, dailyReviewCards, isLessonUnlocked } from "./state.js";
import { load as loadLS, save as saveLS } from "./storage.js";
import { renderWelcome, renderAuthSplash } from "./welcome.js";
import { renderDashboard } from "./dashboard.js";
import { renderOverview } from "./overview.js";
import { renderStudy } from "./flashcards.js";
import { renderArcade } from "./arcade.js";
import { renderReader } from "./reader.js";
import { renderListen } from "./listen.js";
import { renderListenQuiz } from "./listenquiz.js";
import { renderBuild } from "./build.js";
import { renderScript } from "./scriptdrill.js";
import { renderDialogues } from "./dialogueview.js";
import { renderDictionary } from "./dictionary.js";
import { renderProgress } from "./progress.js";
import { initPlayer } from "./player.js";
import { initUI } from "./ui.js";
import * as sync from "./sync.js";
import { initTimeTracking, setActivity } from "./timetrack.js";
import { initSurprise, reschedule as rescheduleSurprise, showSurpriseNow } from "./surprise.js";

const view = document.getElementById("view");

const nav = {
  // Lesson / deck clicks open a synopsis first; study starts from there.
  studyLesson: (id) => (location.hash = `#/overview/${id}`),
  studyDue: () => (location.hash = `#/overview/due`),
  studyAll: () => (location.hash = `#/overview/all`),
  listen: () => (location.hash = `#/listen`),
  arcade: () => (location.hash = `#/arcade`),
  script: () => (location.hash = `#/script`),
  dictionary: () => (location.hash = `#/dictionary`),
  progress: () => (location.hash = `#/progress`),
  read: (page) => (location.hash = page ? `#/read/${page}` : `#/read`),
  home: () => (location.hash = `#/`),
};

function deckFor(param) {
  if (param === "due")
    return { cards: dailyReviewCards(), title: "Daily review", kind: "due", key: "due", lesson: null };
  if (param === "all")
    return { cards: state.vocab, title: "All vocabulary", kind: "all", key: "all", lesson: null };
  if (param === "weak")
    return { cards: weakCards(), title: "Weak spots", kind: "weak", key: "weak", lesson: null };
  if (param === "extra")
    return { cards: state.byLesson.extra || [], title: "Extra vocabulary", kind: "extra", key: "extra", lesson: null };
  if (param && param.startsWith("cat-")) {
    const cat = state.categories.find((c) => c.id === param.slice(4));
    if (cat)
      return { cards: state.byTag[cat.id] || [], title: cat.label, kind: "category", key: param, lesson: null, category: cat };
    return null;
  }
  const l = state.lessons.find((x) => String(x.id) === String(param));
  return l
    ? { cards: state.byLesson[l.id], title: `Lesson ${l.id} · ${l.english}`, kind: "lesson", key: String(l.id), lesson: l }
    : null;
}

// ---- startup login gate -----------------------------------------------------
//
// When cloud sync is configured we show a full-screen welcome/login first, unless
// the user is already signed in (skip straight to the app) or has previously
// chosen to continue as a guest. It's skippable — guest mode is remembered.
const GUEST_KEY = "guestMode";
const isGuest = () => loadLS(GUEST_KEY, false) === true;
let gateSettled = false; // once true, the app is showing and route() is live
let gateTimer = null; // splash fallback if auth never resolves (e.g. CDN stalls)
let welcomeShown = false; // avoid re-rendering the welcome screen on late statuses

function clearGateTimer() {
  if (gateTimer) {
    clearTimeout(gateTimer);
    gateTimer = null;
  }
}

function enterApp() {
  gateSettled = true;
  clearGateTimer();
  document.body.classList.remove("gated");
  route();
}

function showWelcome() {
  clearGateTimer();
  if (welcomeShown) return;
  welcomeShown = true;
  document.body.classList.add("gated");
  renderWelcome(view, {
    onSignIn: () => sync.signIn(), // the auth-state handler swaps to the app on success
    onGuest: () => {
      saveLS(GUEST_KEY, true);
      enterApp();
    },
  });
}

// Decide the gate from the first resolved auth state. Signed in → app (after the
// initial sync merges); signed out → welcome; unreachable → fall back gracefully.
function resolveGate(status) {
  if (gateSettled) return;
  const user = sync.currentUser();
  if (status === "synced" && user) return enterApp();
  if (status === "signed-out") return showWelcome();
  if (status === "error") return user ? enterApp() : showWelcome();
  // "init" / "syncing": keep the splash up until auth resolves
}

// True while an in-progress interactive session is on screen (reader, a study
// run, an arcade sprint). Re-rendering these would reset the user's place, so
// background updates (cloud sync, setting tweaks) skip re-rendering them.
function inInteractiveSession() {
  const h = location.hash;
  return (
    h.startsWith("#/read") ||
    h.startsWith("#/study") ||
    h.startsWith("#/arcade") ||
    h.startsWith("#/listenquiz") ||
    h.startsWith("#/build")
  );
}

function route() {
  if (!gateSettled) return; // don't render the app underneath the login gate
  const hash = location.hash.replace(/^#\/?/, "");
  const [section, a, b] = hash.split("/");

  setActiveNav(section || "home");
  setActivity(section); // start/stop time-on-task tracking for this view

  if (section === "overview") {
    const deck = deckFor(a);
    if (!deck) return nav.home();
    renderOverview(view, deck, nav);
    return;
  }

  if (section === "study") {
    const deck = deckFor(a);
    if (!deck) return nav.home();
    // A locked lesson can't be studied directly — send them to its overview,
    // where they can read it and choose to unlock.
    if (deck.kind === "lesson" && !isLessonUnlocked(deck.lesson.id)) {
      location.hash = `#/overview/${deck.key}`;
      return;
    }
    const ahead = b === "all" || deck.kind === "all" || deck.kind === "weak";
    renderStudy(view, {
      cards: deck.cards,
      title: deck.kind === "lesson" ? `Lesson ${deck.lesson.id}` : deck.title,
      studyAhead: ahead,
      onExit: () => (location.hash = `#/overview/${deck.key}`),
    });
    return;
  }

  if (section === "arcade") {
    renderArcade(view, { onExit: () => (location.hash = `#/`) });
    return;
  }

  if (section === "listen") {
    renderListen(view);
    return;
  }

  if (section === "listenquiz") {
    renderListenQuiz(view, {
      lessonId: a || null,
      onExit: () => (location.hash = `#/listen`),
    });
    return;
  }

  if (section === "build") {
    renderBuild(view, {
      lessonId: a || null,
      onExit: () => (location.hash = a ? `#/overview/${a}` : `#/`),
    });
    return;
  }

  if (section === "dictionary") {
    renderDictionary(view);
    return;
  }

  if (section === "progress") {
    renderProgress(view);
    return;
  }

  if (section === "script") {
    renderScript(view);
    return;
  }

  if (section === "dialogue") {
    renderDialogues(view, a, nav);
    return;
  }

  if (section === "read") {
    renderReader(view, { jumpTo: a ? Number(a) : undefined });
    return;
  }

  renderDashboard(view, nav);
}

function setActiveNav(section) {
  const map = {
    home: "nav-learn", overview: "nav-learn", study: "nav-learn", dialogue: "nav-learn",
    script: "nav-script", listen: "nav-listen", listenquiz: "nav-listen", read: "nav-read", dictionary: "nav-dict",
    progress: "nav-learn", arcade: "nav-learn", build: "nav-learn",
  };
  document.querySelectorAll(".top-nav .navlink").forEach((el) => el.classList.remove("active"));
  document.getElementById(map[section] || "nav-learn")?.classList.add("active");
}

function wireHeader() {
  document.getElementById("nav-learn").onclick = (e) => {
    e.preventDefault();
    nav.home();
  };
  document.getElementById("nav-script").onclick = (e) => {
    e.preventDefault();
    nav.script();
  };
  document.getElementById("nav-listen").onclick = (e) => {
    e.preventDefault();
    nav.listen();
  };
  document.getElementById("nav-read").onclick = (e) => {
    e.preventDefault();
    nav.read();
  };
  document.getElementById("nav-dict").onclick = (e) => {
    e.preventDefault();
    nav.dictionary();
  };
  document.getElementById("brand").onclick = (e) => {
    e.preventDefault();
    nav.home();
  };

  const drawer = document.getElementById("settings-drawer");
  const settingsBtn = document.getElementById("settings-btn");
  const settingsClose = document.getElementById("settings-close");
  const openDrawer = () => {
    drawer.classList.add("open");
    settingsClose.focus();
  };
  const closeDrawer = () => {
    drawer.classList.remove("open");
    settingsBtn.focus();
  };
  settingsBtn.onclick = () => (drawer.classList.contains("open") ? closeDrawer() : openDrawer());
  settingsClose.onclick = closeDrawer;
  drawer.addEventListener("click", (e) => {
    if (e.target === drawer) closeDrawer();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawer.classList.contains("open")) closeDrawer();
  });

  syncSettingsUI();
  drawer.querySelectorAll("[data-set]").forEach((btn) => {
    btn.onclick = () => {
      const [key, val] = btn.dataset.set.split(":");
      const boolKeys = ["script", "speakOnFlip", "invertPdf"];
      const numKeys = ["newPerDay"];
      const value = boolKeys.includes(key) ? val === "true" : numKeys.includes(key) ? Number(val) : val;
      setSetting(key, value);
      syncSettingsUI();
      if (key === "surprise") rescheduleSurprise();
      // theme/invert apply via CSS, surprise/speak need no redraw — only re-render
      // for settings that change what's on screen, and never disturb the reader.
      // Apply visual settings by re-rendering — but not over an in-progress
      // session (that would reset it); the change takes effect next time.
      const visual = ["script", "direction", "answerMode", "newPerDay"];
      if (visual.includes(key) && !inInteractiveSession()) route();
    };
  });

  wireBackup();
}

// Backup / restore: download all progress as JSON, or replace it from a file.
function wireBackup() {
  const exportBtn = document.getElementById("export-data");
  const importBtn = document.getElementById("import-data");
  const fileInput = document.getElementById("import-file");
  if (!exportBtn || !importBtn || !fileInput) return;

  exportBtn.onclick = () => {
    const blob = new Blob([JSON.stringify(exportData(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tamil-progress-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  importBtn.onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      if (confirm("Restore this backup? It replaces the progress currently stored on this device.")) {
        importData(payload);
        syncSettingsUI();
        route();
        alert("Progress restored.");
      }
    } catch (e) {
      alert(`Couldn't restore that file — ${e.message}.`);
    }
    fileInput.value = "";
  };

  wireSync();
}

// Cloud sync UI: a single button that signs in, then becomes "Sync now".
function wireSync() {
  const setting = document.getElementById("sync-setting");
  const btn = document.getElementById("sync-btn");
  const signout = document.getElementById("sync-signout");
  if (!setting || !btn) return;

  btn.onclick = () => (sync.currentUser() ? sync.syncNow() : sync.signIn());
  signout.onclick = () => sync.signOutUser();

  updateSyncUI("init");
  // A pull already merged the new data into state before this fires — here we
  // only decide whether to re-render. Never rebuild an in-progress interactive
  // session (reader, a study run, or an arcade sprint): route() would tear it
  // down and drop you back at the start. Those views pick up the merged data
  // when you next navigate to them.
  window.addEventListener("sync-applied", () => {
    if (!inInteractiveSession()) route();
  });
}

function updateSyncUI(status) {
  const setting = document.getElementById("sync-setting");
  const btn = document.getElementById("sync-btn");
  const signout = document.getElementById("sync-signout");
  const meta = document.getElementById("sync-meta");
  if (!setting || !btn) return;

  if (status === "disabled" || !sync.isConfigured()) {
    setting.hidden = true; // dormant until FIREBASE_CONFIG is filled in
    return;
  }
  setting.hidden = false;
  const user = sync.currentUser();
  signout.hidden = !user;

  if (status === "syncing") {
    btn.textContent = "Syncing…";
    btn.disabled = true;
    return;
  }
  btn.disabled = false;
  btn.textContent = user ? "Sync now" : "Sign in to sync";

  const ts = sync.lastSynced();
  if (status === "error") meta.textContent = "Sync failed — check your connection and try again.";
  else if (user)
    meta.textContent = ts ? `Synced as ${user.email || "your account"} · last ${new Date(ts).toLocaleString()}` : `Signed in as ${user.email || "your account"}.`;
  else meta.textContent = "Sign in with Google to sync your progress & notes across devices. The book PDF stays on each device.";
}

function syncSettingsUI() {
  const s = state.settings;
  const set = (group, value) =>
    document.querySelectorAll(`[data-set^="${group}:"]`).forEach((b) => {
      const v = b.dataset.set.split(":")[1];
      b.classList.toggle("active", String(value) === v);
    });
  set("theme", s.theme);
  set("invertPdf", s.invertPdf);
  set("script", s.script);
  set("speakOnFlip", s.speakOnFlip);
  set("direction", s.direction);
  set("answerMode", s.answerMode);
  set("surprise", s.surprise);
  set("newPerDay", s.newPerDay);
}

async function main() {
  try {
    await init();
  } catch (e) {
    view.innerHTML = `<div class="fatal">Couldn't load the vocabulary data.<br><small>${e}</small><br><br>
      If you opened this file directly, run a local server (e.g. <code>python3 -m http.server</code>) — ES modules need http://.</div>`;
    return;
  }
  wireHeader();
  initUI();
  initPlayer();
  initSurprise();
  initTimeTracking();
  window.__surprise = showSurpriseNow; // manual trigger for testing
  window.addEventListener("hashchange", route);

  // Gate on login only when sync is configured and the user hasn't opted out.
  // Otherwise the app opens straight away and behaves exactly as before.
  if (sync.isConfigured() && !isGuest()) {
    renderAuthSplash(view);
    document.body.classList.add("gated");
    // Don't strand the user on the splash if auth never resolves (e.g. the
    // Firebase CDN import stalls offline) — fall back to the welcome screen.
    gateTimer = setTimeout(() => {
      gateTimer = null;
      if (!gateSettled) showWelcome();
    }, 8000);
  } else {
    gateSettled = true;
    route();
  }

  sync.initSync((status) => {
    updateSyncUI(status);
    resolveGate(status);
  });
}

// Register the service worker for offline use + installability (no-op on file://).
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

main();
