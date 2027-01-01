import { MicInput } from './audio.js';
import { Celebration } from './celebration.js';
import { A4, SESSION, VIEW } from './config.js';
import { Graph, demoCents } from './graph.js';
import { Headstock } from './headstock.js';
import {
  detectLanguage, formatNumber, getLanguage, onLanguageChange, plural, setLanguage, t, translateDocument,
} from './i18n.js';
import { LOCALES } from './locales/index.js';
import { palette, toneAt } from './palette.js';
import { TuningSession } from './session.js';
import { loadSettings, saveSettings } from './settings.js';
import { PitchTracker } from './tracker.js';
import { TUNINGS, noteName, noteOctave } from './tunings.js';

const $ = (id) => document.getElementById(id);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const ARROWS = {
  up: 'M12 21V4M4 12l8-8 8 8',
  down: 'M12 3v17M4 12l8 8 8-8',
  check: 'M3 13l6 6L21 5',
};

const settings = loadSettings();
const tracker = new PitchTracker();
const session = new TuningSession({ tuningId: settings.tuningId, a4: settings.a4 });
const graph = new Graph($('graph'));
const headstock = new Headstock($('strings'), { still });
const celebration = new Celebration($('celebration'), { still });
const mic = new MicInput(onEstimate, (error) => showError(error.code));

const NO_READING = { voiced: false, target: null, cents: null, hold: 0, confirmed: false };

/** Everything the screen is drawn from. */
const ui = {
  state: 'intro',
  errorCode: null,
  starting: false,
  view: NO_READING,
  freq: null,
  /** The last reading, kept on screen for a moment after the sound ends. */
  shown: null,
  shownAt: -Infinity,
  tone: 'idle',
  /** Eased position of the point; null while there is no sound. */
  point: null,
  pointTarget: null,
  loudness: 0,
  loudnessGoal: 0,
  pulse: 0,
  silentSince: null,
  muted: false,
};

// ---------------------------------------------------------------- sound

function onEstimate(estimate) {
  const reading = tracker.push(estimate);
  const view = session.update(reading, estimate.time);
  ui.view = view;
  ui.loudnessGoal = view.voiced ? clamp01((reading.levelDb + 60) / 42) : 0;
  watchForMutedMic(reading.levelDb, estimate.time);

  if (view.voiced) {
    ui.freq = reading.freq;
    ui.shown = view;
    ui.shownAt = performance.now() / 1000;
  }
  if (view.event === 'in-tune' || view.event === 'all-done') celebrateString(view);
  if (view.event === 'all-done') {
    navigator.vibrate?.([80, 60, 80, 60, 220]);
    announce(t('celebration.title'));
    celebration.open();
  }
  if (view.event) renderControls();
}

function celebrateString(view) {
  ui.pulse = 1;
  if (view.event === 'in-tune') navigator.vibrate?.(70);
  const { midi, index } = view.target;
  const note = name(midi);
  announce(index === null
    ? `${note}. ${t('direction.inTune')}`
    : t('announce.stringDone', { string: t(`string.${6 - index}`), note }));
}

function watchForMutedMic(levelDb, time) {
  if (levelDb > VIEW.mutedDb) ui.silentSince = null;
  else ui.silentSince ??= time;
  const muted = ui.silentSince !== null && time - ui.silentSince > VIEW.mutedSec;
  if (muted !== ui.muted) {
    ui.muted = muted;
    renderControls();
  }
}

async function start() {
  if (ui.starting) return;
  ui.starting = true;
  renderMessage();
  try {
    await mic.start();
    tracker.reset();
    session.forgetNote();
    Object.assign(ui, { view: NO_READING, shown: null, point: null, silentSince: null, muted: false });
    graph.clear();
    setState('listening');
    keepAwake();
  } catch (error) {
    showError(error.code);
  } finally {
    ui.starting = false;
    renderMessage();
  }
}

function showError(code) {
  ui.errorCode = code;
  ui.view = NO_READING;
  ui.point = null;
  graph.clear();
  setState('error');
  wakeLock?.release().catch(() => {});
  announce(`${t(`error.${code}.title`)}. ${t(`error.${code}.text`)}`);
}

let wakeLock = null;
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    // Denied or low battery: the screen may dim, nothing else changes.
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden || ui.state !== 'listening') return;
  mic.resume();
  keepAwake();
});
// iOS can leave audio interrupted after a call; any touch brings it back.
document.addEventListener('pointerdown', () => { if (ui.state === 'listening') mic.resume(); });

// ---------------------------------------------------------------- text

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function setData(element, key, value) {
  const text = String(value);
  if (element.dataset[key] !== text) element.dataset[key] = text;
}

const name = (midi) => noteName(midi, session.tuning.flats);
const announce = (text) => setText($('announcer'), text);

function setState(state) {
  ui.state = state;
  setData(document.body, 'state', state);
  setData(document.body, 'tone', 'idle');
  renderMessage();
  renderControls();
}

