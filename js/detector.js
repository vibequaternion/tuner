import { DETECTOR } from './config.js';

/**
 * Monophonic pitch detector: McLeod Pitch Method on a low-passed, decimated window.
 *
 * Pure function. The result depends only on the arguments, which are not modified.
 *
 * @param {Float32Array} samples  about 85 ms of mono audio
 * @param {number} sampleRate     Hz
 * @returns {{freq: number|null, confidence: number}} `freq` is null if nothing periodic was found
 */
export function detectPitch(samples, sampleRate, options = DETECTOR) {
  const { minFreq, maxFreq, peakThreshold, smoothingSec, analysisRate } = options;
  const none = { freq: null, confidence: 0 };

  const factor = Math.max(1, Math.floor(sampleRate / analysisRate));
  const x = smoothAndDecimate(samples, factor, Math.round(smoothingSec * sampleRate));
  const rate = sampleRate / factor;

  const maxLag = Math.ceil(rate / minFreq) + 2;
  const span = x.length - maxLag;
  if (span < maxLag) return none;

  const nsdf = normalizedSquareDifference(x, span, maxLag);
  if (!nsdf) return none;

  const peaks = keyMaxima(nsdf);
  if (peaks.length === 0) return none;

  let tallest = 0;
  for (const p of peaks) tallest = Math.max(tallest, p.height);
  if (tallest <= 0) return none;

  const first = peaks.find((p) => p.height >= tallest * peakThreshold);
  const freq = rate / refinePeriod(nsdf, first);
  // Peaks above maxFreq take part in the search on purpose: skipping them would
  // report a high note one or more octaves too low.
  if (freq < minFreq || freq > maxFreq) return none;
  return { freq, confidence: Math.min(1, first.height) };
}

/** Hann-weighted moving average, evaluated at every `factor`-th sample, with the mean removed. */
function smoothAndDecimate(samples, factor, taps) {
  const length = Math.max(1, taps | 1);
  const kernel = new Float32Array(length);
  let total = 0;
  for (let i = 0; i < length; i++) {
    kernel[i] = 1 - Math.cos((2 * Math.PI * (i + 1)) / (length + 1));
    total += kernel[i];
  }
  const count = Math.max(0, Math.floor((samples.length - length) / factor) + 1);
  const out = new Float32Array(count);
  let mean = 0;
  for (let n = 0; n < count; n++) {
    const start = n * factor;
    let sum = 0;
    for (let i = 0; i < length; i++) sum += samples[start + i] * kernel[i];
    out[n] = sum / total;
    mean += out[n];
  }
  mean /= count || 1;
  for (let n = 0; n < count; n++) out[n] -= mean;
  return out;
}

/** NSDF over a fixed span, so every lag is judged on the same amount of signal. */
function normalizedSquareDifference(x, span, maxLag) {
  let head = 0;
  for (let i = 0; i < span; i++) head += x[i] * x[i];
  if (head < 1e-12) return null;

  const nsdf = new Float32Array(maxLag + 1);
  let tail = head;
  for (let lag = 0; lag <= maxLag; lag++) {
    let product = 0;
    for (let i = 0; i < span; i++) product += x[i] * x[i + lag];
    nsdf[lag] = (2 * product) / (head + tail || 1);
    if (lag < maxLag) tail += x[lag + span] * x[lag + span] - x[lag] * x[lag];
  }
  return nsdf;
}

/** The tallest local maximum of every positive lobe after the one around lag 0. */
function keyMaxima(nsdf) {
  const peaks = [];
  const last = nsdf.length - 1;
  let lag = 1;
  while (lag < last && nsdf[lag] > 0) lag++;
  let best = -1;
  for (; lag < last; lag++) {
    const value = nsdf[lag];
    if (value <= 0) {
      if (best > 0) peaks.push(interpolate(nsdf, best));
      best = -1;
    } else if (value > nsdf[lag - 1] && value >= nsdf[lag + 1] && (best < 0 || value > nsdf[best])) {
      best = lag;
    }
  }
  if (best > 0) peaks.push(interpolate(nsdf, best));
  return peaks;
}

/** Vertex of the parabola through the three points around a local maximum. */
function interpolate(y, i) {
  const a = y[i - 1];
  const b = y[i];
  const c = y[i + 1];
  const curvature = a - 2 * b + c;
  const shift = curvature < 0 ? (0.5 * (a - c)) / curvature : 0;
  return { lag: i + shift, height: b - 0.25 * (a - c) * shift };
}

/**
 * Measures the period on the furthest repeat that is still about as strong:
 * an interpolation error at k periods counts only 1/k. Matters on the high strings.
 */
function refinePeriod(nsdf, peak) {
  const last = nsdf.length - 1;
  let period = peak.lag;
  for (let k = 2; ; k++) {
    let i = Math.round(period * k);
    if (i >= last) break;
    while (i + 1 < last && nsdf[i + 1] > nsdf[i]) i++;
    while (i > 1 && nsdf[i - 1] > nsdf[i]) i--;
    if (i < 1 || i + 1 > last) break;
    const repeat = interpolate(nsdf, i);
    const drift = Math.abs(repeat.lag / k / period - 1);
    if (repeat.height < peak.height * 0.9 || drift > 0.02) break;
    period = repeat.lag / k;
  }
  return period;
}
