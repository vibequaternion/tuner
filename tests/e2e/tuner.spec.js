import { test as base, expect } from '@playwright/test';
import { getTuning, midiToFreq } from '../../js/tunings.js';
import { WEAK_FUNDAMENTAL } from '../synth.js';
import { bend, concat, launchDenied, launchWithSound, silence } from './browser.js';

/** `listen(samples, options)` opens the tuner with that sound in the microphone and presses Start. */
const test = base.extend({
  listen: async ({ baseURL }, use) => {
    const opened = [];
    await use(async (samples, { path = '', press = true, settings, ...options } = {}) => {
      const session = await launchWithSound(samples);
      opened.push(session);
      const context = await session.browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', ...options });
      const page = await context.newPage();
      page.problems = [];
      page.on('pageerror', (error) => page.problems.push(String(error)));
      page.on('response', (r) => { if (r.status() >= 400) page.problems.push(`${r.status()} ${r.url()}`); });
      await page.addInitScript((saved) => {
        window.vibrations = [];
        navigator.vibrate = (pattern) => window.vibrations.push(pattern);
        const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        window.micRequests = [];
        navigator.mediaDevices.getUserMedia = (constraints) => {
          window.micRequests.push(constraints);
          return original(constraints);
        };
        if (saved && !localStorage.length) localStorage.setItem('guitar-tuner', JSON.stringify(saved));
      }, settings);
      await page.goto(new URL(path, baseURL).href);
      if (press) await page.locator('#start').click();
      return page;
    });
    for (const session of opened) await session.close();
  },
});

const steady = (midi, cents = 0, extra = {}) =>
  concat(bend({ freq: midiToFreq(midi), seconds: 20, cents: () => cents, decaySec: 30, ...extra }));

const body = (page) => page.locator('body');

async function expectCents(page, expected, tolerance = 1) {
  await expect(async () => {
    const shown = Number((await page.locator('#cents').textContent()).replace('−', '-'));
    expect(Math.abs(shown - expected)).toBeLessThanOrEqual(tolerance);
  }).toPass({ timeout: 8000 });
}

