// Example sentences (from the book's dialogues) for a word, plus a best-effort
// word-by-word grammar breakdown. The breakdown is heuristic — colloquial Tamil is
// agglutinative and inflected, so it glosses what it can and marks the rest.

import { state } from "./state.js";

let glossMap = null;
function gloss() {
  if (glossMap) return glossMap;
  glossMap = new Map();
  for (const c of state.vocab) {
    for (const variant of c.tamil.split(/[/,]/)) {
      const key = variant.replace(/[()]/g, "").trim().toLowerCase();
      if (key && !glossMap.has(key)) glossMap.set(key, c);
    }
  }
  return glossMap;
}

const STRIP = /^[^A-Za-zāīūēōṇḍṭḻḷṣñ']+|[^A-Za-zāīūēōṇḍṭḻḷṣñ']+$/g;
const tokenize = (s) => s.split(/\s+/).map((t) => t.replace(STRIP, "")).filter(Boolean);

const norm = (w) => w.split("/")[0].replace(/[()]/g, "").trim().toLowerCase();

// Find dialogue sentences that use `word` (whole-token or as an inflected prefix).
export function examplesFor(word, max = 3) {
  const w = norm(word);
  if (w.length < 2) return [];
  const hits = [];
  for (const s of state.sentences) {
    let exact = false;
    let hit = false;
    for (const t of tokenize(s.t)) {
      const tl = t.toLowerCase();
      if (tl === w) { exact = true; hit = true; break; }
      if (w.length >= 3 && tl.startsWith(w)) hit = true;
    }
    if (hit) hits.push({ ...s, exact });
  }
  hits.sort((a, b) => b.exact - a.exact || a.t.length - b.t.length);
  return hits.slice(0, max);
}

// Common colloquial suffixes → a short grammatical note. Longest first.
const SUFFIXES = [
  ["ukku", "to / for (dative)"], ["kku", "to / for (dative)"], ["kki", "at (o'clock)"],
  ["kiṭṭe", "to / near (person)"], ["kiṭṭa", "to / near (person)"],
  ["ooda", "of / with (genitive)"], ["oda", "of / with (genitive)"], ["oode", "of / with"],
  ["aale", "by / with (instrumental)"], ["aala", "by / with (instrumental)"],
  ["ile", "in / at (locative)"], ["ula", "in / at (locative)"], ["le", "in / at (locative)"], ["la", "in / at (locative)"],
  ["gaḷ", "(plural)"], ["ga", "(plural)"],
  ["daan", "(emphatic)"], ["taan", "(emphatic)"],
  ["aa", "(question)"], ["oo", "or / (question)"], ["um", "also / and"],
];

// Irregular pronoun case-forms that aren't vocab headwords, so the token-by-token
// gloss would otherwise blank them out. (naan → enakku, nii → unakku, …)
const PRONOUN_FORMS = {
  enakku: "to me (dative)",
  unakku: "to you (dative)",
  ungaḷukku: "to you (dative, polite)",
  namakku: "to us (dative)",
  avanukku: "to him (dative)",
  avaḷukku: "to her (dative)",
  avangaḷukku: "to them (dative)",
  en: "my",
  un: "your",
  unga: "your (polite)",
};

// A hint marks a verb when it lists tense affixes ("-r-, -n-") or several stems
// ("var-, varu-, va-"); a lone oblique stem ("viiṭṭ-") is a noun.
function isVerbHint(hint) {
  return /-[a-zṇḍṭḻḷṣ]{0,5}-/.test(hint) || hint.includes(",");
}

function describe(entry) {
  let pos = "noun";
  if (entry.hint && isVerbHint(entry.hint)) pos = "verb";
  else if (/\(adj\)/.test(entry.english)) pos = "adj";
  else if (/^(name of|the name)/i.test(entry.english)) pos = "name";
  const g = entry.english.replace(/\s*\([^)]*\)/g, "").split(/[;,]/)[0].trim();
  return { gloss: g || entry.english, pos };
}

// Verb bases: the headword plus any stems listed in the hint ("var-, varu-"),
// so conjugated forms (varudaa, pooreen…) can be resolved to their verb.
let verbBases = null;
function buildVerbBases() {
  verbBases = [];
  for (const c of state.vocab) {
    if (!c.hint) continue;
    const bases = new Set([norm(c.tamil)]);
    for (const part of c.hint.split(",")) {
      const stem = part.replace(/[-()\s]/g, "").toLowerCase(); // "var-" -> "var"
      if (stem.length >= 2 && /^[a-zṇḍṭḻḷṣñ]+$/.test(stem)) bases.add(stem);
    }
    for (const b of bases) if (b.length >= 2) verbBases.push({ base: b, entry: c });
  }
  verbBases.sort((a, b) => b.base.length - a.base.length); // longest first
}

// Longest verb base that is a prefix of `low` (catches conjugated forms).
function verbPrefix(low) {
  if (!verbBases) buildVerbBases();
  for (const { base, entry } of verbBases) {
    if (low.startsWith(base)) return entry;
  }
  return null;
}

// Return a per-token breakdown of a Tamil sentence.
export function analyze(sentence) {
  const map = gloss();
  return tokenize(sentence).map((tok) => {
    const low = tok.toLowerCase();
    if (map.has(low)) return { tok, ...describe(map.get(low)), note: "" };
    if (PRONOUN_FORMS[low]) return { tok, gloss: PRONOUN_FORMS[low], pos: "", note: "" };

    for (const [suf, note] of SUFFIXES) {
      if (low.length > suf.length + 1 && low.endsWith(suf)) {
        const stem = low.slice(0, -suf.length);
        const e = map.get(stem) || map.get(stem + "u") || map.get(stem + "am");
        if (e) return { tok, ...describe(e), note };
        const v = verbPrefix(stem);
        if (v) return { tok, ...describe(v), note };
      }
    }
    const v = verbPrefix(low);
    if (v) {
      const d = describe(v);
      return { tok, ...d, note: d.pos === "verb" ? "(conjugated)" : "" };
    }

    return { tok, gloss: "?", pos: "", note: "" };
  });
}

// Other Tamil words that share this word's meaning (register alternates, e.g.
// "office" = aapiis / aḷuvalagam). Grouped by the first English sense.
let senseIndex = null;
const firstSense = (english) =>
  english.replace(/\([^)]*\)/g, "").split(/[;,]/)[0].trim().toLowerCase();

export function alternatesFor(card) {
  if (!senseIndex) {
    senseIndex = new Map();
    for (const c of state.vocab) {
      const k = firstSense(c.english);
      if (!k) continue;
      (senseIndex.get(k) || senseIndex.set(k, []).get(k)).push(c);
    }
  }
  const key = firstSense(card.english);
  return (senseIndex.get(key) || [])
    .filter((c) => c.id !== card.id && c.tamil !== card.tamil)
    .slice(0, 6);
}

const POS_LABEL = { verb: "verb", adj: "adjective", noun: "noun", name: "name" };

// Render the word-by-word breakdown of a sentence as chip HTML (shared by the
// flashcard back and the dialogue study view).
export function breakdownChipsHTML(sentence) {
  return analyze(sentence)
    .map(
      (p) => `
      <span class="bd-chip ${p.pos}">
        <span class="bd-tok">${p.tok}</span>
        <span class="bd-gloss">${p.gloss}</span>
        ${p.note ? `<span class="bd-note">${p.note}</span>` : ""}
        ${p.pos ? `<span class="bd-pos">${POS_LABEL[p.pos] || p.pos}</span>` : ""}
      </span>`
    )
    .join("");
}
