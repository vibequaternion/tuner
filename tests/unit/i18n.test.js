import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { detectLanguage, formatNumber, plural, setLanguage, t } from '../../js/i18n.js';
import { LOCALES } from '../../js/locales/index.js';
import { loadSettings, saveSettings } from '../../js/settings.js';

const placeholders = (text) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const source = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8');

test('all dictionaries have the same keys and placeholders', () => {
  for (const [code, dictionary] of Object.entries(LOCALES)) {
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(LOCALES.en).sort(), code);
    for (const [key, value] of Object.entries(dictionary)) {
      assert.equal(typeof value, typeof LOCALES.en[key], `${code} ${key}`);
      if (typeof value === 'string') {
        assert.ok(value.trim(), `${code} ${key} is empty`);
        assert.deepEqual(placeholders(value), placeholders(LOCALES.en[key]), `${code} ${key}`);
      } else {
        for (const form of new Intl.PluralRules(code).resolvedOptions().pluralCategories) {
          assert.ok(value[form], `${code} ${key} lacks "${form}"`);
        }
      }
    }
  }
});

test('every dictionary file is registered', async () => {
  const files = await readdir(new URL('../../js/locales/', import.meta.url));
  const codes = files.filter((f) => f !== 'index.js').map((f) => f.replace('.js', ''));
  assert.deepEqual(codes.sort(), Object.keys(LOCALES).sort());
});

test('every key used in markup and code exists', async () => {
  const html = await source('index.html');
  const keys = [...html.matchAll(/data-i18n(?:-\w+)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 5);
  for (const file of (await readdir(new URL('../../js/', import.meta.url))).filter((f) => f.endsWith('.js'))) {
    keys.push(...[...(await source(`js/${file}`)).matchAll(/\b(?:t|plural)\('([^']+)'/g)].map((m) => m[1]));
  }
  for (const key of keys) assert.ok(key in LOCALES.en, key);
});

test('no user-facing text in markup or logic', async () => {
  const html = (await source('index.html'))
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/g, '');
  assert.doesNotMatch(html.replace(/<[^>]+>/g, ' '), /\p{L}{2,}/u);
  assert.doesNotMatch(html, /(aria-label|title|alt|placeholder)="/);
  for (const file of (await readdir(new URL('../../js/', import.meta.url))).filter((f) => f.endsWith('.js'))) {
    assert.doesNotMatch(await source(`js/${file}`), /[а-яё]/i, file);
  }
});

test('language follows the first browser preference', () => {
  assert.equal(detectLanguage('ru'), 'ru');
  assert.equal(detectLanguage('ru-RU'), 'ru');
  assert.equal(detectLanguage('RU-by'), 'ru');
  assert.equal(detectLanguage('en-GB'), 'en');
  assert.equal(detectLanguage('de-DE'), 'en');
  assert.equal(detectLanguage(undefined), 'en');
});

test('numbers and plurals follow the language', () => {
  const signed = { signDisplay: 'exceptZero', maximumFractionDigits: 0 };
  setLanguage('ru');
  assert.equal(formatNumber(82.4, { minimumFractionDigits: 1 }), '82,4');
  assert.equal(formatNumber(-12, signed), '−12');
  assert.deepEqual([1, 2, 5, 11, 21, -3].map((n) => plural('unit.cents', n)),
    ['цент', 'цента', 'центов', 'центов', 'цент', 'цента']);
  assert.equal(t('direction.up'), 'Подтяни');
  assert.equal(t('direction.down'), 'Ослабь');
  setLanguage('en');
  assert.equal(formatNumber(82.4, { minimumFractionDigits: 1 }), '82.4');
  assert.equal(formatNumber(12, signed), '+12');
  assert.deepEqual([1, 2, 0].map((n) => plural('unit.cents', n)), ['cent', 'cents', 'cents']);
});

test('settings survive a round trip and reject rubbish', () => {
  const memory = new Map();
  const storage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) };
  const defaults = { tuningId: 'standard', a4: 440, language: null };
  assert.deepEqual(loadSettings(storage), defaults);
  const saved = { tuningId: 'openG', a4: 432, language: 'ru' };
  saveSettings(saved, storage);
  assert.deepEqual(loadSettings(storage), saved);
  for (const bad of ['{', 'null', '{"tuningId":"x","a4":900,"language":5}']) {
    storage.setItem('guitar-tuner', bad);
    assert.deepEqual(loadSettings(storage), defaults);
  }
});
