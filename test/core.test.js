'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/core/signals.js');
const G = require('../src/core/game.js');

test('only the six metrics the game uses are requested', () => {
  assert.deepEqual([...S.REQUESTED_METRICS], [0, 2, 15, 17, 12, 14]);
});

test('snapshot extraction reads the documented payload fields', () => {
  const snap = S.snapshotFromMetrics({
    breathing: { upperTrace: [{ value: 0.4 }], rate: [{ value: 12 }] },
    cardio: { pulseRate: [{ value: 71 }], hrv: [{ rmssd: 38 }] },
    face: {
      blinking: [{ detected: true }],
      expression: [{ scores: [{ type: 6, score: 20 }, { type: 5, score: 64 }] }],
    },
  }, 1000, 'camera');
  assert.equal(snap.breathingTrace, 0.4);
  assert.equal(snap.breathingRate, 12);
  assert.equal(snap.pulse, 71);
  assert.equal(snap.hrvRmssd, 38);
  assert.equal(snap.blink, true);
  assert.equal(snap.happy, 64);
});

test('snapshot extraction survives empty and partial payloads', () => {
  for (const m of [null, undefined, {}, { breathing: {} }, Buffer.alloc(3)]) {
    const snap = S.snapshotFromMetrics(m, 0);
    assert.equal(snap.pulse, null);
    assert.equal(snap.blink, false);
  }
});

test('trace normaliser maps a sine into 0..1 phase with signed slope', () => {
  const n = new S.TraceNormaliser();
  let up, down;
  for (let i = 0; i <= 200; i++) {
    const t = i * 100;
    const st = n.push(t, Math.sin((t / 1000) * Math.PI * 2 * (10 / 60)));
    assert.ok(st.phase >= 0 && st.phase <= 1);
    if (i === 10) up = st.slope;
    if (i === 40) down = st.slope;
  }
  assert.ok(up > 0, 'inhale slope positive');
  assert.ok(down < 0, 'exhale slope negative');
});

test('baseline is personal and pulse delta is clamped', () => {
  const b = new S.Baseline();
  for (const p of [66, 68, 67, 69]) b.observe({ pulse: p, breathingRate: 12 });
  assert.equal(b.pulse, 67.5);
  assert.equal(b.pulseDelta(67.5), 0);
  assert.equal(b.pulseDelta(200), 25);
  assert.equal(b.pulseDelta(10), -10);
  assert.equal(b.pulseDelta(null), 0);
});

test('simulated driver produces a full labelled snapshot', () => {
  const d = new S.SimulatedDriver();
  const snap = d.snapshot(5000, true);
  assert.equal(snap.source, 'simulated');
  assert.ok(snap.pulse > 50 && snap.pulse < 90);
  assert.equal(snap.blink, true);
});

test('a centred calm placement beats an edge swinging one', () => {
  const a = new G.Game(0); const ra = a.release(0, 0.05);
  const b = new G.Game(0); const rb = b.release(0.48, 1.5);
  assert.ok(ra.ok && rb.ok);
  assert.ok(ra.points > rb.points);
});

test('fragile cargo punishes a hard landing, rewards a gentle one', () => {
  const mk = () => { const g = new G.Game(0); g.current = { label: 'GLASS', weight: 1, kind: 'fragile' }; g.queue = []; return g; };
  assert.ok(mk().release(0, 0.05).points > mk().release(0, 1.4).points);
});

test('full column loses the box but the shift continues', () => {
  const g = new G.Game(0);
  g.release(-2, 0); g.release(-2, 0);
  const r = g.release(-2, 0);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'column-full');
  assert.ok(g.current, 'next container is already on the hook');
});

test('ship lists toward heavy off-centre loads and upright when balanced', () => {
  const g = new G.Game(0);
  g.current = { label: 'STEEL', weight: 3, kind: 'heavy' }; g.queue = [{ label: 'STEEL', weight: 3, kind: 'heavy' }];
  g.release(2, 0);
  assert.ok(g.listDegrees() > 1, 'lists to starboard');
  g.release(-2, 0);
  assert.ok(Math.abs(g.listDegrees()) < 0.01, 'balanced again');
});

test('sway and wind are bounded no matter what the body does', () => {
  for (const phase of [0, 0.5, 1]) for (const slope of [-99, 0, 99]) for (const wind of [-99, 99]) {
    const o = G.swayOffset({ phase, slope, wind, reducedMotion: false });
    assert.ok(Math.abs(o) <= 0.85);
  }
  assert.ok(Math.abs(G.windFromPulse(1000, 1.15, 3)) <= 1);
  assert.equal(G.windFromPulse(0, 1.15, 3), 0);
});

test('finishing the manifest ends the shift with a verdict', () => {
  const g = new G.Game(0);
  const centres = [-1, 0, 1, -1, 0, 1];
  for (const x of centres) g.release(x, 0.05);
  assert.equal(g.finished, true);
  const s = g.summary();
  assert.equal(s.placed, 6);
  assert.ok(s.score > 0);
  assert.match(s.verdict, /Manifest complete/);
});

test('tide timer ends an unfinished shift', () => {
  const g = new G.Game(0);
  g.tick(g.level.tideSeconds + 1);
  assert.equal(g.finished, true);
  assert.equal(g.tideLeft(), 0);
});
