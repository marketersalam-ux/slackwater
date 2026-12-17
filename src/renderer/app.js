'use strict';
/* Slackwater renderer: draws the harbour, feeds signal snapshots into
 * the pure game rules in ../core. No SDK, no key, no Node in here. */
const S = window.SlackwaterSignals;
const G = window.SlackwaterGame;

const $ = (id) => document.getElementById(id);
const stage = $('stage'), ctx = stage.getContext('2d');
const breathCanvas = $('breath-line'), bctx = breathCanvas.getContext('2d');

const COLORS = { standard: '#2e7fb8', heavy: '#b8552e', fragile: '#39a08a' };
const state = {
  mode: null,            // 'camera' | 'file' | 'simulated'
  running: false,
  game: new G.Game(0),
  normaliser: new S.TraceNormaliser(),
  baseline: new S.Baseline(),
  sim: new S.SimulatedDriver(),
  snap: null,
  trolleyX: 0,           // ship coords -2.5..2.5
  trolleyDir: 1,
  keys: {},
  falling: null,         // {box, x, y, targetY, result}
  blinkWas: false,
  lastReleaseAt: 0,
  pickedAt: performance.now(),
  breathHistory: [],
  cheerUntil: 0,
  startedAt: null,
  lastFrame: performance.now(),
  clipPath: null,
};

/* ---------- overlay sheets ---------- */
function showSheet(title, bodyHtml, actions) {
  $('overlay-title').textContent = title;
  $('overlay-body').innerHTML = bodyHtml;
  const box = $('overlay-actions');
  box.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = a.primary ? 'primary' : 'ghost';
    b.textContent = a.label;
    b.onclick = a.onClick;
    box.appendChild(b);
  }
  $('overlay').hidden = false;
}
function hideSheet() { $('overlay').hidden = true; }

async function showStartSheet() {
  const hasKey = window.slackwater ? await window.slackwater.hasKey().catch(() => false) : false;
  showSheet('Before the crane starts', `
    <p>A container crane is a pendulum with a job to do. In Slackwater the
    pendulum is you: the camera reads your <strong>breathing waveform</strong> and the
    load sways with it, a deliberate <strong>double-blink</strong> releases the box, and your <strong>pulse</strong>,
    compared only with your own starting reading, raises the harbour wind.</p>
    <p>Nothing is recorded. No video or readings are stored or uploaded by
    this app. The SmartSpectra SDK checks your API key with Presage and
    processes frames on this computer; its optional telemetry is switched
    off. Full details under “Consent &amp; data”. This is a game, not a
    medical device, and it makes no health claims.</p>
    <label class="check"><input type="checkbox" id="consent-box">
      I understand the camera (or sample clip) will be used to read breathing,
      pulse, blinks and expression for this game session, and I can stop it
      at any time.</label>
    <div class="modes">
      <button class="mode-btn" id="mode-camera" type="button"><strong>Live camera</strong>
        <span>${hasKey ? 'Your webcam, read live by the SmartSpectra SDK.' : 'Needs SMARTSPECTRA_API_KEY in .env first (see README).'}</span></button>
      <button class="mode-btn" id="mode-file" type="button"><strong>Sample clip</strong>
        <span>${hasKey ? 'A recorded clip through the same SDK pipeline. No live camera.' : 'Needs SMARTSPECTRA_API_KEY in .env first (see README).'}</span></button>
      <button class="mode-btn" id="mode-sim" type="button"><strong>Simulated signals</strong>
        <span>No camera, no key, no credits. Clearly labelled; for trying the game.</span></button>
    </div>`, []);
  const needConsent = () => {
    if (!$('consent-box').checked) {
      $('consent-box').focus();
      $('hint-line').textContent = 'Tick the consent box first — the crane does not start without it.';
      return false;
    }
    return true;
  };
  $('mode-camera').onclick = () => { if (needConsent()) startSession('camera'); };
  $('mode-file').onclick = () => { if (needConsent()) startSession('file'); };
  $('mode-sim').onclick = () => { if (needConsent()) startSession('simulated'); };
}

