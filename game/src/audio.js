// Tiny WebAudio synth: scan pings, collection chimes, alarms. No audio files.
// Everything is guarded so a browser without audio (or a headless test) just
// plays silently.

let ctx = null;
let muted = false;

function ensure() {
  if (ctx || muted) return ctx;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch {
    ctx = null;
  }
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.05, when = 0) {
  const ac = ensure();
  if (!ac) return;
  try {
    const t = ac.currentTime + when;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + dur);
  } catch { /* silent */ }
}

export function setMuted(m) { muted = m; if (m && ctx) ctx.suspend?.(); }
export function isMuted() { return muted; }

export const sfx = {
  click: () => tone(660, 0.06, 'triangle', 0.03),
  scan: () => { tone(880, 0.25, 'sine', 0.04); tone(1320, 0.3, 'sine', 0.03, 0.08); },
  collect: () => { tone(740, 0.09, 'triangle', 0.05); tone(1108, 0.12, 'triangle', 0.04, 0.06); },
  core: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.05, i * 0.09)); },
  build: () => { tone(392, 0.12, 'square', 0.025); tone(523, 0.16, 'square', 0.025, 0.09); },
  alarm: () => { tone(220, 0.2, 'sawtooth', 0.04); tone(220, 0.2, 'sawtooth', 0.04, 0.25); },
  win: () => { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, 'triangle', 0.05, i * 0.12)); },
  lose: () => { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'triangle', 0.045, i * 0.14)); },
};
