import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalmEngine, hintFor } from '../src/engine.js';

const feed = (e, list) => { let last; for (const s of list) last = e.push(s); return last; };

test('ignores readings below the SDK confidence bar', () => {
  const e = new CalmEngine();
  const st = e.push({ t: 0, kind: 'breath', value: 14, confidence: 20 });
  assert.equal(st.breath, null);
  assert.equal(st.pacerBpm, null);
});

test('learns a baseline in the first minute, then reports steady', () => {
  const e = new CalmEngine();
  const xs = [];
  for (let t = 0; t <= 90; t += 5) xs.push({ t, kind: 'breath', value: 12, confidence: 80 }, { t, kind: 'pulse', value: 68, confidence: 70 });
  const st = feed(e, xs);
  assert.equal(st.baseline.breath, 12);
  assert.equal(st.baseline.pulse, 68);
  assert.equal(st.state, 'steady');
  assert.equal(st.nudge, null);
});

test('nudges once after a sustained rise, then respects the cooldown', () => {
  const e = new CalmEngine();
  const xs = [{ t: 0, kind: 'validation', code: 0 }];
  for (let t = 0; t <= 60; t += 5) xs.push({ t, kind: 'breath', value: 12, confidence: 80 });
  for (let t = 65; t <= 200; t += 5) xs.push({ t, kind: 'breath', value: 18, confidence: 80 });
  const nudges = xs.map((s) => e.push(s).nudge).filter(Boolean);
  assert.equal(nudges.length, 1);
  assert.match(nudges[0].text, /breathing/);
  assert.ok(nudges[0].t >= 65 + 45);
});

test('a short spike does not nudge', () => {
  const e = new CalmEngine();
  const xs = [];
  for (let t = 0; t <= 60; t += 5) xs.push({ t, kind: 'pulse', value: 70, confidence: 80 });
  for (let t = 65; t <= 90; t += 5) xs.push({ t, kind: 'pulse', value: 90, confidence: 80 });
  for (let t = 95; t <= 200; t += 5) xs.push({ t, kind: 'pulse', value: 71, confidence: 80 });
  assert.equal(xs.map((s) => e.push(s).nudge).filter(Boolean).length, 0);
});

test('pacer starts at the measured rate and slows toward six', () => {
  const e = new CalmEngine();
  assert.equal(e.push({ t: 0, kind: 'breath', value: 14, confidence: 80 }).pacerBpm, 14);
  assert.equal(e.tick(120).pacerBpm, 12);
  assert.ok(Number.isInteger(e.tick(150).pacerBpm));
  assert.equal(e.tick(3600).pacerBpm, 6);
});

test('focus timer counts down from the session length', () => {
  const e = new CalmEngine({ focusMinutes: 1 });
  e.push({ t: 100, kind: 'validation', code: 0 });
  assert.equal(e.tick(130).focusLeftSec, 30);
  assert.equal(e.tick(500).focusLeftSec, 0);
});

test('every validation code has plain words', () => {
  for (const c of [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17]) assert.ok(hintFor(c).length > 5);
  assert.equal(hintFor(99), 'Adjusting. Hold still.');
});

test('early breathing estimates seed the pacer but never trigger nudges', () => {
  const e = new CalmEngine();
  const xs = [];
  for (let t = 0; t <= 60; t += 5) xs.push({ t, kind: 'breath', value: 12, confidence: 80 });
  for (let t = 65; t <= 200; t += 5) xs.push({ t, kind: 'breath', value: 20, confidence: null });
  const states = xs.map((s) => e.push(s));
  assert.equal(states.filter((s) => s.nudge).length, 0);
  assert.equal(states.at(-1).breath.estimate, true);
  const f = new CalmEngine();
  assert.equal(f.push({ t: 0, kind: 'breath', value: 10, confidence: null }).pacerBpm, 10);
});

test('no nudge from stale readings or when the face is lost', () => {
  const make = () => {
    const e = new CalmEngine();
    e.push({ t: 0, kind: 'validation', code: 0 });
    for (let t = 0; t <= 60; t += 5) e.push({ t, kind: 'pulse', value: 70, confidence: 80 });
    return e;
  };
  // face lost while pulse is high
  const a = make();
  a.push({ t: 65, kind: 'pulse', value: 90, confidence: 80 });
  a.push({ t: 66, kind: 'validation', code: 1 });
  const na = [];
  for (let t = 67; t <= 200; t += 5) { na.push(a.push({ t, kind: 'pulse', value: 90, confidence: 80 }).nudge); }
  assert.equal(na.filter(Boolean).length, 0);
  // one high reading, then silence: it goes stale
  const b = make();
  b.push({ t: 65, kind: 'pulse', value: 90, confidence: 80 });
  const nb = [];
  for (let t = 66; t <= 200; t += 1) nb.push(b.tick(t).nudge);
  assert.equal(nb.filter(Boolean).length, 0);
});

test('focus block reports done at zero', () => {
  const e = new CalmEngine({ focusMinutes: 1 });
  e.push({ t: 0, kind: 'validation', code: 0 });
  assert.equal(e.tick(30).focusDone, false);
  assert.equal(e.tick(61).focusDone, true);
});
