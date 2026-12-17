// One sample-clip run, recording true signal numbers for the write-up.
// Usage: SMARTSPECTRA_API_KEY=... node scripts/collect-run.mjs ./assets/sample.mp4
import { SmartSpectraSDK, ProcessingStatus, decodeMetrics } from '@smartspectra/node-sdk';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { REQUESTED_METRICS, snapshotFromMetrics, median } = require('../src/core/signals.js');

const clip = process.argv[2] || './assets/sample.mp4';
if (!process.env.SMARTSPECTRA_API_KEY) { console.error('Set SMARTSPECTRA_API_KEY first.'); process.exit(2); }

const sdk = new SmartSpectraSDK({ apiKey: process.env.SMARTSPECTRA_API_KEY, requestedMetrics: [...REQUESTED_METRICS], enableTelemetry: false });
const t0 = Date.now();
let packets = 0, firstPulseAt = null, firstBreathingAt = null, blinks = 0, prevBlink = false;
const pulses = [], breaths = [], hrvs = [], happys = [];
const validations = {};
sdk.on('metrics', (buf) => {
  const metrics = decodeMetrics(buf);
  if (!metrics || Buffer.isBuffer(metrics)) return;
  packets += 1;
  const snap = snapshotFromMetrics(metrics, Date.now(), 'sample-clip');
  const el = (Date.now() - t0) / 1000;
  if (snap.pulse != null) { if (firstPulseAt == null) firstPulseAt = el; pulses.push(snap.pulse); }
  if (snap.breathingRate != null) { if (firstBreathingAt == null) firstBreathingAt = el; breaths.push(snap.breathingRate); }
  if (snap.hrvRmssd != null) hrvs.push(snap.hrvRmssd);
  if (snap.happy != null) happys.push(snap.happy);
  if (snap.blink && !prevBlink) blinks += 1;
  prevBlink = snap.blink;
});
sdk.on('validationStatus', (code, _ts, hint) => { const k = `${code} ${hint || ''}`.trim(); validations[k] = (validations[k] || 0) + 1; });
sdk.on('error', (code, message) => console.error(`SmartSpectra error ${code}: ${message}`));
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
const stats = (a) => a.length ? { n: a.length, median: +median(a).toFixed(1), min: +Math.min(...a).toFixed(1), max: +Math.max(...a).toFixed(1) } : null;
console.log(JSON.stringify({
  clip, wallSeconds: +((Date.now() - t0) / 1000).toFixed(1), packets,
  firstPulseAtSec: firstPulseAt && +firstPulseAt.toFixed(1),
  firstBreathingAtSec: firstBreathingAt && +firstBreathingAt.toFixed(1),
  pulseBpm: stats(pulses), breathingPerMin: stats(breaths),
  hrvRmssdMs: stats(hrvs), happyScore: stats(happys), blinkEdges: blinks, validations,
}, null, 2));
