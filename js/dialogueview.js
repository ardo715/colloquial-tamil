// Dialogue study view: read a lesson's dialogues (Tamil + English), hear each line
// (TTS), expand a per-line grammar breakdown, and play the native-speaker track.

import { state, pinnedTracks } from "./state.js";
import { breakdownChipsHTML } from "./examples.js";
import { speak, ttsSupported } from "./tts.js";
import { toTamilScript } from "./transliterate.js";
import { playTrackN } from "./player.js";
import { tappableWords, enableWordLookup } from "./wordlookup.js";

export function renderDialogues(root, lessonId, nav) {
  const lesson = state.lessons.find((l) => String(l.id) === String(lessonId));
  if (!lesson) return nav.home();

  const dialogues = state.dialogues[lesson.id] || [];
  const tracks = pinnedTracks(lesson.id);
  const scriptOn = state.settings.script;

  const turnHTML = (t) => {
    const speakBtn = ttsSupported()
      ? `<button class="dturn-speak" data-speak="${encodeURIComponent(t.t)}" aria-label="Play line">🔊</button>`
      : "";
    return `
      <div class="dturn">
        <div class="dturn-spk">${t.s}</div>
        <div class="dturn-main">
          <div class="dturn-t">
            ${scriptOn ? `<span class="dturn-script">${toTamilScript(t.t)}</span>` : ""}
            <span class="dturn-roman">${tappableWords(t.t)}</span>${speakBtn}
          </div>
          <div class="dturn-e">${t.e}</div>
          <details class="dturn-bd">
            <summary>breakdown</summary>
            <div class="bd-chips">${breakdownChipsHTML(t.t)}</div>
          </details>
        </div>
      </div>`;
  };

  const dialoguesHTML = dialogues
    .map((dlg, i) => {
      const track = tracks[i] || tracks[0];
      const play = track
        ? `<button class="ghost small dlg-play" data-track="${track.n}">▶ Play (Track ${track.n})</button>`
        : "";
      return `
        <section class="dlg-block">
          <div class="dlg-block-head">
            <h2>Dialogue ${i + 1}</h2>
            ${play}
          </div>
          ${dlg.map(turnHTML).join("")}
        </section>`;
    })
    .join("");

  root.innerHTML = `
    <div class="dialogue-view">
      <button class="ghost small back-btn">← Back</button>
      <header class="dv-head">
        <div class="ov-num">${lesson.id}</div>
        <div>
          ${scriptOn ? `<div class="ov-script">${toTamilScript(lesson.tamil)}</div>` : ""}
          <h1>${lesson.tamil}</h1>
          <p class="ov-en">${lesson.english}</p>
        </div>
      </header>
      ${
        dialogues.length
          ? dialoguesHTML
          : `<div class="empty-state"><div class="empty-emoji">💬</div><h2>No dialogues</h2>
             <p>No dialogues were extracted for this lesson.</p></div>`
      }
    </div>`;

  root.querySelector(".back-btn").onclick = () => (location.hash = `#/overview/${lesson.id}`);
  root.querySelectorAll("[data-speak]").forEach((b) => {
    b.onclick = () => speak(toTamilScript(decodeURIComponent(b.dataset.speak)));
  });
  root.querySelectorAll(".dlg-play").forEach((b) => {
    b.onclick = () => playTrackN(Number(b.dataset.track));
  });
  enableWordLookup(root);
}
