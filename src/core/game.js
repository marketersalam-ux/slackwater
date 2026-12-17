'use strict';
/*
 * Slackwater game rules. Pure logic, no DOM, no SDK: the renderer feeds
 * it signal snapshots and draws what it says. That split is what makes
 * the rules unit-testable and the demo reproducible.
 *
 * You work a harbour crane. The trolley carries one container at a time
 * over a ship with a grid of slots. Your breathing waveform sways the
 * load, a blink (or Space) releases it, your pulse against your own
 * baseline raises the harbour wind, and where heavy boxes land lists the
 * ship — load her lopsided and she complains. Finish the manifest before
 * the tide turns.
 */

const COLUMNS = 5;
const ROWS = 2;

const LEVELS = Object.freeze([
  {
    id: 'dawn', name: 'Dawn shift', tideSeconds: 150, windScale: 0.5,
    manifest: [
      { label: 'TEA', weight: 1, kind: 'standard' },
      { label: 'RICE', weight: 2, kind: 'heavy' },
      { label: 'PARTS', weight: 1, kind: 'standard' },
      { label: 'REEFER', weight: 1, kind: 'fragile' },
      { label: 'STEEL', weight: 3, kind: 'heavy' },
      { label: 'BOOKS', weight: 1, kind: 'standard' },
    ],
  },
  {
    id: 'midday', name: 'Midday rush', tideSeconds: 150, windScale: 0.8,
    manifest: [
      { label: 'GLASS', weight: 1, kind: 'fragile' },
      { label: 'STEEL', weight: 3, kind: 'heavy' },
      { label: 'FRUIT', weight: 1, kind: 'standard' },
      { label: 'MOTORS', weight: 2, kind: 'heavy' },
      { label: 'EGGS', weight: 1, kind: 'fragile' },
      { label: 'CEMENT', weight: 3, kind: 'heavy' },
      { label: 'TOYS', weight: 1, kind: 'standard' },
      { label: 'REEFER', weight: 2, kind: 'fragile' },
    ],
  },
  {
    id: 'dusk', name: 'Dusk, weather coming', tideSeconds: 140, windScale: 1.15,
    manifest: [
      { label: 'STEEL', weight: 3, kind: 'heavy' },
      { label: 'GLASS', weight: 1, kind: 'fragile' },
      { label: 'CEMENT', weight: 3, kind: 'heavy' },
      { label: 'REEFER', weight: 2, kind: 'fragile' },
      { label: 'MOTORS', weight: 2, kind: 'heavy' },
      { label: 'EGGS', weight: 1, kind: 'fragile' },
      { label: 'STEEL', weight: 3, kind: 'heavy' },
      { label: 'TEA', weight: 1, kind: 'standard' },
      { label: 'GLASS', weight: 1, kind: 'fragile' },
      { label: 'RICE', weight: 2, kind: 'heavy' },
    ],
  },
]);

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

class Game {
  constructor(levelIndex = 0) {
    this.level = LEVELS[clamp(levelIndex, 0, LEVELS.length - 1)];
    this.slots = new Array(COLUMNS * ROWS).fill(null); // index = row*COLUMNS+col, row 0 = bottom
    this.queue = [...this.level.manifest];
    this.current = this.queue.shift() || null;
    this.score = 0;
    this.placed = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.events = [];
    this.finished = false;
    this.elapsed = 0;
  }

  /** Column centres in ship coordinates: -2..2. */
  static columnCentre(col) { return col - (COLUMNS - 1) / 2; }

  /** Lowest free row in a column, or -1 if the column is full. */
  freeRow(col) {
    for (let row = 0; row < ROWS; row++) {
      if (!this.slots[row * COLUMNS + col]) return row;
    }
    return -1;
  }

  /**
   * Ship list (tilt) in degrees from placed weight moments. Heavy boxes
   * far from centreline list her; balanced loading keeps her upright.
   * This is a game model, not naval architecture — but the instinct it
   * teaches (heavy low and central, balance port/starboard) is real.
   */
  listDegrees() {
    let moment = 0, weight = 0;
    this.slots.forEach((box, i) => {
      if (!box) return;
      const col = i % COLUMNS, row = Math.floor(i / COLUMNS);
      moment += box.weight * Game.columnCentre(col) * (1 + row * 0.6);
      weight += box.weight;
    });
    if (!weight) return 0;
    return clamp((moment / (weight + 6)) * 4, -9, 9);
  }

