// A single, persistent audio player (bottom bar) so book audio keeps playing as
// you move between Learn / Listen / Read. Controls: play/pause, prev/next, seek,
// playback speed and loop — the speed + loop are handy for shadowing dialogues.

import { state, lessonForTrack } from "./state.js";
import * as store from "./storage.js";

let audio;
let el = {};
let index = -1;

const playlist = () => state.audio;

function fmt(t) {
  if (!isFinite(t)) return "0:00";
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function initPlayer() {
  audio = document.getElementById("audio-el");
  el = {
    bar: document.getElementById("player"),
    prev: document.getElementById("pl-prev"),
    play: document.getElementById("pl-play"),
    next: document.getElementById("pl-next"),
    title: document.getElementById("pl-title"),
    sub: document.getElementById("pl-sub"),
    cur: document.getElementById("pl-cur"),
    seek: document.getElementById("pl-seek"),
    dur: document.getElementById("pl-dur"),
    loop: document.getElementById("pl-loop"),
    rate: document.getElementById("pl-rate"),
    close: document.getElementById("pl-close"),
  };

  audio.loop = store.load("pl_loop", false);
  audio.playbackRate = store.load("pl_rate", 1);
  el.rate.value = String(audio.playbackRate);
  el.loop.classList.toggle("active", audio.loop);

  el.play.onclick = toggle;
  el.prev.onclick = prev;
  el.next.onclick = next;
  el.loop.onclick = () => {
    audio.loop = !audio.loop;
    el.loop.classList.toggle("active", audio.loop);
    store.save("pl_loop", audio.loop);
  };
  el.rate.onchange = () => {
    audio.playbackRate = Number(el.rate.value);
    store.save("pl_rate", audio.playbackRate);
  };
  el.close.onclick = () => {
    audio.pause();
    el.bar.classList.add("hidden");
    document.body.classList.remove("has-player");
  };
  el.seek.oninput = () => {
    if (audio.duration) audio.currentTime = (el.seek.value / 1000) * audio.duration;
  };

  audio.addEventListener("play", () => (el.play.textContent = "⏸"));
  audio.addEventListener("pause", () => (el.play.textContent = "▶"));
  audio.addEventListener("timeupdate", () => {
    el.cur.textContent = fmt(audio.currentTime);
    el.dur.textContent = fmt(audio.duration);
    if (audio.duration) el.seek.value = (audio.currentTime / audio.duration) * 1000;
  });
  audio.addEventListener("ended", () => {
    if (!audio.loop) next();
  });
}

function meta() {
  const t = playlist()[index];
  if (!t) return;
  el.title.textContent = `Track ${t.n}`;
  const lesson = lessonForTrack(t.n);
  const l = lesson != null ? state.lessons.find((x) => String(x.id) === String(lesson)) : null;
  el.sub.textContent = l ? `Lesson ${l.id} · ${l.english}` : `CD ${t.cd}`;
  document.querySelectorAll("[data-track]").forEach((r) =>
    r.classList.toggle("playing", Number(r.dataset.track) === t.n)
  );
}

function load(autoplay) {
  const t = playlist()[index];
  if (!t) return;
  audio.src = t.file;
  audio.playbackRate = Number(el.rate.value);
  el.bar.classList.remove("hidden");
  document.body.classList.add("has-player");
  meta();
  store.save("pl_last", t.n);
  if (autoplay) audio.play().catch(() => {});
}

export function playTrackN(n) {
  const i = playlist().findIndex((t) => t.n === n);
  if (i < 0) return;
  if (i === index) {
    // Same track: toggle play/pause without reloading, so it resumes in place.
    if (audio.paused) {
      el.bar.classList.remove("hidden");
      document.body.classList.add("has-player");
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
    return;
  }
  index = i;
  load(true);
}

export function currentTrack() {
  return playlist()[index]?.n ?? null;
}

function toggle() {
  if (index < 0) return playTrackN(playlist()[0]?.n);
  audio.paused ? audio.play().catch(() => {}) : audio.pause();
}
function next() {
  if (index < playlist().length - 1) {
    index += 1;
    load(true);
  }
}
function prev() {
  // restart if we're past the start, otherwise go to the previous track
  if (audio.currentTime > 3 || index <= 0) {
    audio.currentTime = 0;
    return;
  }
  index -= 1;
  load(true);
}
