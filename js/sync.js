// Optional cloud sync via Firebase Firestore. Entirely additive: localStorage
// stays the source of truth and offline cache; this layer mirrors the six
// progress blobs + annotations to `users/{uid}` and merges across devices.
//
// DORMANT until configured — fill in FIREBASE_CONFIG below (see README → Cloud
// sync). With an empty config nothing loads and the app behaves exactly as before.
//
// Not synced: the PDF itself (large + copyrighted; each device loads the bundled
// book locally). Auth is Google sign-in (a stable uid across devices — anonymous
// auth would silo each device). Reads/writes are one-shot; localStorage handles
// offline, so we don't enable Firestore's own IndexedDB cache.

import { load as loadLS, save as saveLS, registerSaveHook } from "./storage.js";
import { exportData, importData, dayStat, settingsExplicit } from "./state.js";

// ---- configuration ----------------------------------------------------------

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBYEOOudXiS45-t6LDMk5qT7_LVdDnhm3k",
  authDomain: "colloquial-tamil.firebaseapp.com",
  projectId: "colloquial-tamil",
  storageBucket: "colloquial-tamil.firebasestorage.app",
  messagingSenderId: "888270517447",
  appId: "1:888270517447:web:7f6d750238decfbea57ae2",
};

const SDK = "https://www.gstatic.com/firebasejs/12.17.0";
const BLOBS = ["schedules", "pins", "saved", "unlocked", "stats", "settings", "progress", "annotations"];
const DEBOUNCE_MS = 4000;
const LAST_SYNCED = "lastSynced";

export function isConfigured() {
  return !!(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId);
}

// ---- internal state ---------------------------------------------------------

let auth = null;
let db = null;
let fs = null; // firestore fns { doc, getDoc, setDoc, onSnapshot, serverTimestamp }
let user = null;
let statusCb = () => {};
let dirty = new Set();
let unsub = null; // detaches the real-time snapshot listener
let debounceTimer = null;
let pushing = false;
let applyingRemote = false; // suppress the save-hook while writing pulled data

// ---- public API -------------------------------------------------------------

export function currentUser() {
  return user;
}
export function lastSynced() {
  return loadLS(LAST_SYNCED, null);
}

