// The Tamil writing system as drill cards: each card is a glyph the learner must
// romanise. `accept` holds the typeable (ASCII) answers we treat as correct; the
// retroflex/diacritic distinctions the book makes (ṭ, ṇ, ḻ, ḷ, ṟ, ṣ …) can't be
// typed easily, so we accept sensible plain-keyboard equivalents. `roman` is the
// canonical form we show as the answer / hint.

// [glyph, canonical roman, [accepted ascii answers]]
const VOWELS = [
  ["அ", "a", ["a"]],
  ["ஆ", "aa", ["aa", "a:"]],
  ["இ", "i", ["i"]],
  ["ஈ", "ii", ["ii", "i:"]],
  ["உ", "u", ["u"]],
  ["ஊ", "uu", ["uu", "u:"]],
  ["எ", "e", ["e"]],
  ["ஏ", "ee", ["ee", "e:"]],
  ["ஐ", "ai", ["ai"]],
  ["ஒ", "o", ["o"]],
  ["ஓ", "oo", ["oo", "o:"]],
  ["ஔ", "au", ["au"]],
];

// [base glyph, canonical roman, [accepted ascii consonant answers]]
const CONSONANTS = [
  ["க", "k", ["k", "g"]],
  ["ங", "ng", ["ng"]],
  ["ச", "c", ["c", "s", "ch"]],
  ["ஞ", "ñ", ["ny", "nj"]],
  ["ட", "ṭ", ["t", "d"]],
  ["ண", "ṇ", ["n"]],
  ["த", "t", ["t", "th", "d"]],
  ["ந", "n", ["n"]],
  ["ப", "p", ["p", "b"]],
  ["ம", "m", ["m"]],
  ["ய", "y", ["y"]],
  ["ர", "r", ["r"]],
  ["ல", "l", ["l"]],
  ["வ", "v", ["v", "w"]],
  ["ழ", "ḻ", ["zh", "z"]],
  ["ள", "ḷ", ["l"]],
  ["ற", "ṟ", ["r"]],
  ["ன", "n", ["n"]],
  ["ஜ", "j", ["j"]],
  ["ஷ", "ṣ", ["sh", "s"]],
  ["ஸ", "s", ["s"]],
  ["ஹ", "h", ["h"]],
];

// Vowel signs attached to a consonant (logical order: base + sign).
const SIGNS = {
  a: "", aa: "ா", i: "ி", ii: "ீ", u: "ு", uu: "ூ",
  e: "ெ", ee: "ே", ai: "ை", o: "ொ", oo: "ோ", au: "ௌ",
};
const PULLI = "்"; // virama — bare consonant

const lower = (a) => [...new Set(a.map((x) => x.toLowerCase()))];

export const vowelCards = VOWELS.map(([char, roman, accept]) => ({
  char, roman, accept: lower(accept), group: "vowel",
}));

export const consonantCards = CONSONANTS.map(([base, roman, accept]) => ({
  char: base + PULLI, roman, accept: lower(accept), group: "consonant",
}));

// Uyirmei — consonant + vowel syllables (க = ka, கி = ki, …).
export const syllableCards = [];
for (const [base, cr, ca] of CONSONANTS) {
  for (const [, vr, va] of VOWELS) {
    const sign = SIGNS[vr];
    const accept = [];
    for (const c of ca) for (const v of va) accept.push(c + (vr === "a" ? "a" : v));
    syllableCards.push({
      char: base + sign,
      roman: cr + (vr === "a" ? "a" : vr),
      accept: lower(accept),
      group: "syllable",
    });
  }
}

export const scriptGroups = {
  vowels: { label: "Vowels", cards: vowelCards },
  consonants: { label: "Consonants", cards: consonantCards },
  syllables: { label: "Syllables", cards: syllableCards },
  all: { label: "All", cards: [...vowelCards, ...consonantCards, ...syllableCards] },
};
