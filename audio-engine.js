// Follow Instruments — low-latency audio engine (Electron utility process).
// Opens the audio interface through its ASIO driver (via audify / RtAudio) in full duplex and runs the guitar → amp →
// outputs chain sample by sample, with small buffers (64 frames ≈ 1.3 ms). Same amp as the Web Audio version in
// index.html (buildAmp/applyAmp): keep the two in step.
//
// Messages in  (from main): {id, type:'list'} | {id, type:'start', device, frames, rate, params} | {id, type:'stop'} | {type:'params', params}
// Messages out (to main):   replies carry the request id; {type:'stats', ...} twice a second while running.
const os = require('os');
const { RtAudio, RtAudioApi, RtAudioFormat } = require('audify');

try { os.setPriority(process.pid, os.constants.priority.PRIORITY_HIGH); } catch (e) {}  // the JS thread feeds the audio thread

const port = process.parentPort;
const send = m => port.postMessage(m);

// ---------- DSP building blocks ----------
// RBJ cookbook biquads, transposed direct form II. Shelves use slope 1 like Web Audio.
function Biquad() { return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0, z1: 0, z2: 0 }; }
function design(f, type, freq, q, gainDb, fs) {
  const A = Math.pow(10, gainDb / 40), w = 2 * Math.PI * Math.min(freq, fs * 0.49) / fs, c = Math.cos(w), s = Math.sin(w);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass' || type === 'highpass') {
    const al = s / (2 * q), sign = type === 'lowpass' ? 1 : -1;
    b1 = type === 'lowpass' ? 1 - c : -(1 + c); b0 = b2 = (1 - sign * c) / 2;
    a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
  } else if (type === 'peaking') {
    const al = s / (2 * q);
    b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A;
  } else {  // lowshelf / highshelf, S = 1
    const al = s / 2 * Math.SQRT2, r = 2 * Math.sqrt(A) * al;
    if (type === 'lowshelf') {
      b0 = A * ((A + 1) - (A - 1) * c + r); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - r);
      a0 = (A + 1) + (A - 1) * c + r; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - r;
    } else {
      b0 = A * ((A + 1) + (A - 1) * c + r); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - r);
      a0 = (A + 1) - (A - 1) * c + r; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - r;
    }
  }
  f.b0 = b0 / a0; f.b1 = b1 / a0; f.b2 = b2 / a0; f.a1 = a1 / a0; f.a2 = a2 / a0;
}
function run(f, x) {
  const y = f.b0 * x + f.z1;
  f.z1 = f.b1 * x - f.a1 * y + f.z2; f.z2 = f.b2 * x - f.a2 * y;
  return y;
}

// small Freeverb-style reverb (4 combs + 2 all-passes), mono
function makeReverb(fs) {
  const sc = fs / 44100, mk = n => ({ buf: new Float32Array(Math.round(n * sc)), i: 0, store: 0 });
  return { combs: [1116, 1188, 1277, 1356].map(mk), aps: [556, 441].map(mk) };
}
function reverb(rv, x) {
  let out = 0;
  for (const c of rv.combs) {
    const y = c.buf[c.i]; c.store = y * 0.7 + c.store * 0.3;  // damping
    c.buf[c.i] = x + c.store * 0.8; if (++c.i >= c.buf.length) c.i = 0; out += y;
  }
  out *= 0.25;
  for (const a of rv.aps) {
    const b = a.buf[a.i], y = -out + b; a.buf[a.i] = out + b * 0.5; if (++a.i >= a.buf.length) a.i = 0; out = y;
  }
  return out;
}

