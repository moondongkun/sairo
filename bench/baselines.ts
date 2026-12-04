import { INF, type Hierarchy } from '../packages/engine/src/cch.ts';

export interface Outgoing {
  n: number;
  first: Int32Array;
  head: Int32Array;
  time: Int32Array;
}

export function buildOutgoing(n: number, tail: Int32Array, head: Int32Array, forward: Int32Array, backward: Int32Array): Outgoing {
  const first = new Int32Array(n + 1);
  for (let e = 0; e < tail.length; e++) {
    if (forward[e] < INF) first[tail[e] + 1]++;
    if (backward[e] < INF) first[head[e] + 1]++;
  }
  for (let v = 0; v < n; v++) first[v + 1] += first[v];
  const at = first.slice();
  const to = new Int32Array(first[n]), time = new Int32Array(first[n]);
  for (let e = 0; e < tail.length; e++) {
    if (forward[e] < INF) { to[at[tail[e]]] = head[e]; time[at[tail[e]]++] = forward[e]; }
    if (backward[e] < INF) { to[at[head[e]]] = tail[e]; time[at[head[e]]++] = backward[e]; }
  }
  return { n, first, head: to, time };
}

/** 같은 키를 여러 번 넣고 낡은 항목은 건너뛰는 4진 힙. 키 = 시간 * 2^21 + 노드 */
class Queue {
  size = 0;
  a = new Float64Array(1 << 16);
  push(x: number) {
    if (this.size === this.a.length) { const b = new Float64Array(this.size * 2); b.set(this.a); this.a = b; }
    const a = this.a;
    let i = this.size++;
    while (i > 0) { const p = (i - 1) >> 2; if (a[p] <= x) break; a[i] = a[p]; i = p; }
    a[i] = x;
  }
  pop() {
    const a = this.a, r = a[0], n = --this.size, x = a[n];
    let i = 0;
    for (;;) {
      const c = 4 * i + 1;
      if (c >= n) break;
      let m = c;
      const end = Math.min(c + 4, n);
      for (let j = c + 1; j < end; j++) if (a[j] < a[m]) m = j;
      if (a[m] >= x) break;
      a[i] = a[m]; i = m;
    }
    a[i] = x;
    return r;
  }
}
const SHIFT = 2 ** 21;

export function dijkstra(g: Outgoing, source: number, dist: Int32Array): void {
  dist.fill(INF);
  dist[source] = 0;
  const q = new Queue();
  q.push(source);
  while (q.size) {
    const x = q.pop(), d = Math.floor(x / SHIFT), v = x - d * SHIFT;
    if (d > dist[v]) continue;
    for (let a = g.first[v]; a < g.first[v + 1]; a++) {
      const t = d + g.time[a], u = g.head[a];
      if (t < dist[u]) { dist[u] = t; q.push(t * SHIFT + u); }
    }
  }
}

/** 동시 확장: 모두가 동시에 퍼져 나가 전원이 처음 도달한 장소를 찾는다. 가장 늦는 사람의 시간을 돌려준다. */
export class Simultaneous {
  g: Outgoing;
  isPlace: Uint8Array;
  dist: Int32Array[] = [];
  constructor(g: Outgoing, places: ArrayLike<number>) {
    this.g = g;
    this.isPlace = new Uint8Array(g.n);
    for (let i = 0; i < places.length; i++) this.isPlace[places[i]] = 1;
  }
  run(sources: ArrayLike<number>): number {
    const { g, isPlace } = this, k = sources.length;
    while (this.dist.length < k) this.dist.push(new Int32Array(g.n).fill(INF));
    const queues = Array.from({ length: k }, () => new Queue());
    const touched: number[][] = Array.from({ length: k }, () => []);
    const arrived = new Map<number, number>();
    for (let i = 0; i < k; i++) { this.dist[i][sources[i]] = 0; queues[i].push(sources[i]); touched[i].push(sources[i]); }
    let result = INF;
    for (;;) {
      let i = -1, best = Infinity;
      for (let j = 0; j < k; j++) if (queues[j].size && queues[j].a[0] < best) { best = queues[j].a[0]; i = j; }
      if (i < 0) break;
      const x = queues[i].pop(), d = Math.floor(x / SHIFT), v = x - d * SHIFT, dist = this.dist[i];
      if (d > dist[v]) continue;
      if (isPlace[v]) {
        const c = (arrived.get(v) ?? 0) + 1;
        if (c === k) { result = d; break; }
        arrived.set(v, c);
      }
      for (let a = g.first[v]; a < g.first[v + 1]; a++) {
        const t = d + g.time[a], u = g.head[a];
        if (t < dist[u]) { if (dist[u] === INF) touched[i].push(u); dist[u] = t; queues[i].push(t * SHIFT + u); }
      }
    }
    for (let i = 0; i < k; i++) for (const v of touched[i]) this.dist[i][v] = INF;
    return result;
  }
}

