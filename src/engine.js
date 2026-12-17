// Calm Desk engine: turns raw SmartSpectra readings into calm, plain guidance.
// Pure logic, no I/O, so it is easy to test and to replay.

export const DEFAULTS = {
  focusMinutes: 25,
  targetBreathsPerMin: 6,      // slow paced breathing target
  pacerStepPerMin: 1,          // how fast the pacer slows toward the target
  breathRiseThreshold: 4,      // breaths/min above baseline that counts as a rise
  pulseRiseThreshold: 10,      // beats/min above baseline that counts as a rise
  riseHoldSec: 45,             // a rise must last this long before we nudge
  staleSec: 10,                // readings older than this are not used for nudges
  nudgeCooldownSec: 300,       // at most one nudge per 5 minutes
  baselineSec: 60,             // first minute of trusted readings sets the baseline
  // The SDK marks a reading `stable` at these confidence levels. They come from the
  // SDK's own message docs (node-sdk js/messages/generated.d.ts, Breathing.rate,
  // Cardio.pulseRate, Cardio.hrv) and the Presage model cards.
  minBreathConfidence: 45,     // breathing rate within +/-1 breath/min
  minPulseConfidence: 40,      // pulse within +/-3 beats/min
  minHrvConfidence: 50,        // HRV within +/-5 ms
  talkHoldSec: 8,              // after talking stops, wait this long before judging a rise
  breatheSec: 60,              // length of the slow breathing minute
  settleSec: 20,               // the SDK rate looks back a little, so measure "after" this much later
  waveWindowSec: 30,           // chest trace window for the "in step" score
  eyeWindowSec: 180,           // blink rate window for the eye-break cue
  eyeCooldownSec: 1200,        // at most one eye-break cue per 20 minutes
};

// Plain words for every SmartSpectra validation code.
export const HINTS = {
  0: 'Good. Hold still and breathe normally.',
  1: 'I cannot see a face. Sit in front of the camera.',
  2: 'I see more than one face. Only one person, please.',
  3: 'Move your face to the middle of the frame.',
  4: 'Move a little closer or farther from the camera.',
  5: 'It is too dark. Turn on a light in front of you.',
  6: 'It is too bright. Move away from the window glare.',
  7: 'Sit back a little so your chest is in view.',
  10: 'The camera is adjusting. One moment.',
  11: 'The camera is too slow. Close other video apps.',
  12: 'Too much movement. Rest your arms and hold still.',
  13: 'You are too close. Lean back a little.',
  14: 'You are too far. Lean in a little.',
  15: 'Lower the camera or sit up a little.',
  16: 'Raise the camera or sit down a little.',
  17: 'Look toward the screen.',
};

export function hintFor(code) {
  return HINTS[code] ?? 'Adjusting. Hold still.';
}

// Codes that mean the reading cannot be trusted right now (no face, bad light, moving...).
const BAD_CODES = new Set([1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15, 16, 17]);

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// How much of the chest movement happens at a given breathing pace, 0 to 1.
// pts: [[seconds, value], ...]. Removes the slow drift first, then measures the
// share of the signal's power at that one frequency. It ignores timing lag, so it
// asks "are you breathing at the guide's pace?", not "exactly on the beat?".
export function paceMatch(pts, bpm) {
  if (pts.length < 8 || !bpm) return null;
  const n = pts.length;
  const t = pts.map((p) => p[0]), v = pts.map((p) => p[1]);
  const mt = t.reduce((a, b) => a + b, 0) / n, mv = v.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (t[i] - mt) * (v[i] - mv); sxx += (t[i] - mt) ** 2; }
  const slope = sxx ? sxy / sxx : 0;
  const r = v.map((x, i) => x - mv - slope * (t[i] - mt));
  const power = r.reduce((a, b) => a + b * b, 0);
  if (power <= 1e-12) return null;
  const w = (2 * Math.PI * bpm) / 60;
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) { re += r[i] * Math.cos(w * t[i]); im += r[i] * Math.sin(w * t[i]); }
  return Math.min(1, (2 * (re * re + im * im)) / (n * power));
}