function renderMessage() {
  const failed = ui.state === 'error';
  const prefix = failed ? `error.${ui.errorCode}` : 'intro';
  setText($('message-title'), t(`${prefix}.title`));
  setText($('message-text'), t(`${prefix}.text`));
  const action = failed ? 'error.retry' : 'intro.start';
  setText($('start'), t(ui.starting ? 'intro.starting' : action));
  $('start').disabled = ui.starting;
  $('start').hidden = failed && ['unsupported', 'insecure'].includes(ui.errorCode);
  $('privacy').hidden = failed;
}

/** Tuning, pegs, A4 and hints: everything that changes rarely. */
function renderControls() {
  const { strings } = session.tuning;
  $('tuning').value = session.tuning.id;

  $('pegs').hidden = $('strings').hidden = !strings;
  $('scale').hidden = Boolean(strings);
  strings?.forEach((midi, i) => {
    const peg = $('pegs').children[i];
    const locked = session.locked === i;
    const done = session.done.has(i);
    const label = t(locked ? 'strings.pegLocked' : 'strings.peg', { string: t(`string.${6 - i}`), note: name(midi) });
    setText(peg, name(midi));
    peg.setAttribute('aria-pressed', locked);
    peg.setAttribute('aria-label', done ? t('strings.pegDone', { label }) : label);
    setData(peg, 'done', done);
  });

  setText($('a4'), t('a4.value', { value: formatNumber(session.a4) }));
  $('a4-lower').disabled = session.a4 <= A4.min;
  $('a4-raise').disabled = session.a4 >= A4.max;

  let hint = t('hint.auto');
  if (!strings) hint = t('hint.chromatic');
  else if (session.locked !== null) hint = t('hint.locked', { note: name(strings[session.locked]) });
  if (ui.muted) hint = t('hint.muted');
  const showClear = session.done.size > 0 && session.locked === null && !ui.muted;
  setText($('hint'), showClear ? '' : hint);
  $('clear').hidden = !showClear;
}

function toneOf(view, previous) {
  if (!view?.voiced) return 'idle';
  if (view.confirmed) return 'ok';
  // A little slack on the way out, so the words do not flicker at the 3-cent edge.
  const limit = SESSION.inTuneCents + (previous === 'near' || previous === 'ok' ? 1 : 0);
  if (Math.abs(view.cents) <= limit) return 'near';
  return view.cents < 0 ? 'flat' : 'sharp';
}

const DIRECTIONS = {
  flat: ['direction.up', 'up'],
  sharp: ['direction.down', 'down'],
  near: ['direction.hold', null],
  ok: ['direction.inTune', 'check'],
};

