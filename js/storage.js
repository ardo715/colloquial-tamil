// Persistence helpers: localStorage for lightweight state (SRS, progress,
// settings, annotations) and IndexedDB for the (large) user-supplied PDF.

const NS = "colloquial-tamil";

// Optional hook so the sync layer can learn which blob changed, without storage.js
// knowing anything about Firebase (avoids a circular import).
let onSaveHook = null;
export function registerSaveHook(fn) {
  onSaveHook = fn;
}

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(`${NS}:${key}`);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(`${NS}:${key}`, JSON.stringify(value));
    onSaveHook?.(key);
  } catch (e) {
    console.warn("save failed", key, e);
  }
}

// ---- IndexedDB for the PDF blob ---------------------------------------------

const DB_NAME = "colloquial-tamil-db";
const STORE = "files";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveBlob(key, blob) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadBlob(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
