'use strict';
/*
 * Signal layer: turns raw SmartSpectra metrics (or the simulated driver)
 * into one small snapshot the game reads. Pure and dependency-free so it
 * runs identically in Electron main, the renderer, and node --test.
 *
 * Snapshot shape:
 *   { t, source, breathingTrace, breathingRate, pulse, hrvRmssd,
 *     blink, happy, validation }
 * Any field may be null until the SDK has enough signal. The game must
 * never assume a number exists.
 */

// The only metrics Slackwater requests. A test fails if this list grows:
// asking the SDK for less is the privacy story, so it is enforced in code.
const REQUESTED_METRICS = Object.freeze([
  0,  // CHEST_BREATHING   -> hook sway (fast waveform)
  2,  // BREATHING_RATE    -> tide pace (slow)
  15, // PULSE_RATE        -> harbour wind vs own baseline (slow)
  17, // HRV               -> crew morale / bonus window (slow)
  12, // BLINKING          -> hands-free release (fast)
  14, // EXPRESSIONS       -> crew cheer on a smile (fast)
]);

const EXPRESSION_HAPPY = 5; // ExpressionType.HAPPY in the SDK protobuf

function lastValue(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const v = list[list.length - 1];
  return v && typeof v.value === 'number' && Number.isFinite(v.value) ? v.value : null;
}

/** Extract a snapshot from a decoded SmartSpectra metrics object. */
function snapshotFromMetrics(metrics, t, source) {
  const snap = {
    t, source: source || 'sdk',
    breathingTrace: null, breathingRate: null, pulse: null,
    hrvRmssd: null, blink: false, happy: null, validation: null,
  };
  if (!metrics || typeof metrics !== 'object') return snap;

  snap.breathingTrace = lastValue(metrics.breathing && metrics.breathing.upperTrace);
  snap.breathingRate = lastValue(metrics.breathing && metrics.breathing.rate);
  snap.pulse = lastValue(metrics.cardio && metrics.cardio.pulseRate);

  const hrv = metrics.cardio && metrics.cardio.hrv;
  if (Array.isArray(hrv) && hrv.length) {
    const r = hrv[hrv.length - 1].rmssd;
    if (typeof r === 'number' && Number.isFinite(r)) snap.hrvRmssd = r;
  }

  const blinking = metrics.face && metrics.face.blinking;
  if (Array.isArray(blinking) && blinking.length) {
    snap.blink = blinking[blinking.length - 1].detected === true;
  }

  const expression = metrics.face && metrics.face.expression;
  if (Array.isArray(expression) && expression.length) {
    const scores = expression[expression.length - 1].scores || [];
    for (const s of scores) {
      if (s && s.type === EXPRESSION_HAPPY && typeof s.score === 'number') {
        snap.happy = s.score; // 0..100 confidence
      }
    }
  }
  return snap;
}

/**
 * Rolling normaliser for the breathing trace. The raw waveform has no
 * fixed scale across people, cameras or clips, so sway is driven by where
 * the trace sits inside its own recent range (0 = exhaled, 1 = inhaled),
 * plus its slope. Returns { phase, slope } with slope in phase/second.
 */
class TraceNormaliser {
  constructor(windowMs = 12000) {
    this.windowMs = windowMs;
    this.samples = []; // {t, v}
    this.phase = 0.5;
    this.slope = 0;
  }
  push(t, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return this.state();
    this.samples.push({ t, v });
    while (this.samples.length && t - this.samples[0].t > this.windowMs) this.samples.shift();
    let lo = Infinity, hi = -Infinity;
    for (const s of this.samples) { if (s.v < lo) lo = s.v; if (s.v > hi) hi = s.v; }
    const span = hi - lo;
    const prevPhase = this.phase;
    const prevT = this._lastT;
    this.phase = span > 1e-9 ? Math.min(1, Math.max(0, (v - lo) / span)) : 0.5;
    if (prevT !== undefined && t > prevT) {
      const rawSlope = (this.phase - prevPhase) / ((t - prevT) / 1000);
      // Smooth: one noisy sample must not yank the crane.
      this.slope = this.slope * 0.7 + rawSlope * 0.3;
    }
    this._lastT = t;
    return this.state();
  }
  state() { return { phase: this.phase, slope: this.slope }; }
}

/**
 * Personal baseline for slow signals. Wind and bonuses are always
 * relative to the player's own first readings, never a population norm.
 */
class Baseline {
  constructor() { this.pulse = null; this.rate = null; this._p = []; this._r = []; }
  observe(snap) {
    if (snap.pulse != null && this._p.length < 40) {
      this._p.push(snap.pulse);
      this.pulse = median(this._p);
    }
    if (snap.breathingRate != null && this._r.length < 40) {
      this._r.push(snap.breathingRate);
      this.rate = median(this._r);
    }
  }
  /** bpm above own baseline, clamped so wind can never make a level impossible. */
  pulseDelta(pulse) {
    if (pulse == null || this.pulse == null) return 0;
    return clamp(pulse - this.pulse, -10, 25);
  }
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/**
 * Simulated driver for demo mode and UI development. Clearly labelled
 * SIMULATED everywhere it is used; it spends no SDK credits and needs no
 * camera or key. `shouldBlink` lets the demo release a container when the
 * sway is calm, so a screen recording shows a full placement loop.
 */
class SimulatedDriver {
  constructor() { this.t0 = null; this._blinkUntil = 0; }
  snapshot(nowMs, shouldBlink) {
    if (this.t0 === null) this.t0 = nowMs;
    const t = (nowMs - this.t0) / 1000;
    const breathHz = 10 / 60; // 10 breaths/min
    const trace = Math.sin(t * Math.PI * 2 * breathHz);
    if (shouldBlink && nowMs > this._blinkUntil) { this._blinkStart = nowMs; this._blinkUntil = nowMs + 560; }
    return {
      t: nowMs, source: 'simulated',
      breathingTrace: trace,
      breathingRate: 10 + Math.sin(t / 9) * 0.8,
      pulse: 68 + Math.sin(t / 14) * 4,
      hrvRmssd: 42 + Math.sin(t / 11) * 6,
      blink: this._blinkStart !== undefined && ((nowMs - this._blinkStart) < 150 || ((nowMs - this._blinkStart) > 330 && (nowMs - this._blinkStart) < 500)),
      happy: (t % 24) > 20 ? 72 : 12,
      validation: 'Simulated signals — no camera, no SDK session.',
    };
  }
}

const signalsApi = { REQUESTED_METRICS, EXPRESSION_HAPPY, snapshotFromMetrics, TraceNormaliser, Baseline, SimulatedDriver, clamp, median };
if (typeof module !== 'undefined' && module.exports) module.exports = signalsApi;
if (typeof window !== 'undefined') window.SlackwaterSignals = signalsApi;
