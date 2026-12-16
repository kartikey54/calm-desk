// Writes samples/simulated-rise.jsonl: clearly SIMULATED readings (not from a person)
// that show the nudge path: calm baseline, a sustained rise, then recovery.
import fs from 'node:fs';
const rows = [{ t: 0, kind: 'validation', code: 0 }];
const jitter = (i) => Math.sin(i * 1.7) * 0.6;
for (let i = 0; i <= 60; i++) {
  const t = i;
  const rise = t > 16 && t < 40;
  rows.push({ t: t + 0.1, kind: 'pulse', value: (rise ? 84 : 68) + jitter(i), confidence: 75, stable: true, simulated: true });
  if (i % 2 === 0) rows.push({ t: t + 0.5, kind: 'breath', value: (rise ? 18 : 12) + jitter(i) / 2, confidence: 60, stable: true, simulated: true });
}
fs.writeFileSync(new URL('../samples/simulated-rise.jsonl', import.meta.url), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(rows.length, 'rows');
