import { buildHierarchy, INF, type Edges, type Hierarchy } from '../src/index.ts';

export function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface TestNetwork extends Edges { n: number; hierarchy: Hierarchy }

/** 일방통행, 끊긴 구간, 길이 0인 도로, 중복 도로가 섞인 격자 도로망 */
export function randomNetwork(rnd: () => number, zeroLength = true): TestNetwork {
  const w = 2 + Math.floor(rnd() * 9), hgt = 2 + Math.floor(rnd() * 9), n = w * hgt;
  const tail: number[] = [], head: number[] = [], forward: number[] = [], backward: number[] = [];
  const time = () => (zeroLength && rnd() < 0.05 ? 0 : 1 + Math.floor(rnd() * 60));
  const add = (a: number, b: number) => {
    const kind = rnd();
    if (kind < 0.12) return;
    tail.push(a); head.push(b);
    forward.push(kind < 0.22 ? INF : time());
    backward.push(kind > 0.88 ? INF : time());
  };
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    const v = y * w + x;
    if (x + 1 < w) add(v, v + 1);
    if (y + 1 < hgt) add(v, v + w);
    if (rnd() < 0.08) add(v, Math.floor(rnd() * n));
  }
  const rank = Int32Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rank[i], rank[j]] = [rank[j], rank[i]]; }
  const edges = { tail: Int32Array.from(tail), head: Int32Array.from(head), forward: Int32Array.from(forward), backward: Int32Array.from(backward) };
  const { hierarchy, newId } = buildHierarchy(n, edges, rank);
  return { n, hierarchy, tail: edges.tail.map((v) => newId[v]), head: edges.head.map((v) => newId[v]), forward: edges.forward, backward: edges.backward };
}
