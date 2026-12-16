// Thin wrapper around the SmartSpectra Node SDK.
// Emits normalized samples: {t, kind, value, confidence, stable, code}
import { EventEmitter } from 'node:events';

export async function createSource({ apiKey, file, realtime = true }) {
  const { SmartSpectraSDK, CameraSelection, breathingMetrics, cardioMetrics, decodeMetrics } =
    await import('@smartspectra/node-sdk');
  const out = new EventEmitter();
  const sdk = new SmartSpectraSDK({
    apiKey,
    requestedMetrics: [...breathingMetrics, ...cardioMetrics],
    enableTelemetry: false, // opt out of SDK session telemetry
  });
  const seen = new Set();
  const emit = (kind, m, extra = {}) => {
    if (!m) return;
    const key = `${kind}:${m.timestamp}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.emit('sample', { t: Date.now() / 1000, kind, value: m.value, confidence: m.confidence ?? null, stable: !!m.stable, ...extra });
  };
  sdk.on('metrics', (buf) => {
    const m = decodeMetrics(buf).toJSON();
    emit('breath', m.breathing?.rate?.at(-1));
    emit('pulse', m.cardio?.pulseRate?.at(-1));
    const h = m.cardio?.hrv?.at(-1);
    if (h?.rmssd != null) emit('hrv', { value: h.rmssd, timestamp: h.timestamp, confidence: h.confidence });
  });
  let lastCode = null;
  sdk.on('validationStatus', (code) => {
    if (code === lastCode) return;
    lastCode = code;
    out.emit('sample', { t: Date.now() / 1000, kind: 'validation', code });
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
