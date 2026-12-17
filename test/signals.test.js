import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalmEngine, paceMatch, wavePace } from '../src/engine.js';

// A chest trace breathing at `bpm`, 30 points a second, with slow drift and a little noise.
const trace = (bpm, from, secs, phase = 0) => {
  const pts = [];
  for (let i = 0; i < secs * 30; i++) {
    const t = from + i / 30;
    pts.push([t, Math.sin((2 * Math.PI * bpm * t) / 60 + phase) + 0.02 * t + 0.1 * Math.sin(i * 7.3)]);
  }
  return pts;
};

test('pace match is high at the breathing pace and low elsewhere, whatever the timing lag', () => {
  const pts = trace(6, 0, 30);
  assert.ok(paceMatch(pts, 6) > 0.85);
  assert.ok(paceMatch(trace(6, 0, 30, 2.1), 6) > 0.85);
  assert.ok(paceMatch(pts, 12) < 0.15);
  assert.equal(wavePace(trace(14, 0, 30)), 14);
  assert.equal(paceMatch([[0, 1], [1, 1]], 6), null);
});

const calm = (e, until = 60) => {
  e.push({ t: 0, kind: 'validation', code: 0 });
  for (let t = 0; t <= until; t += 5) { e.push({ t, kind: 'breath', value: 12, confidence: 80 }); e.push({ t, kind: 'pulse', value: 68, confidence: 80 }); }
};

test('the SDK stable flag counts as trusted even without a confidence number', () => {
  const e = new CalmEngine();
  const st = e.push({ t: 0, kind: 'pulse', value: 70, confidence: null, stable: true });
  assert.equal(st.pulse.value, 70);
});

test('nudges wait while you are talking', () => {
  const e = new CalmEngine();
  calm(e);
  e.push({ t: 61, kind: 'talking', on: true });
  const during = [];
  for (let t = 65; t <= 200; t += 5) during.push(e.push({ t, kind: 'pulse', value: 90, confidence: 80 }));
  assert.equal(during.filter((s) => s.nudge).length, 0);
  assert.equal(during.at(-1).state, 'talking');
  e.push({ t: 201, kind: 'talking', on: false });
  const after = [];
  for (let t = 205; t <= 300; t += 5) after.push(e.push({ t, kind: 'pulse', value: 90, confidence: 80 }));
  const n = after.find((s) => s.nudge);
  assert.ok(n, 'nudges after talking stops and the rise holds');
  assert.ok(n.nudge.t >= 201 + 8 + 45);
});

test('nudges still work if the SDK never reports a face code', () => {
  const e = new CalmEngine();
  for (let t = 0; t <= 60; t += 5) e.push({ t, kind: 'pulse', value: 68, confidence: 80 });
  const st = [];
  for (let t = 65; t <= 200; t += 5) st.push(e.push({ t, kind: 'pulse', value: 90, confidence: 80 }));
  assert.equal(st.filter((s) => s.nudge).length, 1);
});

test('a slow breathing minute pins the pacer at six and reports before and after', () => {
  const e = new CalmEngine();
  calm(e);
  for (let t = 65; t <= 100; t += 5) { e.push({ t, kind: 'breath', value: 18, confidence: 80 }); e.push({ t, kind: 'pulse', value: 84, confidence: 80 }); }
  assert.equal(e.beginBreathing(), true);
  assert.equal(e.beginBreathing(), false, 'only one at a time');
  const st = e.tick(101);
  assert.equal(st.pacerBpm, 6);
  assert.equal(st.state, 'breathing');
  assert.ok(st.breathing.leftSec > 50);
  let check = null;
  const w = trace(6, 1000, 80);
  for (let t = 101; t <= 190; t += 1) {
    const pts = w.filter(([s]) => s >= 1000 + (t - 101) && s < 1000 + (t - 100));
    const out = [];
    if (pts.length) out.push(e.push({ t, kind: 'wave', pts }));
    if (t % 5 === 0) { out.push(e.push({ t, kind: 'breath', value: t < 140 ? 14 : 9, confidence: 80 })); out.push(e.push({ t, kind: 'pulse', value: t < 140 ? 80 : 75, confidence: 80 })); }
    out.push(e.tick(t));
    for (const s of out) {
      assert.equal(s.nudge, null, 'never nudges during the breathing minute');
      if (s.check) check = s.check;
    }
  }
  assert.ok(check, 'check reported');
  assert.equal(Math.round(check.before.breath), 18);
  assert.equal(Math.round(check.after.breath), 9);
  assert.equal(check.helped, true);
  assert.ok(check.match > 70, `match ${check.match}`);
  assert.match(check.text, /Breathing 18 to 9 a minute\. Pulse 84 to 75\./);
  assert.equal(e.summary().checks.length, 1);
});

test('eye-break cue when blinking drops well below your own start rate', () => {
  const e = new CalmEngine({ baselineSec: 60, eyeWindowSec: 60, eyeCooldownSec: 600 });
  e.push({ t: 0, kind: 'validation', code: 0 });
  for (let t = 0; t <= 60; t += 4) { e.push({ t, kind: 'blink' }); e.push({ t, kind: 'pulse', value: 68, confidence: 80 }); }
  const cues = [];
  for (let t = 61; t <= 200; t += 5) { const s = e.push({ t, kind: 'pulse', value: 68, confidence: 80 }); if (s.eyeCue) cues.push(s.eyeCue); if (t % 30 === 0) e.push({ t, kind: 'blink' }); }
  assert.equal(cues.length, 1);
  assert.match(cues[0].text, /far away/);
});
