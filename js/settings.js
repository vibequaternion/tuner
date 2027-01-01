import { A4 } from './config.js';
import { TUNINGS } from './tunings.js';

const KEY = 'guitar-tuner';

/** Reads saved settings, dropping anything damaged or out of range. */
export function loadSettings(storage = safeStorage()) {
  let saved = {};
  try {
    saved = JSON.parse(storage?.getItem(KEY)) ?? {};
  } catch {
    // Corrupted or blocked storage: fall back to defaults.
  }
  return {
    tuningId: TUNINGS.some((t) => t.id === saved.tuningId) ? saved.tuningId : 'standard',
    a4: Number.isInteger(saved.a4) && saved.a4 >= A4.min && saved.a4 <= A4.max ? saved.a4 : A4.default,
    /** Only set once the user has picked a language; otherwise it follows the browser. */
    language: typeof saved.language === 'string' ? saved.language : null,
  };
}

export function saveSettings(settings, storage = safeStorage()) {
  try {
    storage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private mode or a full disk: the tuner still works, it just will not remember.
  }
}

function safeStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}
