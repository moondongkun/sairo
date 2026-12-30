import { ACCENT, FUR, LINE, MARK, PINK, WALLS } from './cat';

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

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** 오르기 시작, 다 오름, 볼이 빠져나옴, 다 나옴(초) */
const START = 0.05, TOP = 1.35, POP = 1.6, DONE = 2.5;
/** 다 나올 때까지와 틈이 열릴 때 시간을 이만큼 빨리 흘린다. 다 나오는 데 1.85초쯤 걸린다. */
const PACE = 1.35;
/** 얼굴 가운데가 틈에서 떨어진 거리(칸). 다 나왔을 때와 숨었을 때 */
const UP = -68, HIDDEN = 86;
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

/** 털 한 가닥: 부푼 곳, 끝, 다음 가닥이 시작되는 곳 */
type Lock = [bulge: [number, number], tip: [number, number], next: [number, number]];
/** 오른쪽 볼에서 턱 가운데까지. 왼쪽은 뒤집어 그린다. */
const CHEEK: Lock[] = [
  [[73, -12], [78, 7], [70, 7]],
  [[78, 18], [76, 29], [67, 26]],
  [[69, 38], [61, 46], [54, 40]],
  [[50, 51], [39, 56], [35, 48]],
  [[29, 57], [18, 60], [15, 52]],
];
const TAIL: Lock[] = [[[27, -84], [27, -66], [22, -68]], [[31, -52], [28, -36], [21, -38]], [[27, -22], [22, -4], [16, -6]]];

