// Listen & Follow: the book's native-speaker audio, grouped by lesson and shown
// *alongside its dialogue transcript* — so you read the Tamil (romanised + script)
// and English while you listen, instead of hearing tracks with no context.
//
// Tracks already carry a lesson mapping (audio.json `lesson`, overridable via pins),
// so grouping is automatic. Shadowing controls (speed / loop) live in the persistent
// player bar. Per-line playback uses TTS (the book ships no per-line audio cues).

import { state, pinnedTracks, lessonForTrack } from "./state.js";
import { playTrackN, currentTrack } from "./player.js";
import { speak, ttsSupported } from "./tts.js";
import { toTamilScript } from "./transliterate.js";
import { tappableWords, enableWordLookup } from "./wordlookup.js";

const ROUTLEDGE = "https://www.routledge.com/cw/colloquials";

export function renderListen(root) {
  if (!state.audio.length) return renderNoAudio(root);

  const scriptOn = state.settings.script;

  // Lessons that actually have audio, in lesson order; then a catch-all for any
  // track that isn't mapped to a lesson.
  const withAudio = state.lessons.filter((l) => pinnedTracks(l.id).length);
  const unmapped = state.audio.filter((t) => lessonForTrack(t.n) == null);

  const turnHTML = (t) => {
    const speakBtn = ttsSupported()
      ? `<button class="dturn-speak" data-speak="${encodeURIComponent(t.t)}" aria-label="Play this line">🔊</button>`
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
        </div>
      </div>`;
  };

  const transcriptHTML = (lessonId) => {
    const dialogues = state.dialogues[lessonId] || [];
    if (!dialogues.length) {
      return `<p class="listen-note">No transcript for these tracks — they're texts or exercises from the book. Follow along in the reader.</p>`;
    }
    return dialogues
      .map(
        (dlg, i) => `
          <section class="dlg-block">
            <div class="dlg-block-head"><h2>Dialogue ${i + 1}</h2></div>
            ${dlg.map(turnHTML).join("")}
          </section>`
      )
      .join("");
  };

  const trackChips = (tracks) =>
    tracks
      .map(
        (t) =>
          `<button class="track-chip" data-track="${t.n}" data-play="${t.n}" aria-label="Play track ${t.n}">▶ Track ${t.n}</button>`
      )
      .join("");

  const panels = withAudio
    .map((l, idx) => {
      const tracks = pinnedTracks(l.id);
      return `
        <details class="listen-lesson" ${idx === 0 ? "open" : ""}>
          <summary>
            <span class="ll-num">${l.id}</span>
            <span class="ll-title"><em>${l.tamil}</em><small>${l.english}</small></span>
            <span class="ll-count">${tracks.length} track${tracks.length === 1 ? "" : "s"}</span>
          </summary>
          <div class="listen-body">
            <div class="listen-tracks">${trackChips(tracks)}</div>
            <div class="listen-actions">
              <button class="ghost small ll-quiz" data-lesson="${l.id}">🎧 Test your listening</button>
              <button class="ghost small ll-study" data-lesson="${l.id}">Study this lesson →</button>
            </div>
            ${transcriptHTML(l.id)}
          </div>
        </details>`;
    })
    .join("");

  const unmappedHTML = unmapped.length
    ? `<details class="listen-lesson">
         <summary>
           <span class="ll-num">·</span>
           <span class="ll-title"><em>Other tracks</em><small>not tied to a lesson</small></span>
           <span class="ll-count">${unmapped.length} tracks</span>
         </summary>
         <div class="listen-body"><div class="listen-tracks">${trackChips(unmapped)}</div></div>
       </details>`
    : "";

  root.innerHTML = `
    <div class="listen">
      <header class="listen-head">
        <h1>Listen &amp; follow</h1>
        <p class="lede">Play a lesson's native-speaker recordings while you read the dialogue below —
           Tamil and English, line by line. Tap 🔊 to hear a single line. For shadowing, use the
           <strong>speed</strong> and <strong>loop</strong> controls in the player bar.</p>
        ${ttsSupported() ? `<button class="primary lq-start-all">🎧 Test your listening (all words)</button>` : ""}
      </header>
      ${panels || `<p class="listen-note">No lessons have audio mapped yet.</p>`}
      ${unmappedHTML}
      <p class="listen-foot">Audio © Routledge, from the free companion download at
        <a href="${ROUTLEDGE}" target="_blank" rel="noopener">routledge.com/cw/colloquials</a>.</p>
    </div>`;

  const syncPlaying = () =>
    root.querySelectorAll("[data-track]").forEach((c) =>
      c.classList.toggle("playing", Number(c.dataset.track) === currentTrack())
    );

  root.querySelectorAll("[data-play]").forEach((b) => {
    b.onclick = () => {
      playTrackN(Number(b.dataset.play));
      syncPlaying();
    };
  });
  root.querySelectorAll("[data-speak]").forEach((b) => {
    b.onclick = () => speak(toTamilScript(decodeURIComponent(b.dataset.speak)));
  });
  root.querySelectorAll(".ll-study").forEach((b) => {
    b.onclick = () => (location.hash = `#/overview/${b.dataset.lesson}`);
  });
  root.querySelectorAll(".ll-quiz").forEach((b) => {
    b.onclick = () => (location.hash = `#/listenquiz/${b.dataset.lesson}`);
  });
  const startAll = root.querySelector(".lq-start-all");
  if (startAll) startAll.onclick = () => (location.hash = `#/listenquiz`);
  enableWordLookup(root);
  syncPlaying();
}

function renderNoAudio(root) {
  root.innerHTML = `
    <div class="listen">
      <div class="empty-state">
        <div class="empty-emoji">🎧</div>
        <h2>No audio yet</h2>
        <p>The book's native-speaker recordings aren't bundled with this build. Download the
           free MP3s from Routledge, drop the files in an <code>audio/</code> folder, and rebuild
           the manifest (see the README).</p>
        <a class="primary" href="${ROUTLEDGE}" target="_blank" rel="noopener">Get the free audio</a>
      </div>
    </div>`;
}
