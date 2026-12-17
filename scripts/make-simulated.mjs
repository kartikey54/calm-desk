// Writes samples/simulated-rise.jsonl: clearly SIMULATED readings (not from a person).
// It walks the whole loop with --demo-timing: calm start, a short call (talking holds
// nudges), a sustained rise, a nudge, one slow breathing minute that follows the guide,
// and the "did it help?" check, then back to work and a breath hold while focusing.
// The capture script clicks "Yes" 4 seconds after the nudge.
// Breathing rates come without a confidence score, like most of the SDK's rates in our real
// recordings, so they count only when the chest wave agrees (the same path as real data).
import fs from 'node:fs';
const rows = [{ t: 0, kind: 'validation', code: 0 }];
const sim = (r) => rows.push({ ...r, simulated: true });
const jitter = (i) => Math.sin(i * 1.7) * 0.6;
const END = 118;
// breathing pace and readings over time
const pace = (t) => (t < 26 ? 12 : t < 45 ? 18 : t < 52 ? 18 - (t - 45) * 1.7 : t < 92 ? 6 : 10);
const still = (t) => t >= 100 && t < 113; // a breath hold while focusing
const breathRate = (t) => (t < 18 ? 12 : t < 26 ? 13 : t < 47 ? 18 : t < 62 ? 18 - (t - 47) * 0.6 : t < 92 ? 9 : 10);
const pulseRate = (t) => (t < 18 ? 68 : t < 26 ? 76 : t < 47 ? 84 : t < 64 ? 84 - (t - 47) * 0.6 : 74);
let phase = 0, wave = [];
for (let i = 0; i <= END * 30; i++) {
  const t = i / 30;
  phase += (2 * Math.PI * pace(t)) / 60 / 30;
  const amp = still(t) ? 0.04 : 1;
  wave.push([+t.toFixed(3), +(amp * Math.sin(phase) + 0.05 * Math.sin(t * 0.3) + 0.015 * Math.sin(i * 7.3)).toFixed(4)]);
  if (wave.length >= 8) { sim({ t: +(t + 0.3).toFixed(3), kind: 'wave', pts: wave }); wave = []; }
}
for (let i = 0; i <= END; i++) {
  sim({ t: i + 0.1, kind: 'pulse', value: pulseRate(i) + jitter(i), confidence: 75, stable: true });
  if (i % 2 === 0 && !still(i)) sim({ t: i + 0.5, kind: 'breath', value: breathRate(i) + jitter(i) / 2, confidence: null, stable: false });
  if (i % 4 === 1) sim({ t: i + 0.7, kind: 'blink' });
  if (i >= 10 && i % 5 === 0) sim({ t: i + 0.9, kind: 'hrv', value: (i < 26 ? 34 : i < 50 ? 25 : i < 64 ? 25 + (i - 50) : 40) + jitter(i), confidence: 62, stable: true });
}
sim({ t: 18.2, kind: 'talking', on: true });
sim({ t: 24.2, kind: 'talking', on: false });
rows.sort((a, b) => a.t - b.t);
fs.writeFileSync(new URL('../samples/simulated-rise.jsonl', import.meta.url), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(rows.length, 'rows');
