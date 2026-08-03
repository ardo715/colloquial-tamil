// Spaced-repetition scheduler — an SM-2 variant with short learning/relearning
// steps, interval fuzz, and four ratings (0 Again, 1 Hard, 2 Good, 3 Easy).
//
// A schedule is { ease, interval (days), due (ms epoch), reps, lapses, phase, step,
// updatedAt (ms of the last review; 0 = never reviewed) }.
//   phase: "new" (never studied) | "learning" | "review" | "relearning"
//   step:  index into the learning / relearning steps while in those phases
// New cards graduate through short minute-steps before they earn day-long
// intervals; a lapse sends a mature card into a brief relearning step rather than
// straight back to a full day. Legacy schedules (no `phase`) are normalised on read.

const MIN = 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const MIN_EASE = 1.3;

const LEARNING_STEPS = [1, 10]; // minutes — new-card steps
const RELEARN_STEPS = [10]; // minutes — after a lapse
const GRAD_GOOD = 1; // days — interval when a card graduates on Good
const GRAD_EASY = 4; // days — when it graduates on Easy
const RELEARN_GOOD = 1; // days — graduating out of relearning on Good
const RELEARN_EASY = 3; // days — …on Easy

export function newCard() {
  return { ease: 2.5, interval: 0, due: 0, reps: 0, lapses: 0, phase: "new", step: 0, updatedAt: 0 };
}

// Bring legacy (pre-phase) schedules up to the current shape.
function normalize(card) {
  const c = { ...card };
  if (!c.phase) c.phase = c.reps > 0 ? "review" : "new";
  if (c.step == null) c.step = 0;
  if (c.updatedAt == null) c.updatedAt = 0;
  return c;
}

// ±~10% jitter on day-intervals (≥3d) so cards learned together stop coming due
// on the very same day forever. Disabled for button previews.
function fuzz(interval) {
  if (interval < 3) return interval;
  const spread = Math.max(1, Math.round(interval * 0.1));
  return Math.max(1, interval + Math.floor(Math.random() * (2 * spread + 1)) - spread);
}

// Return an updated schedule for `card` given a `rating`. Pure function.
export function review(card, rating, now = Date.now(), { jitter = true } = {}) {
  const c = normalize(card || newCard());
  c.updatedAt = now; // stamp the review time so sync can pick the fresher schedule
  const stepMs = (mins) => now + mins * MIN;
  const dayInterval = (days) => {
    c.interval = Math.max(1, jitter ? fuzz(days) : days);
    c.due = now + c.interval * DAY;
  };

  // ---- learning a new card ----
  if (c.phase === "new" || c.phase === "learning") {
    if (rating === 3) {
      // Easy → graduate straight to review.
      c.phase = "review";
      c.reps = Math.max(1, c.reps + 1);
      dayInterval(GRAD_EASY);
      return c;
    }
    if (rating === 0) {
      c.phase = "learning";
      c.step = 0;
      c.due = stepMs(LEARNING_STEPS[0]);
      return c;
    }
    if (rating === 1) {
      // Hard → repeat the current step (or the first one for a brand-new card).
      c.step = c.phase === "new" ? 0 : c.step;
      c.phase = "learning";
      c.due = stepMs(LEARNING_STEPS[c.step]);
      return c;
    }
    // Good → advance a step, graduating if we're past the last one. A brand-new
    // card is treated as sitting at step 0, so Good moves it on to step 1.
    const next = (c.phase === "new" ? 0 : c.step) + 1;
    if (next >= LEARNING_STEPS.length) {
      c.phase = "review";
      c.reps = Math.max(1, c.reps + 1);
      dayInterval(GRAD_GOOD);
    } else {
      c.phase = "learning";
      c.step = next;
      c.due = stepMs(LEARNING_STEPS[next]);
    }
    return c;
  }

  // ---- relearning after a lapse ----
  if (c.phase === "relearning") {
    if (rating === 3) {
      c.phase = "review";
      dayInterval(RELEARN_EASY);
      return c;
    }
    if (rating === 0) {
      c.step = 0;
      c.due = stepMs(RELEARN_STEPS[0]);
      return c;
    }
    if (rating === 1) {
      c.due = stepMs(RELEARN_STEPS[c.step]);
      return c;
    }
    const next = c.step + 1; // Good
    if (next >= RELEARN_STEPS.length) {
      c.phase = "review";
      dayInterval(RELEARN_GOOD);
    } else {
      c.step = next;
      c.due = stepMs(RELEARN_STEPS[next]);
    }
    return c;
  }

  // ---- a card in review ----
  if (rating === 0) {
    // Lapse → relearning.
    c.lapses += 1;
    c.reps = 0;
    c.ease = Math.max(MIN_EASE, c.ease - 0.2);
    c.phase = "relearning";
    c.step = 0;
    c.due = stepMs(RELEARN_STEPS[0]);
    return c;
  }

  c.reps += 1;
  if (rating === 1) c.ease = Math.max(MIN_EASE, c.ease - 0.15);
  if (rating === 3) c.ease += 0.15;
  const prev = Math.max(1, c.interval);
  const mult = rating === 1 ? 1.2 : rating === 3 ? c.ease * 1.3 : c.ease;
  dayInterval(Math.round(prev * mult));
  return c;
}

export function isDue(card, now = Date.now()) {
  if (!card) return true;
  const c = normalize(card);
  return c.phase === "new" || c.due <= now;
}

export function isNew(card) {
  if (!card) return true;
  return normalize(card).phase === "new";
}

function humanize(ms) {
  const m = ms / MIN;
  const h = ms / (60 * MIN);
  const d = ms / DAY;
  if (m < 1) return "<1m";
  if (h < 1) return `${Math.round(m)}m`;
  if (d < 1) return `${Math.round(h)}h`;
  if (d < 30) return `${Math.round(d)}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

// A human label for when a rating would next surface the card (button hints).
export function previewInterval(card, rating) {
  const now = Date.now();
  const next = review(card || newCard(), rating, now, { jitter: false });
  return humanize(next.due - now);
}