// ---------- amp state ----------
const P = { on: false, gain: 5.5, bass: 5, mid: 6.5, treble: 6, presence: 6, gate: 1, reverb: 2, volume: 5, tight: 80, boost: 2, channel: 'auto', monitor: true };
let fs = 48000, F = {}, k = 1, tk = Math.tanh(1), post = 1, rv = null;
const g = { vol: 0, wet: 0, dry: 1, amp: 0, gate: 1 };   // smoothed gains (current values)
const t = { vol: 0, wet: 0, dry: 1, amp: 0, gate: 1 };   // targets
function applyParams() {
  const d = (name, type, freq, q, gain) => { F[name] = F[name] || Biquad(); design(F[name], type, freq, q, gain, fs); };
  d('tight', 'highpass', P.tight, 0.707, 0); d('boost', 'peaking', 720, 0.8, P.boost);
  d('bass', 'lowshelf', 120, 0.707, (P.bass - 5) * 2.4); d('mid', 'peaking', 650, 0.7, (P.mid - 5) * 2.4);
  d('treble', 'highshelf', 2800, 0.707, (P.treble - 5) * 2.4); d('pres', 'highshelf', 5000, 0.707, (P.presence - 5) * 2);
  d('c1', 'highpass', 75, 0.707, 0); d('c2', 'peaking', 110, 1, 2); d('c3', 'peaking', 450, 1.2, -3);
  d('c4', 'peaking', 2400, 1.5, 3); d('c5', 'lowpass', 5200, 0.707, 0); d('c6', 'lowpass', 6500, 0.5, 0);
  d('aa', 'lowpass', fs * 0.24, 0.707, 0);  // anti-alias for the 2× oversampled drive
  k = 1 + Math.pow(P.gain / 10, 2) * 250; tk = Math.tanh(k);
  post = 0.35 / Math.max(0.05, Math.tanh(k * 0.12) / tk);
  t.vol = 0.45 * Math.pow(P.volume / 5, 2); t.wet = P.reverb / 10 * 0.7;
  t.dry = P.on ? 0 : 1; t.amp = P.on ? 1 : 0;
  if (!P.monitor) { t.dry = 0; t.amp = 0; }
}
const drive = x => { x = x > 1 ? 1 : x < -1 ? -1 : x; return Math.tanh(k * x) / tk; };
const limit = x => { const a = Math.abs(x); return a < 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2)); };

// ---------- stream ----------
let rt = null, frames = 64, outBuf = null, outF = null, autoCh = 0, prevX = 0;
let startedAt = 0, written = 0, consumed = 0, inCalls = 0, target = 1, gateHoldUntil = 0;
let level = [0, 0], outPeak = 0, badSamples = 0;

