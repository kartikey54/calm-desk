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
  baselineSec: 60,             // first minute of a session sets the baseline
  minBreathConfidence: 45,     // SDK "stable" bar for breathing rate
  minPulseConfidence: 40,      // SDK "stable" bar for pulse rate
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

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class CalmEngine {
  constructor(opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.t0 = null;          // session start, seconds
    this.now = 0;
    this.breath = null;      // latest trusted reading {value, confidence, t}
    this.pulse = null;
    this.hrv = null;
    this.baseBreath = [];
    this.baseT = null;       // time of the first trusted reading; the baseline window starts here
    this.basePulse = [];
    this.riseSince = null;
    this.lastNudge = -Infinity;
    this.nudges = [];
    this.hint = hintFor(10);
    this.hintCode = 10;
    this.pacer = null;       // breaths/min the on-screen pacer starts from
    this.pacerT = 0;
  }

  // A sample is the normalized shape produced by src/presage.js.
  // {t, kind:'breath'|'pulse'|'hrv'|'validation', value, confidence, stable, code}
  push(s) {
    if (this.t0 === null) this.t0 = s.t;
    this.now = s.t - this.t0;
    const o = this.o;
    if (s.kind === 'validation') {
      this.hintCode = s.code;
      this.hint = hintFor(s.code);
    } else if (s.kind === 'breath' && (s.confidence == null || s.confidence >= o.minBreathConfidence)) {
      // The SDK reports early breathing rates without a confidence score. We show
      // those as an early estimate and let them seed the pacer, but only rates that
      // clear the SDK's own accuracy bar count toward the baseline and nudges.
      const trusted = s.confidence != null;
      this.breath = { value: s.value, confidence: s.confidence ?? null, estimate: !trusted, t: this.now };
      if (trusted && this.inBaseline()) this.baseBreath.push(s.value);
      // Until the baseline is set, the pacer follows the latest rate; then it slows from there.
      if (this.pacer === null || this.now - (this.baseT ?? this.now) <= o.baselineSec) { this.pacer = clamp(s.value, o.targetBreathsPerMin, 20); this.pacerT = this.now; }
    } else if (s.kind === 'pulse' && (s.confidence ?? 0) >= o.minPulseConfidence) {
      this.pulse = { value: s.value, confidence: s.confidence, t: this.now };
      if (this.inBaseline()) this.basePulse.push(s.value);
    } else if (s.kind === 'hrv' && s.value != null) {
      this.hrv = { value: s.value, confidence: s.confidence, t: this.now };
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

  evaluate() {
    const o = this.o;
    const base = this.baseline();
    const ready = this.baseT !== null && this.now - this.baseT > o.baselineSec && (base.breath !== null || base.pulse !== null);
    let rising = false;
    const reasons = [];
    const fresh = (r) => r && this.now - r.t <= o.staleSec;
    const faceOk = this.hintCode === 0;
    if (ready && faceOk && fresh(this.breath) && !this.breath.estimate && base.breath !== null && this.breath.value - base.breath >= o.breathRiseThreshold) {
      rising = true; reasons.push('breathing');
    }
    if (ready && faceOk && fresh(this.pulse) && base.pulse !== null && this.pulse.value - base.pulse >= o.pulseRiseThreshold) {
      rising = true; reasons.push('pulse');
    }
    if (rising) { if (this.riseSince === null) this.riseSince = this.now; } else this.riseSince = null;

    let nudge = null;
    if (this.riseSince !== null && this.now - this.riseSince >= o.riseHoldSec && this.now - this.lastNudge >= o.nudgeCooldownSec) {
      nudge = { t: this.now, reasons, text: `Your ${reasons.join(' and ')} went up for a while. Want one minute of slow breathing?` };
      this.lastNudge = this.now;
      this.nudges.push(nudge);
    }

    // The pacer starts at the measured rate and slows gently toward the target.
    const pacer = this.pacer === null ? null
      : Math.max(o.targetBreathsPerMin, this.pacer - o.pacerStepPerMin * ((this.now - this.pacerT) / 60));

    const focusLeft = Math.max(0, o.focusMinutes * 60 - this.now);
    return {
      t: this.now,
      hint: this.hint,
      hintCode: this.hintCode,
      breath: this.breath,
      pulse: this.pulse,
      hrv: this.hrv,
      baseline: base,
      state: !ready ? 'learning' : rising ? 'rising' : 'steady',
      pacerBpm: pacer === null ? null : Math.round(pacer),
      focusDone: focusLeft === 0,
      focusLeftSec: Math.round(focusLeft),
      nudge,
    };
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
