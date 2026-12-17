import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${PORT}`;

function startServer() {
  const p = spawn(process.execPath, ['server.js', '--replay', 'samples/simulated-rise.jsonl', '--port', String(PORT)], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve) => p.stdout.on('data', (d) => { if (/Calm Desk on/.test(d)) resolve(p); }));
}

// Reads the event stream until `until` matches, then closes it.
function events(until) {
  return new Promise((resolve) => {
    const seen = [];
    const req = http.get(`${base}/events`, (res) => {
      res.on('data', (d) => {
        for (const line of String(d).split('\n')) if (line.startsWith('data: ')) seen.push(JSON.parse(line.slice(6)));
        if (seen.some(until)) { req.destroy(); resolve(seen); }
      });
    });
  });
}

test('server: only the page can start a session, and the last tab closing stops it', async () => {
  const srv = await startServer();
  try {
    let r = await fetch(`${base}/start`, { method: 'POST' });
    assert.equal(r.status, 403, 'no header');
    r = await fetch(`${base}/start`, { method: 'POST', headers: { 'x-calm-desk': '1', origin: 'https://evil.example' } });
    assert.equal(r.status, 403, 'other origin');
    r = await fetch(`${base}/breathe`, { method: 'POST', headers: { 'x-calm-desk': '1' } });
    assert.equal(r.status, 409, 'nothing running');
    r = await fetch(`${base}/..%2fserver.js`);
    assert.equal(r.status, 404, 'no path traversal');

    const hello = events((m) => m.type === 'hello');
    await hello; // a tab was open and closed: nothing running, nothing to stop
    const stream = events((m) => m.type === 'state');
    await new Promise((r) => setTimeout(r, 100));
    r = await fetch(`${base}/start`, { method: 'POST', headers: { 'x-calm-desk': '1', origin: base } });
    assert.equal(r.status, 204);
    const seen = await stream; // closes the only tab
    assert.ok(seen.some((m) => m.type === 'state' && m.running));
    await new Promise((r) => setTimeout(r, 300));
    const after = await events((m) => m.type === 'hello');
    assert.equal(after[0].running, false, 'closing the last tab stopped the session');
  } finally { srv.kill(); }
});
