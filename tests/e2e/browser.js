// Chromium with a WAV file in place of the microphone. Shared by the tests and the screenshot tool.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { PLUCK, addNoise } from '../synth.js';

export const RATE = 48000;

/** A note whose pitch follows `cents(t)`, as if a peg were being turned. */
export function bend({ freq, seconds, cents = () => 0, harmonics = PLUCK, decaySec = 6, gain = 0.25 }) {
  const out = new Float32Array(Math.round(seconds * RATE));
  let phase = 0;
  for (let n = 0; n < out.length; n++) {
    const t = n / RATE;
    phase += (2 * Math.PI * freq * 2 ** (cents(t) / 1200)) / RATE;
    const envelope = gain * Math.exp(-t / decaySec) * Math.min(1, t / 0.004);
    for (let h = 0; h < harmonics.length; h++) out[n] += envelope * harmonics[h] * Math.sin(phase * (h + 1));
  }
  return out;
}

export const silence = (seconds) => new Float32Array(Math.round(seconds * RATE));

export function concat(...parts) {
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return addNoise(out, 0.0004);
}

function wav(samples) {
  const buffer = Buffer.alloc(44 + samples.length * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples.length * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(RATE, 24);
  buffer.writeUInt32LE(RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return buffer;
}

/** Launches Chromium hearing `samples` in a loop. `close()` also removes the temporary file. */
export async function launchWithSound(samples) {
  const folder = await mkdtemp(join(tmpdir(), 'tuner-'));
  const file = join(folder, 'mic.wav');
  await writeFile(file, wav(samples));
  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${file}`,
    ],
  });
  return {
    browser,
    close: async () => {
      await browser.close();
      await rm(folder, { recursive: true, force: true });
    },
  };
}

/**
 * Launches Chromium where every permission prompt is refused. Needs the full browser:
 * the default headless shell has no permission prompts and fails with another error.
 */
export const launchDenied = () =>
  chromium.launch({ channel: 'chromium', args: ['--use-fake-device-for-media-stream', '--deny-permission-prompts'] });
