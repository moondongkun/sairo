import { INF } from './cch.ts';

/** 기기에 싣는 도로망. 노드 번호는 계층 번호와 같다. */
export interface RoadNetwork {
  n: number;
  /** 좌표, 1e-5도 단위 */
  x: Int32Array;
  y: Int32Array;
  /** 1이면 출발지로 쓸 수 있다(고속도로 위가 아님). */
  snap: Uint8Array;
  tail: Int32Array;
  head: Int32Array;
  forward: Int32Array;
  backward: Int32Array;
  /** 0 고속도로 … 5 골목길 */
  road: Uint8Array;
  /** 구간 e의 중간 좌표는 shape[2*shapeFirst[e]] .. shape[2*shapeFirst[e+1]] */
  shapeFirst: Int32Array;
  shape: Int32Array;
}

const VERSION = 1;

export function encodeNetwork(g: RoadNetwork): Uint8Array {
  let buf = new Uint8Array(1 << 24), p = 0;
  const uint = (v: number) => {
    if (p + 8 > buf.length) { const b = new Uint8Array(buf.length * 2); b.set(buf); buf = b; }
    while (v > 127) { buf[p++] = (v & 127) | 128; v >>>= 7; }
    buf[p++] = v;
  };
  const sint = (v: number) => uint(v < 0 ? -v * 2 - 1 : v * 2);
  const m = g.tail.length;
  uint(VERSION); uint(g.n); uint(m); uint(g.shape.length / 2);
  // 같은 종류끼리 모아야 압축이 잘 된다.
  for (let v = 0; v < g.n; v++) sint(g.x[v] - (v ? g.x[v - 1] : 0));
  for (let v = 0; v < g.n; v++) sint(g.y[v] - (v ? g.y[v - 1] : 0));
  for (let v = 0; v < g.n; v++) uint(g.snap[v]);
  for (let e = 0; e < m; e++) uint(g.tail[e] - (e ? g.tail[e - 1] : 0));
  for (let e = 0; e < m; e++) sint(g.head[e] - g.tail[e]);
  for (let e = 0; e < m; e++) uint((g.forward[e] < INF ? 1 : 0) | (g.backward[e] < INF ? 2 : 0) | (g.forward[e] === g.backward[e] ? 4 : 0) | (g.road[e] << 3));
  for (let e = 0; e < m; e++) {
    if (g.forward[e] < INF) uint(g.forward[e]);
    if (g.backward[e] < INF && g.backward[e] !== g.forward[e]) uint(g.backward[e]);
  }
  for (let e = 0; e < m; e++) uint(g.shapeFirst[e + 1] - g.shapeFirst[e]);
  for (const c of [0, 1]) for (let e = 0; e < m; e++) {
    let prev = (c ? g.y : g.x)[g.tail[e]];
    for (let i = g.shapeFirst[e]; i < g.shapeFirst[e + 1]; i++) { sint(g.shape[2 * i + c] - prev); prev = g.shape[2 * i + c]; }
  }
  return buf.slice(0, p);
}

export function decodeNetwork(buf: Uint8Array): RoadNetwork {
  let p = 0;
  const uint = () => {
    let x = buf[p++];
    if (x < 128) return x;
    x &= 127;
    for (let s = 7; ; s += 7) { const c = buf[p++]; x |= (c & 127) << s; if (c < 128) return x; }
  };
  const sint = () => { const x = uint(); return x & 1 ? -((x + 1) >>> 1) : x >>> 1; };
  if (uint() !== VERSION) throw new Error('도로 데이터 버전이 앱과 맞지 않습니다');
  const n = uint(), m = uint(), points = uint();
  const ints = (size: number) => new Int32Array(size);
  const x = ints(n), y = ints(n), snap = new Uint8Array(n);
  for (let v = 0, c = 0; v < n; v++) x[v] = c += sint();
  for (let v = 0, c = 0; v < n; v++) y[v] = c += sint();
  for (let v = 0; v < n; v++) snap[v] = uint();
  const tail = ints(m), head = ints(m), forward = ints(m), backward = ints(m), road = new Uint8Array(m), flags = new Uint8Array(m);
  for (let e = 0, c = 0; e < m; e++) tail[e] = c += uint();
  for (let e = 0; e < m; e++) head[e] = tail[e] + sint();
  for (let e = 0; e < m; e++) { flags[e] = uint(); road[e] = flags[e] >> 3; }
  for (let e = 0; e < m; e++) {
    const f = flags[e];
    forward[e] = f & 1 ? uint() : INF;
    backward[e] = f & 2 ? (f & 4 ? forward[e] : uint()) : INF;
  }
  const shapeFirst = ints(m + 1), shape = ints(points * 2);
  for (let e = 0; e < m; e++) shapeFirst[e + 1] = shapeFirst[e] + uint();
  for (const c of [0, 1]) for (let e = 0; e < m; e++) {
    let prev = (c ? y : x)[tail[e]];
    for (let i = shapeFirst[e]; i < shapeFirst[e + 1]; i++) shape[2 * i + c] = prev += sint();
  }
  return { n, x, y, snap, tail, head, forward, backward, road, shapeFirst, shape };
}

/** 좌표(도)에서 가장 가까운 출발 가능 노드. maxMeters보다 멀면 -1 */
export function nearestNode(g: RoadNetwork, lon: number, lat: number, maxMeters = 3000): number {
  const px = lon * 1e5, py = lat * 1e5, scale = Math.cos((lat * Math.PI) / 180);
  let best = -1, min = (maxMeters / 1.11195) ** 2;
  for (let v = 0; v < g.n; v++) {
    const dy = g.y[v] - py;
    if (dy * dy >= min) continue;
    const dx = (g.x[v] - px) * scale, d = dx * dx + dy * dy;
    if (d < min && g.snap[v]) { min = d; best = v; }
  }
  return best;
}
