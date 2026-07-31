# Colloquial Tamil — a study companion

A small, dependency-free web app for learning Tamil from **_Colloquial Tamil: The
Complete Course for Beginners_** by R. E. Asher & E. Annamalai (Routledge). It turns
the book's vocabulary into spaced-repetition flashcards, follows its 16 lessons, and
gives you a Drawboard-style annotatable reader for the PDF — all running as static
files you can host on GitHub Pages.

Design is inspired by [memorizeearth.com](https://memorizeearth.com): warm,
parchment-and-terracotta, calm and focused.

## Features

- **Flashcards with spaced repetition** — 960 words extracted from the book's
  Tamil–English glossary, each tagged with the lesson it's introduced in. Study a
  single lesson or the whole course. An SM-2-style scheduler (`Again / Hard / Good /
  Easy`) decides when you see each card again. Flip with tap / `Space`, rate with
  `1`–`4`, swipe-friendly on touch. New cards graduate through short learning steps
  (`1m → 10m → 1d`) and a lapse drops into a brief relearning step rather than
  straight back to a day; intervals get a small ±10% fuzz so cards learned together
  don't clump on the same day forever. A **new-words/day cap** (Settings, default 15)
  keeps reviews sustainable — normal sessions clear the most-overdue reviews first,
  then introduce new words up to the day's remaining allowance; **Study ahead**
  ignores the cap.
- **Lesson synopsis** — clicking a lesson opens an overview (theme, progress, a
  browsable word list to read through) before you start the flashcard drill.
- **Follows the book** — a dashboard of all 16 lessons with per-lesson mastery,
  due-counts, a daily streak, and overall progress.
- **Book reader + annotation** — a PDF.js reader with a lesson jump-list, vertical
  scrolling for phone/tablet, and pen / highlighter / eraser / text-note tools.
  Annotations are vector strokes saved per page in your browser.
- **Listen** — the book's 92 official native-speaker tracks in a persistent player
  (play/pause, seek, speed, loop for shadowing). Each track is auto-assigned to a
  lesson (see below) and surfaces on that lesson's synopsis; adjust any assignment
  with a dropdown.
- **Per-word pronunciation** — a 🔊 on every flashcard and word-list row speaks the
  word with your device's Tamil (`ta-IN`) text-to-speech voice; optional speak-on-flip.
- **Script drill** — a dedicated section for learning to *read* தமிழ்: a stream of
  glyphs (vowels, consonants, or full syllables) that you romanise by typing —
  green on a match, red when it's wrong, with a hint button and a streak counter.
- **Surprise quizzes** — every so often a quick multiple-choice pop-up tests your
  recall (result feeds the SRS). Frequency is Off / Occasional / Frequent in Settings.
- **Grammar notes** — each lesson's synopsis includes the book's "Language points"
  (Genitive, Dative, Questions, Verbless sentences, tenses…) as a collapsible,
  readable reference with the examples set off — 67 topics across the 16 lessons.
- **Dialogue study view** — read a lesson's dialogues (Tamil + English) with per-line
  🔊 pronunciation, an expandable grammar breakdown per line, and a "Play" button for
  the native-speaker track.
- **Answer modes** — study by *flip* (tap to reveal), *type* (type the answer,
  diacritic-insensitive), *cloze* (fill the blank in an example sentence),
  *choice* (pick from four confusable words drawn from the same topic/lesson),
  or *random* (a different one of these each card, to keep you on your toes).
- **Rich answer card** — every reveal (right or wrong) resolves into the same
  enriched panel: the word + 🔊, its topics, the example sentence, and your
  stats (times reviewed / accuracy / mastery) — so each card doubles as a
  mini-lesson. Graded modes show a session streak; a miss is flagged and folded
  into your weak spots.
- **Drill weak spots** — a one-tap deck of the words you keep missing (low
  accuracy or a lapse on record), worst-known first. Appears on the dashboard
  whenever you have any.
- **Arcade** — a timed multiple-choice sprint (dashboard → ⚡ Arcade): each card
  has an 8-second countdown, four same-topic options, a score with a time bonus
  and a combo multiplier, and auto-advance. Beat the clock and it counts as a
  correct review; miss or time out and the word drops into your weak spots.
- **Register alternates** — where the book gives several Tamil words for one meaning
  (e.g. *office* = `aapiis` / `aḷuvalagam`), hover (or tap) a word to see the others.
- **Colloquial → written forms** — the book romanises *spoken* Tamil, so some words
  differ from their dictionary spelling (spoken `olagam` = written `ulagam` / உலகம்).
  For the words where this diverges, cards, the word list and the dictionary show a
  small *"written: …"* note with the formal romanisation and Tamil script. The map
  (`js/data/formal.json`) is hand-verified — the regular *u→o / i→e* lowering can't
  be auto-reversed safely (it would wreck genuine `e-`/`o-` words like `enna` "what").
- **Personal dictionary** — save words you're confident about with the ☆ on any card;
  the **Words** tab lists them with frequency (times reviewed), accuracy, mastery and
  last-seen — sortable and searchable, with an "all reviewed" view too.
- **Topics (categories)** — words are tagged by theme (numbers, food, family, travel,
  places, money, body, clothing…); a **Topics** grid on the dashboard lets you study
  any theme as its own deck (with a per-topic known/learning/new breakdown), and a
  word's tags show as chips in the dictionary.
- **Progress calendar + planner** — an activity heatmap calendar (tap a day for a
  breakdown: reviews, accuracy, new words, per-lesson counts) plus a planner that
  works out the daily pace to finish by a target date, and compares it to your
  recent pace. (Dashboard → "Calendar & planner →".)
- **Reader**: draw with mouse / trackpad / stylus (pen, highlighter, eraser, text),
  with **undo/redo** (buttons + Ctrl/⌘+Z, Ctrl/⌘+Shift+Z). In **select** mode the
  PDF text is selectable/copyable, and **Find** (Ctrl/⌘+F) searches the whole book
  (diacritic-insensitive). Dark mode inverts the page (toggle in Settings) while
  annotations keep their colours.
- **Installable + offline (PWA)** — add it to your home screen; the whole app works
  offline, and audio tracks are cached the first time you play them.
- **Usage in a sentence** — flipping a card shows an example sentence from the book's
  dialogues (word highlighted, with translation) and an expandable, *best-effort*
  word-by-word grammar breakdown: gloss + part of speech + case/question markers
  (e.g. `-kku` = dative "to/for", `-le` = locative "in/at", `-aa` = question).
- **Tamil script toggle** — the book is romanised; flip on an *approximate*
  auto-generated தமிழ் script rendering as a reading aid.
- **Light & dark** themes, fully responsive (vertical) layout.

Everything you do — progress, notes, settings, and the PDF itself — stays in your
browser (`localStorage` + `IndexedDB`) by default. Nothing is uploaded anywhere
unless you turn on **Cloud sync** (see below). To move progress between devices
without a backend, use **Settings → Backup & restore** to export your progress to
a JSON file and import it elsewhere.

## Cloud sync (optional)

The app can optionally sync your **progress and PDF annotations** across devices
via **Firebase Firestore** (Google sign-in). It's **dormant until you configure it**
— with no config the app is 100% local, exactly as above. The book PDF itself is
never synced (it's large and copyrighted; each device loads the bundled copy).

To enable it (a ~5-minute, one-time setup — the code is already there):

1. In the [Firebase console](https://console.firebase.google.com): create a project,
   enable **Authentication → Google**, and create a **Firestore** database (locked mode).
2. Set the security rule so each account only touches its own document:
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{userId} {
         allow read, write: if request.auth != null && request.auth.uid == userId;
       }
     }
   }
   ```
3. Add your Pages domain (`yourname.github.io`) under **Authentication → Settings →
   Authorized domains**.
4. Copy your Firebase web config and paste it into `FIREBASE_CONFIG` at the top of
   `js/sync.js`. (These keys are *not* secret — they only identify the project; the
   security rule is what protects your data.)

Then a **Cloud sync** control appears in Settings. Sign in on each device and your
schedules, stats, streak, saved words, settings, and annotations merge together
(more-progress-wins per card; richer page wins for notes; localStorage stays the
offline source of truth).

## Running locally

ES modules need to be served over `http://` (not opened as a `file://`):

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

The **Read** tab needs the book's PDF. It's resolved in this order:

1. A copy you picked before (cached privately in your browser's IndexedDB).
2. A copy **bundled in the repo** at `./Colloquial Tamil.pdf` (auto-loaded).
3. Otherwise you're prompted to choose the PDF from your device.

So you can either pick the file once per device, or commit it once (see below) and
have the reader work everywhere with no prompt.

## Deploying to GitHub Pages

1. Push this folder to a GitHub repo (the PDF is git-ignored on purpose — see below).
2. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pick
   your branch and `/ (root)`.
3. Open the Pages URL. On the **Read** tab, either choose your PDF once (cached
   locally per device), or bundle it (next section) so it loads automatically.

No build step, no bundler — it's plain HTML/CSS/JS.

### Bundling the book (optional)

To have the reader load with no prompt on every device, commit the PDF:

```sh
# .gitignore excludes it by default — comment out the "Colloquial Tamil.pdf" line first
git add "Colloquial Tamil.pdf"
```

The app auto-fetches `./Colloquial Tamil.pdf` when present. **Keep the repo private
if you do this** — you'd be publishing a copyrighted work (see below).

## Audio (the Listen tab)

The book's official native-speaker recordings are free from Routledge's companion
site: <https://www.routledge.com/cw/colloquials> (the Tamil title → `tamil.zip`, or
`tamil_cd1.zip` + `tamil_cd2.zip`). Unzip them into an `audio/` folder as
`track-01.mp3 … track-92.mp3` and regenerate the manifest:

```sh
python3 build/build_audio_manifest.py      # writes js/data/audio.json
```

The MP3s are © Routledge. They're committed by default (to bundle audio for every
device); uncomment the `audio/` line in `.gitignore` to exclude them instead. Either
way, commit media only in a **private** repo.

