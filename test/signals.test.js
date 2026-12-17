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

// Feeds a wave at `bpm` plus readings from fn(t) every 5 s, one second at a time.
const run = (e, from, to, fn, bpm = 6) => {
  const w = trace(bpm, 1000 + from, to - from + 2);
  const states = [];
  for (let t = from; t <= to; t += 1) {
    const pts = w.filter(([s]) => s >= 1000 + t && s < 1001 + t);
    if (pts.length) states.push(e.push({ t, kind: 'wave', pts }));
    if (t % 5 === 0) for (const s of fn(t)) states.push(e.push({ t, ...s }));
    states.push(e.tick(t));
  }
  return states;
};

// spreadSec 30: the jitter window covers only the tense stretch, not the calm-to-tense step.
const tense = (e) => {
  calm(e);
  for (let t = 65; t <= 100; t += 5) {
    e.push({ t, kind: 'breath', value: 18, confidence: 80 }); e.push({ t, kind: 'pulse', value: 84, confidence: 80 });
    e.push({ t, kind: 'hrv', value: 30, confidence: 80 });
  }
};

test('a slow breathing minute pins the pacer at six, then measures after the minute ends', () => {
  const e = new CalmEngine({ spreadSec: 30 });
  tense(e);
  assert.equal(e.beginBreathing(), true);
  assert.equal(e.beginBreathing(), false, 'only one at a time');
  const st = e.tick(101);
  assert.equal(st.pacerBpm, 6);
  assert.equal(st.state, 'breathing');
  assert.ok(st.breathing.leftSec > 50);
  // During the guided minute (101-161) pulse is high; after it (181+) it settles to 75.
  const states = run(e, 101, 220, (t) => [
    { kind: 'breath', value: t < 161 ? 6 : 11, confidence: 80 },
    { kind: 'pulse', value: t < 175 ? 84 : 75, confidence: 80 },
    { kind: 'hrv', value: t < 175 ? 30 : 40, confidence: 80 },
  ]);
  assert.equal(states.filter((s) => s.nudge).length, 0, 'never nudges during the check');
  const checks = states.filter((s) => s.check).map((s) => s.check);
  assert.equal(checks.length, 1);
  const c = checks[0];
  assert.ok(c.t >= 100 + 60 + 20 + 30, 'after window starts once the minute and settle are over');
  assert.equal(Math.round(c.after.breath), 11, 'breathing during the guided minute is not the after value');
  assert.equal(c.helped, true);
  assert.ok(c.match > 70, `match ${c.match}`);
  assert.match(c.text, /^Pulse 84 to 75\. HRV 30 to 40 ms\. Breathing 18 to 11 a minute\. You followed the guide \d+% of the way\. It looks like it helped/);
  assert.equal(e.summary().checks.length, 1);
});

test('did it help: a change within the SDK error is "no clear change", a rise is "no sign"', () => {
  const within = new CalmEngine({ spreadSec: 30 });
  tense(within);
  within.beginBreathing();
  const a = run(within, 101, 220, () => [{ kind: 'pulse', value: 82, confidence: 80 }]).find((s) => s.check).check;
  assert.equal(a.helped, false);
  assert.match(a.text, /No clear change/);
  const worse = new CalmEngine({ spreadSec: 30 });
  tense(worse);
  worse.beginBreathing();
  const b = run(worse, 101, 220, () => [{ kind: 'pulse', value: 92, confidence: 80 }]).find((s) => s.check).check;
  assert.match(b.text, /No sign it helped/);
});

test('jumpy readings before the minute raise the bar for "it helped"', () => {
  const e = new CalmEngine();
  calm(e);
  for (let t = 65; t <= 100; t += 5) e.push({ t, kind: 'pulse', value: t % 10 ? 74 : 92, confidence: 80 });
  e.beginBreathing();
  const c = run(e, 101, 220, () => [{ kind: 'pulse', value: 76, confidence: 80 }]).find((s) => s.check).check;
  assert.equal(c.helped, false, 'a 7 beat drop is inside this jitter');
  assert.match(c.text, /varied by about \d+ beforehand/);
});

test('a quiet minute (no guide) is measured the same way, for comparison', () => {
  const e = new CalmEngine({ spreadSec: 30 });
  tense(e);
  e.beginBreathing({ guided: false });
  const states = run(e, 101, 220, () => [{ kind: 'pulse', value: 83, confidence: 80 }], 12);
  assert.notEqual(states.find((s) => s.breathing).pacerBpm, 6, 'no guide during a quiet minute');
  const c = states.find((s) => s.check).check;
  assert.equal(c.guided, false);
  assert.match(c.text, /^Quiet minute \(no guide\)\. Pulse 84 to 83\./);
});

test('a rate without a confidence score counts when the chest wave agrees', () => {
  const e = new CalmEngine();
  const states = run(e, 0, 40, (t) => (t >= 25 ? [{ kind: 'breath', value: t === 40 ? 20 : 12, confidence: null }] : []), 12);
  assert.ok(states.some((s) => s.breath?.by === 'wave'), 'wave-confirmed readings');
  assert.equal(e.hist.breath.length, 3, 'the three readings at 12 (t 25, 30, 35) enter the history');
  assert.equal(states.at(-1).breath.estimate, true, 'a rate the wave disagrees with stays an estimate');
});

test('breath-hold cue when the chest goes still during focus', () => {
  const e = new CalmEngine();
  e.push({ t: 0, kind: 'validation', code: 0 });
  run(e, 0, 90, () => [{ kind: 'pulse', value: 68, confidence: 80 }], 12);
  assert.equal(e.holds.length, 0, 'no cue while breathing normally');
  const cues = [];
  for (let t = 91; t <= 120; t++) {
    const pts = Array.from({ length: 30 }, (_, i) => [1000 + t + i / 30, 0.02 * Math.sin(i)]);
    const s = e.push({ t, kind: 'wave', pts });
    if (s.holdCue) cues.push(s.holdCue);
  }
  assert.equal(cues.length, 1);
  assert.match(cues[0].text, /Holding your breath\?/);
  assert.equal(e.summary().breathHolds, 1);
});

test('summary counts nudges held for talking, not every time you talk', () => {
  const e = new CalmEngine();
  calm(e);
  e.push({ t: 61, kind: 'talking', on: true }); e.push({ t: 63, kind: 'talking', on: false }); // calm talk
  e.push({ t: 80, kind: 'talking', on: true });
  for (let t = 85; t <= 120; t += 5) e.push({ t, kind: 'pulse', value: 90, confidence: 80 });
  e.push({ t: 121, kind: 'talking', on: false });
  const sum = e.summary();
  assert.equal(sum.talks, 2);
  assert.equal(sum.heldForTalk, 1);
});

test('hint moves past "Getting ready" once trusted readings arrive without a face code', () => {
  const e = new CalmEngine();
  assert.equal(e.push({ t: 0, kind: 'breath', value: 12, confidence: null }).hint, 'Getting ready.');
  assert.match(e.push({ t: 1, kind: 'pulse', value: 70, confidence: 80 }).hint, /^Reading you/);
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