/** The big figures. Runs every frame but touches the page only when something changed. */
function renderReadout(time) {
  const { view } = ui;
  const lingering = !view.voiced && ui.shown && time - ui.shownAt < VIEW.lingerSec;
  const shown = view.voiced ? view : lingering ? ui.shown : null;
  ui.tone = toneOf(shown, ui.tone);
  setData(document.body, 'tone', ui.tone);
  setData(document.body, 'fresh', view.voiced);

  const { strings } = session.tuning;
  const lockedMidi = session.locked === null ? null : strings[session.locked];
  const midi = shown?.target.midi ?? lockedMidi;
  const index = shown ? shown.target.index : session.locked;
  setData(document.body, 'empty', midi === null);
  if (midi !== null) setText($('note'), name(midi));
  setText($('octave'), midi === null ? '' : String(noteOctave(midi)));
  setText($('string'), index === null ? '' : t(`string.${6 - index}`));
  setText($('freq'), shown ? t('unit.hertz', { value: formatNumber(ui.freq, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : '');

  renderCents(shown?.cents ?? null);

  let key = 'direction.play';
  let arrow = null;
  if (shown) [key, arrow] = DIRECTIONS[ui.tone];
  else if (lockedMidi !== null) key = 'direction.playLocked';
  else if (!strings) key = 'direction.playNote';
  setText($('direction'), t(key, { note: lockedMidi === null ? '' : name(lockedMidi) }));
  const svg = $('arrow');
  if (svg.dataset.shape !== (arrow ?? undefined)) {
    if (arrow) {
      svg.dataset.shape = arrow;
      svg.firstElementChild.setAttribute('d', ARROWS[arrow]);
    } else {
      delete svg.dataset.shape;
    }
  }

  const active = view.voiced ? view.target : null;
  for (let i = 0; i < 6; i++) setData($('pegs').children[i], 'active', active?.index === i);
  for (let i = 0; i < 12; i++) setData($('scale').children[i], 'active', !strings && midi !== null && midi % 12 === i);
}

let centsShown = null;
function renderCents(cents) {
  // Move to a new whole number only when clearly past it, so the digit does not flutter.
  if (cents === null) centsShown = null;
  else if (centsShown === null || Math.abs(cents - centsShown) > 0.7) centsShown = Math.round(cents);
  setText($('cents'), centsShown === null ? '' : formatNumber(centsShown, { signDisplay: 'exceptZero' }));
  setData($('cents'), 'long', Math.abs(centsShown) > 99);
  setText($('cents-unit'), centsShown === null ? '' : plural('unit.cents', centsShown));
}

// ---------------------------------------------------------------- frames

let lastFrame = 0;
function frame(now) {
  const time = now / 1000;
  const dt = Math.min(0.1, Math.max(0, time - lastFrame));
  lastFrame = time;
  ui.pulse = Math.max(0, ui.pulse - dt / 0.8);
  ui.loudness += (ui.loudnessGoal - ui.loudness) * (1 - Math.exp(-dt / 0.06));

  if (ui.state === 'listening') {
    movePoint(dt, time);
    renderReadout(time);
    graph.draw(time, { cents: ui.point, hold: ui.view.hold, confirmed: ui.view.confirmed, pulse: still ? 0 : ui.pulse });
    headstock.draw(time, {
      active: ui.view.voiced ? ui.view.target.index : null,
      loudness: ui.loudness,
      color: ui.view.voiced ? toneAt(ui.view.cents).color : palette.muted,
      done: session.done,
    });
  } else {
    drawDemo(time);
  }
  requestAnimationFrame(frame);
}

function movePoint(dt, time) {
  const { view } = ui;
  if (!view.voiced) {
    ui.point = null;
    graph.push(time, null);
    return;
  }
  if (ui.point === null || ui.pointTarget !== view.target.midi) {
    // A new note starts a new line instead of a slash across the graph.
    graph.push(time, null);
    ui.point = view.cents;
    ui.pointTarget = view.target.midi;
  } else {
    ui.point += (view.cents - ui.point) * (1 - Math.exp(-dt / VIEW.pointTauSec));
  }
  graph.push(time, ui.point);
}

/** The start screen shows a sample trace; error screens show an empty graph. */
function drawDemo(time) {
  const quiet = { cents: null, hold: 0, confirmed: false, pulse: 0 };
  if (ui.state === 'error') {
    graph.draw(still ? 0 : time, quiet);
    return;
  }
  const clock = still ? 8.4 : time + 6;
  if (graph.points.length === 0) {
    for (let back = VIEW.historySec; back > 0; back -= 1 / 60) graph.push(clock - back, demoCents(clock - back));
  }
  const cents = demoCents(clock);
  if (!still) graph.push(clock, cents);
  graph.draw(clock, { ...quiet, cents });
}

// ---------------------------------------------------------------- controls

function save() {
  saveSettings(settings);
}

function buildControls() {
  for (const { id } of TUNINGS) $('tuning').append(new Option('', id));
  for (let i = 0; i < 6; i++) {
    const peg = document.createElement('button');
    peg.type = 'button';
    peg.className = 'peg';
    peg.addEventListener('click', () => {
      session.lock(session.locked === i ? null : i);
      ui.shown = null;
      ui.view = NO_READING;
      renderControls();
    });
    $('pegs').append(peg);
  }
  for (let i = 0; i < 12; i++) {
    const item = document.createElement('li');
    item.textContent = noteName(i);
    $('scale').append(item);
  }
  for (const [code, dictionary] of Object.entries(LOCALES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.lang = code;
    button.textContent = dictionary['language.short'];
    button.setAttribute('aria-label', dictionary['language.name']);
    button.addEventListener('click', () => {
      settings.language = code;
      save();
      setLanguage(code);
    });
    $('language').append(button);
  }

  $('start').addEventListener('click', start);
  $('clear').addEventListener('click', () => {
    session.clearChecks();
    renderControls();
  });
  $('tuning').addEventListener('change', ({ target }) => {
    settings.tuningId = target.value;
    save();
    session.setTuning(target.value);
    ui.shown = null;
    ui.view = NO_READING;
    renderControls();
  });
  for (const [id, step] of [['a4-lower', -1], ['a4-raise', 1]]) {
    $(id).addEventListener('click', () => {
      settings.a4 = Math.min(A4.max, Math.max(A4.min, session.a4 + step));
      save();
      session.setA4(settings.a4);
      renderControls();
    });
  }
}

function renderLanguage() {
  translateDocument();
  for (const button of $('language').children) button.setAttribute('aria-pressed', button.lang === getLanguage());
  for (const option of $('tuning').options) option.textContent = t(`tuning.${option.value}`);
  renderMessage();
  renderControls();
  graph.refresh();
}

buildControls();
onLanguageChange(renderLanguage);
setLanguage(settings.language ?? detectLanguage());
// Canvas text is not redrawn by itself once the font arrives.
document.fonts.load('600 17px "Sofia Sans Condensed"', '0').then(() => graph.refresh());
requestAnimationFrame(frame);
