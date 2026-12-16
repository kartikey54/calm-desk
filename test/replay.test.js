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
