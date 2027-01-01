// Runs the detector off both the audio and the UI threads.
import { AUDIO } from './config.js';
import { detectPitch } from './detector.js';

self.onmessage = ({ data: { port, sampleRate } }) => {
  const window = new Float32Array(Math.round(AUDIO.windowSec * sampleRate));
  port.onmessage = ({ data: { samples, time } }) => {
    window.copyWithin(0, samples.length);
    window.set(samples, window.length - samples.length);
    let energy = 0;
    for (const s of samples) energy += s * s;
    self.postMessage({
      ...detectPitch(window, sampleRate),
      level: Math.sqrt(energy / samples.length),
      time,
    });
  };
  self.postMessage({ ready: true });
};
