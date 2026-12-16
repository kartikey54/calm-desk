const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let running = false, pacerBpm = null, pacerTimer = null, inhale = true, audio = null;
let breatheUntil = 0;

const es = new EventSource('/events');
es.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.source) $('source').textContent = m.source;
  if (m.type === 'state') render(m);
  if (m.type === 'error') $('hint').textContent = m.message;
  if (m.type === 'stopped') showSummary(m.summary);
};

function fmt(v) { return v == null ? '--' : Math.round(v); }
function conf(r) { if (!r) return 'waiting for a steady reading'; return r.confidence == null ? 'early estimate' : `confidence ${Math.round(r.confidence)}%`; }

function render(s) {
  $('hint').textContent = s.hint;
  $('breath').textContent = fmt(s.breath?.value);
  $('pulse').textContent = fmt(s.pulse?.value);
  $('breath-c').textContent = conf(s.breath);
  $('pulse-c').textContent = conf(s.pulse);
  const left = s.focusLeftSec;
  $('focus').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('state').textContent = { learning: 'learning your baseline', steady: 'steady, keep going', rising: 'a little tense' }[s.state];
  const want = Date.now() < breatheUntil ? 6 : s.pacerBpm;
  if (want && want !== pacerBpm) setPacer(want);
  if (s.nudge) { $('nudge-text').textContent = s.nudge.text; $('nudge').hidden = false; $('breathe').focus(); }
}

function setPacer(bpm) {
  pacerBpm = bpm;
  const half = 60000 / bpm / 2;
  $('pacer').style.transitionDuration = `${half}ms`;
  $('pacer-text').textContent = `Breathe with the circle: ${bpm} breaths a minute, slowing gently.`;
  clearInterval(pacerTimer);
  const step = () => {
    inhale = !inhale;
    $('phase').textContent = inhale ? 'In' : 'Out';
    if (!reduceMotion) $('pacer').classList.toggle('in', inhale);
    if (audio) tone(inhale ? 392 : 294);
  };
  step();
  pacerTimer = setInterval(step, half);
}

function tone(freq) {
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = freq; o.type = 'sine';
  g.gain.setValueAtTime(0.0001, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.08, audio.currentTime + 0.15);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.9);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 1);
}

async function start() {
  if ($('sound').checked) audio = new AudioContext();
  $('consent').hidden = true; $('summary').hidden = true; $('live').hidden = false;
  running = true;
  await fetch('/start', { method: 'POST' });
}

async function stop() {
  running = false;
  clearInterval(pacerTimer);
  await fetch('/stop', { method: 'POST' });
}

function showSummary(sum) {
  running = false; clearInterval(pacerTimer); pacerBpm = null;
  $('live').hidden = true;
  const b = sum.baseline;
  const start = [b.breath != null && `breathing ${fmt(b.breath)} a minute`, b.pulse != null && `pulse ${fmt(b.pulse)}`].filter(Boolean).join(' and ');
  $('summary').innerHTML = `<h2>Session done</h2><p>${sum.minutes} min. ${sum.nudges} calm-down nudge${sum.nudges === 1 ? '' : 's'}.</p>` +
    `<p>${start ? `You started at ${start}.` : 'No steady reading this time.'}</p>` +
    `<p class="small">Nothing was saved. Refresh to start again.</p>`;
  $('summary').hidden = false;
}

$('go').onclick = start;
$('stop').onclick = stop;
$('dismiss').onclick = () => { $('nudge').hidden = true; };
$('breathe').onclick = () => { $('nudge').hidden = true; breatheUntil = Date.now() + 60000; setPacer(6); };
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return;
  e.preventDefault(); running ? stop() : start();
});
