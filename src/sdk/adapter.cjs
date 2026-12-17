'use strict';
/*
 * SmartSpectra adapter — the only file that knows Presage exists.
 * Runs in Electron's main process (or plain Node for the headless smoke
 * script). Three inputs, one snapshot stream:
 *
 *   camera   sdk.useCamera(...)  live webcam, after in-app consent
 *   file     sdk.useFile(...)    a recorded clip through the same pipeline
 *   (simulated mode never reaches this file; it lives in core/signals.js)
 *
 * The API key comes from the SMARTSPECTRA_API_KEY environment variable
 * (loaded from a gitignored .env by main). It is never sent to the
 * renderer, never logged, and never written anywhere by this app.
 */
const { snapshotFromMetrics, REQUESTED_METRICS } = require('../core/signals.js');

class SmartSpectraAdapter {
  constructor({ apiKey, onSnapshot, onStatus, onValidation, onError }) {
    this.apiKey = apiKey;
    this.onSnapshot = onSnapshot || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onValidation = onValidation || (() => {});
    this.onError = onError || (() => {});
    this.sdk = null;
    this.source = null;
  }

  _load() {
    // Required lazily so simulated mode and unit tests run on machines
    // where the native runtime is not installed.
    return require('@smartspectra/node-sdk');
  }

  async start({ mode, filePath }) {
    if (!this.apiKey) {
      throw new Error('No SMARTSPECTRA_API_KEY set. Add it to .env (see README) or use simulated mode.');
    }
    await this.stop();
    const { SmartSpectraSDK, CameraSelection, decodeMetrics } = this._load();
    this.source = mode === 'file' ? 'sample-clip' : 'camera';
    const sdk = new SmartSpectraSDK({
      apiKey: this.apiKey,
      requestedMetrics: [...REQUESTED_METRICS],
      enableTelemetry: false,
    });
    this.sdk = sdk;
    sdk.on('metrics', (buf, tsUs) => {
      let metrics;
      try { metrics = decodeMetrics(buf); } catch { return; }
      if (!metrics || Buffer.isBuffer(metrics)) return;
      this.onSnapshot(snapshotFromMetrics(metrics, Date.now(), this.source));
    });
    sdk.on('processingStatus', (status) => this.onStatus(status));
    sdk.on('validationStatus', (code, tsUs, hint) => this.onValidation({ code, hint }));
    sdk.on('error', (code, message, retryable) => this.onError({ code, message, retryable }));

    if (mode === 'file') {
      if (!filePath) throw new Error('Sample-clip mode needs a video file path.');
      // interframeDelayMs paces playback near real time so the game and
      // the on-screen clip preview stay roughly in step.
      sdk.useFile(filePath, { interframeDelayMs: 33 });
    } else {
      sdk.useCamera(CameraSelection.default, { width: 1280, height: 720, fps: 30 });
    }
    sdk.start();
  }

  async stop() {
    if (!this.sdk) return;
    const sdk = this.sdk;
    this.sdk = null;
    try { await sdk.stopAsync(); } catch { /* already stopped */ }
    try { await sdk.destroy(); } catch { /* idempotent per docs */ }
  }
}

module.exports = { SmartSpectraAdapter };
