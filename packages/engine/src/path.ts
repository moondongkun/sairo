import { INF, type Hierarchy } from './cch.ts';

/** 노드별 들어오는 간선. path와 화면에서 쓴다. */
export interface Incoming {
  first: Int32Array;
  from: Int32Array;
  time: Int32Array;
  edge: Int32Array;
}

/** 간선 배열(계층 번호 기준)에서 들어오는 간선 목록을 만든다. */
export function buildIncoming(n: number, tail: Int32Array, head: Int32Array, forward: Int32Array, backward: Int32Array): Incoming {
  const first = new Int32Array(n + 1);
  const m = tail.length;
  for (let e = 0; e < m; e++) {
    if (forward[e] < INF) first[head[e] + 1]++;
    if (backward[e] < INF) first[tail[e] + 1]++;
  }
  for (let v = 0; v < n; v++) first[v + 1] += first[v];
  const at = first.slice();
  const size = first[n];
  const from = new Int32Array(size), time = new Int32Array(size), edge = new Int32Array(size);
  const add = (u: number, v: number, w: number, e: number) => {
    const i = at[v]++;
    from[i] = u;
    time[i] = w;
    edge[i] = e;
  };
  for (let e = 0; e < m; e++) {
    if (forward[e] < INF) add(tail[e], head[e], forward[e], e);
    if (backward[e] < INF) add(head[e], tail[e], backward[e], e);
  }
  return { first, from, time, edge };
}

/** 출발지에서 모든 노드까지의 시간. 지도 애니메이션에 쓴다. */
export function allDistances(h: Hierarchy, source: number, out: Int32Array = new Int32Array(h.n)): Int32Array {
  const { n, first, head, up, down } = h;
  out.fill(INF);
  out[source] = 0;
  for (let v = source; ; v = head[first[v]]) {
    const dv = out[v];
    for (let a = first[v]; a < first[v + 1]; a++) if (dv + up[a] < out[head[a]]) out[head[a]] = dv + up[a];
    if (first[v] === first[v + 1]) break;
  }
  for (let v = n - 1; v >= 0; v--) {
    let best = out[v];
    for (let a = first[v]; a < first[v + 1]; a++) {
      const d = out[head[a]] + down[a];
      if (d < best) best = d;
    }
    out[v] = best;
  }
  return out;
}

/** allDistances 결과로 target까지의 경로를 되짚는다. 지나는 노드를 출발지부터 돌려준다. 모든 도로 시간은 1 이상이어야 한다. */
export function tracePath(incoming: Incoming, dist: Int32Array, target: number): { nodes: number[]; edges: number[] } | null {
  if (dist[target] >= INF) return null;
  const nodes = [target], edges: number[] = [];
  let v = target;
  while (dist[v] > 0) {
    let next = -1;
    for (let i = incoming.first[v]; i < incoming.first[v + 1]; i++) {
      const u = incoming.from[i];
      if (dist[u] + incoming.time[i] === dist[v]) {
        next = u;
        edges.push(incoming.edge[i]);
        break;
      }
    }
    if (next < 0) return null;
    nodes.push(next);
    v = next;
  }
  return { nodes: nodes.reverse(), edges: edges.reverse() };
}

/**
 * 한 출발지에서 필요한 곳까지만 시간을 구한다. 값은 언제나 allDistances와 같다.
 * 구역으로 들어가는 길은 모두 경계를 지난다. 경계가 전부 정한 시간보다 멀면 그 구역은 통째로 건너뛴다.
 */
export class Distances {
  /** 구한 노드의 시간. within(limit)을 부른 뒤에는 limit 안의 모든 노드가 정확하고, 나머지는 정확하거나 INF다 */
  readonly time: Int32Array;
  /** within으로 훑은 노드 구간 [처음, 끝]을 번호 순서로 늘어놓은 것. limit 안의 노드는 모두 여기에 있다 */
  spans: number[] = [];
  private readonly h: Hierarchy;
  private readonly low: Int32Array;
  private readonly source: number;
  private readonly known: Uint8Array;
  private limit = -1;

  /** low[v]는 v의 하위 구역에서 가장 작은 번호다(MeetingFinder.low). */
  constructor(h: Hierarchy, low: Int32Array, source: number) {
    this.h = h;
    this.low = low;
    this.source = source;
    this.known = new Uint8Array(h.n);
    const { first, head, up } = h, time = (this.time = new Int32Array(h.n).fill(INF));
    time[source] = 0;
    for (let v = source; first[v] < first[v + 1]; v = head[first[v]]) {
      const dv = time[v];
      if (dv < INF) for (let a = first[v]; a < first[v + 1]; a++) if (dv + up[a] < time[head[a]]) time[head[a]] = dv + up[a];
    }
  }

  /** 노드 하나까지의 시간. 갈 수 없으면 INF */
  at(target: number): number {
    const { first, head } = this.h, { known } = this, path: number[] = [];
    for (let v = target; !known[v]; v = head[first[v]]) {
      path.push(v);
      if (first[v] === first[v + 1]) break;
    }
    for (let i = path.length - 1; i >= 0; i--) this.settle(path[i]);
    return this.time[target];
  }

  /** limit 안에 닿는 모든 노드의 시간을 구한다. */
  within(limit: number): this {
    if (limit <= this.limit) return this;
    this.limit = limit;
    const { first, head } = this.h, { time, low, source } = this, spans: number[] = [];
    let end = -1;
    for (let v = this.h.n - 1; v >= 0; v--) {
      const from = first[v], to = first[v + 1];
      let inside = from === to || (source <= v && source >= low[v]);
      for (let a = from; !inside && a < to; a++) inside = time[head[a]] <= limit;
      if (!inside) {
        if (end >= 0) { spans.push(end, v + 1); end = -1; }
        v = low[v];
        continue;
      }
      if (end < 0) end = v;
      this.settle(v);
    }
    if (end >= 0) spans.push(end, 0);
    this.spans = spans.reverse();
    return this;
  }

  private settle(v: number): void {
    const { first, head, down } = this.h, { time } = this;
    let best = time[v];
    for (let a = first[v]; a < first[v + 1]; a++) { const d = time[head[a]] + down[a]; if (d < best) best = d; }
    time[v] = best;
    this.known[v] = 1;
  }
}
