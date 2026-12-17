// How often would "did it help?" say yes when nobody did anything?
// Replays a real SmartSpectra recording and starts a check at every 5 s, with no guide.
// Compares the round-1 rule (after window from 40 s in, pulse down 3 or breathing down 2)
// with the current rule (after window 80-110 s, bar = max(SDK error, your own jitter)).
//   node scripts/false-alarm.mjs samples/stock-6min.jsonl
import fs from 'node:fs';
import { CalmEngine } from '../src/engine.js';

const file = process.argv[2] ?? new URL('../samples/stock-6min.jsonl', import.meta.url);
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const t0 = rows[0].t, dur = rows.at(-1).t - t0;

function replayWithCheckAt(at) {
  const e = new CalmEngine();
  let next = t0 + 1;
  const step = (s) => { if (!e.session && !e.checks.length && s.t >= at) e.beginBreathing({ guided: false }); };
  for (const r of rows) { while (r.t > next) { step(e.tick(next)); next += 1; } step(e.push(r)); }
  return e;
}

const med = (xs) => { const v = [...xs].sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
let n = 0, oldYes = 0, newYes = 0;
const deltas = [];
for (let at = 60; at + 112 <= dur; at += 5) {
  const e = replayWithCheckAt(at);
  const c = e.checks[0];
  if (!c) continue;
  const s = c.t - 110; // when the minute started
  const oldAfter = (k) => med(e.hist[k].filter(([t]) => t >= s + 40 && t <= c.t).map(([, v]) => v));
  const oldPulse = c.before.pulse != null && oldAfter('pulse') != null && c.before.pulse - oldAfter('pulse') >= 3;
  const oldBreath = c.before.breath != null && oldAfter('breath') != null && c.before.breath - oldAfter('breath') >= 2;
  n++;
  if (oldPulse || oldBreath) oldYes++;
  if (c.helped) newYes++;
  if (c.delta.pulse != null) deltas.push(Math.abs(c.delta.pulse));
}
deltas.sort((a, b) => a - b);
console.log(`Recording: ${(dur / 60).toFixed(1)} min, ${n} checks started every 5 s, nobody following any guide.`);
console.log(`Round-1 rule said "it helped": ${oldYes} of ${n} (${Math.round((100 * oldYes) / n)}%).`);
console.log(`Current rule said "it helped": ${newYes} of ${n} (${Math.round((100 * newYes) / n)}%).`);
console.log(`Pulse change with no intervention: median ${med(deltas).toFixed(1)}, largest ${deltas.at(-1).toFixed(1)} beats/min.`);