test('flat low E: note, cents, frequency and direction', async ({ listen }) => {
  const page = await listen(steady(40, -20));
  await expect(page.locator('#note')).toHaveText('E');
  await expectCents(page, -20);
  await expect(page.locator('#octave')).toHaveText('2');
  await expect(page.locator('#string')).toHaveText('6th string');
  await expect(page.locator('#freq')).toHaveText('81.5 Hz');
  await expect(page.locator('#direction')).toHaveText('Tune up');
  await expect(body(page)).toHaveAttribute('data-tone', 'flat');
  await page.waitForTimeout(1000);
  await expect(page.locator('.peg[data-done="true"]')).toHaveCount(0);
  const [request] = await page.evaluate(() => window.micRequests);
  expect(request.audio).toEqual({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
  expect(page.problems).toEqual([]);
});

test('low E with a weak fundamental, as a phone hears it', async ({ listen }) => {
  const page = await listen(steady(40, 12, { harmonics: WEAK_FUNDAMENTAL }));
  await expect(page.locator('#octave')).toHaveText('2');
  await expectCents(page, 12);
  await expect(page.locator('#direction')).toHaveText('Tune down');
});

test('a string in tune is confirmed with a check and a vibration', async ({ listen }) => {
  const page = await listen(steady(45));
  await expect(page.locator('#direction')).toHaveText('In tune');
  await expect(body(page)).toHaveAttribute('data-tone', 'ok');
  await expect(page.locator('.peg').nth(1)).toHaveAttribute('data-done', 'true');
  await expect(page.locator('#announcer')).toHaveText('5th string, A: in tune');
  expect(await page.evaluate(() => window.vibrations)).toEqual([70]);
  await page.locator('#clear').click();
  await expect(page.locator('.peg').nth(1)).toHaveAttribute('data-done', 'false');
});

test('turning the peg from flat to in tune', async ({ listen }) => {
  const sound = bend({ freq: midiToFreq(55), seconds: 20, decaySec: 30, cents: (t) => Math.min(0, -40 + Math.max(0, t - 2) * 20) });
  const page = await listen(concat(sound));
  await expect(page.locator('#direction')).toHaveText('Tune up');
  await expect(page.locator('#direction')).toHaveText('In tune', { timeout: 10_000 });
  await expectCents(page, 0);
});

test('all six strings lead to the celebration', async ({ listen }) => {
  const notes = getTuning('standard').strings
    .flatMap((midi) => [bend({ freq: midiToFreq(midi), seconds: 1.5, decaySec: 1 }), silence(0.4)]);
  const page = await listen(concat(silence(0.5), ...notes));
  await expect(page.locator('#celebration')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.peg[data-done="true"]')).toHaveCount(6);
  expect((await page.evaluate(() => window.vibrations)).at(-1)).toEqual([80, 60, 80, 60, 220]);
  await page.locator('#celebration-close').click();
  await expect(page.locator('#celebration')).toBeHidden();
});

test('locking a string keeps it as the target', async ({ listen }) => {
  const page = await listen(steady(45));
  await expect(page.locator('#note')).toHaveText('A');
  await page.locator('.peg').nth(2).click();
  await expect(page.locator('#note')).toHaveText('D');
  await expectCents(page, -500);
  await expect(page.locator('#hint')).toContainText('D only');
  await page.locator('.peg').nth(2).click();
  await expect(page.locator('#note')).toHaveText('A');
});

test('tuning, A4 and language survive a reload', async ({ listen }) => {
  const page = await listen(steady(45), { press: false });
  await page.locator('#tuning').selectOption('dadgad');
  await page.locator('#language button[lang="ru"]').click();
  await page.locator('#start').click();
  await page.locator('#a4-raise').click();
  await page.locator('#a4-raise').click();
  await expect(page.locator('#a4')).toHaveText('A = 442 Гц');
  await expect(page.locator('.peg')).toHaveText(['D', 'A', 'D', 'G', 'A', 'D']);
  await expectCents(page, -8);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.locator('#tuning')).toHaveValue('dadgad');
  await page.locator('#start').click();
  await expect(page.locator('#a4')).toHaveText('A = 442 Гц');
});

test('chromatic mode names any note', async ({ listen }) => {
  const page = await listen(steady(61, 15), { settings: { tuningId: 'chromatic', a4: 440 } });
  await expect(page.locator('#note')).toHaveText('C♯');
  await expectCents(page, 15);
  await expect(page.locator('#pegs')).toBeHidden();
  await expect(page.locator('#scale li[data-active="true"]')).toHaveText('C♯');
});

test('silence asks for a string', async ({ listen }) => {
  const page = await listen(concat(silence(10)));
  await expect(page.locator('#direction')).toHaveText('Play a string');
  await expect(page.locator('#cents')).toHaveText('');
});

test('digital silence suggests a muted mic', async ({ listen }) => {
  const page = await listen(silence(20));
  await expect(page.locator('#hint')).toContainText('isn’t muted', { timeout: 12_000 });
});

test('switching the language while tuning does not interrupt the mic', async ({ listen }) => {
  const page = await listen(steady(40, -20));
  await expect(page.locator('#direction')).toHaveText('Tune up');
  await page.locator('#language button[lang="ru"]').click();
  await expect(page.locator('#direction')).toHaveText('Подтяни');
  await expect(page.locator('#freq')).toHaveText('81,5 Гц');
  await expect(page.locator('#string')).toHaveText('6-я струна');
  await expect(page.locator('#note')).toHaveText('E');
  await expect(page).toHaveTitle('Гитарный тюнер');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /колок/);
  await expect(page.locator('.peg').first()).toHaveAttribute('aria-label', /6-я струна/);
  await expectCents(page, -20);
  expect(await page.evaluate(() => window.micRequests.length)).toBe(1);
  await page.locator('#language button[lang="en"]').click();
  await expect(page.locator('#direction')).toHaveText('Tune up');
});

for (const [locale, title] of [['ru-RU', 'Гитарный тюнер'], ['en-GB', 'Guitar Tuner'], ['de-DE', 'Guitar Tuner']]) {
  test(`first visit with ${locale}`, async ({ browser, baseURL }) => {
    const page = await browser.newPage({ locale });
    await page.goto(baseURL);
    await expect(page).toHaveTitle(title);
  });
}

test('denied microphone, then retry', async ({ baseURL }) => {
  const browser = await launchDenied();
  const page = await browser.newPage({ locale: 'ru-RU' });
  await page.goto(baseURL);
  await page.locator('#start').click();
  await expect(page.locator('#message-title')).toHaveText('Нет доступа к микрофону');
  await expect(page.locator('#start')).toHaveText('Попробовать снова');
  await expect(page.locator('#start')).toBeEnabled();
  await page.locator('#language button[lang="en"]').click();
  await expect(page.locator('#message-title')).toHaveText('The mic is blocked');
  await browser.close();
});

for (const [name, text] of [['NotFoundError', 'No mic found'], ['NotReadableError', 'The mic is busy']]) {
  test(`${name} has its own message`, async ({ page }) => {
    await page.addInitScript((error) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', error));
    }, name);
    await page.goto('');
    await page.locator('#start').click();
    await expect(page.locator('#message-title')).toHaveText(text);
  });
}

test('a browser without AudioWorklet is told so', async ({ page }) => {
  await page.addInitScript(() => { delete window.AudioWorkletNode; });
  await page.goto('');
  await page.locator('#start').click();
  await expect(page.locator('#message-title')).toHaveText('This browser can’t do it');
  await expect(page.locator('#start')).toBeHidden();
});

for (const path of ['/guitar-tuner/', '/']) {
  test(`works from ${path} and stays on its own origin`, async ({ listen, baseURL }) => {
    const page = await listen(steady(59, 8), { path, press: false });
    const outside = [];
    const { origin } = new URL(baseURL);
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.protocol.startsWith('http') && (url.origin !== origin || !url.pathname.startsWith(path))) outside.push(r.url());
    });
    await page.reload();
    await page.locator('#start').click();
    await expect(page.locator('#note')).toHaveText('B');
    await expectCents(page, 8);
    expect(outside).toEqual([]);
    expect(page.problems).toEqual([]);
  });
}
