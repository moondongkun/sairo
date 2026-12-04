/** 갈 수 없음. INF + INF가 Int32 범위를 넘지 않는 값이다. */
export const INF = 0x3fffffff;

/**
 * Customizable Contraction Hierarchy.
 * 노드 번호는 제거 트리의 후위 순서다. 따라서 v의 하위 구역은 [low[v], v] 구간이다.
 */
export interface Hierarchy {
  n: number;
  /** v의 상향 간선은 first[v] .. first[v+1] */
  first: Int32Array;
  head: Int32Array;
  /** v → head 이동시간 (0.1초) */
  up: Int32Array;
  /** head → v 이동시간 (0.1초) */
  down: Int32Array;
}

export interface Edges {
  tail: Int32Array;
  head: Int32Array;
  /** tail → head, 일방통행이면 반대쪽은 INF */
  forward: Int32Array;
  backward: Int32Array;
}

/** rank[v] 순서로 노드를 제거해 계층을 만든다. newId[v]는 v의 새 번호다. */
export function buildHierarchy(n: number, edges: Edges, rank: Int32Array): { hierarchy: Hierarchy; newId: Int32Array } {
  const initial = contract(n, edges, rank);
  const post = postorder(n, initial.first, initial.head);
  const newId = new Int32Array(n);
  for (let v = 0; v < n; v++) newId[v] = post[rank[v]];
  const { first, head } = contract(n, edges, newId);
  const hierarchy: Hierarchy = { n, first, head, up: new Int32Array(head.length), down: new Int32Array(head.length) };
  customize(hierarchy, edges, newId);
  return { hierarchy, newId };
}

/** 이미 계층 순서로 번호가 매겨진 도로망(앱에 싣는 데이터)에서 계층을 만든다. */
export function buildOrdered(n: number, edges: Edges): Hierarchy {
  const id = Int32Array.from({ length: n }, (_, v) => v);
  const { first, head } = contract(n, edges, id);
  const h: Hierarchy = { n, first, head, up: new Int32Array(head.length), down: new Int32Array(head.length) };
  customize(h, edges, id);
  return h;
}

function contract(n: number, edges: Edges, id: Int32Array) {
  const start = new Int32Array(n + 1);
  const m = edges.tail.length;
  for (let e = 0; e < m; e++) start[Math.min(id[edges.tail[e]], id[edges.head[e]]) + 1]++;
  for (let v = 0; v < n; v++) start[v + 1] += start[v];
  const fill = start.slice();
  const neighbor = new Int32Array(m);
  for (let e = 0; e < m; e++) {
    const a = id[edges.tail[e]], b = id[edges.head[e]];
    neighbor[fill[Math.min(a, b)]++] = Math.max(a, b);
  }

  const first = new Int32Array(n + 1);
  let head = new Int32Array(Math.max(16, m * 2));
  const firstChild = new Int32Array(n).fill(-1);
  const sibling = new Int32Array(n).fill(-1);
  const mark = new Int32Array(n).fill(-1);
  let size = 0;
  for (let v = 0; v < n; v++) {
    const begin = size;
    const add = (u: number) => {
      if (u === v || mark[u] === v) return;
      mark[u] = v;
      if (size === head.length) {
        const bigger = new Int32Array(head.length * 2);
        bigger.set(head);
        head = bigger;
      }
      head[size++] = u;
    };
    for (let i = start[v]; i < start[v + 1]; i++) add(neighbor[i]);
    for (let c = firstChild[v]; c >= 0; c = sibling[c]) {
      for (let a = first[c]; a < first[c + 1]; a++) add(head[a]);
    }
    head.subarray(begin, size).sort();
    if (size > begin) {
      const parent = head[begin];
      sibling[v] = firstChild[parent];
      firstChild[parent] = v;
    }
    first[v + 1] = size;
  }
  return { first, head: head.slice(0, size) };
}

/** 부모가 항상 자식보다 뒤에 오고 하위 구역이 연속하도록 번호를 다시 매긴다. */
function postorder(n: number, first: Int32Array, head: Int32Array): Int32Array {
  const size = new Int32Array(n).fill(1);
  for (let v = 0; v < n; v++) if (first[v] < first[v + 1]) size[head[first[v]]] += size[v];
  const id = new Int32Array(n);
  const next = new Int32Array(n);
  let rootStart = 0;
  for (let v = n - 1; v >= 0; v--) {
    let begin: number;
    if (first[v] < first[v + 1]) {
      const p = head[first[v]];
      begin = next[p];
      next[p] += size[v];
    } else {
      begin = rootStart;
      rootStart += size[v];
    }
    id[v] = begin + size[v] - 1;
    next[v] = begin;
  }
  return id;
}

/** 이동시간을 계층에 반영한다. 속도 정보만 바뀌면 이 단계만 다시 실행하면 된다. */
export function customize(h: Hierarchy, edges: Edges, id: Int32Array): void {
  const { n, first, head, up, down } = h;
  up.fill(INF);
  down.fill(INF);
  for (let e = 0; e < edges.tail.length; e++) {
    const a = id[edges.tail[e]], b = id[edges.head[e]];
    if (a === b) continue;
    const low = Math.min(a, b), high = Math.max(a, b);
    const arc = findArc(h, low, high);
    const toHigh = a < b ? edges.forward[e] : edges.backward[e];
    const toLow = a < b ? edges.backward[e] : edges.forward[e];
    if (toHigh < up[arc]) up[arc] = toHigh;
    if (toLow < down[arc]) down[arc] = toLow;
  }
  for (let v = 0; v < n; v++) {
    const end = first[v + 1];
    for (let i = first[v]; i < end; i++) {
      const upI = up[i], downI = down[i];
      let p = first[head[i]];
      for (let j = i + 1; j < end; j++) {
        const w = head[j];
        while (head[p] !== w) p++;
        const toW = downI + up[j];
        const fromW = down[j] + upI;
        if (toW < up[p]) up[p] = toW;
        if (fromW < down[p]) down[p] = fromW;
      }
    }
  }
}

function findArc(h: Hierarchy, low: number, high: number): number {
  let lo = h.first[low], hi = h.first[low + 1] - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (h.head[mid] < high) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
