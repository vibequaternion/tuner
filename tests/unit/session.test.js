import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TuningSession } from '../../js/session.js';
import { midiToFreq } from '../../js/tunings.js';

const STEP = 0.02;

/** Plays a steady pitch into the session and collects what comes out. */
function play(session, midi, seconds, { cents = 0, from = session.clock ?? 0 } = {}) {
  const out = [];
  const count = Math.round(seconds / STEP);
  for (let i = 0; i < count; i++) {
    const freq = midiToFreq(midi, session.a4) * 2 ** (cents / 1200);
    out.push(session.update({ voiced: true, held: false, freq }, from + i * STEP));
  }
  session.clock = from + count * STEP;
  return out;
}

const silence = (session) => session.update({ voiced: false, held: true, freq: null }, session.clock ?? 0);
const events = (views) => views.map((v) => v.event).filter(Boolean);

describe('string detection', () => {
  test('picks the nearest string and measures against it', () => {
    const view = play(new TuningSession(), 45, 0.1, { cents: -20 }).at(-1);
    assert.equal(view.target.index, 1);
    assert.ok(Math.abs(view.cents + 20) < 1e-6);
  });

  test('does not flip between strings around the midpoint', () => {
    const session = new TuningSession();
    play(session, 45, 0.2);
    // A2 and D3 are 500 cents apart: wander by 20 cents around the middle.
    for (let i = 0; i < 20; i++) {
      const [view] = play(session, 45, STEP, { cents: 250 + (i % 2 ? 20 : -20) });
      assert.equal(view.target.index, 1);
    }
  });

  test('switches after a short, steady change and holds the reading meanwhile', () => {
    const session = new TuningSession();
    play(session, 45, 0.2);
    const views = play(session, 55, 0.4);
    assert.equal(views.at(-1).target.index, 3);
    for (const v of views) assert.ok(Math.abs(v.cents) < 1, 'no flash of a wrong deviation');
  });

  test('a blip shorter than the switch time is ignored', () => {
    const session = new TuningSession();
    play(session, 45, 0.2);
    play(session, 55, 0.06);
    assert.equal(play(session, 45, 0.1).at(-1).target.index, 1);
  });

  test('after silence the next string is picked at once', () => {
    const session = new TuningSession();
    play(session, 45, 0.2);
    silence(session);
    assert.equal(play(session, 64, STEP)[0].target.index, 5);
  });

  test('pitches far from every string are ignored', () => {
    assert.equal(play(new TuningSession(), 79, 0.2).at(-1).voiced, false);
  });
});

describe('manual lock', () => {
  test('measures against the locked string only', () => {
    const session = new TuningSession();
    session.lock(0);
    const view = play(session, 43, 0.3).at(-1);
    assert.equal(view.target.index, 0);
    assert.ok(Math.abs(view.cents - 300) < 1e-6);
  });

  test('reads the 12th-fret harmonic as the string itself', () => {
    const session = new TuningSession();
    session.lock(0);
    assert.ok(Math.abs(play(session, 52, 0.1, { cents: -7 }).at(-1).cents + 7) < 1e-6);
  });

  test('without a lock an octave is never folded', () => {
    // B3 tuned down to A3 is two semitones flat, not an in-tune A2.
    const view = play(new TuningSession(), 57, 0.1).at(-1);
    assert.notEqual(view.target.index, 1);
    assert.ok(Math.abs(view.cents) > 150);
  });
});

describe('in tune', () => {
  test('needs 0.6 s within 3 cents', () => {
    const session = new TuningSession();
    assert.deepEqual(events(play(session, 40, 0.58, { cents: 2.9 })), []);
    assert.deepEqual(events(play(session, 40, 0.1, { cents: 2.9 })), ['in-tune']);
    assert.ok(session.done.has(0));
  });

  test('3.5 cents never counts', () => {
    assert.deepEqual(events(play(new TuningSession(), 40, 3, { cents: 3.5 })), []);
  });

  test('leaving the zone restarts the clock', () => {
    const session = new TuningSession();
    play(session, 40, 0.5);
    play(session, 40, STEP, { cents: 4 });
    assert.deepEqual(events(play(session, 40, 0.5)), []);
  });

  test('silence restarts the clock', () => {
    const session = new TuningSession();
    play(session, 40, 0.5);
    silence(session);
    assert.deepEqual(events(play(session, 40, 0.5)), []);
  });

  test('frozen readings do not count towards the time', () => {
    const session = new TuningSession();
    for (let i = 0; i < 100; i++) {
      const view = session.update({ voiced: true, held: true, freq: midiToFreq(40) }, i * STEP);
      assert.equal(view.event, null);
    }
  });

  test('a finished string loses its check only when clearly off for a while', () => {
    const session = new TuningSession();
    play(session, 40, 0.7);
    play(session, 40, 2, { cents: 7 });
    assert.ok(session.done.has(0));
    play(session, 40, 0.8, { cents: 15 });
    assert.ok(session.done.has(0));
    assert.deepEqual(events(play(session, 40, 0.5, { cents: 15 })), ['unchecked']);
    assert.ok(!session.done.has(0));
  });

  test('the sixth string completes the set, once', () => {
    const session = new TuningSession({ tuningId: 'openG' });
    const all = session.tuning.strings.flatMap((midi) => {
      silence(session);
      return events(play(session, midi, 0.8));
    });
    assert.deepEqual(all, [...Array(5).fill('in-tune'), 'all-done']);
    silence(session);
    assert.deepEqual(events(play(session, 38, 0.8)), ['in-tune']);
  });
});

test('A4 calibration shifts the target', () => {
  const session = new TuningSession({ a4: 430 });
  const view = session.update({ voiced: true, held: false, freq: 430 / 4 }, 0);
  assert.equal(view.target.index, 1);
  assert.ok(Math.abs(view.cents) < 1e-6);
});

test('changing the tuning or A4 clears the checks', () => {
  const session = new TuningSession();
  play(session, 40, 0.7);
  session.setA4(442);
  assert.equal(session.done.size, 0);
  play(session, 40, 0.7);
  session.setTuning('dropD');
  assert.equal(session.done.size, 0);
});

test('chromatic mode follows any note, with hysteresis', () => {
  const session = new TuningSession({ tuningId: 'chromatic' });
  assert.equal(play(session, 61, 0.1).at(-1).target.midi, 61);
  assert.equal(play(session, 61, 0.1, { cents: 55 }).at(-1).target.midi, 61);
  assert.equal(play(session, 61, 0.1, { cents: 65 }).at(-1).target.midi, 62);
  assert.deepEqual(events(play(session, 61, 0.7)), ['in-tune']);
});
