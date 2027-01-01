import { TRACKER } from './config.js';

const toCents = (freq) => 1200 * Math.log2(freq);
const toFreq = (cents) => 2 ** (cents / 1200);

/**
 * Turns raw detector estimates into a steady pitch: level and confidence gates,
 * a freeze right after each pluck, a median filter, then smoothing in cents.
 * Knows nothing about strings or tunings.
 */
export class PitchTracker {
  constructor(options = TRACKER) {
    this.options = options;
    this.noiseDb = options.noiseCeilingDb;
    this.reset();
  }

  reset() {
    this.value = null;
    this.recent = [];
    this.levels = [];
    this.lastVoiced = -Infinity;
    this.holdUntil = -Infinity;
    this.lastTime = null;
  }

  /**
   * @param {{freq: number|null, confidence: number, level: number, time: number}} estimate
   *        `level` is the RMS of the newest hop, `time` is in seconds
   * @returns {{voiced: boolean, held: boolean, freq: number|null, levelDb: number}}
   *          `held` marks a frozen reading that carries no new information
   */
  push({ freq, confidence, level, time }) {
    const o = this.options;
    const dt = this.lastTime === null ? 0 : Math.max(0, time - this.lastTime);
    this.lastTime = time;
    const levelDb = 20 * Math.log10(Math.max(level, 1e-6));

    this.noiseDb = Math.min(levelDb, this.noiseDb + o.noiseRiseDbPerSec * dt, o.noiseCeilingDb);
    const gate = Math.max(o.gateDb, this.noiseDb + o.noiseMarginDb);

    if (this.isOnset(levelDb, gate, time)) {
      this.holdUntil = time + o.attackHoldSec;
      this.recent = [];
    }

    const result = (held) => ({
      voiced: this.value !== null,
      held,
      freq: this.value === null ? null : toFreq(this.value),
      levelDb,
    });

    if (time < this.holdUntil) {
      if (this.value !== null) this.lastVoiced = time;
      return result(true);
    }

    const needed = this.value === null ? o.openConfidence : o.holdConfidence;
    if (freq === null || confidence < needed || levelDb < gate) {
      if (time - this.lastVoiced > o.releaseSec) {
        this.value = null;
        this.recent = [];
      }
      return result(true);
    }

    this.lastVoiced = time;
    this.recent.push(toCents(freq));
    if (this.recent.length > o.medianSize) this.recent.shift();
    if (this.recent.length < o.medianMin) return result(true);

    const middle = median(this.recent);
    const distance = this.value === null ? Infinity : Math.abs(middle - this.value);
    if (distance > o.snapCents) {
      this.value = middle;
    } else {
      const speed = clamp01((distance - o.slowCents) / (o.fastCents - o.slowCents));
      const tau = o.slowTauSec + (o.fastTauSec - o.slowTauSec) * speed;
      this.value += (middle - this.value) * (1 - Math.exp(-dt / tau));
    }
    return result(false);
  }

  isOnset(levelDb, gate, time) {
    const quietest = Math.min(...this.levels);
    this.levels.push(levelDb);
    if (this.levels.length > 3) this.levels.shift();
    return levelDb > gate && time >= this.holdUntil && levelDb - quietest > this.options.onsetDb;
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
