import { ACCENT, EARS, HEAD, LINE, MARK, PINK, WALLS } from './cat';

/** 목표를 향해 끊기지 않고 따라가는 값. k가 크면 빠르고, c가 작으면 출렁인다. */
class Spring {
  speed = 0;
  x: number;
  constructor(x: number) { this.x = x; }
  step(to: number, k: number, c: number, dt: number): void {
    this.speed += ((to - this.x) * k - this.speed * c) * dt;
    this.x += this.speed * dt;
  }
}

/** 그림 한 칸의 크기(px), 얼굴 너비의 절반, 몸 너비의 절반(칸) */
const UNIT = 1.557, FULL = 60, BODY = 31;
/** 오르기 시작, 다 오름, 웅크림, 볼이 빠져나옴, 다 나옴(초) */
const START = 0.05, TOP = 1.5, CROUCH = 1.5, POP = 1.78, DONE = 2.6;
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));

/** 얼굴 테두리의 점들. tuft는 볼 털이 삐져나온 정도다. */
const OUTLINE = (() => {
  const points: { x: number; y: number; tuft: number }[] = [];
  let [x, y] = [0, 0];
  const add = (u: number, v: number) => {
    // 볼을 따라 내려가며 끝이 아래로 뾰족한 털이 네 가닥 난다.
    const along = clamp((Math.atan2(v, Math.abs(u)) + 0.15) / 1.05), tooth = along * 4;
    points.push({ x: u, y: v, tuft: along > 0 && along < 1 ? (tooth % 1) ** 1.4 * Math.sin(Math.PI * along) ** 0.6 : 0 });
  };
  for (const [, kind, rest] of HEAD.matchAll(/([MCL])([^MCLZ]*)/g)) {
    const n = rest.match(/-?[\d.]+/g)!.map(Number), [u, v] = n.slice(-2);
    for (let i = 1; kind !== 'M' && i <= 48; i++) {
      const t = i / 48, s = 1 - t;
      if (kind === 'L') add(x + (u - x) * t, y + (v - y) * t);
      else add(s ** 3 * x + 3 * s * s * t * n[0] + 3 * s * t * t * n[2] + t ** 3 * u, s ** 3 * y + 3 * s * s * t * n[1] + 3 * s * t * t * n[3] + t ** 3 * v);
    }
    [x, y] = [u, v];
  }
  return points;
})();
const EAR = EARS.split('Z').filter(Boolean).map((d) => { const n = d.match(/-?[\d.]+/g)!.map(Number); return [[n[0], n[1]], [n[2], n[3]], [n[4], n[5]]]; });

