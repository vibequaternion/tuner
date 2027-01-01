// Takes screenshots of every important state into screenshots/. Needs no running server.
// To redo only some of them: node tools/screenshots.mjs flat denied
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { getTuning, midiToFreq } from '../js/tunings.js';
import { bend, concat, launchDenied, launchWithSound, silence } from '../tests/e2e/browser.js';

const wanted = process.argv.slice(2);
const PORT = 8124;
const URL_ = `http://127.0.0.1:${PORT}/guitar-tuner/`;
const OUT = fileURLToPath(new URL('../screenshots/', import.meta.url));
const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
const EXTRA_SIZES = { small: { width: 320, height: 568 }, landscape: { width: 844, height: 390 } };

const glide = (midi, cents) => concat(bend({ freq: midiToFreq(midi), seconds: 30, decaySec: 14, cents }));
const settled = (from, to) => (t) => to + (from - to) * Math.exp(-t * 0.8) * Math.cos(t * 1.6);

const SCENES = [
  { name: 'start', wait: 600 },
  { name: 'denied', press: true, wait: 900, launch: launchDenied },
  { name: 'flat', press: true, wait: 4500, sound: glide(40, settled(-46, -17)) },
  { name: 'in-tune', press: true, wait: 6200, sound: glide(50, settled(-34, 0)) },
];
const EXTRA = [
  { name: 'sharp-edge', press: true, wait: 3000, sound: glide(59, settled(20, 140)) },
  { name: 'silence', press: true, wait: 1500, sound: concat(silence(10)) },
  { name: 'chromatic', press: true, wait: 2500, sound: glide(61, () => 9), settings: { tuningId: 'chromatic' } },
  { name: 'eflat-locked', press: true, lock: 0, wait: 2500, sound: glide(39, () => -8), settings: { tuningId: 'eFlat' } },
  {
    name: 'celebration', press: true, until: '#celebration:not([hidden])', wait: 1900,
    sound: concat(...getTuning('standard').strings.flatMap((m) => [bend({ freq: midiToFreq(m), seconds: 1.3, decaySec: 1 }), silence(0.3)])),
  },
];

async function shoot(scene, sizes) {
  const session = scene.sound
    ? await launchWithSound(scene.sound)
    : { browser: await (scene.launch ?? (() => chromium.launch()))(), close() { return this.browser.close(); } };
  await Promise.all(Object.entries(sizes).map(async ([size, viewport]) => {
    for (const language of ['en', 'ru']) {
      const context = await session.browser.newContext({ viewport, deviceScaleFactor: size === 'desktop' ? 1 : 2, locale: language });
      const page = await context.newPage();
      await page.addInitScript((s) => localStorage.setItem('guitar-tuner', JSON.stringify(s)), { language, ...scene.settings });
      await page.goto(URL_);
      if (scene.press) await page.locator('#start').click();
      if (scene.lock !== undefined) await page.locator('.peg').nth(scene.lock).click();
      if (scene.until) await page.waitForSelector(scene.until);
      await page.waitForTimeout(scene.wait);
      await page.screenshot({ path: `${OUT}${scene.name}-${size}-${language}.png` });
      await context.close();
    }
  }));
  await session.close();
}

await mkdir(OUT, { recursive: true });
const server = spawn(process.execPath, [fileURLToPath(new URL('./serve.mjs', import.meta.url)), PORT], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve) => server.stdout.once('data', resolve));
try {
  const ALL = { ...SIZES, ...EXTRA_SIZES };
  const jobs = [...SCENES.map((scene) => [scene, ALL]), ...EXTRA.map((scene) => [scene, SIZES])]
    .filter(([scene]) => wanted.length === 0 || wanted.includes(scene.name));
  // Three browsers at a time: more would starve the animation being photographed.
  await Promise.all([0, 1, 2].map(async () => {
    while (jobs.length) await shoot(...jobs.shift());
  }));
} finally {
  server.kill();
}
