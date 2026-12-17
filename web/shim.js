// Browser-only demo. Stands in for server.js: replays recorded SmartSpectra readings through the
// same engine, in this tab, with the original timing. No camera, no key, nothing leaves the page.
// app.js is unchanged: this file answers its /events stream and its /start, /stop, /breathe calls.
import { CalmEngine } from './engine.js';

const demoTiming = { baselineSec: 12, riseHoldSec: 8, nudgeCooldownSec: 60, breatheSec: 30, settleSec: 8, afterSec: 10, eyeWindowSec: 20, eyeCooldownSec: 60, holdSec: 10, spreadSec: 15 };
export const SESSIONS = {
  real: { file: 'samples/stock-6min.jsonl', timing: {}, label: 'Replay of real SmartSpectra readings: a stock video run through the SDK (6 min, stock-6min.jsonl)' },
  sim: { file: 'samples/simulated-rise.jsonl', timing: demoTiming, label: 'Simulated readings, not a person (2 min, simulated-rise.jsonl)' },
  hold: { file: 'samples/stock-freeze.jsonl', timing: {}, label: 'Replay of real SmartSpectra readings with a 16 s frozen frame (2.5 min, stock-freeze.jsonl)' },
};
const pick = new URLSearchParams(location.search).get('s');
const key = SESSIONS[pick] ? pick : 'real';
const session = SESSIONS[key];

const streams = new Set();
const send = (obj) => { const ev = { data: JSON.stringify(obj) }; for (const s of streams) s.onmessage?.(ev); };
let engine = null, timers = [], ticker = null, running = false;
const publish = (state) => send({ type: 'state', source: session.label, running, ...state });
const update = (state) => { publish(state); if (state.focusDone && running) stop('focus'); };

let rows = null;
const realFetch = window.fetch.bind(window);
async function load() {
  if (rows) return rows;
  const text = await (await realFetch(session.file)).text();
  return (rows = text.split('\n').filter(Boolean).map((l) => JSON.parse(l)));
}

async function start() {
  if (running) return;
  const samples = await load();
  engine = new CalmEngine({ focusMinutes: 25, ...session.timing });
  running = true;
  const t0 = samples[0].t, wall0 = Date.now() / 1000;
  for (const s of samples) timers.push(setTimeout(() => update(engine.push({ ...s, t: wall0 + (s.t - t0) })), (s.t - t0) * 1000));
  timers.push(setTimeout(() => { send({ type: 'end' }); stop('end'); }, (samples.at(-1).t - t0) * 1000 + 1500));
  ticker = setInterval(() => update(engine.tick(Date.now() / 1000)), 1000);
}

function stop(reason = 'user') {
  if (!running) return;
  running = false;
  timers.forEach(clearTimeout); timers = [];
  clearInterval(ticker);
  send({ type: 'stopped', summary: { recorded: false, reason, ...engine.summary() } });
}

window.EventSource = class {
  constructor() { streams.add(this); setTimeout(() => this.onmessage?.({ data: JSON.stringify({ type: 'hello', source: session.label, running }) })); }
  close() { streams.delete(this); }
};

window.fetch = async (url, opts = {}) => {
  const u = new URL(url, location.href);
  const route = u.pathname.split('/').pop();
  if (opts.method === 'POST' && ['start', 'stop', 'breathe'].includes(route)) {
    if (route === 'start') await start();
    if (route === 'stop') stop();
    if (route === 'breathe') {
      if (!running) return new Response('not running', { status: 409 });
      engine.beginBreathing({ guided: u.searchParams.get('quiet') !== '1' }); publish(engine.evaluate());
    }
    return new Response(null, { status: 204 });
  }
  return realFetch(url, opts);
};

// The picker: which recording to replay.
addEventListener('DOMContentLoaded', () => {
  const bar = document.createElement('nav');
  bar.className = 'demo-bar';
  bar.setAttribute('aria-label', 'Browser demo');
  const link = (k, text) => (k === key ? `<strong aria-current="page">${text}</strong>` : `<a href="?s=${k}">${text}</a>`);
  bar.innerHTML = `<p><strong>Browser demo.</strong> No camera here: this replays recorded SmartSpectra readings through the real Calm Desk engine. For your own camera, run it locally (<a href="https://github.com/kartikey54/calm-desk#run-it-live">how</a>).</p>
<p>Replay: ${link('real', 'Real SDK readings, 6 min (try the Quiet minute button after 2 min)')} · ${link('sim', 'Simulated full loop, 2 min (nudge, guided minute, verdict)')} · ${link('hold', 'Real, with a frozen frame (breath-hold cue)')}</p>`;
  document.body.prepend(bar);
});
