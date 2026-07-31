// Per-word pronunciation via the Web Speech API. We speak the (approximate)
// Tamil script with a Tamil (ta-IN) voice when the device provides one.

let tamilVoice = null;

function pickVoice() {
  if (!("speechSynthesis" in window)) return;
  const voices = speechSynthesis.getVoices();
  tamilVoice =
    voices.find((v) => /^ta([-_]|$)/i.test(v.lang)) ||
    voices.find((v) => /tamil/i.test(v.name)) ||
    null;
}

if ("speechSynthesis" in window) {
  pickVoice();
  speechSynthesis.addEventListener?.("voiceschanged", pickVoice);
}

export function ttsSupported() {
  return "speechSynthesis" in window;
}

// Whether a dedicated Tamil voice is installed (affects pronunciation quality).
export function hasTamilVoice() {
  return !!tamilVoice;
}

export function speak(text) {
  if (!ttsSupported() || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ta-IN";
  if (tamilVoice) u.voice = tamilVoice;
  u.rate = 0.85; // a touch slower helps learners
  speechSynthesis.speak(u);
}