**Track → lesson mapping.** The book marks each recorded dialogue with a cassette
icon but prints no track numbers, and there are 92 tracks vs 44 printed icons
(pronunciation drills and exercises aren't icon-tagged). So `js/data/audio.json`
carries a **best-effort** `lesson` per track, auto-seeded from the per-lesson
dialogue-icon distribution detected in the PDF. It's approximate — adjust any track
from the **Listen** tab; your changes are saved locally and override the seed.

## Per-word pronunciation

The 🔊 buttons use the browser's `speechSynthesis` with a Tamil (`ta-IN`) voice,
speaking the auto-generated Tamil script. Quality depends on the voices installed on
your device/OS; if no Tamil voice is present, pronunciation will be rough. No audio
files or network needed.

## Copyright

`Colloquial Tamil.pdf` is a copyrighted work (© 2002 R. E. Asher & E. Annamalai,
Routledge). It is **not** committed to this repo (`.gitignore` excludes it) and the
app only ever reads a copy you supply yourself, for personal study. Please don't
redistribute the book.

## Regenerating the flashcard data

The vocabulary in `js/data/vocab.json` is extracted from the glossary with
[`poppler`](https://poppler.freedesktop.org/):

```sh
brew install poppler          # provides pdftotext
python3 build/extract_glossary.py
```

`build/extract_glossary.py` documents exactly how the book's four-column glossary and
its special transliteration glyphs (`†`→ṭ, `∂`→ḍ, `=`→ṇ, `Ω`→ḻ, `ß`→ṣ, …) are parsed
and normalised.

## Project layout

```
index.html            App shell, header, settings drawer
manifest.webmanifest  PWA manifest (name, icons, theme)
sw.js                 Service worker (offline shell + on-demand audio cache)
icons/                PWA app icons (192, 512, maskable)
css/styles.css        Design system (light/dark, responsive)
js/
  app.js              Hash router + header/settings wiring
  state.js            Data loading, SRS schedules, progress/streaks, track pins
  srs.js              Spaced-repetition scheduler (SM-2 variant)
  flashcards.js       Study sessions (flip / type / cloze / choice / random)
  arcade.js           Timed multiple-choice sprint (score + combo)
  sync.js             Optional Firebase Firestore cloud sync (dormant until configured)
  overview.js         Lesson synopsis (before a session)
  dashboard.js        Lesson grid + progress
  dialogueview.js     Dialogue study view (read + audio + breakdown)
  reader.js           PDF.js reader + annotation
  listen.js           Audio track list + per-lesson pinning
  player.js           Persistent bottom audio player
  scriptdata.js       Tamil glyph → romanisation drill cards
  scriptdrill.js      "Read the script" typing drill
  surprise.js         Surprise multiple-choice quiz pop-ups
  dictionary.js       Personal dictionary + per-word stats
  progress.js         Activity calendar + day breakdown + study planner
  examples.js         Example-sentence lookup + grammar breakdown + alternates
  ui.js               Save-star + register-alternate hover tooltip
  tts.js              Per-word pronunciation (Web Speech API)
  transliterate.js    Romanisation → Tamil script (approximate)
  storage.js          localStorage + IndexedDB helpers
  data/
    vocab.json        960 glossary words, tagged by lesson
    lessons.json      16 lessons: titles + PDF page ranges
    audio.json        92 audio tracks + auto-seeded lesson mapping
    sentences.json    281 example sentences from the dialogues
    dialogues.json    structured dialogues (speaker turns) per lesson
    grammar.json      per-lesson "Language points" grammar notes
    categories.json   topic list (numbers, food, …); words carry `tags` in vocab.json
    formal.json       colloquial → written/formal form map (hand-verified)
build/
  extract_glossary.py     Vocabulary extraction from the PDF
  extract_dialogues.py    Example-sentence extraction from the PDF
  extract_grammar.py      "Language points" extraction from the PDF
  tag_vocab.py            Tags words by topic (keyword rules + audited overrides)
  build_audio_manifest.py Audio manifest builder
```

The example sentences are **static, extracted from the book** (not generated). To
rebuild them: `python3 build/extract_dialogues.py`.
