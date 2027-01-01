// Synthetic guitar-like signals shared by the unit and end-to-end tests.

/** Small deterministic PRNG, so failures reproduce. */
export function random(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PLUCK = [1, 0.7, 0.5, 0.35, 0.25, 0.18, 0.12, 0.08];
/** What a phone mic leaves of the low E: fundamental 34 dB below the 2nd harmonic. */
export const WEAK_FUNDAMENTAL = [0.02, 1, 0.5, 0.6, 0.3, 0.25, 0.15, 0.1];
export const MISSING_FUNDAMENTAL = [0, 1, 0.5, 0.6, 0.3, 0.25, 0.15, 0.1];

/**
 * Sum of decaying harmonics. Higher ones die faster, as on a real string.
 * `inharmonicity` is the usual stiffness coefficient B.
 */
export function pluck({
  freq, sampleRate, length, harmonics = PLUCK, decaySec = 1.2, gain = 0.3,
  inharmonicity = 0, startSec = 0, seed = 1, noise = 0,
}) {
  const rnd = random(seed);
  const out = new Float32Array(length);
  harmonics.forEach((amp, i) => {
    const h = i + 1;
    const f = h * freq * Math.sqrt(1 + inharmonicity * h * h) / Math.sqrt(1 + inharmonicity);
    const phase = rnd() * 2 * Math.PI;
    if (f > sampleRate * 0.45 || amp === 0) return;
    const rate = (1 + 0.35 * i) / decaySec;
    for (let n = 0; n < length; n++) {
      const t = startSec + n / sampleRate;
      out[n] += gain * amp * Math.exp(-t * rate) * Math.sin(2 * Math.PI * f * t + phase);
    }
  });
  if (noise > 0) addNoise(out, noise, rnd);
  return out;
}

/** Adds white Gaussian noise of the given RMS. */
export function addNoise(out, rmsLevel, rnd = random(7)) {
  for (let n = 0; n < out.length; n++) {
    const u = Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    out[n] += rmsLevel * u;
  }
  return out;
}

export function rms(x) {
  let sum = 0;
  for (const v of x) sum += v * v;
  return Math.sqrt(sum / x.length);
}
