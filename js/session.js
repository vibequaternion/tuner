import { A4, SESSION } from './config.js';
import { freqToMidi, getTuning } from './tunings.js';

/**
 * The tuner's decisions: which string is being tuned, how far off it is,
 * when it counts as in tune, and which strings are finished.
 */
export class TuningSession {
  constructor({ tuningId = 'standard', a4 = A4.default } = {}, options = SESSION) {
    this.options = options;
    this.a4 = a4;
    this.setTuning(tuningId);
  }

  setTuning(id) {
    this.tuning = getTuning(id);
    this.locked = null;
    this.clearChecks();
  }

  setA4(a4) {
    this.a4 = a4;
    this.clearChecks();
  }

  clearChecks() {
    this.done = new Set();
    this.forgetNote();
  }

  /** Locks a string by index (0 = 6th string), or returns to automatic detection with null. */
  lock(index) {
    this.locked = index;
    this.forgetNote();
  }

  forgetNote() {
    this.target = null;
    this.rivalSince = null;
    this.lastTime = null;
    this.restartTimers();
  }

  restartTimers() {
    this.inTuneFor = 0;
    this.offFor = 0;
    this.confirmed = false;
  }

  /**
   * @param {{voiced: boolean, held: boolean, freq: number|null}} reading  from PitchTracker
   * @param {number} time  seconds, same clock as the tracker
   */
  update(reading, time) {
    if (!reading.voiced) {
      this.forgetNote();
      return idle();
    }
    const dt = this.lastTime === null ? 0 : Math.max(0, time - this.lastTime);
    this.lastTime = time;

    let midi = freqToMidi(reading.freq, this.a4);
    if (this.locked !== null) midi = foldOctave(midi, this.tuning.strings[this.locked]);

    const switching = this.chooseTarget(midi, time);
    if (!this.target) return idle();
    if (switching) return { ...this.view(), held: true };

    this.cents = (midi - this.target.midi) * 100;
    const event = reading.held ? null : this.judge(dt);
    return { ...this.view(), held: reading.held, event };
  }

  view() {
    return {
      voiced: true,
      target: this.target,
      cents: this.cents,
      hold: this.confirmed ? 1 : Math.min(1, this.inTuneFor / this.options.inTuneSec),
      confirmed: this.confirmed,
      event: null,
    };
  }

  /** Updates `this.target`; returns true while another string is a candidate but not yet accepted. */
  chooseTarget(midi, time) {
    const o = this.options;
    const { strings } = this.tuning;

    if (!strings) {
      if (!this.target || Math.abs(midi - this.target.midi) * 100 > o.chromaticSwitchCents) {
        this.setTarget({ midi: Math.round(midi), index: null });
      }
      return false;
    }
    if (this.locked !== null) {
      if (!this.target) this.setTarget({ midi: strings[this.locked], index: this.locked });
      return false;
    }

    const distance = (i) => Math.abs(midi - strings[i]) * 100;
    let nearest = 0;
    for (let i = 1; i < strings.length; i++) if (distance(i) < distance(nearest)) nearest = i;

    if (distance(nearest) > o.maxStringDistanceCents) return this.target !== null;
    if (!this.target) {
      this.setTarget({ midi: strings[nearest], index: nearest });
      return false;
    }
    const current = this.target.index;
    if (nearest === current || distance(current) - distance(nearest) < o.switchMarginCents) {
      this.rivalSince = null;
      return false;
    }
    this.rivalSince ??= time;
    if (time - this.rivalSince < o.switchSec) return true;
    this.setTarget({ midi: strings[nearest], index: nearest });
    return false;
  }

  setTarget(target) {
    this.target = target;
    this.rivalSince = null;
    this.restartTimers();
  }

  /** Advances the in-tune and out-of-tune timers; returns an event when something completes. */
  judge(dt) {
    const o = this.options;
    const off = Math.abs(this.cents);
    const { index } = this.target;

    if (this.confirmed) {
      if (off > o.inTuneExitCents) this.restartTimers();
    } else if (off <= o.inTuneCents) {
      this.inTuneFor += dt;
      if (this.inTuneFor >= o.inTuneSec - 1e-9) {
        this.confirmed = true;
        if (index === null) return 'in-tune';
        const wasDone = this.done.has(index);
        this.done.add(index);
        return !wasDone && this.done.size === this.tuning.strings.length ? 'all-done' : 'in-tune';
      }
    } else {
      this.inTuneFor = 0;
    }

    this.offFor = off > o.uncheckCents ? this.offFor + dt : 0;
    if (this.offFor >= o.uncheckSec && this.done.delete(index)) return 'unchecked';
    return null;
  }
}

const idle = () => ({
  voiced: false, held: false, target: null, cents: null, hold: 0, confirmed: false, event: null,
});

/**
 * With a string locked we know what is being tuned, so its 12th-fret harmonic
 * (or a stray octave error) can be read as the string itself.
 */
function foldOctave(midi, target) {
  return Math.abs(midi - 12 - target) < Math.abs(midi - target) ? midi - 12 : midi;
}
