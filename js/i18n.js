import { FALLBACK, LOCALES } from './locales/index.js';

let current = FALLBACK;
const listeners = new Set();

/** The browser's first preferred language if we have it, otherwise English. */
export function detectLanguage(preferred = navigator.languages?.[0] ?? navigator.language) {
  const code = String(preferred ?? '').toLowerCase().split('-')[0];
  return code in LOCALES ? code : FALLBACK;
}

export const getLanguage = () => current;

export function setLanguage(code) {
  current = code in LOCALES ? code : FALLBACK;
  for (const listener of listeners) listener(current);
}

export const onLanguageChange = (listener) => listeners.add(listener);

export function t(key, params = {}) {
  return fill(LOCALES[current][key], params);
}

/** Picks the word form that goes with a number: 1 cent, 2 cents. */
export function plural(key, count) {
  const forms = LOCALES[current][key];
  return forms[new Intl.PluralRules(current).select(Math.abs(count))];
}

export function formatNumber(value, options) {
  // A real minus sign is as wide as the plus, so the figure does not shift.
  return new Intl.NumberFormat(current, options).format(value).replace('-', '−');
}

/** Fills every element marked with data-i18n (text), data-i18n-label or data-i18n-content. */
export function translateDocument(root = document) {
  root.documentElement.lang = current;
  const apply = (attribute, write) => {
    for (const el of root.querySelectorAll(`[${attribute}]`)) write(el, t(el.getAttribute(attribute)));
  };
  apply('data-i18n', (el, text) => { el.textContent = text; });
  apply('data-i18n-label', (el, text) => el.setAttribute('aria-label', text));
  apply('data-i18n-content', (el, text) => el.setAttribute('content', text));
}

const fill = (text, params) => text.replace(/\{(\w+)\}/g, (_, name) => params[name]);
