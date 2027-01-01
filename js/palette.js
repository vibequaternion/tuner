import { SESSION, VIEW } from './config.js';

const NAMES = ['enamel', 'enamel-raised', 'engraving', 'muted', 'bone', 'flat', 'sharp', 'glow', 'halo', 'hot'];

/** Colours come from the CSS custom properties, so there is one place to change them. */
export const palette = {};
for (const name of NAMES) {
  palette[name] = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function mix(from, to, amount) {
  const a = channels(from);
  const b = channels(to);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * amount)).join(' ')})`;
}

const STEPS = 12;
/** Past this deviation the line is fully blue or red. */
const BLEND_END = 6;
const tones = { flat: [], sharp: [] };
for (const side of ['flat', 'sharp']) {
  for (let i = 0; i <= STEPS; i++) {
    const k = i / STEPS;
    tones[side].push({
      /** 1 on target, 0 clearly off: how strongly the filament glows. */
      heat: 1 - k,
      // Through bone, not straight from gold to blue, which would pass through green.
      color: k < 0.5 ? mix(palette.glow, palette.bone, k) : mix(palette.bone, palette[side], k * 2 - 1),
      core: mix(palette.hot, palette[side], k),
      halo: k < 0.5 ? palette.halo : palette[side],
    });
  }
}

/** Colours for a deviation. Returns shared objects, so equal tones compare equal. */
export function toneAt(cents) {
  const off = Math.abs(cents) - SESSION.inTuneCents;
  const k = Math.min(1, Math.max(0, off / (BLEND_END - SESSION.inTuneCents)));
  return tones[cents < 0 ? 'flat' : 'sharp'][Math.ceil(k * STEPS)];
}

/** Sizes a canvas to its CSS box in device pixels. Calls `onResize(width, height)` in CSS pixels. */
export function fitCanvas(canvas, onResize) {
  const context = canvas.getContext('2d');
  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, VIEW.maxPixelRatio);
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    onResize(width, height, ratio);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  return context;
}
