// Every tunable constant lives here. If the indicator feels jittery or laggy
// on a real guitar, this is the only file to touch.

export const AUDIO = {
  /** Analysis window, seconds (4096 samples at 48 kHz). Longer = steadier low strings, more lag. */
  windowSec: 4096 / 48000,
  /** Time between estimates, seconds. Rounded to whole 128-frame render quanta. */
  hopSec: 1024 / 48000,
  /** Removes handling rumble before the detector sees the signal. */
  highpassHz: 45,
};

export const DETECTOR = {
  minFreq: 60,
  maxFreq: 1000,
  /**
   * McLeod "k": the first correlation peak at least this tall, relative to the
   * tallest one, is taken as the period. Higher protects against reading the low E
   * an octave too high; too high and weak sympathetic strings pull notes an octave down.
   */
  peakThreshold: 0.95,
  /** Length of the smoothing kernel applied before decimation, seconds. */
  smoothingSec: 0.0005,
  /** The signal is decimated by a whole factor to no less than this rate. */
  analysisRate: 22050,
};

export const TRACKER = {
  /** Detector confidence needed to start showing a note, and to keep showing it. */
  openConfidence: 0.9,
  holdConfidence: 0.8,
  /** Absolute level gate, dBFS. Lower it if a quiet phone mic misses strings. */
  gateDb: -62,
  /** The gate also sits this far above the measured background noise... */
  noiseMarginDb: 6,
  /** ...but background estimation never climbs past this level. */
  noiseCeilingDb: -52,
  noiseRiseDbPerSec: 1.5,
  /** A level jump this large within ~60 ms counts as a new pluck. */
  onsetDb: 7,
  /** After a pluck the indicator is frozen for this long. */
  attackHoldSec: 0.09,
  /** Median filter length in estimates, and how many are needed to show anything. */
  medianSize: 5,
  medianMin: 3,
  /** Smoothing time constants, seconds: for fine wobble and for quick peg turns. */
  slowTauSec: 0.11,
  fastTauSec: 0.035,
  /** Differences (cents) at which smoothing is fully slow / fully fast. */
  slowCents: 3,
  fastCents: 20,
  /** A change larger than this is a different note: jump, do not glide. */
  snapCents: 60,
  /** How long the pitch may drop out before the note counts as ended. */
  releaseSec: 0.15,
};

export const SESSION = {
  inTuneCents: 3,
  inTuneSec: 0.6,
  /** Once confirmed, the "in tune" state survives small drift up to this. */
  inTuneExitCents: 5,
  /** A checked string heard this far off for this long loses its check mark. */
  uncheckCents: 10,
  uncheckSec: 1,
  /** Auto string selection: another string must be closer by this much, for this long. */
  switchMarginCents: 60,
  switchSec: 0.12,
  /** Pitches further than this from every string are ignored in auto mode. */
  maxStringDistanceCents: 700,
  /** Chromatic mode moves to the next note only past this deviation. */
  chromaticSwitchCents: 60,
};

export const VIEW = {
  /** Seconds of history visible on the graph. */
  historySec: 5.5,
  rangeCents: 50,
  /** Extra per-frame easing of the drawn point, seconds. */
  pointTauSec: 0.04,
  /** How long the last reading stays on screen, dimmed, after the sound ends. */
  lingerSec: 2.5,
  /** Digital silence this long suggests a muted microphone. */
  mutedDb: -95,
  mutedSec: 4,
  maxPixelRatio: 3,
};

export const A4 = { min: 430, max: 450, default: 440 };
