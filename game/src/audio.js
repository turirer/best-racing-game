// Synthesized WebAudio sound for Apex Circuit GP: an engine note that
// follows speed, tire squeal while drifting, start-light beeps, bumps
// and a short finish jingle. No audio files, nothing fetched.

let ctx = null;
let master = null;
let engineOsc = null;
let engineOsc2 = null;
let engineGain = null;
let engineFilter = null;
let skidGain = null;
let muted = false;

export function initAudio() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);

  engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 420;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  engineOsc2 = ctx.createOscillator();
  engineOsc2.type = 'square';
  engineOsc.connect(engineFilter);
  engineOsc2.connect(engineFilter);
  engineFilter.connect(engineGain);
  engineGain.connect(master);
  engineOsc.start();
  engineOsc2.start();

  // Looping filtered noise for tire squeal.
  const len = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 900;
  band.Q.value = 1.4;
  skidGain = ctx.createGain();
  skidGain.gain.value = 0;
  noise.connect(band);
  band.connect(skidGain);
  skidGain.connect(master);
  noise.start();
}

export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

export function isMuted() {
  return muted;
}

/** speedRatio 0..1, drift 0..1, onRoad bool. Called every frame. */
export function updateEngine(speedRatio, drift, onRoad) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const rpm = 0.25 + speedRatio * 0.75;
  const freq = 55 + rpm * 165;
  engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
  engineOsc2.frequency.setTargetAtTime(freq * 1.5 + 3, t, 0.05);
  engineFilter.frequency.setTargetAtTime(320 + rpm * 900, t, 0.08);
  engineGain.gain.setTargetAtTime(0.05 + speedRatio * 0.11, t, 0.08);
  skidGain.gain.setTargetAtTime(onRoad ? Math.min(0.16, drift * 0.16) : 0, t, 0.06);
}

export function stopEngine() {
  if (!ctx) return;
  const t = ctx.currentTime;
  engineGain.gain.setTargetAtTime(0, t, 0.1);
  skidGain.gain.setTargetAtTime(0, t, 0.1);
}

function beep(freq, dur, type = 'sine', gain = 0.22, when = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g);
  g.connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export function lightBeep() {
  beep(440, 0.16, 'square', 0.16);
}

export function goBeep() {
  beep(880, 0.4, 'square', 0.2);
}

export function bumpSound() {
  beep(90, 0.12, 'triangle', 0.3);
}

export function finishJingle() {
  beep(523, 0.16, 'square', 0.18, 0);
  beep(659, 0.16, 'square', 0.18, 0.16);
  beep(784, 0.34, 'square', 0.2, 0.32);
}

export function uiClick() {
  beep(660, 0.06, 'sine', 0.12);
}
