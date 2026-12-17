// Calm Desk server. Runs SmartSpectra, feeds the engine, streams state to the page.
//   node server.js                     live camera (needs PRESAGE_API_KEY)
//   node server.js --file clip.mp4     a video file through the SDK, in real time
//   node server.js --replay s.jsonl    replay a recorded session (no SDK, no key)
//   --demo-timing shortens baseline/hold times for short demo clips
//   --open opens the page in your browser
//   add --record s.jsonl to save the normalized readings (numbers only, never frames)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CalmEngine } from './src/engine.js';
import { replaySource } from './src/replay.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const PORT = Number(process.env.PORT || opt('--port') || 8741);
const file = opt('--file');
const replay = opt('--replay');
const record = opt('--record');
const focusMinutes = Number(opt('--focus') || 25);
const speed = Number(opt('--speed') || 1);
// --demo-timing shortens the baseline and hold times so a short clip can show the full loop.
const timing = args.includes('--demo-timing')
  ? { baselineSec: 12, riseHoldSec: 8, nudgeCooldownSec: 60, breatheSec: 30, settleSec: 8, afterSec: 10, eyeWindowSec: 20, eyeCooldownSec: 60, holdSec: 10, spreadSec: 15 } : {};

const sourceLabel = replay ? (/simulated/.test(replay) ? `Simulated readings, not a person (${path.basename(replay)})` : `Replay of a recorded session (${path.basename(replay)})`)
  : file ? `Video file through SmartSpectra (${path.basename(file)})` : 'Live camera through SmartSpectra';

const clients = new Set();
let engine = new CalmEngine({ focusMinutes, ...timing });
let source = null;
let ticker = null;
let recorder = null;
let running = false;

const broadcast = (obj) => { const line = `data: ${JSON.stringify(obj)}\n\n`; for (const c of clients) c.write(line); };
const publish = (state) => broadcast({ type: 'state', source: sourceLabel, running, ...state });

let starting = false;
async function start() {
  if (running || starting) return;
  starting = true;
  try { await begin(); } finally { starting = false; }
}

async function begin() {
  engine = new CalmEngine({ focusMinutes, ...timing });
  if (replay) source = replaySource(replay, { speed });
  else {
    const apiKey = process.env.PRESAGE_API_KEY;
    if (!apiKey) throw new Error('Set PRESAGE_API_KEY (free key at physiology.presagetech.com)');
    const { createSource } = await import('./src/presage.js');
    source = await createSource({ apiKey, file });
  }
  if (record) recorder = fs.createWriteStream(record, { flags: 'w' });
  source.on('sample', (s) => { recorder?.write(JSON.stringify(s) + '\n'); update(engine.push(s)); });
  source.on('error', (e) => broadcast({ type: 'error', message: e.message }));
  source.on('end', () => { broadcast({ type: 'end' }); stop('end'); });
  running = true;
  source.start();
  ticker = setInterval(() => update(engine.tick(Date.now() / 1000)), 1000);
}

// When the focus block ends, the camera turns off on its own.
function update(state) {
  publish(state);
  if (state.focusDone && running) stop('focus');
}

async function stop(reason = 'user') {
  if (!running) return;
  running = false;
  clearInterval(ticker);
  recorder?.end(); recorder = null;
  const s = source; source = null;
  await s?.stop();
  broadcast({ type: 'stopped', summary: { recorded: !!record, reason, ...engine.summary() } });
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'hello', source: sourceLabel, running })}\n\n`);
      clients.add(res);
      // Closing the last tab stops the camera: no monitoring without a page open.
      req.on('close', () => { clients.delete(res); if (clients.size === 0) stop(); });
      return;
    }
    if (req.method === 'POST') {
      // Only this page may start or stop a session. Other sites cannot skip the consent screen.
      const origin = req.headers.origin;
      if (req.headers['x-calm-desk'] !== '1' || (origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`)) {
        res.writeHead(403, { 'content-type': 'text/plain' }).end('forbidden'); return;
      }
    }
    if (req.method === 'POST' && req.url === '/start') { await start(); res.writeHead(204).end(); return; }
    if (req.method === 'POST' && req.url === '/stop') { await stop(); res.writeHead(204).end(); return; }
    if (req.method === 'POST' && req.url.split('?')[0] === '/breathe') {
      if (!running) { res.writeHead(409).end('not running'); return; }
      engine.beginBreathing({ guided: !req.url.includes('quiet=1') }); publish(engine.evaluate()); res.writeHead(204).end(); return;
    }
    const rel = req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    const p = path.join(dir, 'public', rel);
    if (!p.startsWith(path.join(dir, 'public') + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).on('error', () => res.destroy()).pipe(res);
  } catch (e) {
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' }); res.end(e.message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`Calm Desk on ${url}  (${sourceLabel})`);
  if (args.includes('--open')) {
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
    import('node:child_process').then(({ spawn }) => spawn(cmd, [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref());
  }
});
process.on('SIGTERM', async () => { await stop(); process.exit(0); });
process.on('SIGINT', async () => { await stop(); process.exit(0); });