// The breathing pace that best explains the chest trace, in breaths/min (4 to 30).
export function wavePace(pts) {
  if (pts.length < 8) return null;
  let best = null, bestScore = -1;
  for (let b = 4; b <= 30; b += 0.5) {
    const s = paceMatch(pts, b);
    if (s != null && s > bestScore) { bestScore = s; best = b; }
  }
  return best;
}

export class CalmEngine {
  constructor(opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.t0 = null;          // session start, seconds
    this.now = 0;
    this.breath = null;      // latest reading {value, confidence, estimate, t}
    this.pulse = null;
    this.hrv = null;
    this.hist = { breath: [], pulse: [], hrv: [] }; // trusted readings [t, value]
    this.baseBreath = [];
    this.baseT = null;       // time of the first trusted reading; the baseline window starts here
    this.basePulse = [];
    this.riseSince = null;
    this.lastNudge = -Infinity;
    this.nudges = [];
    this.hint = 'Getting ready.';
    this.hintCode = null;    // unknown until the SDK reports
    this.pacer = null;       // breaths/min the on-screen pacer starts from
    this.pacerT = 0;
    this.wave = [];          // chest trace [[sdkSeconds, value]]
    this.talkingUntil = -Infinity;
    this.talkPauses = 0;
    this.blinks = [];        // times of blinks
    this.lastEye = -Infinity;
    this.eyeCues = [];
    this.session = null;     // the current slow breathing minute
    this.checks = [];        // finished "did it help?" checks
  }

  // A sample is the normalized shape produced by src/presage.js.
  push(s) {
    if (this.t0 === null) this.t0 = s.t;
    this.now = s.t - this.t0;
    const o = this.o;
    if (s.kind === 'validation') {
      this.hintCode = s.code;
      this.hint = hintFor(s.code);
    } else if (s.kind === 'breath') {
      // The SDK reports early breathing rates without a confidence score. We show
      // those as an early estimate and let them seed the pacer, but only rates the
      // SDK marks stable (confidence 45+) count toward the baseline and nudges.
      const trusted = s.stable === true || (s.confidence != null && s.confidence >= o.minBreathConfidence);
      if (trusted || s.confidence == null) {
        this.breath = { value: s.value, confidence: s.confidence ?? null, estimate: !trusted, t: this.now };
        if (trusted) {
          this.hist.breath.push([this.now, s.value]);
          if (this.inBaseline()) this.baseBreath.push(s.value);
        }
        // Until the baseline is set, the pacer follows the latest rate; then it slows from there.
        if (!this.session && (this.pacer === null || this.now - (this.baseT ?? this.now) <= o.baselineSec)) {
          this.pacer = clamp(s.value, o.targetBreathsPerMin, 20); this.pacerT = this.now;
        }
      }
    } else if (s.kind === 'pulse' && (s.stable === true || (s.confidence ?? 0) >= o.minPulseConfidence)) {
      this.pulse = { value: s.value, confidence: s.confidence, t: this.now };
      this.hist.pulse.push([this.now, s.value]);
      if (this.inBaseline()) this.basePulse.push(s.value);
    } else if (s.kind === 'hrv' && s.value != null && (s.stable === true || (s.confidence ?? 0) >= o.minHrvConfidence)) {
      this.hrv = { value: s.value, confidence: s.confidence, t: this.now };
      this.hist.hrv.push([this.now, s.value]);
    } else if (s.kind === 'wave' && s.pts?.length) {
      this.wave.push(...s.pts);
      const end = this.wave.at(-1)[0];
      const keep = this.wave.findIndex((p) => p[0] >= end - Math.max(o.waveWindowSec, 40));
      if (keep > 0) this.wave.splice(0, keep);
      if (this.wave.length > 4000) this.wave.splice(0, this.wave.length - 4000);
    } else if (s.kind === 'talking') {
      if (s.on) { this.talkingUntil = Infinity; this.talkPauses++; } else this.talkingUntil = this.now + o.talkHoldSec;
    } else if (s.kind === 'blink') {
      this.blinks.push(this.now);
    }
    return this.evaluate();
  }

  // Advance time without a sample (used by the pacer tick).
  tick(t) {
    if (this.t0 === null) this.t0 = t;
    this.now = t - this.t0;
    return this.evaluate();
  }

  inBaseline() {
    if (this.baseT === null) this.baseT = this.now;
    return this.now - this.baseT <= this.o.baselineSec;
  }

