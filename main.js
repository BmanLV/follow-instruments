// Follow Instruments — Windows desktop shell (Electron).
// Loads index.html unchanged. Adds: audio-input/MIDI permissions without prompts, crash + hang
// detection with automatic recovery, and a log file (Help → Open log folder) to find the cause.
const { app, BrowserWindow, Menu, session, shell, crashReporter, dialog, ipcMain, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');

// The app was called "Piano Follow": on first run under the new name, bring its saved data (imported songs) along.
try {
  const oldDir = path.join(app.getPath('appData'), 'Piano Follow'), newDir = app.getPath('userData');
  const oldStore = path.join(oldDir, 'Local Storage');
  if (fs.existsSync(oldStore) && !fs.existsSync(path.join(newDir, 'Local Storage'))) {
    fs.mkdirSync(newDir, { recursive: true });
    fs.cpSync(oldStore, path.join(newDir, 'Local Storage'), { recursive: true });
  }
} catch (e) { /* not fatal: the app still starts, just without the old imports */ }

// Windows low-latency shared-mode audio (IAudioClient3: smaller device buffers when the driver supports it).
// Unknown feature names are ignored, so this is safe on any Chromium version.
app.commandLine.appendSwitch('enable-features', 'AllowIAudioClient3');

// keep minidumps locally (never uploaded) so a renderer crash leaves evidence
crashReporter.start({ uploadToServer: false });

const logDir = () => app.getPath('logs');
const logFile = () => path.join(logDir(), 'follow-instruments.log');
function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.join(' ')}\n`;
  try { fs.mkdirSync(logDir(), { recursive: true }); fs.appendFileSync(logFile(), line); } catch (e) {}
  console.log(line.trim());
}

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null, recentCrashes = [];

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 880, minWidth: 900, minHeight: 600,
    title: 'Follow Instruments',
    backgroundColor: '#f4f1ea',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,   // keep audio scheduling and the follow loop running when unfocused
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.loadFile(path.join(__dirname, 'index.html'));

  const wc = win.webContents;
  wc.on('render-process-gone', (_e, details) => {
    log('RENDERER GONE reason=' + details.reason, 'exitCode=' + details.exitCode);
    const now = Date.now();
    recentCrashes = recentCrashes.filter(t => now - t < 60000).concat(now);
    if (recentCrashes.length >= 3) {
      dialog.showMessageBox(win, {
        type: 'error', title: 'Follow Instruments',
        message: 'Follow Instruments keeps crashing.',
        detail: `Reason: ${details.reason}. A log was saved — use Help → Open log folder and share follow-instruments.log.`,
      });
      return;
    }
    if (!win.isDestroyed()) win.reload();
  });
  wc.on('unresponsive', () => log('WINDOW UNRESPONSIVE'));
  wc.on('responsive', () => log('window responsive again'));
  wc.on('did-fail-load', (_e, code, desc) => log('LOAD FAILED', code, desc));
  wc.on('console-message', (e) => {
    // Electron 45 passes a single event object; log warnings and errors only
    const level = e.level ?? 0;
    if (level === 'warning' || level === 'error' || level >= 2) log(`console.${e.level}:`, e.message, `(${e.sourceId}:${e.lineNumber})`);
  });
  // links open in the real browser, not inside the app
  wc.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' },
      { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' },
      { role: 'toggleDevTools' },
    ] },
    { label: 'Help', submenu: [
      { label: 'Open log folder', click: () => shell.openPath(logDir()) },
      { label: 'Open crash dumps folder', click: () => shell.openPath(app.getPath('crashDumps')) },
    ] },
  ]));
}

// ---------- low-latency audio engine (ASIO) ----------
// audio-engine.js runs in its own utility process, so neither the window nor this process can make the audio stutter,
// and a driver crash can't take the app down. The page talks to it through preload.js → these handlers.
let engine = null, seq = 0;
const pending = new Map();
function getEngine() {
  if (engine) return engine;
  engine = utilityProcess.fork(path.join(__dirname, 'audio-engine.js'), [], { serviceName: 'Low-latency audio', stdio: 'pipe' });
  engine.stdout && engine.stdout.on('data', d => log('engine:', String(d).trim()));
  engine.stderr && engine.stderr.on('data', d => log('engine error:', String(d).trim()));
  engine.on('message', m => {
    if (m && m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m && m.type === 'log') log('engine:', m.message);
    if (win && !win.isDestroyed()) win.webContents.send('ll:event', m);
  });
  engine.on('exit', code => {
    log('audio engine exited, code', code);
    engine = null;
    pending.forEach(r => r({ type: 'error', message: 'The audio engine stopped.' })); pending.clear();
    if (win && !win.isDestroyed()) win.webContents.send('ll:event', { type: 'exit', code });
  });
  return engine;
}
function ask(msg, timeoutMs = 10000) {
  return new Promise(resolve => {
    const id = ++seq;
    pending.set(id, resolve);
    try { getEngine().postMessage({ ...msg, id }); } catch (e) { pending.delete(id); resolve({ type: 'error', message: e.message }); return; }
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ type: 'error', message: 'The audio engine did not answer.' }); } }, timeoutMs);
  });
}
ipcMain.handle('ll:list', () => ask({ type: 'list' }));
ipcMain.handle('ll:start', (_e, o) => ask({ type: 'start', device: o.device, frames: o.frames, rate: o.rate, params: o.params }));
ipcMain.handle('ll:stop', () => engine ? ask({ type: 'stop' }) : { type: 'stopped' });
ipcMain.on('ll:params', (_e, p) => { if (engine) engine.postMessage({ type: 'params', params: p }); });
app.on('will-quit', () => { if (engine) engine.kill(); });

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  log(`start v${app.getVersion()} electron ${process.versions.electron}`);
  // The page is local and trusted: grant audio input, MIDI and output-device choice without prompting.
  // Electron 45 asks for 'midiSysex' even when the page requests plain MIDI, so both MIDI names are needed;
  // 'speaker-selection' lets the page list and pick outputs (setSinkId). Anything refused is logged.
  const allowed = new Set(['media', 'midi', 'midiSysex', 'speaker-selection']);
  const denyLog = new Set();
  const decide = perm => {
    const ok = allowed.has(perm);
    if (!ok && !denyLog.has(perm)) { denyLog.add(perm); log('permission refused:', perm); }
    return ok;
  };
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(decide(perm)));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => decide(perm));
  buildMenu();
  createWindow();
});

app.on('child-process-gone', (_e, d) => log('CHILD PROCESS GONE type=' + d.type, 'reason=' + d.reason, 'exitCode=' + d.exitCode, d.name || ''));
app.on('window-all-closed', () => app.quit());
process.on('uncaughtException', err => log('MAIN ERROR', err.stack || err));
