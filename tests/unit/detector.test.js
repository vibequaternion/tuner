import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AUDIO } from '../../js/config.js';
import { detectPitch } from '../../js/detector.js';
import { TUNINGS, centsBetween, midiToFreq, noteName, noteOctave } from '../../js/tunings.js';
import { MISSING_FUNDAMENTAL, WEAK_FUNDAMENTAL, addNoise, pluck, random, rms } from '../synth.js';

const RATES = [44100, 48000];
const OFFSETS = [-45, -20, -5, 0, 5, 20, 45];
const TUNED = TUNINGS.filter((t) => t.strings);
const ALL_STRINGS = [...new Set(TUNED.flatMap((t) => t.strings))].sort((a, b) => a - b);

const windowLength = (rate) => Math.round(AUDIO.windowSec * rate);

/** Runs a signal through every rate and offset and returns the largest error in cents. */
function worstError(strings, makeSignal, { offsets = OFFSETS, seeds = 2 } = {}) {
  let worst = 0;
  for (const sampleRate of RATES) {
    for (const midi of strings) {
      for (const offset of offsets) {
        for (let seed = 1; seed <= seeds; seed++) {
          const freq = midiToFreq(midi) * 2 ** (offset / 1200);
          const signal = makeSignal({ freq, sampleRate, length: windowLength(sampleRate), seed });
          const found = detectPitch(signal, sampleRate);
          const name = `${noteName(midi)}${noteOctave(midi)} ${offset} cents at ${sampleRate} Hz`;
          assert.ok(found.freq, `${name}: nothing detected`);
          assert.ok(found.confidence > 0.9, `${name}: confidence ${found.confidence}`);
          const error = Math.abs(centsBetween(found.freq, freq));
          assert.ok(error < 100, `${name}: read as ${found.freq.toFixed(1)} Hz`);
          worst = Math.max(worst, error);
        }
      }
    }
  }
  return worst;
}

const withNoise = (signal, snrDb, seed) =>
  addNoise(signal, rms(signal) * 10 ** (-snrDb / 20), random(seed + 100));

describe('clean plucks', () => {
  for (const tuning of TUNED) {
    test(`${tuning.id}: every string within 1 cent`, () => {
      assert.ok(worstError(tuning.strings, pluck) <= 1);
    });
  }

  test('fast decay stays within 1 cent', () => {
    assert.ok(worstError(ALL_STRINGS, (o) => pluck({ ...o, decaySec: 0.3 })) <= 1);
  });

  test('the whole 60-1000 Hz range stays within 1 cent', () => {
    for (const sampleRate of RATES) {
      for (let freq = 61; freq < 995; freq *= 1.013) {
        const { freq: found } = detectPitch(pluck({ freq, sampleRate, length: windowLength(sampleRate) }), sampleRate);
        assert.ok(Math.abs(centsBetween(found, freq)) <= 1, `${freq} Hz read as ${found}`);
      }
    }
  });

  test('other sample rates work too', () => {
    for (const sampleRate of [16000, 22050, 32000, 88200, 96000]) {
      for (const midi of ALL_STRINGS) {
        const freq = midiToFreq(midi);
        const { freq: found } = detectPitch(pluck({ freq, sampleRate, length: windowLength(sampleRate) }), sampleRate);
        assert.ok(Math.abs(centsBetween(found, freq)) <= 1, `${freq} Hz at ${sampleRate} read as ${found}`);
      }
    }
  });
});

describe('octave errors', () => {
  test('fundamental 34 dB below the second harmonic', () => {
    assert.ok(worstError(ALL_STRINGS, (o) => pluck({ ...o, harmonics: WEAK_FUNDAMENTAL })) <= 1);
  });

  test('fundamental missing entirely', () => {
    assert.ok(worstError(ALL_STRINGS, (o) => pluck({ ...o, harmonics: MISSING_FUNDAMENTAL })) <= 1);
  });

  test('weak fundamental and weak odd harmonics', () => {
    const harmonics = [0.05, 1, 0.2, 0.5, 0.12, 0.2];
    assert.ok(worstError(ALL_STRINGS, (o) => pluck({ ...o, harmonics })) <= 1);
  });

  test('stiff strings with stretched overtones', () => {
    assert.ok(worstError(ALL_STRINGS, (o) => pluck({ ...o, inharmonicity: 1e-4 })) <= 2);
  });

  test('a string an octave below ringing along at -20 dB', () => {
    worstError(ALL_STRINGS, (o) => {
      const main = pluck(o);
      const other = pluck({ ...o, freq: o.freq / 2, gain: 0.03, seed: o.seed + 5 });
      return main.map((v, i) => v + other[i]);
    });
  });
});

describe('noise', () => {
  for (const [snr, limit] of [[20, 1], [10, 3], [3, 8]]) {
    test(`${snr} dB SNR: no octave errors, within ${limit} cents`, () => {
      assert.ok(worstError(ALL_STRINGS, (o) => withNoise(pluck(o), snr, o.seed)) <= limit);
    });
  }

  test('weak fundamental at 10 dB SNR', () => {
    const make = (o) => withNoise(pluck({ ...o, harmonics: WEAK_FUNDAMENTAL }), 10, o.seed);
    assert.ok(worstError(ALL_STRINGS, make) <= 3);
  });

  test('noise alone never looks confident', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const { confidence } = detectPitch(addNoise(new Float32Array(4096), 0.1, random(seed)), 48000);
      assert.ok(confidence < 0.8, `seed ${seed}: ${confidence}`);
    }
  });
});

describe('contract', () => {
  test('silence, a constant and a too short window give no pitch', () => {
    const none = { freq: null, confidence: 0 };
    assert.deepEqual(detectPitch(new Float32Array(4096), 48000), none);
    assert.deepEqual(detectPitch(new Float32Array(4096).fill(0.2), 48000), none);
    assert.deepEqual(detectPitch(new Float32Array(300), 48000), none);
  });

  test('notes above the range are rejected, not read an octave low', () => {
    for (const freq of [1100, 1500, 2000, 2500]) {
      const signal = pluck({ freq, sampleRate: 48000, length: 4096, harmonics: [1, 0.3] });
      assert.equal(detectPitch(signal, 48000).freq, null, `${freq} Hz`);
    }
  });

  test('a constant offset in the signal changes nothing', () => {
    const signal = pluck({ freq: 110, sampleRate: 48000, length: 4096 }).map((v) => v + 0.3);
    assert.ok(Math.abs(centsBetween(detectPitch(signal, 48000).freq, 110)) <= 1);
  });

  test('the input is left untouched and calls do not affect each other', () => {
    const signal = pluck({ freq: 110, sampleRate: 48000, length: 4096 });
    const copy = signal.slice();
    const first = detectPitch(signal, 48000);
    detectPitch(pluck({ freq: 330, sampleRate: 48000, length: 4096 }), 48000);
    assert.deepEqual(signal, copy);
    assert.deepEqual(detectPitch(signal, 48000), first);
  });
});