  baseline() {
    return { breath: median(this.baseBreath), pulse: median(this.basePulse) };
  }

  talking() { return this.now < this.talkingUntil; }

  recent(kind, fromT, toT = Infinity) {
    return median(this.hist[kind].filter(([t]) => t >= fromT && t <= toT).map(([, v]) => v));
  }

  // Start one minute of slow breathing. The pacer moves to 6 a minute (at the next
  // breath, on the page) and Calm Desk measures before and after.
  beginBreathing() {
    if (this.session) return false;
    const n = this.now;
    this.session = {
      t: n,
      waveT0: this.wave.at(-1)?.[0] ?? null,
      before: { breath: this.recent('breath', n - 30), pulse: this.recent('pulse', n - 30), hrv: this.recent('hrv', n - 60) },
      matches: [],
    };
    this.riseSince = null;
    return true;
  }

  // Chest trace in the last window, plus how well it matches the current pace.
  // During the slow breathing minute the match only looks at breathing since the minute
  // started (after 5 seconds to settle in), so it is not dragged down by the minutes before.
  waveState(bpm) {
    if (this.wave.length < 2) return null;
    const end = this.wave.at(-1)[0];
    const recent = this.wave.filter((p, i) => i % 2 === 0 && p[0] >= end - 15); // half rate is plenty to draw
    const all = this.wave.filter((p) => p[0] >= end - this.o.waveWindowSec);
    const from = this.session?.waveT0 != null ? this.session.waveT0 + 5 : -Infinity;
    const win = all.filter((p) => p[0] >= from);
    const spanOf = (xs) => (xs.length ? xs.at(-1)[0] - xs[0][0] : 0);
    const m = spanOf(win) >= 12 ? paceMatch(win, bpm) : null;
    const last20 = all.filter((p) => p[0] >= end - 20);
    const paceWin = spanOf(win) >= 12 && win.length < all.length ? win : last20;
    const pace = spanOf(paceWin) >= 12 && spanOf(all) >= 18 ? wavePace(paceWin) : null;
    return { recent, match: m == null ? null : Math.round(m * 100), pace };
  }

  evaluate() {
    const o = this.o;
    const base = this.baseline();
    const ready = this.baseT !== null && this.now - this.baseT > o.baselineSec && (base.breath !== null || base.pulse !== null);
    const talking = this.talking();
    let rising = false;
    const reasons = [];
    const fresh = (r) => r && this.now - r.t <= o.staleSec;
    const faceOk = !BAD_CODES.has(this.hintCode);
    const judging = ready && faceOk && !talking && !this.session;
    if (judging && fresh(this.breath) && !this.breath.estimate && base.breath !== null && this.breath.value - base.breath >= o.breathRiseThreshold) {
      rising = true; reasons.push('breathing');
    }
    if (judging && fresh(this.pulse) && base.pulse !== null && this.pulse.value - base.pulse >= o.pulseRiseThreshold) {
      rising = true; reasons.push('pulse');
    }
    if (rising) { if (this.riseSince === null) this.riseSince = this.now; } else this.riseSince = null;

    let nudge = null;
    if (this.riseSince !== null && this.now - this.riseSince >= o.riseHoldSec && this.now - this.lastNudge >= o.nudgeCooldownSec) {
      nudge = { t: this.now, reasons, text: `Your ${reasons.join(' and ')} went up for a while. Want one minute of slow breathing?` };
      this.lastNudge = this.now;
      this.nudges.push(nudge);
    }

    // Eye-break cue: blinking well below your own start-of-session rate for a few minutes.
    let eyeCue = null;
    if (ready && faceOk && !talking && !this.session && this.blinks.length) {
      const baseEnd = this.baseT + o.baselineSec;
      const baseRate = this.blinks.filter((b) => b >= this.baseT && b <= baseEnd).length / (o.baselineSec / 60);
      const recentRate = this.blinks.filter((b) => b > this.now - o.eyeWindowSec).length / (o.eyeWindowSec / 60);
      if (this.now - baseEnd >= o.eyeWindowSec && baseRate >= 4 && recentRate < baseRate / 2 && this.now - this.lastEye >= o.eyeCooldownSec) {
        eyeCue = { t: this.now, text: 'You have blinked much less than at the start for a few minutes. Look at something far away for 20 seconds?' };
        this.lastEye = this.now;
        this.eyeCues.push(eyeCue);
      }
    }

    // The pacer starts at the measured rate and slows gently toward the target.
    // During the slow breathing minute it sits at the target.
    let pacer = this.pacer === null ? null
      : Math.max(o.targetBreathsPerMin, this.pacer - o.pacerStepPerMin * ((this.now - this.pacerT) / 60));
    if (this.session) pacer = o.targetBreathsPerMin;
    const pacerBpm = pacer === null ? null : Math.round(pacer);

    const wave = this.waveState(pacerBpm);
    let breathing = null, check = null;
    if (this.session) {
      const s = this.session;
      const el = this.now - s.t;
      if (el >= 15 && el <= o.breatheSec && wave?.match != null) s.matches.push(wave.match);
      if (el < o.breatheSec) breathing = { leftSec: Math.ceil(o.breatheSec - el) };
      else if (el < o.breatheSec + o.settleSec) breathing = { leftSec: 0, settling: Math.ceil(o.breatheSec + o.settleSec - el) };
      else {
        check = this.finishCheck();
      }
    }

    const focusLeft = Math.max(0, o.focusMinutes * 60 - this.now);
    return {
      t: this.now,
      hint: this.hintCode !== 0 ? this.hint
        : this.session ? 'Follow the circle. Breathe in as it grows, out as it shrinks.'
        : talking ? 'You are talking. Nudges wait until you are done.' : this.hint,
      hintCode: this.hintCode,
      breath: this.breath,
      pulse: this.pulse,
      hrv: this.hrv,
      baseline: base,
      state: !ready ? 'learning' : this.session ? 'breathing' : talking ? 'talking' : rising ? 'rising' : 'steady',
      pacerBpm,
      wave,
      breathing,
      check,
      focusDone: focusLeft === 0,
      focusLeftSec: Math.round(focusLeft),
      nudge,
      eyeCue,
    };
  }

