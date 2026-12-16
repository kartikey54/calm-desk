const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let running = false, pacerBpm = null, pacerTimer = null, inhale = true, audio = null;
let breatheUntil = 0, nextBpm = null, lastHint = '', focusAnnounced = false;

const es = new EventSource('/events');
es.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.source) { $('source').textContent = m.source; $('sim-banner').hidden = !/^Simulated/.test(m.source); }
  if (m.type === 'state') render(m);
  if (m.type === 'error') $('hint').textContent = m.message;
  if (m.type === 'stopped') showSummary(m.summary);
};

function fmt(v) { return v == null ? '--' : Math.round(v); }
function conf(r) { if (!r) return 'waiting for a steady reading'; return r.confidence == null ? 'early estimate' : `confidence ${Math.round(r.confidence)}%`; }

function render(s) {
  if (s.hint !== lastHint) { $('hint').textContent = s.hint; lastHint = s.hint; }
  $('breath').textContent = fmt(s.breath?.value);
  $('pulse').textContent = fmt(s.pulse?.value);
  $('breath-c').textContent = conf(s.breath);
  $('pulse-c').textContent = conf(s.pulse);
  const left = s.focusLeftSec;
  $('focus').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('state').textContent = { learning: 'learning your baseline', steady: 'steady, keep going', rising: 'a little tense' }[s.state];
  const want = Date.now() < breatheUntil ? 6 : s.pacerBpm;
  if (want && pacerBpm === null) setPacer(want);
  else if (want && want !== pacerBpm) nextBpm = want; // applied at the start of the next breath
  if (s.focusDone && !focusAnnounced) { focusAnnounced = true; $('hint').textContent = lastHint = 'Focus block done. Take a short break.'; }
  if (s.nudge) { $('nudge-text').textContent = s.nudge.text; $('nudge').hidden = false; $('breathe').focus(); }
}

function setPacer(bpm) {
  pacerBpm = bpm; nextBpm = null;
  const half = 60000 / bpm / 2;
  $('pacer').style.transitionDuration = `${half}ms`;
  $('pacer-text').textContent = bpm > 6
    ? `Breathe with the circle: ${bpm} breaths a minute, slowing gently.`
    : 'Breathe with the circle: 6 slow breaths a minute.';
  clearTimeout(pacerTimer);
  inhale = false;
  const step = () => {
    // A new pace only starts at the beginning of a breath, so the rhythm never jumps.
    if (!inhale && nextBpm !== null && nextBpm !== pacerBpm) { setPacer(nextBpm); return; }
    inhale = !inhale;
    $('phase').textContent = inhale ? 'In' : 'Out';
    if (!reduceMotion) $('pacer').classList.toggle('in', inhale);
    if (audio) tone(inhale ? 392 : 294);
    pacerTimer = setTimeout(step, 60000 / pacerBpm / 2);
  };
  step();
}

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
  if ($('sound').checked) audio = new AudioContext();
  $('consent').hidden = true; $('summary').hidden = true; $('live').hidden = false;
  running = true; focusAnnounced = false;
  const res = await post('/start').catch((e) => ({ ok: false, text: async () => e.message }));
  if (!res.ok) { running = false; $('hint').textContent = lastHint = `Could not start: ${await res.text()}`; }
}

async function stop() {
  running = false;
  clearTimeout(pacerTimer);
  await post('/stop');
}

function showSummary(sum) {
  running = false; clearTimeout(pacerTimer); pacerBpm = null; nextBpm = null;
  $('live').hidden = true;
  const b = sum.baseline;
  const start = [b.breath != null && `breathing ${fmt(b.breath)} a minute`, b.pulse != null && `pulse ${fmt(b.pulse)}`].filter(Boolean).join(' and ');
  $('summary').innerHTML = `<h2>Session done</h2><p>${sum.minutes} min. ${sum.nudges} calm-down nudge${sum.nudges === 1 ? '' : 's'}.</p>` +
    `<p>${start ? `You started at ${start}.` : 'No steady reading this time.'}</p>` +
    `<p class="small">${sum.recorded ? 'The numbers (never video) were saved to the file you chose with --record.' : 'Nothing was saved.'} Refresh to start again.</p>`;
  $('summary').hidden = false;
  $('summary').focus();
}

$('go').onclick = start;
$('stop').onclick = stop;
$('dismiss').onclick = () => { $('nudge').hidden = true; };
$('breathe').onclick = () => { $('nudge').hidden = true; breatheUntil = Date.now() + 60000; setPacer(6); };
addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return;
  e.preventDefault(); running ? stop() : start();
});