function showHelp() {
  showSheet('How to play', `
    <ul>
      <li><strong>Move the trolley</strong> with ← →, or tick hands-free and let it sweep.</li>
      <li><strong>Your breathing sways the load.</strong> The calmest moment is the
      bottom of an out-breath — that slack water is when dock crews would let go.</li>
      <li><strong>Double-blink, or press Space,</strong> to release. One natural blink does nothing — the crane waits for intent. Fragile boxes (◇) want a
      gentle landing; heavy boxes (●) score best low and near the centreline.</li>
      <li><strong>Watch her list.</strong> Heavy boxes out on one side tilt the ship.
      Balance port and starboard loads.</li>
      <li><strong>Pulse raises the wind</strong> only against your own starting
      reading, and only so far — the game never becomes impossible because of a body.</li>
      <li>Smile after a clean placement and the crew cheers. Finish the manifest
      before the tide timer runs out.</li>
    </ul>`, [{ label: 'Back to the harbour', primary: true, onClick: () => state.running ? hideSheet() : showStartSheet() }]);
}

function showData() {
  showSheet('Consent & data handling', `
    <ul>
      <li><strong>What is read:</strong> chest breathing waveform and rate, pulse rate,
      HRV, blinking, and expression scores — the six metrics this app requests
      from the SmartSpectra SDK, and no others.</li>
      <li><strong>When:</strong> only after you tick consent and pick a mode, and only
      until you press “Stop session &amp; camera” or close the app.</li>
      <li><strong>Storage:</strong> none. No video, frames, or readings are written to
      disk by this app. Scores live in memory for the session.</li>
      <li><strong>Sharing:</strong> this app has no server and sends nothing anywhere.
      The SDK itself contacts Presage to validate the API key and account
      credits; measurement runs on this computer. SDK telemetry is disabled
      (<code>enableTelemetry: false</code>). No AI insight service is used.</li>
      <li><strong>Sample clip mode:</strong> the clip you choose is read by the SDK on
      this computer and previewed on screen. Use only clips of people who
      agreed to be in them.</li>
      <li><strong>Not medical:</strong> readings drive a game. No diagnosis, treatment,
      or health advice, and never use it to monitor anyone else.</li>
    </ul>`, [{ label: 'Understood', primary: true, onClick: () => state.running ? hideSheet() : showStartSheet() }]);
}

function showResults() {
  const s = state.game.summary();
  showSheet('Shift over', `
    <p style="font-size:20px">${s.verdict}</p>
    <ul>
      <li>Score <strong>${s.score}</strong> · loaded ${s.placed}/${s.total}</li>
      <li>Final list <strong>${Math.abs(s.list).toFixed(1)}°</strong> ${s.list > 0.3 ? 'to starboard' : s.list < -0.3 ? 'to port' : '(upright)'}</li>
      <li>Best clean streak <strong>×${s.bestCombo}</strong></li>
      <li>Signals: <strong>${state.mode === 'simulated' ? 'simulated (no camera)' : state.mode === 'file' ? 'SmartSpectra SDK from a sample clip' : 'SmartSpectra SDK, live camera'}</strong></li>
    </ul>`, [
    { label: 'Next shift', primary: true, onClick: () => { hideSheet(); restart(($('level-select').value | 0) + 1 > 2 ? 0 : ($('level-select').value | 0) + 1); } },
    { label: 'Same shift again', onClick: () => { hideSheet(); restart($('level-select').value | 0); } },
  ]);
}

/* ---------- session control ---------- */
async function startSession(mode) {
  try {
    if (mode === 'file') {
      const clip = window.slackwater ? await window.slackwater.pickClip() : null;
      if (!clip) { $('hint-line').textContent = 'No clip chosen — pick one, or try simulated signals.'; return; }
      state.clipPath = clip;
      const video = $('clip-preview');
      video.src = 'file://' + clip.split('/').map(encodeURIComponent).join('/');
      $('clip-wrap').hidden = false;
      video.play().catch(() => {});
    } else {
      $('clip-wrap').hidden = true;
    }
    if (mode !== 'simulated') {
      if (!window.slackwater) throw new Error('Live modes need the Electron app (npm start).');
      await window.slackwater.start({ mode, filePath: state.clipPath });
    }
    state.mode = mode;
    state.running = true;
    state.startedAt = performance.now();
    state.normaliser = new S.TraceNormaliser();
    state.baseline = new S.Baseline();
    state.sim = new S.SimulatedDriver();
    restart($('level-select').value | 0);
    const badge = $('mode-badge');
    badge.textContent = mode === 'simulated' ? 'SIMULATED signals' : mode === 'file' ? 'Live SDK · sample clip' : 'Live SDK · camera';
    badge.className = 'badge' + (mode === 'simulated' ? ' sim' : '');
    $('btn-stop').hidden = false;
    $('hint-line').textContent = mode === 'simulated'
      ? 'Simulated breathing is swaying the load. Double-blink release is scripted here; Space works too.'
      : 'Sit so your face and chest are in frame. First readings take a few seconds.';
    hideSheet();
  } catch (err) {
    $('hint-line').textContent = String(err && err.message || err);
  }
}