export async function initSync(onStatus) {
  statusCb = onStatus || (() => {});
  if (!isConfigured()) {
    statusCb("disabled");
    return;
  }
  try {
    const [{ initializeApp }, authMod, storeMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-firestore.js`),
    ]);
    const app = initializeApp(FIREBASE_CONFIG);
    auth = authMod.getAuth(app);
    db = storeMod.getFirestore(app);
    fs = {
      doc: storeMod.doc,
      getDoc: storeMod.getDoc,
      setDoc: storeMod.setDoc,
      onSnapshot: storeMod.onSnapshot,
      serverTimestamp: storeMod.serverTimestamp,
      GoogleAuthProvider: authMod.GoogleAuthProvider,
      signInWithPopup: authMod.signInWithPopup,
      signOut: authMod.signOut,
    };

    registerSaveHook(notifyDirty);
    window.addEventListener("online", () => {
      if (user && dirty.size) syncNow();
    });

    authMod.onAuthStateChanged(auth, async (u) => {
      user = u;
      if (u) {
        statusCb("syncing");
        await syncNow(); // one-shot pull+merge+push, so this device's data is uploaded
        startListening(); // then keep a live listener for changes from other devices
        statusCb("synced");
      } else {
        stopListening();
        statusCb("signed-out");
      }
    });
  } catch (e) {
    console.warn("cloud sync unavailable", e);
    statusCb("error");
  }
}

export async function signIn() {
  if (!auth) return;
  try {
    await fs.signInWithPopup(auth, new fs.GoogleAuthProvider());
  } catch (e) {
    console.warn("sign-in failed", e);
    statusCb("error");
  }
}

export async function signOutUser() {
  if (auth) await fs.signOut(auth);
}

export async function syncNow() {
  if (!user || pushing) return;
  pushing = true;
  statusCb("syncing");
  let pushedKeys = []; // dirty keys captured by this push's exportData()
  try {
    const ref = fs.doc(db, "users", user.uid);
    const snap = await fs.getDoc(ref);
    const local = exportData().data;
    const captured = [...dirty]; // dirt marked after this export must survive the clear
    const merged = snap.exists() ? mergeAll(local, snap.data()) : local;

    // Only re-hydrate + re-render if the merge actually brought in something new.
    if (snap.exists() && sig(merged) !== sig(local)) applyMerged(merged);
    await fs.setDoc(ref, { ...merged, _syncedAt: fs.serverTimestamp() }, { merge: true });

    saveLS(LAST_SYNCED, new Date().toISOString());
    pushedKeys = captured;
    statusCb("synced");
  } catch (e) {
    console.warn("sync failed", e);
    statusCb("error");
  } finally {
    pushing = false;
    for (const k of pushedKeys) dirty.delete(k);
    // Anything still dirty (a write mid-push, or a failed push) → re-arm a retry.
    if (dirty.size) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(syncNow, DEBOUNCE_MS);
    }
  }
}

function notifyDirty(key) {
  if (!user || applyingRemote || !BLOBS.includes(key)) return;
  if (document.hidden) return; // let the active tab own the push
  dirty.add(key);
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(syncNow, DEBOUNCE_MS);
}

// Write merged blobs back to localStorage + re-hydrate state, without the write
// re-triggering a push. Then tell the app to re-render the current view.
function applyMerged(merged) {
  applyingRemote = true;
  try {
    importData({ data: merged });
  } finally {
    applyingRemote = false;
  }
  window.dispatchEvent(new Event("sync-applied"));
}

// ---- real-time listener ------------------------------------------------------

// A stable, key-sorted signature so we can tell a genuinely-new remote doc from
// the echo of our own write (which comes back with identical content).
function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = stable(v[k]);
    return o;
  }
  return v;
}
const sig = (o) => JSON.stringify(stable(o));

// Listen for changes from other devices and merge them in live. The initial
// pull+push is handled by syncNow(); this only reacts to subsequent updates.
function startListening() {
  if (!user || unsub) return;
  const ref = fs.doc(db, "users", user.uid);
  unsub = fs.onSnapshot(
    ref,
    (snap) => {
      // Skip our own not-yet-acknowledged writes — the confirmed echo is filtered
      // below by comparing against local, so we don't merge-and-re-push in a loop.
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const local = exportData().data;
      const merged = mergeAll(local, snap.data());
      if (sig(merged) === sig(local)) return; // nothing new (our own echo, or no-op)
      applyMerged(merged);
      saveLS(LAST_SYNCED, new Date().toISOString());
      statusCb("synced");
    },
    (err) => {
      console.warn("live sync listener failed", err);
      statusCb("error");
    }
  );
}

function stopListening() {
  if (unsub) {
    unsub();
    unsub = null;
  }
}

// ---- merge -------------------------------------------------------------------

export function mergeAll(local, remote) {
  const out = {};
  out.schedules = mergeSchedules(local.schedules || {}, remote.schedules || {});
  out.stats = mergeStats(local.stats || {}, remote.stats || {});
  out.progress = mergeProgress(local.progress || {}, remote.progress || {});
  out.saved = mergeSaved(local.saved || {}, remote.saved || {});
  out.unlocked = { ...(remote.unlocked || {}), ...(local.unlocked || {}) }; // union — once unlocked, stays unlocked
  out.pins = Object.keys(local.pins || {}).length ? local.pins : remote.pins || {};
  out.annotations = mergeAnnotations(local.annotations || {}, remote.annotations || {});
  // Settings: prefer local only if this device has explicitly set them.
  const localExplicit = settingsExplicit();
  out.settings = localExplicit
    ? { ...(remote.settings || {}), ...(local.settings || {}) }
    : remote.settings || local.settings || {};
  return out;
}

// A card's schedule: keep whichever was reviewed most recently (updatedAt; older
// schedules lack it and default to 0). Tiebreak: more reps, then later due.
function mergeSchedules(local, remote) {
  const out = { ...local };
  for (const id in remote) {
    const L = local[id];
    const R = remote[id];
    if (!L) {
      out[id] = R;
      continue;
    }
    if ((R.updatedAt || 0) !== (L.updatedAt || 0)) {
      out[id] = (R.updatedAt || 0) > (L.updatedAt || 0) ? R : L;
    } else {
      out[id] = R.reps > L.reps || (R.reps === L.reps && (R.due || 0) > (L.due || 0)) ? R : L;
    }
  }
  return out;
}

// Saved words: union the keys, but an explicit `false` (unsave tombstone) on either
// side wins — trade-off: an unsave beats a concurrent re-save on another device.
function mergeSaved(local, remote) {
  const out = {};
  for (const id of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    out[id] = local[id] !== false && remote[id] !== false;
  }
  return out;
}

// Stats are monotonic counters → take the max of each field.
function mergeStats(local, remote) {
  const out = { ...local };
  for (const id in remote) {
    const L = local[id] || { v: 0, c: 0, t: 0 };
    const R = remote[id];
    out[id] = { v: Math.max(L.v, R.v), c: Math.max(L.c, R.c), t: Math.max(L.t || 0, R.t || 0) };
  }
  return out;
}

// Per-page last-write-wins on `_updatedAt`, so a deletion (a smaller set from the
// device that made the edit most recently) correctly beats a stale remote copy.
// Fallback for legacy pages without a timestamp: keep the richer set, so we don't
// lose annotations written before this field existed.
function mergeAnnotations(local, remote) {
  const out = { ...local };
  const size = (p) => (p ? (p.strokes?.length || 0) + (p.texts?.length || 0) : 0);
  for (const page in remote) {
    const L = local[page];
    const R = remote[page];
    if (!L) {
      out[page] = R;
      continue;
    }
    const lt = L._updatedAt || 0;
    const rt = R._updatedAt || 0;
    if (lt || rt) out[page] = rt > lt ? R : L;
    else out[page] = size(R) > size(L) ? R : L; // legacy pages: no timestamp
  }
  return out;
}

// History is the ground truth; per-day take the max of each count and merge the
// per-lesson tallies, then recompute the derived totals/streak.
function mergeProgress(local, remote) {
  const days = new Set([...Object.keys(local.history || {}), ...Object.keys(remote.history || {})]);
  const history = {};
  for (const key of days) {
    const L = dayStat(key, local);
    const R = dayStat(key, remote);
    const lessons = { ...L.L };
    for (const id in R.L) lessons[id] = Math.max(lessons[id] || 0, R.L[id]);
    history[key] = { r: Math.max(L.r, R.r), c: Math.max(L.c, R.c), n: Math.max(L.n, R.n), L: lessons };
  }
  const studied = Object.keys(history).filter((k) => history[k].r > 0).sort();
  const reviews = studied.reduce((n, k) => n + history[k].r, 0);
  const lastStudy = studied[studied.length - 1] || null;

  // Streak: consecutive days back from lastStudy.
  let streak = 0;
  if (lastStudy) {
    const set = new Set(studied);
    let d = new Date(lastStudy);
    const key = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    while (set.has(key(d))) {
      streak += 1;
      d.setDate(d.getDate() - 1);
    }
  }
  return { reviews, lastStudy, streak, history };
}
