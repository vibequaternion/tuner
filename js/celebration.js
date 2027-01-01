import { fitCanvas, palette } from './palette.js';

const DURATION = 6.5;
const STRUM_GAP = 0.11;
const GAUGES = [7, 6, 5, 4, 3, 2.2];
const GLOW = [[70, 0.05], [48, 0.07], [30, 0.1], [16, 0.18]];
const MAX_SPARKS = 220;

/** All six strings, full height, strummed in silence: they ignite one by one and shed sparks. */
export class Celebration {
  constructor(root, { still }) {
    this.root = root;
    this.still = still;
    this.button = root.querySelector('button');
    this.button.addEventListener('click', () => this.close());
    this.frame = 0;
  }

  open() {
    if (!this.root.hidden) return;
    this.returnFocus = document.activeElement;
    this.root.hidden = false;
    this.button.focus({ preventScroll: true });
    this.context ??= fitCanvas(this.root.querySelector('canvas'), (width, height) => {
      this.width = width;
      this.height = height;
    });
    this.sparks = [];
    this.started = this.last = performance.now() / 1000;
    this.frame = requestAnimationFrame(this.tick);
  }

  close() {
    cancelAnimationFrame(this.frame);
    this.root.hidden = true;
    this.returnFocus?.focus?.({ preventScroll: true });
  }

  tick = (now) => {
    const time = now / 1000;
    const age = time - this.started;
    if (age > DURATION) {
      this.close();
      return;
    }
    this.draw(age, Math.min(0.05, Math.max(0, time - this.last)));
    this.last = time;
    this.frame = requestAnimationFrame(this.tick);
  };

  draw(age, dt) {
    const { context: c, width, height } = this;
    c.clearRect(0, 0, width, height);
    const gap = Math.min(width / 6.4, 190);

    for (let i = 0; i < 6; i++) {
      const lit = this.still ? 10 : age - 0.15 - i * STRUM_GAP;
      if (lit < 0) continue;
      const x = width / 2 + (i - 2.5) * gap;
      const swing = this.still ? 0 : gap * 0.3 * Math.exp(-lit * 0.9);
      const phase = lit * (26 + i * 5);
      const heat = Math.min(1, lit * 6);
      const flare = Math.exp(-lit * 2.2);

      // Blazing when struck, then an afterglow that leaves the words readable.
      const level = heat * (0.32 + 0.68 * flare);

      c.globalCompositeOperation = 'lighter';
      for (const [size, alpha] of GLOW) {
        this.strokeString(c, x, swing, phase, GAUGES[i] + size * (0.5 + flare), palette.halo, alpha * level);
      }
      c.globalCompositeOperation = 'source-over';
      this.strokeString(c, x, swing, phase, GAUGES[i], flare > 0.3 ? palette.hot : palette.glow, level);

      if (!this.still && lit < 1.3 && this.sparks.length < MAX_SPARKS) {
        for (let n = 0; n < 2; n++) this.sparks.push(newSpark(x, height, swing));
      }
    }
    this.drawSparks(c, dt);
    c.globalAlpha = 1;
  }

  strokeString(c, x, swing, phase, lineWidth, color, alpha) {
    const { height } = this;
    c.globalAlpha = alpha;
    c.lineWidth = lineWidth;
    c.strokeStyle = color;
    c.beginPath();
    for (let y = -20; y <= height + 20; y += 16) {
      const along = (y / height) * Math.PI;
      const offset = swing * (Math.sin(along) * Math.sin(phase) + 0.35 * Math.sin(along * 3) * Math.sin(phase * 1.7));
      c.lineTo(x + offset, y);
    }
    c.stroke();
  }

  drawSparks(c, dt) {
    c.lineCap = 'round';
    this.sparks = this.sparks.filter((s) => s.life > 0);
    for (const s of this.sparks) {
      s.life -= dt;
      s.vy += 620 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      c.globalAlpha = Math.max(0, Math.min(1, s.life));
      c.strokeStyle = s.life > 0.9 ? palette.hot : palette.glow;
      c.lineWidth = s.size;
      c.beginPath();
      c.moveTo(s.x, s.y);
      c.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03);
      c.stroke();
    }
  }
}

function newSpark(x, height, swing) {
  return {
    x: x + (Math.random() - 0.5) * swing,
    y: height * (0.2 + Math.random() * 0.6),
    vx: (Math.random() - 0.5) * 360,
    vy: -120 - Math.random() * 380,
    size: 1.5 + Math.random() * 2.5,
    life: 0.7 + Math.random() * 1.1,
  };
}
