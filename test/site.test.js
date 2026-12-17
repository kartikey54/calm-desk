import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

test('the browser demo builds: shim loads before app.js, real and simulated recordings included', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-site-'));
  execFileSync(process.execPath, [new URL('../scripts/build-site.mjs', import.meta.url).pathname, out]);
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.ok(html.indexOf('shim.js') < html.indexOf('app.js'), 'shim first');
  assert.ok(!/(href|src)="\//.test(html), 'relative paths only, so it works under /calm-desk/');
  for (const f of ['engine.js', 'shim.js', 'app.js', 'style.css', 'samples/stock-6min.jsonl', 'samples/simulated-rise.jsonl']) assert.ok(fs.existsSync(path.join(out, f)), f);
  const shim = fs.readFileSync(path.join(out, 'shim.js'), 'utf8');
  assert.ok(/real:[^\n]*timing: \{\}/.test(shim), 'real recordings replay with default timing');
  fs.rmSync(out, { recursive: true, force: true });
});