/**
 * PHAST: 계층을 위에서 아래로 한 번 훑어 모든 시간을 구한다.
 * places만 계산하면 RPHAST다. 장소에 필요한 노드만 미리 골라 작은 배열로 옮긴다.
 */
export class Phast {
  h: Hierarchy;
  order: Int32Array;
  first: Int32Array;
  from: Int32Array;
  time: Int32Array;
  places: Int32Array;
  dist: Int32Array;
  upDist: Int32Array;
  constructor(h: Hierarchy, places: ArrayLike<number>, restricted: boolean) {
    this.h = h;
    const need = new Uint8Array(h.n);
    if (restricted) {
      for (let i = 0; i < places.length; i++) need[places[i]] = 1;
      for (let v = 0; v < h.n; v++) if (need[v]) for (let a = h.first[v]; a < h.first[v + 1]; a++) if (h.down[a] < INF) need[h.head[a]] = 1;
    } else need.fill(1);
    const index = new Int32Array(h.n).fill(-1), order: number[] = [];
    for (let v = h.n - 1; v >= 0; v--) if (need[v]) { index[v] = order.length; order.push(v); }
    this.order = Int32Array.from(order);
    this.first = new Int32Array(order.length + 1);
    let m = 0;
    for (let i = 0; i < order.length; i++) { const v = order[i]; for (let a = h.first[v]; a < h.first[v + 1]; a++) if (h.down[a] < INF) m++; this.first[i + 1] = m; }
    this.from = new Int32Array(m);
    this.time = new Int32Array(m);
    m = 0;
    for (const v of order) for (let a = h.first[v]; a < h.first[v + 1]; a++) if (h.down[a] < INF) { this.from[m] = index[h.head[a]]; this.time[m++] = h.down[a]; }
    this.places = Int32Array.from(places, (p) => index[p]);
    this.dist = new Int32Array(order.length * 8);
    this.upDist = new Int32Array(h.n).fill(INF);
  }
  run(sources: ArrayLike<number>): number {
    const { h, order, first, from, time, dist, upDist } = this, k = sources.length, size = order.length;
    dist.fill(INF, 0, size * k);
    for (let i = 0; i < k; i++) {
      upDist[sources[i]] = 0;
      const path: number[] = [];
      for (let v = sources[i]; ; v = h.head[h.first[v]]) {
        path.push(v);
        const d = upDist[v];
        for (let a = h.first[v]; a < h.first[v + 1]; a++) if (d + h.up[a] < upDist[h.head[a]]) upDist[h.head[a]] = d + h.up[a];
        if (h.first[v] === h.first[v + 1]) break;
      }
      // order는 번호 내림차순이므로 이진 탐색으로 위치를 찾는다.
      for (const v of path) {
        let lo = 0, hi = size - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (order[mid] > v) lo = mid + 1; else hi = mid; }
        if (order[lo] === v) dist[lo * k + i] = upDist[v];
        upDist[v] = INF;
      }
    }
    for (let x = 0; x < size; x++) {
      const base = x * k, end = first[x + 1];
      for (let a = first[x]; a < end; a++) {
        const f = from[a] * k, w = time[a];
        for (let i = 0; i < k; i++) { const d = dist[f + i] + w; if (d < dist[base + i]) dist[base + i] = d; }
      }
    }
    let best = INF;
    for (const p of this.places) {
      let max = 0;
      for (let i = 0; i < k; i++) if (dist[p * k + i] > max) max = dist[p * k + i];
      if (max < best) best = max;
    }
    return best;
  }
}