/** 쏙이가 두 벽 틈을 비집고 올라와 얼굴을 내미는 움직임. 모든 값이 이어져서 선이 생기거나 사라지지 않는다. */
export class Squeeze {
  private time = 0;
  private leaving = 0;
  private from = 0;
  private readonly width: number;
  private readonly height: number;
  private readonly y: Spring;
  private readonly gap = new Spring(0);
  private readonly half = new Spring(38);
  private readonly sway = new Spring(0);
  private readonly fur = new Spring(1);
  private readonly eyes = new Spring(1);
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.y = new Spring(height * 0.56 + 110);
  }

  get out(): boolean { return this.time >= DONE; }
  get gone(): boolean { return this.leaving > 0.65; }

  /** 벽을 열기 시작한다. */
  leave(): void {
    if (this.leaving) return;
    this.leaving = 1e-6;
    this.from = this.gap.x;
  }

  /** 시간을 흘린다. 화면이 잠깐 멈췄어도 건너뛰지 않고 이어서 움직인다. */
  advance(seconds: number): void {
    for (let left = Math.min(seconds, 1 / 24); left > 0; left -= 1 / 240) this.step(Math.min(left, 1 / 240));
  }

  private step(dt: number): void {
    const t = (this.time += dt);
    if (this.leaving) {
      // 살짝 뛰어올랐다가 아래로 떨어진다.
      if (this.leaving < 1e-3) this.y.speed = -330;
      this.leaving += dt;
      this.y.speed += 4300 * dt;
      this.y.x += this.y.speed * dt;
      const p = clamp(this.leaving / 0.62);
      this.gap.x = this.from + (this.width / 2 + 12 - this.from) * p * p * (3 - 2 * p);
      return;
    }
    // 세 번 힘을 주며 오른다. 힘을 빼도 멈추지는 않는다.
    const s = clamp((t - START) / (TOP - START)), heave = Math.sin(6 * Math.PI * s), climbing = s < 1;
    const rise = s - (0.6 * heave) / (6 * Math.PI), crouch = t > CROUCH && t < POP, popped = t >= POP;
    this.y.step((this.height * 0.56 + 110) * (1 - rise) + (crouch ? 13 : 0), popped ? 170 : 130, popped ? 15 : 21, dt);
    this.sway.step(climbing ? Math.sin(3 * Math.PI * s) : 0, 90, 13, dt);
    this.gap.step(popped ? (t < POP + 0.15 ? 82 : 53) : 66 + 4 * heave - (crouch ? 4 : 0), popped ? 150 : 110, popped ? 16 : 18, dt);
    // 나오기 전에는 볼이 벽 사이에 눌려 있다.
    const pressed = clamp((this.gap.x - 5) / UNIT, 36, FULL);
    if (popped) this.half.step(FULL, 230, 13, dt);
    else this.half.step(pressed, 500, 40, dt);
    this.fur.step(popped ? (t < POP + 0.12 ? 1.9 : 0.4) : 1.1, 120, 11, dt);
    this.eyes.step(crouch ? 0 : climbing ? 0.68 - 0.36 * Math.cos(6 * Math.PI * s) : t % 2.7 < 0.11 && t > DONE ? 0 : 1, 700, 45, dt);
  }

  draw(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D): void {
    const { width: w, height: h } = this, idle = clamp((this.time - DONE + 0.3) / 0.8), sway = this.sway.x;
    const middle = w / 2, gap = Math.max(0, this.gap.x), left = middle - gap + sway * 5, right = middle + gap + sway * 5;
    const x = middle + sway * 6, y = h * 0.44 + this.y.x + idle * 2 * Math.sin(this.time * 2.4);
    c.clearRect(0, 0, w, h);
    c.lineJoin = c.lineCap = 'round';
    c.globalAlpha = this.leaving ? clamp(1 - this.leaving / 0.16) : 1;
    c.fillStyle = WALLS[2];
    c.fillRect(left - 1, 0, right - left + 2, h);
    c.globalAlpha = 1;
    c.fillStyle = WALLS[0];
    c.fillRect(-20, 0, left + 20, h);
    c.fillStyle = WALLS[1];
    c.fillRect(right, 0, w - right + 20, h);

    c.save();
    c.translate(x, y);
    c.scale(UNIT, UNIT);
    c.strokeStyle = LINE;
    c.lineWidth = 5;
    // 몸. 틈보다 늘 좁아서 양옆 선이 계속 보인다.
    const body = Math.min(BODY, Math.max(8, gap / UNIT - 7));
    c.fillStyle = '#fff';
    c.beginPath();
    // 옆구리 털은 아래로 눕고, 얼굴이 빠져나올 때 함께 부푼다.
    const tuft = 2.2 + 1.6 * clamp(this.fur.x, 0, 2), bottom = (h - y) / UNIT + 40;
    c.moveTo(-body, 30);
    for (let v = 58; v < bottom; v += 24) { c.quadraticCurveTo(-body - tuft * 0.2, v - 8, -body - tuft, v); c.lineTo(-body, v - 1); }
    c.lineTo(-body, bottom + 24);
    c.lineTo(body, bottom + 24);
    const edge = [];
    for (let v = 58; v < bottom; v += 24) edge.unshift(v);
    for (const v of edge) { c.lineTo(body, v - 1); c.lineTo(body + tuft, v); c.quadraticCurveTo(body + tuft * 0.2, v - 8, body, v - 23); }
    c.lineTo(body, 30);
    c.fill();
    c.stroke();
    this.head(c, idle);
    c.restore();

    const s = clamp((this.time - START) / (TOP - START)), climb = 15 * Math.sin(6 * Math.PI * s);
    // 벽이 열리면 앞발은 벽을 놓고 몸을 따라간다.
    const reach = (this.leaving ? this.from : gap) + 15;
    this.paw(c, middle + sway * 5 - reach, y + 64 + climb, -0.06);
    this.paw(c, middle + sway * 5 + reach, y + 64 - climb, 0.06);
  }

  private head(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, idle: number): void {
    const half = this.half.x, squeezed = clamp(1 - half / FULL), tall = 1 + 0.3 * squeezed, fur = Math.max(0, this.fur.x) * 9;
    // 가운데는 그대로 두고 볼 쪽만 눌러, 눈과 코가 찌그러지지 않게 한다.
    const limit = half < FULL - 0.01 ? half / Math.cbrt(1 - (half / FULL) ** 3) : Infinity;
    const press = (x: number) => (limit === Infinity ? (x * half) / FULL : x / Math.cbrt(1 + (Math.abs(x) / limit) ** 3));
    c.rotate(this.sway.x * 0.07 + idle * 0.045 * Math.sin(this.time * 1.8));
    const face = new Path2D();
    OUTLINE.forEach(({ x, y, tuft }, i) => {
      const side = Math.sign(x), u = press(x) + side * tuft * fur * (1 - 1.3 * squeezed), v = y * tall + tuft * fur * 0.75;
      if (i) face.lineTo(u, v); else face.moveTo(u, v);
    });
    face.closePath();
    c.fillStyle = '#fff';
    c.fill(face);
    c.save();
    c.clip(face);
    c.fillStyle = PINK;
    for (const ear of EAR) {
      c.beginPath();
      for (const [x, y] of ear) c.lineTo(press(x), y * tall);
      c.fill();
    }
    c.globalAlpha = 0.55;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.ellipse(side * press(41), 23, 8 * (1 - squeezed), 5, 0, 0, 2 * Math.PI);
      c.fill();
    }
    c.restore();
    c.lineWidth = 5;
    c.stroke(face);

    c.save();
    c.translate(0, -43 * (tall - 1));
    c.fillStyle = ACCENT;
    c.fill(new Path2D(MARK));
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(0, -32, 4, 0, 2 * Math.PI);
    c.fill();
    c.restore();

    const open = clamp(this.eyes.x, 0, 1.12);
    for (const side of [-1, 1]) {
      const x = side * press(26);
      c.beginPath();
      if (open < 0.45) {
        c.moveTo(x - 8, 8);
        c.quadraticCurveTo(x, 8 + 16 * (0.7 - open), x + 8, 8);
        c.stroke();
        continue;
      }
      c.fillStyle = LINE;
      c.ellipse(x, 9, 7.5, 9 * open, 0, 0, 2 * Math.PI);
      c.fill();
      c.fillStyle = '#fff';
      c.beginPath();
      c.ellipse(x + 2.5, 9 - 3.5 * open, 2.8, 2.8 * Math.min(1, open), 0, 0, 2 * Math.PI);
      c.fill();
    }
    c.fillStyle = LINE;
    c.lineWidth = 2;
    const nose = new Path2D('M-4.5 17H4.5L0 21.5Z');
    c.fill(nose);
    c.stroke(nose);
    c.lineWidth = 3.5;
    c.stroke(new Path2D('M-9 23Q-4.5 28 0 22.5Q4.5 28 9 23'));
  }

  private paw(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, x: number, y: number, turn: number): void {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    c.scale(UNIT, UNIT);
    c.strokeStyle = LINE;
    c.fillStyle = '#fff';
    c.lineWidth = 5;
    const pad = new Path2D('M-13 8V-3A13 13 0 0 1 13 -3V8A13 9 0 0 1 -13 8Z');
    c.fill(pad);
    c.stroke(pad);
    c.lineWidth = 3;
    c.stroke(new Path2D('M-4.5 9V14M4.5 9V14'));
    c.restore();
  }
}

export type HelloOrder = { canvas: OffscreenCanvas | HTMLCanvasElement; width: number; height: number; ratio: number; still: boolean } | 'leave';

/** 캔버스에 움직임을 그린다. 벽을 여는 함수를 돌려준다. */
export function play({ canvas, width, height, ratio, still }: Exclude<HelloOrder, string>, tell: (what: 'out' | 'gone') => void): { leave: () => void; stop: () => void } {
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const c = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, move = new Squeeze(width, height);
  c.scale(ratio, ratio);
  if (still) while (!move.out) move.advance(1 / 60);
  let last = 0, out = false, over = false;
  const next = (f: (t: number) => void) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(f); else setTimeout(() => f(performance.now()), 16); };
  const frame = (t: number) => {
    if (over) return;
    if (!still) move.advance(last ? (t - last) / 1000 : 0);
    last = t;
    move.draw(c);
    if (move.out && !out) { out = true; tell('out'); }
    if (move.gone) { over = true; tell('gone'); } else if (!still) next(frame);
  };
  next(frame);
  return { leave: () => move.leave(), stop: () => { over = true; } };
}
