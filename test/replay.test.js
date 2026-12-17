import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { replaySource } from '../src/replay.js';
import { CalmEngine } from '../src/engine.js';

test('replay feeds recorded readings through the engine in order', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cd-')), 's.jsonl');
  const rows = [
    { t: 1000, kind: 'validation', code: 0 },
    { t: 1000.2, kind: 'pulse', value: 64, confidence: 47 },
    { t: 1000.4, kind: 'breath', value: 10, confidence: 60 },
  ];
  fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const e = new CalmEngine();
  const src = replaySource(f, { speed: 20 });
  const seen = [];
  await new Promise((resolve) => {
    src.on('sample', (s) => { seen.push(s.kind); e.push(s); });
    src.on('end', resolve);
    src.start();
  });
  assert.deepEqual(seen, ['validation', 'pulse', 'breath']);
  const st = e.evaluate();
  assert.equal(st.pulse.value, 64);
  assert.equal(st.breath.value, 10);
  assert.equal(st.pacerBpm, 10);
});

// Runs a recorded file through the engine as fast as possible, with a tick every second.
const runFile = (file, opts = {}, onState = () => {}) => {
  const rows = fs.readFileSync(new URL(`../samples/${file}`, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const e = new CalmEngine(opts);
  const t0 = rows[0].t;
  let nextTick = t0 + 1;
  const states = [];
  for (const r of rows) {
    while (r.t > nextTick) { states.push(e.tick(nextTick)); onState(e, states.at(-1)); nextTick += 1; }
    states.push(e.push(r)); onState(e, states.at(-1));
  }
  return { e, states };
};
const demoTiming = { baselineSec: 12, riseHoldSec: 8, nudgeCooldownSec: 60, breatheSec: 30, settleSec: 8, afterSec: 10, eyeWindowSec: 20, eyeCooldownSec: 60, holdSec: 10, spreadSec: 15 };

test('the simulated demo walks the whole loop: wave-confirmed breathing, talk hold, nudge, check, breath hold', () => {
  let nudgeAt = null;
  const { e, states } = runFile('simulated-rise.jsonl', demoTiming, (eng, s) => {
    if (s.nudge) nudgeAt = s.t;
    if (nudgeAt != null && s.t >= nudgeAt + 4 && !eng.session && !eng.checks.length) eng.beginBreathing();
  });
  assert.ok(states.some((s) => s.breath?.by === 'wave'), 'breathing confirmed by the chest wave');
  assert.equal(e.nudges.length, 1);
  assert.equal(e.checks.length, 1);
  assert.equal(e.checks[0].helped, true);
  assert.equal(e.holds.length, 1);
});

test('real 6-minute SDK recording: breathing counts once the SDK or the chest wave confirms it, no false alarms', () => {
  const { e, states } = runFile('stock-6min.jsonl');
  assert.ok(states.some((s) => s.breath?.by === 'wave'), 'some rates confirmed by the chest wave');
  assert.ok(states.some((s) => s.breath?.by === 'sdk'), 'some rates marked stable by the SDK');
  assert.ok(e.hist.breath.length >= 20, `trusted breathing readings: ${e.hist.breath.length}`);
  assert.ok(Math.abs(e.baseline().breath - 10) < 1.5, 'breathing baseline near 10');
  assert.equal(e.hist.hrv.length, 0, 'HRV never reached the SDK stable bar on this clip, so it is not used');
  assert.equal(e.nudges.length, 0);
  assert.equal(e.holds.length, 0, 'no breath-hold cue on normal breathing');
});

test('real SDK run with a 16 s frozen frame (a stand-in for a held breath): one breath-hold cue', () => {
  const { e } = runFile('stock-freeze.jsonl');
  assert.equal(e.holds.length, 1);
});

test('npm run demo:real replays the 6-minute real recording, with default timing', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const cmd = pkg.scripts['demo:real'];
  assert.ok(!cmd.includes('--demo-timing'), 'real data always uses the real timing');
  const file = cmd.match(/--replay (\S+)/)[1];
  const rows = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(rows.at(-1).t - rows[0].t > 5 * 60, 'longer than 5 minutes');
});
