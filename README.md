# Piano Follow

A piano practice app that listens to you play through the microphone and follows along, like Simply Piano.
Notes fall down onto a full 88-key keyboard (A0–C8). The song waits until you play the right note.

Everything is in one file, `index.html`. It has no build step, no server and no dependencies, apart from Google Fonts, which it falls back from when offline.

## Run it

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
| Song menu | Choose one of 6 built-in songs |
| ▶ Play song / ■ Stop | Plays the melody from your current note at the chosen BPM |
| ▶ Hear it | Plays just the next note |
| Restart | Starts the song over |
| Any octave | Accepts the right note in any octave (helps with laptop mics) |
| Mic sensitivity | Raise it if soft notes are missed. Lower it if noise sets off notes. The red mark on the meter is the cutoff |
| Click keys / `A W S E D F T G Y H U J K` | Play without a piano; computer keys start at the C of the song's lowest octave |

It follows one note at a time (melodies, not chords).

## Add a song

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
1. Create an empty **private** repository at https://github.com/new named `piano-follow`. Don't add a README.
2. In a terminal in this folder:
   ```powershell
   git remote add origin https://github.com/<your-username>/piano-follow.git
   git push -u origin main
   ```

**On the new PC:**
```powershell
git clone https://github.com/<your-username>/piano-follow.git
cd piano-follow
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
   cd path\to\piano-follow
   claude
   ```
   Sign in with your Claude account the first time.
4. Claude reads `CLAUDE.md` in this folder automatically, so it already knows how the app is built. Ask for things like *"add Für Elise's second part"* or *"switch the synth to real piano samples"*.

Optional: if you use Claude in Chrome, install the extension in Chrome on that PC so Claude can open and test the page.