function processBlock(pcm) {
  inCalls++;
  const inF = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length >> 2), n = frames;
  // input levels per channel (interleaved stereo)
  let s0 = 0, s1 = 0;
  for (let i = 0; i < n; i++) { const a = inF[2 * i], b = inF[2 * i + 1]; s0 += a * a; s1 += b * b; }
  const r0 = Math.sqrt(s0 / n), r1 = Math.sqrt(s1 / n);
  level[0] = Math.max(level[0] * 0.95, r0); level[1] = Math.max(level[1] * 0.95, r1);
  const thrA = 0.0004 * 2;
  if (autoCh === 0 ? r1 > thrA && r1 > r0 * 2 : r0 > thrA && r0 > r1 * 2) autoCh = 1 - autoCh;
  const ch = P.channel === 'auto' ? autoCh : +P.channel, rin = ch ? r1 : r0;
  // noise gate from block level, with a 60 ms hold
  const now = inCalls * n / fs, thr = P.gate > 0 ? 0.0003 * Math.pow(1.6, P.gate) : 0;
  if (!thr || rin > thr) gateHoldUntil = now + 0.06;
  t.gate = now < gateHoldUntil ? 1 : 0;

  const sm = 1 - Math.exp(-1 / (0.01 * fs)), gA = 1 - Math.exp(-1 / (0.003 * fs)), gR = 1 - Math.exp(-1 / (0.05 * fs));
  let outPow = 0;
  for (let i = 0; i < n; i++) {
    const x = inF[2 * i + ch];
    g.vol += (t.vol - g.vol) * sm; g.wet += (t.wet - g.wet) * sm; g.dry += (t.dry - g.dry) * sm; g.amp += (t.amp - g.amp) * sm;
    g.gate += (t.gate - g.gate) * (t.gate > g.gate ? gA : gR);
    let y = 0;
    if (g.amp > 1e-4) {
      let a = x * g.gate;
      a = run(F.tight, a); a = run(F.boost, a);
      // 2× oversampled drive: the in-between sample is interpolated, both are shaped, then low-passed and decimated
      const mid = (prevX + a) * 0.5; prevX = a;
      run(F.aa, drive(mid)); a = run(F.aa, drive(a));
      a = run(F.bass, a); a = run(F.mid, a); a = run(F.treble, a); a = run(F.pres, a);
      a = run(F.c1, a); a = run(F.c2, a); a = run(F.c3, a); a = run(F.c4, a); a = run(F.c5, a); a = run(F.c6, a);
      a *= post * g.vol;
      a += reverb(rv, a) * g.wet * 3;
      y += a * g.amp;
    }
    y = limit(y + x * g.dry);
    if (!(y === y)) { badSamples++; y = 0; }  // never pass NaN to the driver
    outPow += y * y; const ay = y < 0 ? -y : y; if (ay > outPeak) outPeak = ay;
    outF[2 * i] = y; outF[2 * i + 1] = y;
  }

  // keep the output queue short: an underrun (late JS) leaves an extra block queued; drop one when it's quiet
  rt.write(outBuf); written++;

  // Queue control. Every audio callback plays one queued block; when our block is late the driver plays silence (a
  // dropout) and from then on one extra block waits in the queue = more delay. inCalls − consumed grows by one per
  // dropout, but jitters by one because the "played" and "input" notices arrive in either order, so we watch its
  // minimum over 250 ms windows. When it rises we reset the queue to exactly `target` blocks at a quiet moment.
  const lag = inCalls - consumed;
  if (lag < winMin) winMin = lag;
  if (now - winStart >= 0.25) {
    if (winMin !== Infinity) {
      if (baseLag === null) baseLag = winMin;
      else if (winMin > baseLag) {
        const n = winMin - baseLag; baseLag = winMin;
        if (Date.now() - startedAt > WARMUP_MS) { dropouts += n; recentDrops.push(...Array(n).fill(Date.now())); }
        if (!resetAt) resetAt = now;
      }
    }
    winStart = now; winMin = Infinity;
  }
  if (resetAt && (outPow / n < 1e-6 || now - resetAt > 1)) resetQueue();
}
const WARMUP_MS = 1500;
let winMin = Infinity, winStart = 0, baseLag = null, resetAt = 0, dropouts = 0, recentDrops = [], cleanSince = 0, warmDone = false;
let silentBuf = null;
function resetQueue() {
  rt.clearOutputQueue();
  rt.write(outBuf);                                     // the block just made, then silence up to the cushion size
  for (let i = 1; i < target; i++) rt.write(silentBuf);
  written = consumed + target; resetAt = 0; baseLag = null; winMin = Infinity;
}

function stats() {
  const now = Date.now();
  // end of warm-up: whatever piled up while the driver settled is dropped in one reset
  if (!warmDone && now - startedAt > WARMUP_MS) { warmDone = true; resetAt = resetAt || inCalls * frames / fs; cleanSince = now; }
  recentDrops = recentDrops.filter(t => now - t < 2000);
  if (recentDrops.length > 3 && target < 6) { target++; recentDrops = []; cleanSince = now; resetAt = resetAt || inCalls * frames / fs; }
  else if (recentDrops.length) cleanSince = now;
  else if (now - cleanSince > 20000 && target > 1) { target--; cleanSince = now; resetAt = resetAt || inCalls * frames / fs; }
  send({ type: 'stats', latencyMs: +(((rt.getStreamLatency() || 0) + target * frames) / fs * 1000).toFixed(1),
    target, underruns: dropouts, frames, rate: fs, level: level.map(v => +v.toFixed(5)), outPeak: +outPeak.toFixed(3), badSamples });
  outPeak = 0;
}
let statsTimer = null;

