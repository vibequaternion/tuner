import { SESSION, VIEW } from './config.js';
import { formatNumber } from './i18n.js';
import { fitCanvas, palette, toneAt } from './palette.js';

const HEAD_Y = 46;
const TICKS = [-50, -25, -10, 0, 10, 25, 50];
/** Distance between the soft light spots that add up to the glow, CSS pixels. */
const GLOW_STEP = 5;

/**
 * The recorder: cents across, time down. New readings appear under the
 * carriage at the top and drift towards the bottom.
 */
export class Graph {
  constructor(canvas) {
    this.points = [];
    this.backdrop = document.createElement('canvas');
    this.spots = new Map();
    this.context = fitCanvas(canvas, (width, height, ratio) => {
      this.width = width;
      this.height = height;
      this.half = Math.min(width / 2 - (width > 560 ? 44 : 24), 520);
      this.speed = (height - HEAD_Y) / VIEW.historySec;
      this.paintBackdrop(ratio);
    });
  }

  /** Redraws the fixed part: needed when the language or the fonts change. */
  refresh() {
    this.paintBackdrop(this.ratio);
  }

  clear() {
    this.points = [];
  }

  /** Adds a reading, in cents, or null to break the line. Time is in seconds. */
  push(time, cents) {
    const { points } = this;
    if (cents === null && (points.length === 0 || points.at(-1).cents === null)) return;
    points.push({ time, cents });
    while (points.length && time - points[0].time > VIEW.historySec + 0.5) points.shift();
  }

  x(cents) {
    const clamped = Math.max(-VIEW.rangeCents, Math.min(VIEW.rangeCents, cents));
    return this.width / 2 + (clamped / VIEW.rangeCents) * this.half;
  }

  paintBackdrop(ratio) {
    this.ratio = ratio;
    const { backdrop, width, height } = this;
    if (!width || !height) return;
    backdrop.width = Math.round(width * ratio);
    backdrop.height = Math.round(height * ratio);
    const c = backdrop.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);

    const left = this.x(-SESSION.inTuneCents);
    const right = this.x(SESSION.inTuneCents);
    c.fillStyle = palette.glow;
    c.globalAlpha = 0.13;
    c.fillRect(left, HEAD_Y - 14, right - left, height);
    c.globalAlpha = 1;

