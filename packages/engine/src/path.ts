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