function listDevices() {
  const r = new RtAudio(RtAudioApi.WINDOWS_ASIO);
  return r.getDevices().filter(d => d.inputChannels > 0 && d.outputChannels > 0)
    .map(d => ({ id: d.id, name: d.name, inputs: d.inputChannels, outputs: d.outputChannels, rates: d.sampleRates, preferred: d.preferredSampleRate }));
}

function stop() {
  clearInterval(statsTimer); statsTimer = null;
  if (rt) { try { if (rt.isStreamRunning()) rt.stop(); } catch (e) {} try { if (rt.isStreamOpen()) rt.closeStream(); } catch (e) {} }
  rt = null;
}

function start(m) {
  stop();
  const r = new RtAudio(RtAudioApi.WINDOWS_ASIO);
  const devs = r.getDevices().filter(d => d.inputChannels > 0 && d.outputChannels > 0);
  const dev = devs.find(d => d.name === m.device) || devs[0];
  if (!dev) throw new Error('No ASIO interface found.');
  const want = m.rate && dev.sampleRates.includes(m.rate) ? m.rate : dev.preferredSampleRate || 48000;
  frames = m.frames || 64; fs = want;
  Object.assign(P, m.params || {}); F = {}; rv = makeReverb(fs); applyParams();
  Object.assign(g, t);
  written = consumed = inCalls = 0; target = 1; level = [0, 0];
  winMin = Infinity; winStart = 0; baseLag = null; resetAt = 0; dropouts = 0; recentDrops = []; warmDone = false; cleanSince = Date.now();
  let errored = null;
  const got = r.openStream(
    { deviceId: dev.id, nChannels: 2, firstChannel: 0 },
    { deviceId: dev.id, nChannels: Math.min(2, dev.inputChannels), firstChannel: 0 },
    RtAudioFormat.RTAUDIO_FLOAT32, fs, frames, 'Follow Instruments',
    pcm => { try { processBlock(pcm); } catch (e) { send({ type: 'log', message: 'block error: ' + (e.stack || e) }); } },
    () => { consumed++; },
    0x2 /* RTAUDIO_MINIMIZE_LATENCY */,
    (type, msg) => { if (/no open stream/i.test(msg)) return; errored = msg; send({ type: 'log', message: `RtAudio error ${type}: ${msg}` }); });
  if (got) frames = got;
  outBuf = Buffer.alloc(frames * 2 * 4); outF = new Float32Array(outBuf.buffer, outBuf.byteOffset, frames * 2); silentBuf = Buffer.alloc(frames * 2 * 4);
  rt = r;
  for (let i = 0; i < target; i++) { rt.write(outBuf); written++; }  // one block of cushion
  rt.start(); startedAt = Date.now();
  if (errored) throw new Error(errored);
  statsTimer = setInterval(stats, 500);
  return { device: dev.name, frames, rate: fs, latencyMs: +(((rt.getStreamLatency() || 0) + target * frames) / fs * 1000).toFixed(1) };
}

port.on('message', e => {
  const m = e.data || {};
  try {
    if (m.type === 'list') send({ id: m.id, type: 'list', devices: listDevices() });
    else if (m.type === 'start') send({ id: m.id, type: 'started', ...start(m) });
    else if (m.type === 'stop') { stop(); send({ id: m.id, type: 'stopped' }); }
    else if (m.type === 'params') { Object.assign(P, m.params || {}); if (rt) applyParams(); }
  } catch (err) {
    stop();
    send({ id: m.id, type: 'error', message: err && err.message || String(err) });
  }
});
process.on('exit', stop);
