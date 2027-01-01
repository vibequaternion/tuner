import { fitCanvas, palette } from './palette.js';

const NUT_Y = 12;
const GAUGES = [5, 4.2, 3.4, 2.6, 2, 1.5];
const GHOSTS = [-1, -0.66, -0.33, 0.33, 0.66, 1];

/** Six strings fanning out from the nut to the pegs. The pegs themselves are HTML buttons. */
export class Headstock {
  constructor(canvas, { still }) {
    this.still = still;
    this.context = fitCanvas(canvas, (width, height) => {
      this.width = width;
      this.height = height;
    });
  }

  /**
   * @param {number} time  seconds
   * @param {{active: number|null, loudness: number, color: string, done: Set<number>}} state
   */
  draw(time, { active, loudness, color, done }) {
    const { context: c, width, height } = this;
    if (!width || !height) return;
    c.clearRect(0, 0, width, height);

    const center = width / 2;
    const nutHalf = Math.min(width * 0.29, 150);
    const pegY = height - 34;

    c.fillStyle = palette['enamel-raised'];
    c.beginPath();
    c.moveTo(center - nutHalf, NUT_Y);
    c.bezierCurveTo(center - nutHalf, height * 0.5, 0, height * 0.35, 0, height * 0.72);
    c.lineTo(0, height);
    c.lineTo(width, height);
    c.lineTo(width, height * 0.72);
    c.bezierCurveTo(width, height * 0.35, center + nutHalf, height * 0.5, center + nutHalf, NUT_Y);
    c.closePath();
    c.fill();

    for (let i = 0; i < 6; i++) {
      const from = { x: center + ((i - 2.5) / 2.5) * (nutHalf - 14), y: NUT_Y };
      const to = { x: ((i + 0.5) / 6) * width, y: pegY };
      const lit = i === active;
      c.strokeStyle = lit ? color : done.has(i) ? palette.glow : palette.muted;
      c.lineWidth = GAUGES[i];

      const swing = lit && !this.still ? loudness * 15 : 0;
      if (swing > 0.4) {
        // A vibrating string is seen as a blur between its extremes.
        c.globalAlpha = 0.22;
        for (const ghost of GHOSTS) strokeString(c, from, to, swing * ghost);
      }
      c.globalAlpha = lit ? (this.still ? 0.5 + loudness / 2 : 1) : done.has(i) ? 0.85 : 0.5;
      strokeString(c, from, to, swing * Math.sin(time * 75));
      c.globalAlpha = 1;
    }

    c.fillStyle = palette.bone;
    c.fillRect(center - nutHalf - 3, NUT_Y - 5, nutHalf * 2 + 6, 9);
  }
}

/** A string pulled sideways by `swing` at its middle. */
function strokeString(c, from, to, swing) {
  c.beginPath();
  c.moveTo(from.x, from.y);
  c.quadraticCurveTo((from.x + to.x) / 2 + swing * 2, (from.y + to.y) / 2, to.x, to.y);
  c.stroke();
}
