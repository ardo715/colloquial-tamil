// Approximate romanised-colloquial-Tamil -> Tamil script (தமிழ்) transliteration.
//
// The book writes colloquial Tamil in a Roman transcription, not native script.
// This engine reconstructs a *best-effort* Tamil abugida rendering so learners can
// start recognising the script. It is deliberately marked "approximate" in the UI:
// colloquial spellings, sandhi and the dental/alveolar n distinction cannot always
// be recovered from the transcription alone.

const VIRAMA = "்"; // ்

// Consonant -> base glyph (carries an inherent 'a').
const CONSONANTS = {
  ng: "ங", ny: "ஞ", ch: "ச", sh: "ஷ",
  k: "க", g: "க", c: "ச", j: "ஜ", s: "ஸ",
  "ṭ": "ட", "ḍ": "ட", "ṇ": "ண",
  t: "த", d: "த", n: "ந",
  p: "ப", b: "ப", m: "ம",
  y: "ய", r: "ர", "ṟ": "ற",
  l: "ல", "ḷ": "ள", "ḻ": "ழ",
  v: "வ", w: "வ", "ṣ": "ஷ", h: "ஹ",
  "ñ": "ஞ",
};

// Vowel -> [independent glyph, dependent sign]. 'a' has no dependent sign.
const VOWELS = {
  aa: ["ஆ", "ா"], ii: ["ஈ", "ீ"], uu: ["ஊ", "ூ"],
  ee: ["ஏ", "ே"], oo: ["ஓ", "ோ"], ai: ["ஐ", "ை"],
  au: ["ஔ", "ௌ"],
  a: ["அ", ""], i: ["இ", "ி"], u: ["உ", "ு"],
  e: ["எ", "ெ"], o: ["ஒ", "ொ"],
};

// Longest keys first so multi-letter units win.
const CONS_KEYS = Object.keys(CONSONANTS).sort((a, b) => b.length - a.length);
const VOWEL_KEYS = Object.keys(VOWELS).sort((a, b) => b.length - a.length);

function matchAt(str, i, keys) {
  for (const k of keys) {
    if (str.startsWith(k, i)) return k;
  }
  return null;
}

function transliterateWord(word) {
  const lower = word.toLowerCase();
  let out = "";
  let i = 0;
  while (i < lower.length) {
    const cons = matchAt(lower, i, CONS_KEYS);
    if (cons) {
      i += cons.length;
      const vowel = matchAt(lower, i, VOWEL_KEYS);
      let base = CONSONANTS[cons];
      // Word-final dental n reads more naturally as alveolar ன.
      if ((cons === "n") && i >= lower.length) base = "ன";
      if (vowel) {
        i += vowel.length;
        out += base + VOWELS[vowel][1];
      } else {
        out += base + VIRAMA;
      }
    } else {
      const vowel = matchAt(lower, i, VOWEL_KEYS);
      if (vowel) {
        i += vowel.length;
        out += VOWELS[vowel][0];
      } else {
        out += lower[i]; // punctuation / unknown, pass through
        i += 1;
      }
    }
  }
  return out;
}

// Transliterate a phrase, preserving separators and leaving bracketed English
// (e.g. variant hints) untouched.
export function toTamilScript(text) {
  return text
    .split(/(\s+|[/,;()])/)
    .map((tok) => (/^[A-Za-zæñṇḍṭḷḻṣ]+$/.test(tok) ? transliterateWord(tok) : tok))
    .join("");
}