  /**
   * Release the current container at horizontal position x in ship
   * coordinates (-2.5..2.5 across the slot grid) with sway speed
   * `swaySpeed` (slots/second at release). Returns a result object;
   * scoring rewards centre-of-slot, calm release, fragile care, and
   * keeping the ship upright.
   */
  release(x, swaySpeed) {
    if (this.finished || !this.current) return { ok: false, reason: 'no-container' };
    const col = clamp(Math.round(x + (COLUMNS - 1) / 2), 0, COLUMNS - 1);
    const row = this.freeRow(col);
    const box = this.current;
    if (row === -1) {
      this.combo = 0;
      this.events.push({ type: 'splash', label: box.label });
      this._next();
      return { ok: false, reason: 'column-full', col, label: box.label };
    }
    const offset = Math.abs(x - Game.columnCentre(col)); // 0 centre .. 0.5 edge
    const accuracy = Math.max(0, 1 - offset * 2);        // 1 .. 0
    const calm = clamp(1 - Math.abs(swaySpeed) / 1.6, 0, 1);
    let points = Math.round(40 + accuracy * 60 + calm * 40);
    let note = 'Placed';
    if (box.kind === 'fragile') {
      if (calm < 0.45) { points = Math.round(points * 0.4); note = 'Fragile load landed hard'; }
      else { points += 25; note = 'Fragile load, gentle hands'; }
    }
    if (box.kind === 'heavy' && row === 0 && Math.abs(Game.columnCentre(col)) <= 1) {
      points += 20; note = 'Heavy box low and central';
    }
    if (accuracy > 0.8 && calm > 0.7) {
      this.combo += 1;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      points += this.combo * 10;
      note = 'Clean placement';
    } else {
      this.combo = 0;
    }
    this.slots[row * COLUMNS + col] = { ...box, offset };
    this.placed += 1;
    const list = this.listDegrees();
    if (Math.abs(list) > 5) { points = Math.max(10, points - 30); note = 'She is listing — balance the next load'; }
    this.score += points;
    this.events.push({ type: 'placed', label: box.label, col, row, points, note });
    this._next();
    return { ok: true, col, row, points, note, accuracy, calm, list };
  }

  _next() {
    this.current = this.queue.shift() || null;
    if (!this.current) this.finished = true;
  }

  tick(seconds) {
    if (!this.finished) this.elapsed += seconds;
    if (this.elapsed >= this.level.tideSeconds) this.finished = true;
    return this.tideLeft();
  }
  tideLeft() { return Math.max(0, this.level.tideSeconds - this.elapsed); }

  summary() {
    const list = this.listDegrees();
    const total = this.level.manifest.length;
    let verdict;
    if (this.placed === total && Math.abs(list) <= 2.5) verdict = 'Manifest complete, ship upright. The harbour master nods.';
    else if (this.placed === total) verdict = 'Manifest complete, but she sails with a list.';
    else if (this.placed >= total - 2) verdict = 'The tide turned with a couple of boxes still ashore.';
    else verdict = 'The tide won this shift. The crane will still be here tomorrow.';
    return { score: this.score, placed: this.placed, total, list, bestCombo: this.bestCombo, verdict };
  }
}

/**
 * Sway model: breathing phase/slope + wind -> container offset in slots.
 * Bounded by construction: even a racing pulse cannot push the load more
 * than `maxOffset` slots, so a level is never made impossible by a body.
 */
function swayOffset({ phase, slope, wind, reducedMotion }) {
  const scale = reducedMotion ? 0.35 : 1;
  const breath = (phase - 0.5) * 0.9 + clamp(slope, -1.2, 1.2) * 0.35;
  const gust = clamp(wind, -1, 1) * 0.45;
  return clamp((breath + gust) * scale, -0.85, 0.85);
}

/** Wind -1..1 from pulse delta vs own baseline, scaled per level. */
function windFromPulse(pulseDelta, windScale, tSeconds) {
  const base = clamp(pulseDelta / 18, 0, 1) * windScale;
  // Gusts breathe slowly so the player can time a release between them.
  return clamp(base * Math.sin(tSeconds * 0.7) + base * 0.4, -1, 1);
}

const gameApi = { COLUMNS, ROWS, LEVELS, Game, swayOffset, windFromPulse, clamp };
if (typeof module !== 'undefined' && module.exports) module.exports = gameApi;
if (typeof window !== 'undefined') window.SlackwaterGame = gameApi;
