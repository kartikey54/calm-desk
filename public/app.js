const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let running = false, pacerBpm = null, pacerTimer = null, inhale = true, audio = null;
let nextBpm = null, lastHint = '', lastPacerText = '', breathePhaseStart = 0;
let wave = null, breathingActive = false;

const es = new EventSource('/events');
es.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.source) { $('source').textContent = m.source; $('sim-banner').hidden = !/^Simulated/.test(m.source); }
  if (m.type === 'state') render(m);
  if (m.type === 'error') say($('hint'), m.message);
  if (m.type === 'stopped') showSummary(m.summary);
};

const fmt = (v) => (v == null ? '--' : Math.round(v));
const conf = (r) => (!r ? 'waiting for a steady reading'
  : r.by === 'wave' ? 'confirmed by your chest wave'
  : r.confidence == null ? (r.stable ? 'steady reading' : 'early estimate') : `confidence ${Math.round(r.confidence)}%`);
const say = (el, text) => { el.textContent = text; if (el.id === 'hint') lastHint = text; };

function render(s) {
  if (s.hint !== lastHint) say($('hint'), s.hint);
  $('breath').textContent = fmt(s.breath?.value);
  $('pulse').textContent = fmt(s.pulse?.value);
  $('hrv').textContent = fmt(s.hrv?.value);
  $('breath-c').textContent = conf(s.breath);
  $('pulse-c').textContent = conf(s.pulse);
  $('hrv-c').textContent = s.hrv ? 'steady reading' : 'takes a few minutes';
  const left = s.focusLeftSec;
  $('focus').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('state').textContent = { learning: 'learning your baseline', steady: 'steady, keep going', rising: 'a little tense', talking: 'you are talking', breathing: 'slow breathing' }[s.state];

  // A new pace always waits for the start of the next breath, so the circle never jumps.
  if (s.pacerBpm && pacerBpm === null) setPacer(s.pacerBpm);
  else if (s.pacerBpm && s.pacerBpm !== pacerBpm) nextBpm = s.pacerBpm;

  wave = s.wave;
  const match = s.wave?.match;
  const guideOff = !!s.breathing && (!s.breathing.guided || s.breathing.leftSec === 0);
  $('match').textContent = guideOff ? 'The guide is off while Calm Desk measures. Breathe however you like.'
    : match == null
    ? (s.wave?.recent?.length > 2 ? 'Measuring how well your breathing matches the guide.' : 'Your breath wave appears here after about 20 seconds.')
    : `In step with the guide: ${match}%` + (s.wave.pace ? `. Your wave says about ${fmt(s.wave.pace)} breaths a minute.` : '.');

  breathingActive = !!s.breathing;
  $('breathe-now').disabled = $('quiet-now').disabled = breathingActive;
  // The guide only shows when it is meant to be followed: not in a quiet minute, not while measuring after.
  $('pacer-wrap').hidden = guideOff;
  if (s.breathing) {
    $('breathe-status').hidden = false;
    $('breathe-status').textContent = s.breathing.leftSec > 0
      ? (s.breathing.guided ? `Slow breathing: ${s.breathing.leftSec} seconds left. Follow the circle.` : `Quiet minute: ${s.breathing.leftSec} seconds left. Breathe however you like.`)
      : `Done. Breathe normally. Measuring how you settled: ${s.breathing.settling} seconds.`;
  } else $('breathe-status').hidden = true;

  if (s.check) {
    $('check-text').textContent = s.check.text;
    $('check').hidden = false;
    $('check').focus();
  }
  if (s.nudge) { $('nudge-text').textContent = s.nudge.text; $('nudge').hidden = false; $('breathe').focus(); }
  if (s.eyeCue) { $('eye-text').textContent = s.eyeCue.text; $('eye').hidden = false; }
  if (s.holdCue) { $('hold-text').textContent = s.holdCue.text; $('hold').hidden = false; }
}

function setPacer(bpm) {
  pacerBpm = bpm; nextBpm = null;
  const half = 60000 / bpm / 2;
  $('pacer').style.transitionDuration = `${half}ms`;
  const text = bpm > 6 ? `Breathe with the circle: ${bpm} breaths a minute, slowing gently.` : 'Breathe with the circle: 6 slow breaths a minute.';
  if (text !== lastPacerText) { $('pacer-text').textContent = lastPacerText = text; }
  clearTimeout(pacerTimer);
  inhale = false;
  const step = () => {
    if (!inhale && nextBpm !== null && nextBpm !== pacerBpm) { setPacer(nextBpm); return; }
    inhale = !inhale;
    if (inhale) breathePhaseStart = performance.now();
    $('phase').textContent = inhale ? 'In' : 'Out';
    if (!reduceMotion) $('pacer').classList.toggle('in', inhale);
    if (audio) tone(inhale ? 392 : 294);
    pacerTimer = setTimeout(step, 60000 / pacerBpm / 2);
  };
  step();
}