async function stopSession() {
  state.running = false;
  if (window.slackwater) await window.slackwater.stop().catch(() => {});
  $('clip-preview').pause();
  $('btn-stop').hidden = true;
  $('mode-badge').textContent = 'Stopped';
  showStartSheet();
}

function restart(levelIndex) {
  $('level-select').value = String(G.clamp(levelIndex, 0, 2));
  state.game = new G.Game(levelIndex);
  state.falling = null;
  state.trolleyX = 0;
  state.pickedAt = performance.now();
  $('level-name').textContent = state.game.level.name;
  $('banner').textContent = '';
  renderManifest();
  updateHud();
}

function renderManifest() {
  const done = state.game.level.manifest.length - state.game.queue.length - (state.game.current ? 1 : 0);
  $('manifest').innerHTML = state.game.level.manifest.map((b, i) =>
    `<span class="chip ${b.kind} ${i < done ? 'done' : i === done ? 'current' : ''}">${b.label}</span>`).join('');
}

function updateHud() {
  const g = state.game;
  $('score').textContent = g.score;
  $('placed').textContent = `${g.placed}/${g.level.manifest.length}`;
  $('combo').textContent = '×' + g.combo;
  $('list').textContent = Math.abs(g.listDegrees()).toFixed(1) + '°';
  const left = Math.ceil(g.tideLeft());
  $('tide').textContent = `Tide ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

/* ---------- sound (optional, off by default) ---------- */
let audio = null;
function tone(freq, dur, type = 'sine', gain = 0.08) {
  if (!$('opt-sound').checked) return;
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination);
  o.start(); o.stop(audio.currentTime + dur);
}

/* ---------- release ---------- */
function tryRelease(source) {
  const now = performance.now();
  if (!state.running || state.falling || !state.game.current) return;
  if (now - state.pickedAt < 900 || now - state.lastReleaseAt < 1200) return; // arming + debounce
  const sway = currentSway();
  const x = state.trolleyX + sway.offset;
  const box = state.game.current;
  const result = state.game.release(x, sway.speed);
  state.lastReleaseAt = now;
  state.falling = { box, x, y: 150, result, t: 0 };
  tone(180, 0.25, 'triangle', 0.06);
}

function currentSway() {
  const { phase, slope } = state.normaliser.state();
  const wind = state._wind || 0;
  const offset = G.swayOffset({ phase, slope, wind, reducedMotion: $('opt-reduced').checked });
  const speed = Math.abs(slope) * 0.6 + Math.abs(wind) * 0.3;
  return { phase, slope, offset, speed };
}

/* ---------- main loop ---------- */
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - state.lastFrame) / 1000);
  state.lastFrame = now;
  if (!state.running) { draw(now); return; }

  if (state.mode === 'simulated') {
    const sway = currentSway();
    const nearSlot = Math.abs(state.trolleyX + sway.offset - Math.round(state.trolleyX)) < 0.18;
    acceptSnapshot(state.sim.snapshot(now, nearSlot && sway.speed < 0.45 && !state.falling));
  }

  // Trolley movement
  const speed = 1.15; // slots per second
  if ($('opt-handsfree').checked || state.mode === 'simulated') {
    state.trolleyX += state.trolleyDir * speed * 0.55 * dt;
    if (state.trolleyX > 2.3) state.trolleyDir = -1;
    if (state.trolleyX < -2.3) state.trolleyDir = 1;
  }
  if (state.keys.ArrowLeft) state.trolleyX -= speed * dt;
  if (state.keys.ArrowRight) state.trolleyX += speed * dt;
  state.trolleyX = G.clamp(state.trolleyX, -2.45, 2.45);

  // Falling container
  if (state.falling) {
    state.falling.t += dt;
    state.falling.y += 620 * dt;
    if (state.falling.y >= slotTopY(state.falling.result)) {
      const r = state.falling.result;
      $('banner').textContent = r.ok ? `${r.note}  +${r.points}` : 'That column is full — box lost to the harbour.';
      tone(r.ok ? 90 : 60, 0.35, 'sine', 0.12);
      if (r.ok && state.snap && state.snap.happy > 55) state.cheerUntil = now + 2200;
      state.falling = null;
      state.pickedAt = now;
      renderManifest();
      if (state.game.finished) setTimeout(showResults, 900);
    }
  }

  state.game.tick(dt);
  if (state.game.finished && !state.falling && $('overlay').hidden && state._resultsShown !== state.game) {
    state._resultsShown = state.game;
    setTimeout(showResults, 600);
  }
  updateHud();
  draw(now);
  drawBreathLine();
}

function acceptSnapshot(snap) {
  state.snap = snap;
  state.baseline.observe(snap);
  if (snap.breathingTrace != null) {
    state.normaliser.push(snap.t, snap.breathingTrace);
    state.breathHistory.push(state.normaliser.state().phase);
    if (state.breathHistory.length > 220) state.breathHistory.shift();
  }
  const tSec = state.startedAt ? (performance.now() - state.startedAt) / 1000 : 0;
  state._wind = G.windFromPulse(state.baseline.pulseDelta(snap.pulse), state.game.level.windScale, tSec);

  // Double-blink = release. A single natural blink must never drop a
  // container, so two blink edges inside 900 ms are required.
  if (snap.blink && !state.blinkWas) {
    const now = performance.now();
    if (state._firstBlinkAt && now - state._firstBlinkAt < 900) {
      state._firstBlinkAt = 0;
      tryRelease('double-blink');
    } else {
      state._firstBlinkAt = now;
    }
  }
  state.blinkWas = snap.blink;

  $('sig-rate').textContent = snap.breathingRate != null ? snap.breathingRate.toFixed(0) + ' /min' : 'settling…';
  $('sig-pulse').textContent = snap.pulse != null ? snap.pulse.toFixed(0) + ' bpm' : 'settling…';
  const w = Math.abs(state._wind || 0);
  $('sig-wind').textContent = w < 0.15 ? 'calm' : w < 0.45 ? 'breeze' : 'gusting';
  $('sig-crew').textContent = performance.now() < state.cheerUntil ? 'cheering' :
    (snap.happy != null && snap.happy > 55 ? 'smiling back' : 'watching the load');
}

/* ---------- drawing ---------- */
const SHIP = { x: 150, deckY: 430, slotW: 104, slotH: 52 };
function slotX(col) { return SHIP.x + col * SHIP.slotW; }
function shipToPx(x) { return SHIP.x + (x + 2.5) * SHIP.slotW; }
function slotTopY(result) {
  if (!result || !result.ok) return 505;
  return SHIP.deckY - (result.row + 1) * SHIP.slotH;
}
function drawBox(x, y, w, h, box, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = COLORS[box.kind];
  ctx.strokeStyle = 'rgba(255,255,255,.55)';
  ctx.lineWidth = 2;
  roundRect(x, y, w, h, 6); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.22)';
  for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(x + (w / 6) * i, y + 5); ctx.lineTo(x + (w / 6) * i, y + h - 5); ctx.stroke(); }
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 15px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(box.label + (box.kind === 'fragile' ? ' ◇' : box.kind === 'heavy' ? ' ●' : ''), x + w / 2, y + h / 2 + 5);
  ctx.restore();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function draw(now) {
  const W = stage.width, H = stage.height;
  const g = state.game;
  const levelIdx = G.LEVELS.indexOf(g.level);
  const skies = [['#f7c98b', '#7fb2d9'], ['#a8d8f0', '#5b9bd5'], ['#3b4a7a', '#e08a5a']][levelIdx];
  const sky = ctx.createLinearGradient(0, 0, 0, 430);
  sky.addColorStop(0, skies[0]); sky.addColorStop(1, skies[1]);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);

  // sun / moon + distant cranes
  ctx.fillStyle = levelIdx === 2 ? '#f4ead2' : '#fff3c4';
  ctx.beginPath(); ctx.arc(770, 78, 30, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(20,45,70,.35)'; ctx.lineWidth = 7;
  for (const cx of [60, 800]) {
    ctx.beginPath(); ctx.moveTo(cx, 430); ctx.lineTo(cx, 190); ctx.lineTo(cx + 130, 190); ctx.stroke();
  }

  // water
  const water = ctx.createLinearGradient(0, 470, 0, H);
  water.addColorStop(0, '#17557e'); water.addColorStop(1, '#0a2c47');
  ctx.fillStyle = water; ctx.fillRect(0, 470, W, H - 470);
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const y = 486 + i * 6, off = Math.sin(now / 700 + i) * 14;
    ctx.beginPath(); ctx.moveTo(30 + off + i * 22, y); ctx.lineTo(90 + off + i * 22, y); ctx.stroke();
  }

  // ship (lists with the load)
  ctx.save();
  ctx.translate(SHIP.x + 2.5 * SHIP.slotW, SHIP.deckY + 34);
  ctx.rotate((g.listDegrees() * Math.PI) / 180);
  ctx.translate(-(SHIP.x + 2.5 * SHIP.slotW), -(SHIP.deckY + 34));
  ctx.fillStyle = '#24384c';
  ctx.beginPath();
  ctx.moveTo(SHIP.x - 46, SHIP.deckY); ctx.lineTo(SHIP.x + 5 * SHIP.slotW + 46, SHIP.deckY);
  ctx.lineTo(SHIP.x + 5 * SHIP.slotW - 6, SHIP.deckY + 62); ctx.lineTo(SHIP.x + 6, SHIP.deckY + 62);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffb454'; ctx.fillRect(SHIP.x - 46, SHIP.deckY - 6, 5 * SHIP.slotW + 92, 7);
  ctx.fillStyle = '#eaf2f8'; ctx.font = 'bold 16px system-ui'; ctx.textAlign = 'left';
  ctx.fillText('MV SLACKWATER', SHIP.x - 30, SHIP.deckY + 38);
  // slot guides + placed boxes
  for (let col = 0; col < G.COLUMNS; col++) {
    for (let row = 0; row < G.ROWS; row++) {
      const x = slotX(col) + 4, y = SHIP.deckY - (row + 1) * SHIP.slotH;
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, SHIP.slotW - 8, SHIP.slotH - 4);
      ctx.setLineDash([]);
      const box = g.slots[row * G.COLUMNS + col];
      if (box) drawBox(x, y, SHIP.slotW - 8, SHIP.slotH - 4, box);
    }
  }
  ctx.restore();

  // gantry crane
  ctx.strokeStyle = '#17324a'; ctx.lineWidth = 12;
  ctx.beginPath(); ctx.moveTo(96, 470); ctx.lineTo(96, 84); ctx.lineTo(784, 84); ctx.lineTo(784, 470); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,180,84,.9)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(96, 100); ctx.lineTo(784, 100); ctx.stroke();

  // trolley, cable, load
  const sway = currentSway();
  const trolleyPx = shipToPx(state.trolleyX);
  const loadX = shipToPx(state.trolleyX + sway.offset);
  const loadY = 196 + Math.sin(now / 900) * 3;
  ctx.fillStyle = '#ffb454'; roundRect(trolleyPx - 30, 78, 60, 26, 6); ctx.fill();
  ctx.fillStyle = '#241505'; ctx.font = 'bold 12px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('CRANE', trolleyPx, 95);
  if (g.current && !state.falling) {
    ctx.strokeStyle = '#10283e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(trolleyPx, 104); ctx.lineTo(loadX, loadY); ctx.stroke();
    drawBox(loadX - (SHIP.slotW - 8) / 2, loadY, SHIP.slotW - 8, SHIP.slotH - 4, g.current);
    // drop guide: where it would land now
    const col = G.clamp(Math.round(state.trolleyX + sway.offset + 2), 0, 4);
    const row = g.freeRow(col);
    ctx.strokeStyle = sway.speed < 0.45 ? 'rgba(126,226,160,.95)' : 'rgba(255,122,107,.8)';
    ctx.setLineDash([4, 6]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(loadX, loadY + SHIP.slotH);
    ctx.lineTo(loadX, row === -1 ? 500 : SHIP.deckY - row * SHIP.slotH); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = sway.speed < 0.45 ? '#14532d' : '#7a271c';
    ctx.font = 'bold 14px system-ui';
    ctx.fillText(sway.speed < 0.45 ? 'slack water — good moment' : 'swinging…', loadX, loadY - 12);
  }
  if (state.falling) {
    drawBox(shipToPx(state.falling.x) - (SHIP.slotW - 8) / 2, state.falling.y,
      SHIP.slotW - 8, SHIP.slotH - 4, state.falling.box);
  }

  // crew on the quay
  const cheering = now < state.cheerUntil;
  for (let i = 0; i < 4; i++) {
    const x = 716 + i * 34, bob = cheering ? Math.abs(Math.sin(now / 130 + i)) * 9 : 0;
    ctx.fillStyle = ['#ffb454', '#39d0c4', '#ff7a6b', '#7ee2a0'][i];
    ctx.beginPath(); ctx.arc(x, 438 - bob, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(x - 6, 446 - bob, 12, 24);
    if (cheering) { ctx.strokeStyle = '#17324a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - 6, 450 - bob); ctx.lineTo(x - 15, 434 - bob);
      ctx.moveTo(x + 6, 450 - bob); ctx.lineTo(x + 15, 434 - bob); ctx.stroke(); }
  }
  if (state.mode === 'simulated' && state.running) {
    ctx.fillStyle = 'rgba(36,21,5,.85)'; roundRect(14, 14, 196, 30, 8); ctx.fill();
    ctx.fillStyle = '#ffb454'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'left';
    ctx.fillText('SIMULATED SIGNALS', 26, 34);
  }
}

function drawBreathLine() {
  const W = breathCanvas.width, H = breathCanvas.height;
  bctx.clearRect(0, 0, W, H);
  bctx.strokeStyle = '#39d0c4'; bctx.lineWidth = 2.5; bctx.beginPath();
  const hist = state.breathHistory;
  hist.forEach((phase, i) => {
    const x = (i / 219) * W, y = H - 6 - phase * (H - 12);
    i === 0 ? bctx.moveTo(x, y) : bctx.lineTo(x, y);
  });
  bctx.stroke();
  bctx.fillStyle = '#9db4c6'; bctx.font = '11px system-ui';
  bctx.fillStyle='rgba(12,28,43,.85)'; bctx.fillRect(4,2,168,16); bctx.fillStyle='#9db4c6'; bctx.fillText('breathing waveform → sway', 8, 14);
}

/* ---------- wiring ---------- */
window.addEventListener('keydown', (e) => {
  state.keys[e.key] = true;
  if (e.code === 'Space') { e.preventDefault(); tryRelease('space'); }
});
window.addEventListener('keyup', (e) => { state.keys[e.key] = false; });
$('btn-release').onclick = () => tryRelease('button');
$('btn-stop').onclick = stopSession;
$('btn-help').onclick = showHelp;
$('btn-data').onclick = showData;
$('btn-restart').onclick = () => restart($('level-select').value | 0);
$('level-select').onchange = () => restart($('level-select').value | 0);

if (window.slackwater) {
  window.slackwater.onSnapshot(acceptSnapshot);
  window.slackwater.onValidation(({ hint }) => {
    $('validation-line').textContent = hint || '';
  });
  window.slackwater.onError(({ code, message }) => {
    $('hint-line').textContent = `SmartSpectra error ${code}: ${message}`;
  });
  window.slackwater.onStatus((status) => {
    if (status === 1 && state.mode === 'file' && state.running) {
      $('validation-line').textContent = 'Sample clip finished — session settled to idle.';
    }
  });
}

restart(0);
showStartSheet();
requestAnimationFrame(frame);
