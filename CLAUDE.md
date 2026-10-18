# Piano Follow — notes for Claude

Single-file web app: `index.html` (inline CSS + JS, no build, no deps besides Google Fonts). Opened directly from disk in Chrome/Edge; `file://` is a secure context there, so `getUserMedia` works. README.md is the user-facing guide.

## How the script is organised (sections marked `// ---------- name ----------`)
- **music data**: `SONGS` as strings like `'E4 D#4:0.5 C4:2'` → `parseSong` → `{midi, beats, start}`.
- **state / keyboard**: full 88-key board `KB_LOW=21..KB_HIGH=108`; `KEYGEO[midi] = {x, w}` (fractions of keyboard width) is the single source of key geometry for both the DOM keys and the canvas lanes — keep them in sync through it.
- **sound**: Web Audio synth `playTone(midi, when, dur)`; `startDemo/stopDemo` schedule the whole song on the audio clock; `demoPos()` = current beat.
- **game logic**: `noteOn(midi, src)` with `src` = `'mic' | 'key'`. Wait-mode: advances only on the right note. Ignores input during playback, and ignores mic hits of the app's own last tone (`ownTone`) so the speaker can't score.
- **pitch detection**: YIN on 2048-sample frames (thresh 0.15, 55–2200 Hz). A note is accepted after 3 stable frames; RMS onset (`> 1.8×` slow average) lets repeated same notes re-trigger. Mic opened with echoCancellation/noiseSuppression/AGC **off** — keep it that way.
- **drawing**: canvas falling notes; `cam` is in beats; a note's bottom edge hits the keys at `n.start == cam`. Colors are read from CSS tokens (`readColors`).

## Conventions / gotchas
- All colors are CSS tokens on `:root` with dark-mode overrides; the canvas must use `colors.*`, never literals.
- `[hidden] { display:none !important }` is required because components set `display:flex`.
- Monophonic only; chords would need a different detector (e.g. FFT peak picking / NMF).

## Checking changes
- Syntax: extract the `<script>` and `node --check` it.
- Visual: `chrome --headless=new --window-size=1400,850 --virtual-time-budget=3000 --screenshot=shot.png file:///.../index.html` (mic/audio can't be tested headless — ask the user to try those).
