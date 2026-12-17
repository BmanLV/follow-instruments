# Follow Instruments

Practice piano and electric guitar. (This app used to be called Piano Follow.)

## Piano

A piano practice app that listens to you play through the microphone and follows along, like Simply Piano.
Notes fall down onto a full 88-key keyboard (A0–C8). In **Follow me** mode (the default) the music keeps moving and adapts to your speed: it never moves past a note you haven't played, or a chord where you've missed more than half the notes, but waits there for you. Miss one note of a chord and it carries on. **Wait for each note** stops until you play the right one. Chords (e.g. the full Clair de Lune score) need every note of the chord; play those over MIDI, since the mic hears one note at a time.

Everything is in one file, `index.html`. It has no build step, no server and no dependencies, apart from Google Fonts, which it falls back from when offline.

## Guitar (audio interface)

1. Plug the guitar into an instrument (Hi-Z / INST) input on your audio interface, and connect the interface to the PC over USB.
2. Click the **Guitar** tab, pick the interface (a Focusrite is chosen automatically), and click **Connect guitar**.
3. Strum. The meter of the input the guitar is on lights up. Leave it on **Auto**, or pick **Input 1** or **Input 2**.
4. The tuner shows the note, how many cents sharp or flat it is, and which string it's closest to.

**Tunings.** Pick one from the Tuning list. It has Rock (Standard, E♭, Drop D, Drop C♯, Open G/D), Metal (D Standard, Drop C, C Standard, Drop B, B Standard, Drop A, 7-string) and Blues & folk (Open E/A/C, DADGAD). Play one string at a time. The tuner finds the nearest string and tells you whether to tune up or down.

**Amp.** Turn the amp **On** and pick a style: Clean, Blues, Classic rock, Hard rock, Metal or Modern metal. Each style also sets its usual tuning. Then adjust Gain, Bass, Mid, Treble, Presence, Noise gate, Reverb and Volume. The amp plays through the PC, so turn off your interface's Direct Monitor to hear only the amp sound.

**My presets.** Set the amp and tuning the way a song needs, type a name (for example, the song), and press **Save preset**. Next time, choose it from **My presets**: the amp settings and tuning come back in one click, and the amp turns on. If you change a knob after loading a preset, press **Save preset** again to update it. **Delete** asks you to click a second time to confirm.

**Low-latency mode (ASIO).** In the desktop app, the guitar and amp sound goes through your interface's ASIO driver, so the delay is about 9 ms. It's on automatically when an ASIO driver is found (it's in the Guitar input card under "Hear the guitar through this PC"). Listen on headphones or speakers plugged into the interface. If you hear clicks, pick a bigger buffer size, such as 128 samples.

Turn on **Hear the guitar through this PC** only if the interface isn't already monitoring the guitar, because the PC adds a short delay. If it says the interface is busy, close any program (a DAW, for example) that's using it through ASIO.

## Windows app

Run `dist\Follow Instruments Setup 1.1.0.exe` to install it with a Start menu and desktop shortcut, or run `dist\FollowInstruments-portable-1.1.0.exe` without installing. The app doesn't ask for mic or MIDI permission. If it crashes it reloads itself and writes a log, which you can open from **Help → Open log folder**.

To rebuild after changing `index.html`: `npm install` (first time only), then `npm run dist`. To test without building, run `npm start`.

## Run it in a browser

1. Open `index.html` in **Chrome** or **Edge**. Double-click it, or drag it into the browser.
2. Click **Start listening** and allow the microphone.
3. Play single notes on your piano.

If the browser refuses the mic on `file://`, serve the folder on localhost instead. Either command works:

```powershell
npx serve .            # needs Node.js; then open the http://localhost:3000 link it prints
python -m http.server  # needs Python; then open http://localhost:8000
```

## Controls

| Control | What it does |
|---|---|
| Song menu | Choose a built-in song, or one you opened from a MIDI file |
| Open MIDI file | Load any `.mid` as a song with every note of both hands. Chords wait until you've pressed every key when you start or resume. It's remembered next time |
| Speed menu | **Song tempo** plays at the song's own tempo, read from the MIDI file (including tempo changes). 90%, 75%, 60% and 50% slow it down for practice, and 125% speeds it up |
| ▶ Play song / ■ Stop | Plays the song from your current note at the chosen speed |
| ▶ Hear it | Plays just the next note |
| Restart | Starts the song over |
| Any octave | Accepts the right note in any octave (helps with laptop mics) |
| Mic sensitivity | Raise it if soft notes are missed. Lower it if noise sets off notes. The red mark on the meter is the cutoff |
| Click keys / `A W S E D F T G Y H U J K` | Play without a piano; computer keys start at the C of the song's lowest octave |

It follows one note at a time (melodies, not chords).

## Add a song

The easiest way is **Open MIDI file**: piano MIDIs give the full arrangement, chords and both hands. To type one in by hand instead:

In `index.html`, find `const SONGS = [` and add a line:

```js
['Song title', 'C4 D4 E4:2 F#4:0.5 Bb3'],
```

Each note is written as letter + optional `#`/`b` + octave + optional `:beats` (1 beat by default). Middle C is `C4`.

---

## Move it to another PC

### Option A: copy the folder (simplest)

Copy the `piano-follow` folder, or `piano-follow.zip`, to the other PC by USB, OneDrive or email, then open `index.html`. That's all the app needs.

### Option B: through GitHub (keeps history, easy to sync)

**On this PC (once):**
1. (Already done: the repo is https://github.com/BmanLV/follow-piano, private.)
2. In a terminal in this folder:
   ```powershell
   git remote add origin https://github.com/BmanLV/follow-piano.git
   git push -u origin main
   ```

**On the new PC:**
```powershell
git clone https://github.com/BmanLV/follow-piano.git
cd follow-piano
start index.html
```

To sync later, run `git pull` on one PC after a `git add -A; git commit -m "..."; git push` on the other.

## Set up Claude Code on the new PC

You need this only if you want Claude to keep working on the app there.

1. **Install Git for Windows** from https://git-scm.com/download/win. Claude Code on Windows needs Git Bash.
2. **Install Claude Code.** In PowerShell:
   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```
   If you already have Node.js 18+, this works too: `npm install -g @anthropic-ai/claude-code`.
3. **Open the project and start Claude:**
   ```powershell
   cd path\to\follow-piano
   claude
   ```
   Sign in with your Claude account the first time.
4. Claude reads `CLAUDE.md` in this folder automatically, so it already knows how the app is built. Ask for things like *"add Für Elise's second part"* or *"switch the synth to real piano samples"*.

Optional: if you use Claude in Chrome, install the extension in Chrome on that PC so Claude can open and test the page.

## Credits

Piano sound: [Salamander Grand Piano V3](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm, licensed [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) (MP3s via [Tone.js](https://tonejs.github.io/audio/salamander/)), bundled in `piano-samples.js`.

Clair de Lune: Claude Debussy (public domain), from the public-domain [Mutopia Project](https://www.mutopiaproject.org/) edition.
