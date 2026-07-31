// Listen view: the book's native-speaker dialogue tracks, grouped by CD.
// Each track can be played and optionally pinned to a lesson so it surfaces on
// that lesson's synopsis (the book ships no machine-readable track↔lesson map).

import { state, setPin, lessonForTrack } from "./state.js";
import { playTrackN, currentTrack } from "./player.js";

const ROUTLEDGE = "https://www.routledge.com/cw/colloquials";

export function renderListen(root) {
  if (!state.audio.length) return renderNoAudio(root);

  const cds = [...new Set(state.audio.map((t) => t.cd))].sort();
  const lessonOptions = (sel) =>
    `<option value="">— pin to lesson —</option>` +
    state.lessons
      .map(
        (l) =>
          `<option value="${l.id}" ${String(sel) === String(l.id) ? "selected" : ""}>Lesson ${l.id} · ${l.english}</option>`
      )
      .join("");

  const groups = cds
    .map((cd) => {
      const rows = state.audio
        .filter((t) => t.cd === cd)
        .map((t) => {
          const pin = lessonForTrack(t.n);
          const playing = currentTrack() === t.n;
          return `
            <li class="track-row ${playing ? "playing" : ""}" data-track="${t.n}">
              <button class="track-play" data-play="${t.n}" aria-label="Play track ${t.n}">▶</button>
              <span class="track-name">Track ${t.n}</span>
              <select class="track-pin" data-pin="${t.n}" name="pin-${t.n}" aria-label="Assign track ${t.n} to a lesson">${lessonOptions(pin)}</select>
            </li>`;
        })
        .join("");
      return `
        <section class="track-group">
          <h2>CD ${cd}</h2>
          <ul class="track-list">${rows}</ul>
        </section>`;
    })
    .join("");

  root.innerHTML = `
    <div class="listen">
      <header class="listen-head">
        <h1>Listen</h1>
        <p class="lede">${state.audio.length} native-speaker tracks of the book's dialogues and texts.
           Each is auto-assigned to a lesson (from the book's dialogue markers) — adjust any with the
           dropdown, and it'll show up on that lesson's page.</p>
      </header>
      ${groups}
      <p class="listen-foot">Audio © Routledge, from the free companion download at
        <a href="${ROUTLEDGE}" target="_blank" rel="noopener">routledge.com/cw/colloquials</a>.</p>
    </div>`;

  root.querySelectorAll("[data-play]").forEach((b) => {
    b.onclick = () => {
      playTrackN(Number(b.dataset.play));
      root.querySelectorAll(".track-row").forEach((r) =>
        r.classList.toggle("playing", Number(r.dataset.track) === currentTrack())
      );
    };
  });
  root.querySelectorAll("[data-pin]").forEach((sel) => {
    sel.onchange = () => setPin(Number(sel.dataset.pin), sel.value);
  });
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