// Live chest wave from the SDK (solid) with the guide's rhythm (dashed) over the last 15 seconds.
function draw() {
  const c = $('wave'), g = c.getContext('2d');
  const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
  g.clearRect(0, 0, w, h);
  const css = getComputedStyle(document.documentElement);
  if (pacerBpm) {
    g.strokeStyle = css.getPropertyValue('--soft'); g.setLineDash([6 * devicePixelRatio, 6 * devicePixelRatio]); g.lineWidth = 2 * devicePixelRatio;
    g.beginPath();
    const period = 60 / pacerBpm, now = performance.now();
    for (let x = 0; x <= w; x += 4) {
      const ago = (1 - x / w) * 15; // seconds before now
      const phase = ((now - breathePhaseStart) / 1000 - ago) / period;
      const y = h / 2 + Math.cos(Math.PI * 2 * phase) * h * 0.32; // top = full breath in
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke(); g.setLineDash([]);
  }
  const pts = wave?.recent;
  if (pts?.length > 2) {
    const end = pts.at(-1)[0];
    const vs = pts.map((p) => p[1]);
    const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
    g.strokeStyle = css.getPropertyValue('--accent'); g.lineWidth = 3 * devicePixelRatio;
    g.beginPath();
    pts.forEach(([t, v], i) => {
      const x = w - ((end - t) / 15) * w;
      const y = h * 0.9 - ((v - lo) / span) * h * 0.8;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.stroke();
  }
}
// With reduced motion the wave still updates, once a second instead of smoothly.
if (reduceMotion) setInterval(draw, 1000);
else { const loop = () => { draw(); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }

function tone(freq) {
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = freq; o.type = 'sine';
  g.gain.setValueAtTime(0.0001, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.08, audio.currentTime + 0.15);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.9);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 1);
}

const post = (url) => fetch(url, { method: 'POST', headers: { 'x-calm-desk': '1' } });

async function start() {
  if (running) return;
  if ($('sound').checked && !audio) audio = new AudioContext();
  for (const id of ['consent', 'summary', 'nudge', 'check', 'eye', 'hold']) $(id).hidden = true;
  $('live').hidden = false;
  running = true; pacerBpm = null; nextBpm = null; wave = null; lastHint = '';
  const res = await post('/start').catch((e) => ({ ok: false, text: async () => e.message }));
  if (!res.ok) { running = false; say($('hint'), `Could not start: ${await res.text()}`); }
}

async function stop() {
  running = false;
  clearTimeout(pacerTimer);
  await post('/stop');
}

async function breatheMinute(quiet = false) {
  $('nudge').hidden = true; $('check').hidden = true;
  await post(quiet ? '/breathe?quiet=1' : '/breathe');
}

function showSummary(sum) {
  running = false; clearTimeout(pacerTimer); pacerBpm = null; nextBpm = null; wave = null;
  $('live').hidden = true;
  const b = sum.baseline;
  const startAt = [b.breath != null && `breathing ${fmt(b.breath)} a minute`, b.pulse != null && `pulse ${fmt(b.pulse)}`].filter(Boolean).join(' and ');
  const lines = [];
  lines.push(`${sum.reason === 'focus' ? 'Focus block done. The camera is off. ' : ''}${sum.minutes} min. ${sum.nudges} calm-down nudge${sum.nudges === 1 ? '' : 's'}.`);
  lines.push(startAt ? `You started at ${startAt}.` : 'No steady reading this time.');
  if (sum.checks.length) {
    const g = sum.checks.filter((c) => c.guided), q = sum.checks.filter((c) => !c.guided);
    if (g.length) lines.push(`Slow breathing minutes: ${g.length}. Pulse or HRV clearly improved after ${g.filter((c) => c.helped).length} of them.`);
    if (q.length) lines.push(`Quiet minutes (for comparison): ${q.length}. Clearly improved after ${q.filter((c) => c.helped).length}.`);
    for (const c of sum.checks) lines.push(`- ${c.text}`);
  }
  if (sum.hrv) lines.push(`HRV (RMSSD) first ${fmt(sum.hrv.first)} ms, last ${fmt(sum.hrv.last)} ms.`);
  if (sum.blinksPerMin != null) lines.push(`About ${sum.blinksPerMin} blinks a minute.`);
  if (sum.breathHolds) lines.push(`Possible breath holds noticed: ${sum.breathHolds}.`);
  if (sum.talks) lines.push(`You talked ${sum.talks} time${sum.talks === 1 ? '' : 's'}. A nudge waited for you to finish ${sum.heldForTalk} time${sum.heldForTalk === 1 ? '' : 's'}.`);
  const sec = $('summary');
  sec.replaceChildren();
  const h = document.createElement('h2'); h.textContent = 'Session done'; sec.append(h);
  for (const l of lines) { const p = document.createElement('p'); p.textContent = l; sec.append(p); }
  const note = document.createElement('p'); note.className = 'small';
  note.textContent = sum.recorded ? 'The numbers (never video) were saved to the file you chose with --record.' : 'Nothing was saved.';
  sec.append(note);
  const again = document.createElement('button'); again.className = 'primary'; again.textContent = 'Start another session';
  again.onclick = start; sec.append(again);
  sec.hidden = false;
  sec.focus();
}

$('go').onclick = start;
$('stop').onclick = stop;
$('dismiss').onclick = () => { $('nudge').hidden = true; };
$('breathe').onclick = () => breatheMinute();
$('breathe-now').onclick = () => breatheMinute();
$('quiet-now').onclick = () => breatheMinute(true);
$('hold-ok').onclick = () => { $('hold').hidden = true; };
$('check-ok').onclick = () => { $('check').hidden = true; };
$('eye-ok').onclick = () => { $('eye').hidden = true; };
// Space starts a session from the consent screen. Stopping always needs the End button,
// so a stray key press never ends a session.
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || running || $('consent').hidden || ['BUTTON', 'INPUT'].includes(e.target.tagName)) return;
  e.preventDefault(); start();
});
