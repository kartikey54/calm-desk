// Replays a recorded session (JSON lines of normalized SmartSpectra readings)
// with the original timing. Lets you demo and test without a camera or credits.
import fs from 'node:fs';
import { EventEmitter } from 'node:events';

export function loadSession(file) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

export function replaySource(file, { speed = 1 } = {}) {
  const samples = loadSession(file);
  const out = new EventEmitter();
  const timers = [];
  out.start = () => {
    if (!samples.length) { setImmediate(() => out.emit('end')); return; }
    const t0 = samples[0].t;
    const wall0 = Date.now() / 1000;
    for (const s of samples) {
      const delay = ((s.t - t0) / speed) * 1000;
      timers.push(setTimeout(() => out.emit('sample', { ...s, t: wall0 + (s.t - t0) / speed }), delay));
    }
    const last = samples.at(-1).t - t0;
    timers.push(setTimeout(() => out.emit('end'), (last / speed) * 1000 + 1500));
  };
  out.stop = async () => { timers.forEach(clearTimeout); };
  return out;
}
