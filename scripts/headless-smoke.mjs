// Headless proof that a recorded clip produces real SmartSpectra signals.
// Usage: SMARTSPECTRA_API_KEY=... node scripts/headless-smoke.mjs ./assets/sample.mp4
// Follows Presage's "Headless Testing in CI" guide: feed a file, wait for
// end-of-file, fail loudly if no pulse/breathing readings appeared.
import { SmartSpectraSDK, ProcessingStatus, decodeMetrics } from '@smartspectra/node-sdk';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { REQUESTED_METRICS, snapshotFromMetrics } = require('../src/core/signals.js');

const clip = process.argv[2] || './assets/sample.mp4';
if (!process.env.SMARTSPECTRA_API_KEY) {
  console.error('Set SMARTSPECTRA_API_KEY first (see README).');
  process.exit(2);
}

const sdk = new SmartSpectraSDK({
  apiKey: process.env.SMARTSPECTRA_API_KEY,
  requestedMetrics: [...REQUESTED_METRICS],
  enableTelemetry: false,
});

let sawPulse = false, sawBreathing = false, sawBlink = false, packets = 0;
sdk.on('metrics', (buf) => {
  const metrics = decodeMetrics(buf);
  if (!metrics || Buffer.isBuffer(metrics)) return;
  packets += 1;
  const snap = snapshotFromMetrics(metrics, Date.now(), 'sample-clip');
  if (snap.pulse != null) sawPulse = true;
  if (snap.breathingRate != null || snap.breathingTrace != null) sawBreathing = true;
  if (snap.blink) sawBlink = true;
});
sdk.on('validationStatus', (code, _ts, hint) => console.log('validation', code, hint || ''));
sdk.on('error', (code, message, retryable) => {
  console.error(`SmartSpectra error ${code}: ${message} (retryable=${retryable})`);
  process.exitCode = 1;
});

const settled = new Promise((resolve) => {
  let started = false;
  sdk.on('processingStatus', (status) => {
    if (status === ProcessingStatus.kRunning) started = true;
    if (started && (status === ProcessingStatus.kIdle || status === ProcessingStatus.kError)) resolve();
  });
});

sdk.useFile(clip, { interframeDelayMs: 33 });
sdk.start();
await settled;
await sdk.destroy();

console.log(`packets=${packets} pulse=${sawPulse} breathing=${sawBreathing} blink=${sawBlink}`);
if (!sawPulse || !sawBreathing) {
  console.error('FAIL: no pulse/breathing readings were produced from the clip');
  process.exit(1);
}
console.log('OK: pulse and breathing readings appeared from the recorded clip');
