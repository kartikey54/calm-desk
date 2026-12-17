// Thin wrapper around the SmartSpectra Node SDK.
// Emits normalized samples (see src/engine.js for the shapes):
//   breath, pulse, hrv        {t, kind, value, confidence, stable}
//   wave                      {t, kind, pts: [[sdkSeconds, chestValue], ...]}  chest breathing trace
//   talking                   {t, kind, on}                                     only when it changes
//   blink                     {t, kind}                                         one per blink
//   validation                {t, kind, code}                                   only when it changes
import { EventEmitter } from 'node:events';

// Every metric we ask for, and what Calm Desk does with it. Nothing is requested and then ignored.
// Not requested: ABDOMEN_BREATHING stayed empty in our SDK 3.5.0 runs; ARTERIAL_PRESSURE_TRACE is
// not needed (we use the SDK's pulse rate); APNEA, BREATHING_AMPLITUDE and INHALE_EXHALE_RATIO are
// marked "Unavailable" in the SDK's own docs (requesting them makes start fail), and in our runs
// BREATHING_RATE_STRICT and PULSE_RATE_STRICT also failed configuration on the free tier. So Calm
// Desk spots breath holds from the chest trace itself (see breathHold in src/engine.js).
export const METRICS = [
  'CHEST_BREATHING',       // live chest wave: drawn on screen, pace check, breath-hold cue
  'BREATHING_RATE',        // breathing rate: baseline, rise, pacer start
  'PULSE_RATE',            // pulse: baseline, rise, the "did it help?" check
  'HRV',                   // heart rate variability (RMSSD): the "did it help?" check
  'BLINKING',              // eye-break cue
  'TALKING',               // hold nudges while you talk
];

export async function createSource({ apiKey, file, realtime = true }) {
  const { SmartSpectraSDK, CameraSelection, MetricType, decodeMetrics } = await import('@smartspectra/node-sdk');
  const out = new EventEmitter();
  const sdk = new SmartSpectraSDK({
    apiKey,
    requestedMetrics: METRICS.map((name) => MetricType[name]),
    enableTelemetry: false, // opt out of SDK session telemetry
  });
  const now = () => Date.now() / 1000;
  const lastTs = {}; // newest SDK timestamp sent per kind, so each reading goes out once
  const emit = (kind, m) => {
    if (!m || m.value == null) return;
    const ts = Number(m.timestamp);
    if (lastTs[kind] !== undefined && ts <= lastTs[kind]) return;
    lastTs[kind] = ts;
    out.emit('sample', { t: now(), kind, value: m.value, confidence: m.confidence ?? null, stable: !!m.stable });
  };

  // The chest trace arrives about 30 points a second. Send it on in small batches.
  let wave = [], lastWaveTs = -Infinity, flushT = 0;
  let talking = false, blinking = false;
  sdk.on('metrics', (buf) => {
    const m = decodeMetrics(buf).toJSON();
    emit('breath', m.breathing?.rate?.at(-1));
    emit('pulse', m.cardio?.pulseRate?.at(-1));
    const h = m.cardio?.hrv?.at(-1);
    if (h?.rmssd != null) emit('hrv', { value: h.rmssd, timestamp: h.timestamp, confidence: h.confidence, stable: h.stable });

    for (const p of m.breathing?.upperTrace ?? []) {
      const ts = Number(p.timestamp) / 1e6; // SDK timestamps are microseconds
      if (ts > lastWaveTs && p.value != null) { wave.push([+ts.toFixed(3), +p.value.toFixed(4)]); lastWaveTs = ts; }
    }
    if (wave.length && now() - flushT >= 0.25) { out.emit('sample', { t: now(), kind: 'wave', pts: wave }); wave = []; flushT = now(); }

    for (const d of m.face?.talking ?? []) {
      const on = !!d.detected;
      if (on !== talking) { talking = on; out.emit('sample', { t: now(), kind: 'talking', on }); }
    }
    for (const d of m.face?.blinking ?? []) {
      const on = !!d.detected;
      if (on && !blinking) out.emit('sample', { t: now(), kind: 'blink' });
      blinking = on;
    }
  });
  let lastCode = null;
  sdk.on('validationStatus', (code) => {
    if (code === lastCode) return;
    lastCode = code;
    out.emit('sample', { t: now(), kind: 'validation', code });
  });
  let ran = false;
  sdk.on('processingStatus', (s) => {
    if (s === 3) ran = true;
    if (ran && (s === 1 || s === 5)) out.emit('end');
  });
  sdk.on('error', (code, message) => out.emit('error', new Error(`SmartSpectra ${code}: ${message}`)));

  if (file) sdk.useFile(file, { interframeDelayMs: realtime ? 33 : 0 });
  else sdk.useCamera(CameraSelection.default);

  out.start = () => sdk.start();
  out.stop = async () => { try { await sdk.stopAsync(); } finally { await sdk.destroy(); } };
  return out;
}