    c.font = '600 17px "Sofia Sans Condensed", sans-serif';
    c.textAlign = 'center';
    for (const tick of TICKS) {
      const x = Math.round(this.x(tick) * ratio) / ratio;
      const major = tick % 25 === 0;
      c.strokeStyle = tick === 0 ? palette.glow : palette.engraving;
      c.globalAlpha = tick === 0 ? 0.75 : major ? 0.8 : 0.4;
      c.lineWidth = tick === 0 ? 2 : 1;
      c.beginPath();
      c.moveTo(x, HEAD_Y - 14);
      c.lineTo(x, height);
      c.stroke();
      c.globalAlpha = 1;
      if (major) {
        c.fillStyle = tick === 0 ? palette.glow : palette.muted;
        c.fillText(formatNumber(tick, { signDisplay: 'exceptZero' }), x, HEAD_Y - 24);
      }
    }
    // Small divisions along the carriage, every 5 cents.
    c.strokeStyle = palette.muted;
    c.lineWidth = 1;
    c.beginPath();
    for (let cents = -50; cents <= 50; cents += 5) {
      c.moveTo(this.x(cents), HEAD_Y - 14);
      c.lineTo(this.x(cents), HEAD_Y - (cents % 25 === 0 ? 4 : 9));
    }
    c.stroke();
  }

  /**
   * @param {number} time  seconds
   * @param {{cents: number|null, hold: number, confirmed: boolean, pulse: number}} now
   *        `hold` fills the ring around the point, `pulse` (1 to 0) is the flash on confirmation
   */
  draw(time, now) {
    const { context: c, width, height } = this;
    if (!width || !height) return;
    c.clearRect(0, 0, width, height);
    c.drawImage(this.backdrop, 0, 0, width, height);
    this.drawSeconds(c, time);
    this.drawTrace(c, time);

    c.globalCompositeOperation = 'destination-out';
    const fade = c.createLinearGradient(0, height * 0.55, 0, height);
    fade.addColorStop(0, 'rgb(0 0 0 / 0)');
    fade.addColorStop(1, 'rgb(0 0 0 / 1)');
    c.fillStyle = fade;
    c.fillRect(0, height * 0.55, width, height * 0.45);
    c.globalCompositeOperation = 'source-over';

    if (now.cents !== null) this.drawPoint(c, now);
  }

  /** One faint rule per second, moving with the trace like ruled recorder paper. */
  drawSeconds(c, time) {
    c.strokeStyle = palette.engraving;
    c.globalAlpha = 0.45;
    c.lineWidth = 1;
    c.beginPath();
    for (let y = HEAD_Y + (time % 1) * this.speed; y < this.height; y += this.speed) {
      c.moveTo(this.width / 2 - this.half, y);
      c.lineTo(this.width / 2 + this.half, y);
    }
    c.stroke();
    c.globalAlpha = 1;
  }

  drawTrace(c, time) {
    const runs = this.collectRuns(time);
    c.lineJoin = 'round';
    this.drawGlow(c, runs);
    c.lineCap = 'round';
    for (const { tone, path } of runs) {
      c.lineWidth = 3.5 + 1.5 * tone.heat;
      c.strokeStyle = tone.core;
      c.stroke(path);
    }
  }

  /**
   * Evenly spaced light spots rather than wide strokes: no seams where colours
   * meet and no canvas shadows, which are slow on phones.
   */
  drawGlow(c, runs) {
    c.globalCompositeOperation = 'lighter';
    for (const { tone, points } of runs) {
      const spot = this.spot(tone.halo);
      const radius = 13 + 21 * tone.heat;
      c.globalAlpha = 0.07 + 0.05 * tone.heat;
      let ahead = 0;
      for (let i = 1; i < points.length; i++) {
        const from = points[i - 1];
        const dx = points[i].x - from.x;
        const dy = points[i].y - from.y;
        const length = Math.hypot(dx, dy);
        for (; ahead < length; ahead += GLOW_STEP) {
          const k = ahead / length;
          c.drawImage(spot, from.x + dx * k - radius, from.y + dy * k - radius, radius * 2, radius * 2);
        }
        ahead -= length;
      }
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  /** A blurred dot of the given colour, painted once and reused. */
  spot(color) {
    if (!this.spots.has(color)) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const c = canvas.getContext('2d');
      const fade = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      for (let i = 0; i <= 8; i++) {
        const alpha = Math.round(255 * (Math.exp(-5 * (i / 8) ** 2) - Math.exp(-5)));
        fade.addColorStop(i / 8, color + Math.max(0, alpha).toString(16).padStart(2, '0'));
      }
      c.fillStyle = fade;
      c.fillRect(0, 0, 128, 128);
      this.spots.set(color, canvas);
    }
    return this.spots.get(color);
  }

  /** Splits the history into stretches of one colour, so each is a single stroke. */
  collectRuns(time) {
    const runs = [];
    let run = null;
    let previous = null;
    for (const point of this.points) {
      if (point.cents === null) {
        run = previous = null;
        continue;
      }
      const at = { x: this.x(point.cents), y: HEAD_Y + (time - point.time) * this.speed };
      const tone = toneAt(point.cents);
      if (!run || run.tone !== tone) {
        const first = previous ?? at;
        run = { tone, path: new Path2D(), points: [first] };
        runs.push(run);
        run.path.moveTo(first.x, first.y);
      }
      run.path.lineTo(at.x, at.y);
      run.points.push(at);
      previous = at;
    }
    return runs;
  }

  drawPoint(c, { cents, hold, confirmed, pulse }) {
    const x = this.x(cents);
    const { color, core, halo, heat } = toneAt(cents);

    c.strokeStyle = color;
    c.globalAlpha = 0.5;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(this.width / 2, HEAD_Y);
    c.lineTo(x, HEAD_Y);
    c.stroke();

    const aura = c.createRadialGradient(x, HEAD_Y, 0, x, HEAD_Y, 28 + 18 * heat);
    aura.addColorStop(0, halo);
    aura.addColorStop(1, 'rgb(0 0 0 / 0)');
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.35 + 0.35 * heat;
    c.fillStyle = aura;
    c.fillRect(x - 46, 0, 92, HEAD_Y + 46);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;

    if (Math.abs(cents) > VIEW.rangeCents) {
      this.drawEdgeArrow(c, x, Math.sign(cents), color);
      return;
    }
    c.fillStyle = core;
    c.beginPath();
    c.arc(x, HEAD_Y, 9, 0, 2 * Math.PI);
    c.fill();

    if (hold > 0) {
      c.strokeStyle = palette.glow;
      c.lineWidth = confirmed ? 4 : 3;
      c.beginPath();
      c.arc(x, HEAD_Y, 17, -Math.PI / 2, -Math.PI / 2 + hold * 2 * Math.PI);
      c.stroke();
    }
    if (pulse > 0) {
      c.globalAlpha = pulse;
      c.lineWidth = 3 * pulse;
      c.beginPath();
      c.arc(x, HEAD_Y, 17 + (1 - pulse) * 70, 0, 2 * Math.PI);
      c.stroke();
      c.globalAlpha = 1;
    }
  }

  drawEdgeArrow(c, x, side, color) {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x + side * 18, HEAD_Y);
    c.lineTo(x - side * 8, HEAD_Y - 15);
    c.lineTo(x - side * 8, HEAD_Y + 15);
    c.closePath();
    c.fill();
  }
}

/** A made-up tuning attempt for the start screen: flat, then sharp, then home. */
export function demoCents(time) {
  const t = time % 9;
  if (t > 8.5) return null;
  const approach = -40 * Math.exp(-t * 0.55) * Math.cos(t * 1.15);
  return approach + 1.2 * Math.sin(t * 7) * Math.exp(-t * 0.3);
}
