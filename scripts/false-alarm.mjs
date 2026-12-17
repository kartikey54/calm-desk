// Does "did it help?" say yes when nobody did anything? And would it notice a real drop?
// Replays a real SmartSpectra recording and starts a quiet check every 5 s, with no guide.
//  1. False yes: how often each rule says "it helped" on the untouched recording.
//     Round-1 rule: after window from 40 s in, pulse down 3 or breathing down 2.
//     Current rule: after window 80-110 s, bar = max(SDK error 3 bpm, your own jitter).
//  2. Hit rate: the same checks with a pulse drop of 3, 5, 8 and 12 beats/min added to every
//     pulse reading after the minute ends. How often does the current rule call it?
// Point it at any `--record` file of your own to test your own SmartSpectra session:
//   node scripts/false-alarm.mjs samples/stock-6min.jsonl
//   node scripts/false-alarm.mjs me.jsonl --json
import fs from 'node:fs';
import { CalmEngine } from '../src/engine.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--')) ?? new URL('../samples/stock-6min.jsonl', import.meta.url);
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const t0 = rows[0].t, dur = rows.at(-1).t - t0;
const MINUTE = new CalmEngine().o.breatheSec;

// Replays the file with a quiet check starting at `at` seconds. `drop` beats/min is taken off
// every pulse reading from the end of the minute on, as if the minute had really lowered it.
export function replayWithCheckAt(at, drop = 0) {
  const e = new CalmEngine();
  let next = t0 + 1, startT = null; // state times are seconds since the start; rows are wall-clock
  const step = (s) => { if (!e.session && !e.checks.length && s.t >= at) { e.beginBreathing({ guided: false }); startT = t0 + s.t; } };
  for (const r0 of rows) {
    const r = drop && r0.kind === 'pulse' && startT != null && r0.t >= startT + MINUTE ? { ...r0, value: r0.value - drop } : r0;
    while (r.t > next) { step(e.tick(next)); next += 1; }
    step(e.push(r));
  }
  return e;
}

const med = (xs) => { const v = [...xs].sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
const starts = [];
for (let at = 60; at + 112 <= dur; at += 5) starts.push(at);

let n = 0, oldYes = 0, newYes = 0;
const deltas = [], bars = [];
for (const at of starts) {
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
  bars.push(c.bar.pulse);
}
const hits = [3, 5, 8, 12].map((drop) => {
  let k = 0, yes = 0;
  for (const at of starts) { const c = replayWithCheckAt(at, drop).checks[0]; if (!c) continue; k++; if (c.helped) yes++; }
  return { drop, yes, of: k };
});
// Checks overlap: each one spans 110 s, and they start 5 s apart.
const independent = Math.max(1, Math.floor((starts.at(-1) - starts[0] + 110) / 110));
const pct = (a, b) => `${Math.round((100 * a) / b)}%`;
const out = { file: String(file).split('/').pop(), minutes: +(dur / 60).toFixed(1), checks: n, independentWindows: independent, oldYes, newYes,
  pulseChangeMedian: +med(deltas).toFixed(1), pulseChangeMax: +Math.max(...deltas).toFixed(1), barMedian: +med(bars).toFixed(1), barMax: +Math.max(...bars).toFixed(1), hits };
if (args.includes('--json')) { console.log(JSON.stringify(out)); process.exit(0); }
console.log(`Recording: ${out.minutes} min, ${n} checks started every 5 s, nobody following any guide.`);
console.log(`The checks overlap: only about ${independent} of them use separate stretches of data, so treat the rates below as rough.`);
console.log(`1. False yes (nothing happened)`);
console.log(`   Round-1 rule said "it helped": ${oldYes} of ${n} (${pct(oldYes, n)}).`);
console.log(`   Current rule said "it helped": ${newYes} of ${n} (${pct(newYes, n)}).`);
console.log(`   Pulse change with no intervention: median ${out.pulseChangeMedian}, largest ${out.pulseChangeMax} beats/min.`);
console.log(`   The bar it had to beat: median ${out.barMedian}, largest ${out.barMax} beats/min.`);
console.log(`2. Hit rate (a pulse drop added after the minute)`);
for (const h of hits) console.log(`   ${String(h.drop).padStart(2)} beats/min lower: called "it helped" ${h.yes} of ${h.of} (${pct(h.yes, h.of)}).`);