/** 털이 복슬복슬한 쏙이가 가로로 난 틈에서 비집고 올라와 앞발을 걸친다. 모든 값이 이어져서 선이 생기거나 사라지지 않는다. */
export class Squeeze {
  private time = 0;
  private leaving = 0;
  private readonly width: number;
  private readonly height: number;
  private readonly unit: number;
  private readonly y = new Spring(HIDDEN);
  private readonly hump = new Spring(0);
  private readonly stretch = new Spring(0);
  private readonly sway = new Spring(0);
  private readonly puff = new Spring(0);
  private readonly drag = new Spring(0);
  private readonly eyes = new Spring(1);
  private readonly tail = new Spring(0);
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.unit = clamp(width / 262, 1.1, 1.7);
  }

  get out(): boolean { return this.time >= DONE; }
  get gone(): boolean { return this.leaving > 0.65; }

  /** 틈을 열기 시작한다. */
  leave(): void { this.leaving ||= 1e-6; }

  /** 시간을 흘린다. 화면이 잠깐 멈췄어도 건너뛰지 않고 이어서 움직인다. */
  advance(seconds: number): void {
    for (let left = Math.min(seconds, 1 / 24) * (this.out && !this.leaving ? 1 : PACE); left > 0; left -= 1 / 240) this.step(Math.min(left, 1 / 240));
  }

  private step(dt: number): void {
    const t = (this.time += dt);
    if (this.leaving) this.leaving += dt;
    // 세 번 힘을 주며 오른다. 힘을 빼도 멈추지는 않는다.
    const s = clamp((t - START) / (TOP - START)), climbing = s < 1, heave = Math.sin(6 * Math.PI * s);
    const rise = s - (0.6 * heave) / (6 * Math.PI), crouch = t > TOP && t < POP, popped = t >= POP;
    // 볼이 걸려 다 못 나오다가, 움츠렸다 한 번에 빠져나온다.
    const to = popped ? UP : HIDDEN + (-40 - HIDDEN) * rise + (crouch ? 11 : 0);
    this.y.step(to, popped ? 190 : 130, popped ? 15 : 21, dt);
    this.hump.step(popped ? 0 : 20 * rise + 3 * heave, 130, 15, dt);
    this.stretch.step(popped ? 0 : crouch ? -0.07 : climbing ? 0.035 + 0.025 * heave : 0, 200, 14, dt);
    this.sway.step(climbing ? Math.sin(3 * Math.PI * s) : 0, 90, 12, dt);
    this.puff.step(popped ? (t < POP + 0.14 ? 2.1 : 1) : 0.15, 130, 10, dt);
    this.drag.step(clamp(-this.y.speed / 45, -8, 8), 160, 11, dt);
    this.eyes.step(this.leaving || crouch ? 0 : climbing ? 0.72 - 0.38 * Math.cos(6 * Math.PI * s) : t % 2.9 < 0.11 && t > DONE ? 0 : 1, 700, 45, dt);
    this.tail.step(t > POP + 0.1 ? 1 : 0, 70, 11, dt);
  }

  draw(c: Pen): void {
    const { width: w, height: h, unit } = this, p = this.leaving ? clamp(this.leaving / 0.62) : 0;
    const idle = clamp((this.time - DONE + 0.3) / 0.8), ledge = h * 0.57, slot = 15 * unit;
    // 틈이 위아래로 열린다. 쏙이는 아래쪽에 매달려 함께 내려간다.
    const open = smooth(p) * p, up = open * (ledge + 60), down = open * (h - ledge + 175 * unit);
    c.clearRect(0, 0, w, h);
    c.lineJoin = c.lineCap = 'round';
    c.globalAlpha = 1 - clamp(p / 0.25);
    c.fillStyle = WALLS[2];
    c.fillRect(0, ledge - 60 * unit, w, 62 * unit);
    c.globalAlpha = 1;
    // 위쪽은 쏙이에게 밀려 부드럽게 들린다.
    const top = ledge - slot - up, bend = Math.max(-8, this.hump.x) * unit * 1.9, half = 118 * unit;
    c.fillStyle = WALLS[0];
    c.beginPath();
    c.moveTo(0, -10);
    c.lineTo(0, top);
    c.lineTo(w / 2 - half, top);
    c.bezierCurveTo(w / 2 - half / 2, top, w / 2 - half / 2, top - bend, w / 2, top - bend);
    c.bezierCurveTo(w / 2 + half / 2, top - bend, w / 2 + half / 2, top, w / 2 + half, top);
    c.lineTo(w, top);
    c.lineTo(w, -10);
    c.fill();

    c.save();
    c.translate(w / 2, ledge + down);
    c.scale(unit, unit);
    c.strokeStyle = LINE;
    c.lineWidth = 4;
    this.drawTail(c, idle);
    c.save();
    c.translate(this.sway.x * 5, this.y.x + idle * 1.6 * Math.sin(this.time * 2.4));
    c.scale(1 - this.stretch.x, 1 + this.stretch.x);
    this.fur(c, [44, 26], [], [50, 200]);
    this.head(c, idle);
    c.restore();
    const paws = [-1, 1].map((side) => {
      const q = clamp((this.time - 1.0 - (side + 1) * 0.06) / 0.5);
      return { x: side * 47, front: q > 0.55, y: q < 0.55 ? 34 - 60 * smooth(q / 0.55) : -26 + 30 * smooth((q - 0.55) / 0.45) };
    });
    // 앞발은 틈 위로 다 올라온 다음 앞으로 걸친다.
    for (const { x, y, front } of paws) if (!front) this.paw(c, x, y);
    c.fillStyle = WALLS[1];
    c.fillRect(-w, 0, 2 * w, h);
    for (const { x, y, front } of paws) if (front) this.paw(c, x, y);
    c.restore();
  }

  /** 좌우로 같은 털 테두리를 칠한다. 끝은 움직임보다 조금 늦게 따라온다. */
  private fur(c: Pen, from: [number, number], locks: Lock[], end: [number, number], soft = 1, crown?: (path: Path2D) => void): Path2D {
    const path = new Path2D(), puff = this.puff.x * soft, drag = this.drag.x * soft;
    const move = ([x, y]: [number, number], much: number): [number, number] => [x * (1 + 0.035 * much * (puff - 1)), y + much * drag * 0.55];
    const list = locks.map(([bulge, tip, next]) => [move(bulge, 0.6), move(tip, 1.3), next]);
    path.moveTo(from[0], from[1]);
    for (const [b, t, n] of list) { path.quadraticCurveTo(b[0], b[1], t[0], t[1]); path.quadraticCurveTo((t[0] + n[0]) / 2, (t[1] + n[1]) / 2 + 1, n[0], n[1]); }
    path.lineTo(end[0], end[1]);
    path.lineTo(-end[0], end[1]);
    const starts = [from, ...locks.map((l) => l[2])];
    path.lineTo(-starts[locks.length][0], starts[locks.length][1]);
    for (let i = list.length - 1; i >= 0; i--) {
      const [b, t, n] = list[i], a = starts[i];
      path.quadraticCurveTo(-(t[0] + n[0]) / 2, (t[1] + n[1]) / 2 + 1, -t[0], t[1]);
      path.quadraticCurveTo(-b[0], b[1], -a[0], a[1]);
    }
    crown?.(path);
    path.closePath();
    c.fillStyle = FUR;
    c.fill(path);
    c.stroke(path);
    return path;
  }

  private head(c: Pen, idle: number): void {
    c.rotate(this.sway.x * 0.07 + idle * 0.04 * Math.sin(this.time * 1.8));
    // 귀는 둥글고 정수리는 봉긋하다.
    this.fur(c, [66, -14], CHEEK, [0, 55], 1, (path) => {
      path.bezierCurveTo(-66, -30, -64, -48, -59, -64);
      path.bezierCurveTo(-57, -72, -49, -73, -43, -67);
      path.lineTo(-25, -51);
      path.bezierCurveTo(-10, -57, 10, -57, 25, -51);
      path.lineTo(43, -67);
      path.bezierCurveTo(49, -73, 57, -72, 59, -64);
      path.bezierCurveTo(64, -48, 66, -30, 66, -14);
    });
    c.fillStyle = PINK;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(side * 55, -40);
      c.quadraticCurveTo(side * 54, -52, side * 51, -60);
      c.quadraticCurveTo(side * 44, -56, side * 37, -49);
      c.quadraticCurveTo(side * 47, -48, side * 55, -40);
      c.fill();
      c.globalAlpha = 0.5;
      c.beginPath();
      c.ellipse(side * 46, 22, 9.5, 6, 0, 0, 2 * Math.PI);
      c.fill();
      c.globalAlpha = 1;
    }
    c.save();
    c.translate(0, -4);
    c.fillStyle = ACCENT;
    c.fill(new Path2D(MARK));
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(0, -32, 4, 0, 2 * Math.PI);
    c.fill();
    c.restore();

    const open = clamp(this.eyes.x, 0, 1.12);
    for (const side of [-1, 1]) {
      const x = side * 28;
      c.beginPath();
      if (open < 0.45) {
        const curve = 16 * (0.7 - open) * (this.leaving ? -1 : 1);
        c.moveTo(x - 8, 9);
        c.quadraticCurveTo(x, 9 + curve, x + 8, 9);
        c.stroke();
        continue;
      }
      c.fillStyle = LINE;
      c.ellipse(x, 9, 8.5, 10 * open, 0, 0, 2 * Math.PI);
      c.fill();
      c.fillStyle = '#fff';
      c.beginPath();
      c.ellipse(x + 2.8, 9 - 4 * open, 3.3, 3.3 * Math.min(1, open), 0, 0, 2 * Math.PI);
      c.fill();
      c.beginPath();
      c.ellipse(x - 3, 9 + 4.5 * open, 1.6, 1.6 * Math.min(1, open), 0, 0, 2 * Math.PI);
      c.fill();
    }
    c.fillStyle = PINK;
    c.lineWidth = 2;
    const nose = new Path2D('M-4.5 18Q0 16 4.5 18Q4 21.500 0 22.500Q-4 21.500 -4.5 18Z');
    c.fill(nose);
    c.stroke(nose);
    c.lineWidth = 3;
    c.stroke(new Path2D('M-8 25Q-4 30 0 24.500Q4 30 8 25'));
    c.lineWidth = 4;
  }

  /** 뒤에서 살랑거리는 꼬리 */
  private drawTail(c: Pen, idle: number): void {
    c.save();
    c.translate(70, 14 + 108 * (1 - this.tail.x));
    c.rotate(0.2 + 0.1 * Math.sin(this.time * 2.6) * (0.4 + 0.6 * idle) - this.tail.speed * 0.05);
    this.fur(c, [17, -92], TAIL, [14, 40], 0.7, (path) => path.bezierCurveTo(-15, -112, 15, -112, 17, -92));
    c.restore();
  }

  private paw(c: Pen, x: number, y: number): void {
    c.save();
    c.translate(x, y);
    c.fillStyle = FUR;
    const pad = new Path2D('M-15 5C-17 -10 -9 -17 0 -17C9 -17 17 -10 15 5C15 14 8 17 0 17C-8 17 -15 14 -15 5Z');
    c.fill(pad);
    c.stroke(pad);
    c.lineWidth = 3;
    c.stroke(new Path2D('M-5 8V14M5 8V14'));
    c.restore();
  }
}

export type HelloOrder = { canvas: OffscreenCanvas | HTMLCanvasElement; width: number; height: number; ratio: number; still: boolean } | 'leave';

/** 캔버스에 움직임을 그린다. 틈을 여는 함수를 돌려준다. */
export function play({ canvas, width, height, ratio, still }: Exclude<HelloOrder, string>, tell: (what: 'out' | 'gone') => void): { leave: () => void; stop: () => void } {
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const c = canvas.getContext('2d') as Pen, move = new Squeeze(width, height);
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
