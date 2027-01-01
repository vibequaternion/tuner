import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AUDIO } from '../../js/config.js';
import { detectPitch } from '../../js/detector.js';
import { PitchTracker } from '../../js/tracker.js';
import { centsBetween } from '../../js/tunings.js';
import { addNoise, pluck, rms } from '../synth.js';

const RATE = 48000;
const HOP = 1024;
const STEP = HOP / RATE;

/** Feeds a whole recording through the detector and the tracker, as the app does. */
function track(signal) {
  const size = Math.round(AUDIO.windowSec * RATE);
  const tracker = new PitchTracker();
  const padded = new Float32Array(size + signal.length);
  padded.set(signal, size);
  const out = [];
  for (let end = size + HOP; end <= padded.length; end += HOP) {
    const time = (end - size) / RATE;
    const level = rms(padded.subarray(end - HOP, end));
    out.push({ time, ...tracker.push({ ...detectPitch(padded.subarray(end - size, end), RATE), level, time }) });
  }
  return out;
}

/** Feeds hand-written estimates. */
function feed(tracker, count, estimate, from = 0) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const time = from + i * STEP;
    out.push(tracker.push({ confidence: 0.99, level: 0.1, time, ...(typeof estimate === 'function' ? estimate(i) : estimate) }));
  }
  return out;
}

function recording(seconds, notes, noise = 0.0003) {
  const out = new Float32Array(seconds * RATE);
  for (const { at, freq, ...rest } of notes) {
    const start = Math.round(at * RATE);
    const note = pluck({ freq, sampleRate: RATE, length: out.length - start, ...rest });
    note.forEach((v, i) => { out[start + i] += v; });
  }
  return addNoise(out, noise);
}

test('a pluck appears quickly and is accurate from the first reading', () => {
  const frames = track(recording(2, [{ at: 0.5, freq: 82.41 }]));
  const first = frames.find((f) => f.voiced);
  assert.ok(first.time - 0.5 > 0.05, `appeared after ${first.time - 0.5} s`);
  assert.ok(first.time - 0.5 < 0.25, `appeared after ${first.time - 0.5} s`);
  for (const f of frames.filter((x) => x.voiced)) {
    assert.ok(Math.abs(centsBetween(f.freq, 82.41)) < 2, `${f.time}: ${f.freq}`);
  }
});

test('a second pluck of the same string does not move the reading', () => {
  const frames = track(recording(3, [{ at: 0.2, freq: 110 }, { at: 1.5, freq: 110, seed: 4, gain: 0.5 }]));
  const voiced = frames.filter((f) => f.voiced);
  assert.ok(voiced.at(-1).time - voiced[0].time > 2, 'the note must not be interrupted');
  for (const f of voiced) assert.ok(Math.abs(centsBetween(f.freq, 110)) < 3, `${f.time}: ${f.freq}`);
});

test('moving to another string jumps without passing through other notes', () => {
  const frames = track(recording(2.5, [
    { at: 0.2, freq: 110, decaySec: 0.4 },
    { at: 1.3, freq: 196, gain: 0.5 },
  ]));
  for (const f of frames.filter((x) => x.voiced)) {
    const error = Math.min(...[110, 196].map((target) => Math.abs(centsBetween(f.freq, target))));
    assert.ok(error < 5, `${f.time}: ${f.freq}`);
  }
  assert.ok(Math.abs(centsBetween(frames.at(-1).freq, 196)) < 1);
});

test('room noise stays silent', () => {
  for (const level of [0.0005, 0.005, 0.05]) {
    assert.ok(track(recording(3, [], level)).every((f) => !f.voiced), `noise ${level}`);
  }
});

test('the note ends once the sound is gone', () => {
  const frames = track(recording(3, [{ at: 0.2, freq: 110, decaySec: 0.12 }]));
  assert.ok(frames.some((f) => f.voiced));
  assert.ok(!frames.at(-1).voiced);
});

describe('filtering', () => {
  test('single octave outliers leave no trace', () => {
    const tracker = new PitchTracker();
    const out = feed(tracker, 60, (i) => ({ freq: i % 7 === 5 ? 164.8 : 82.4 }));
    for (const f of out.filter((x) => x.voiced)) assert.ok(Math.abs(centsBetween(f.freq, 82.4)) < 1);
  });

  test('follows a peg being turned at 40 cents per second with little lag', () => {
    const tracker = new PitchTracker();
    const at = (i) => 110 * 2 ** ((i * STEP * 40) / 1200);
    const out = feed(tracker, 90, (i) => ({ freq: at(i) }));
    assert.ok(Math.abs(centsBetween(out.at(-1).freq, at(89))) < 7);
  });

  test('random wobble of a few cents is damped at least twofold', () => {
    const tracker = new PitchTracker();
    const wobble = (i) => 4 * Math.sin(i * 2.4);
    const out = feed(tracker, 200, (i) => ({ freq: 110 * 2 ** (wobble(i) / 1200) })).slice(50);
    for (const f of out) assert.ok(Math.abs(centsBetween(f.freq, 110)) < 2);
  });

  test('a short dropout is bridged, a long one ends the note', () => {
    const tracker = new PitchTracker();
    feed(tracker, 20, { freq: 110 });
    const gap = feed(tracker, 5, { freq: null, confidence: 0 }, 20 * STEP);
    assert.ok(gap.every((f) => f.voiced && f.held));
    assert.ok(!feed(tracker, 5, { freq: null, confidence: 0 }, 25 * STEP).at(-1).voiced);
  });

  test('a steady quiet hum is treated as background', () => {
    const tracker = new PitchTracker();
    const hum = feed(tracker, 1000, { freq: 100, level: 10 ** (-58 / 20) });
    assert.ok(!hum.at(-1).voiced);
  });

  test('a steady loud tone never fades out', () => {
    const tracker = new PitchTracker();
    assert.ok(feed(tracker, 5000, { freq: 440, level: 0.02 }).at(-1).voiced);
  });
});