  finishCheck() {
    const s = this.session;
    const o = this.o;
    this.session = null;
    this.pacer = o.targetBreathsPerMin; this.pacerT = this.now;
    const from = s.t + o.breatheSec - o.settleSec;
    const after = { breath: this.recent('breath', from), pulse: this.recent('pulse', from), hrv: this.recent('hrv', s.t + 30) };
    const match = s.matches.length ? Math.round(s.matches.reduce((a, b) => a + b, 0) / s.matches.length) : null;
    const parts = [];
    const r = (x) => Math.round(x);
    const both = (k) => s.before[k] != null && after[k] != null;
    if (both('breath')) parts.push(`Breathing ${r(s.before.breath)} to ${r(after.breath)} a minute.`);
    if (both('pulse')) parts.push(`Pulse ${r(s.before.pulse)} to ${r(after.pulse)}.`);
    if (both('hrv')) parts.push(`HRV ${r(s.before.hrv)} to ${r(after.hrv)} ms.`);
    if (match != null) parts.push(`Match with the guide: ${match}%.`);
    const helped = (both('breath') && s.before.breath - after.breath >= 2) || (both('pulse') && s.before.pulse - after.pulse >= 3);
    const verdict = !parts.length || (!both('breath') && !both('pulse')) ? 'Not enough steady readings to tell this time.'
      : helped ? 'It looks like it helped.' : 'No clear change this time. That is fine.';
    const check = { t: this.now, before: s.before, after, match, helped, text: `${parts.join(' ')} ${verdict}`.trim() };
    this.checks.push(check);
    return check;
  }

  summary() {
    const first = this.hist.hrv[0]?.[1] ?? null, last = this.hist.hrv.at(-1)?.[1] ?? null;
    const mins = this.now / 60;
    return {
      minutes: Math.round(mins * 10) / 10,
      nudges: this.nudges.length,
      baseline: this.baseline(),
      checks: this.checks,
      hrv: first == null ? null : { first, last },
      blinksPerMin: mins >= 1 && this.blinks.length ? Math.round(this.blinks.length / mins) : null,
      talkPauses: this.talkPauses,
      eyeCues: this.eyeCues.length,
    };
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
