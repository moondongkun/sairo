/**
 * 도로망을 적은 교차점만 끊어 둘로 나누는 일을 반복해 제거 순서를 정한다 (Inertial Flow).
 * 돌려주는 rank[v]는 작을수록 먼저 제거된다.
 */
export function nestedDissection(n: number, tail: Int32Array, head: Int32Array, x: Float64Array, y: Float64Array): Int32Array {
  const m = tail.length;
  const first = new Int32Array(n + 1);
  for (let e = 0; e < m; e++) { first[tail[e] + 1]++; first[head[e] + 1]++; }
  for (let v = 0; v < n; v++) first[v + 1] += first[v];
  const at = first.slice(), adj = new Int32Array(2 * m);
  for (let e = 0; e < m; e++) { adj[at[tail[e]]++] = head[e]; adj[at[head[e]]++] = tail[e]; }

  // 막다른 길은 먼저 제거해도 새 간선이 생기지 않는다.
  const degree = new Int32Array(n), removed = new Uint8Array(n), peeled: number[] = [];
  for (let v = 0; v < n; v++) { degree[v] = first[v + 1] - first[v]; if (degree[v] <= 1) { peeled.push(v); removed[v] = 1; } }
  for (let i = 0; i < peeled.length; i++) {
    const v = peeled[i];
    for (let a = first[v]; a < first[v + 1]; a++) { const u = adj[a]; if (!removed[u] && --degree[u] <= 1) { removed[u] = 1; peeled.push(u); } }
  }
  const core: number[] = [];
  for (let v = 0; v < n; v++) if (!removed[v]) core.push(v);
  const perm = Int32Array.from(core);

  const local = new Int32Array(n).fill(-1);
  const stack: [number, number][] = [[0, perm.length]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    const size = hi - lo;
    if (size <= 1) continue;
    const nodes = perm.slice(lo, hi);
    for (let i = 0; i < size; i++) local[nodes[i]] = i;
    const net = localNetwork(nodes, first, adj, local);
    for (let i = 0; i < size; i++) local[nodes[i]] = -1;
    if (size <= 24) {
      const order = minDegree(size, net.first, net.to);
      for (let i = 0; i < size; i++) perm[lo + i] = nodes[order[i]];
      continue;
    }
    const side = bisect(nodes, net, x, y);
    const groups: number[][] = [[], [], []];
    for (let i = 0; i < size; i++) groups[side[i]].push(nodes[i]);
    let p = lo;
    for (const g of groups) for (const v of g) perm[p++] = v;
    const a = groups[0].length, b = groups[1].length;
    stack.push([lo, lo + a], [lo + a, lo + a + b]);
  }

  const rank = new Int32Array(n);
  let r = 0;
  for (const v of peeled) rank[v] = r++;
  for (const v of perm) rank[v] = r++;
  return rank;
}

interface Net { first: Int32Array; to: Int32Array; rev: Int32Array }

function localNetwork(nodes: Int32Array, first: Int32Array, adj: Int32Array, local: Int32Array): Net {
  const n = nodes.length, start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) for (let a = first[nodes[i]]; a < first[nodes[i] + 1]; a++) if (local[adj[a]] >= 0 && local[adj[a]] !== i) start[i + 1]++;
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const at = start.slice(), to = new Int32Array(start[n]), rev = new Int32Array(start[n]);
  for (let i = 0; i < n; i++) for (let a = first[nodes[i]]; a < first[nodes[i] + 1]; a++) {
    const j = local[adj[a]];
    if (j <= i) continue;
    const p = at[i]++, q = at[j]++;
    to[p] = j; to[q] = i; rev[p] = q; rev[q] = p;
  }
  return { first: start, to, rev };
}

const DIRECTIONS = [[1, 0], [0, 1], [0.7071, 0.7071], [0.7071, -0.7071]];

/** 0과 1은 나뉜 두 구역, 2는 둘을 가르는 노드 */
function bisect(nodes: Int32Array, net: Net, x: Float64Array, y: Float64Array): Uint8Array {
  const n = nodes.length, quota = Math.max(1, Math.floor(n * 0.28));
  let bestFlow = Infinity, best: Uint8Array | null = null;
  const keys = new Float64Array(n), kind = new Uint8Array(n);
  const level = new Int32Array(n), queue = new Int32Array(n), iter = new Int32Array(n);
  const path = new Int32Array(n);
  for (const [dx, dy] of DIRECTIONS) {
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < n; i++) { const p = x[nodes[i]] * dx + y[nodes[i]] * dy; keys[i] = p; if (p < min) min = p; if (p > max) max = p; }
    const scale = max > min ? 1073741823 / (max - min) : 0;
    for (let i = 0; i < n; i++) keys[i] = Math.floor((keys[i] - min) * scale) * 2097152 + i;
    keys.sort();
    kind.fill(0);
    const order = Int32Array.from(keys, (k) => k % 2097152);
    for (let i = 0; i < quota; i++) { kind[order[i]] = 1; kind[order[n - 1 - i]] = 2; }

    const flow = new Int8Array(net.to.length);
    let total = 0;
    for (;;) {
      level.fill(-1);
      let qh = 0, qt = 0, reached = false;
      for (let i = 0; i < quota; i++) { level[order[i]] = 0; queue[qt++] = order[i]; }
      while (qh < qt) {
        const v = queue[qh++];
        if (kind[v] === 2) { reached = true; continue; }
        for (let a = net.first[v]; a < net.first[v + 1]; a++) if (flow[a] < 1 && level[net.to[a]] < 0) { level[net.to[a]] = level[v] + 1; queue[qt++] = net.to[a]; }
      }
      if (!reached) break;
      for (let i = 0; i < n; i++) iter[i] = net.first[i];
      for (let s = 0; s < quota && total < bestFlow; s++) {
        let depth = 0, v = order[s];
        for (;;) {
          if (kind[v] === 2) {
            for (let d = 0; d < depth; d++) { flow[path[d]]++; flow[net.rev[path[d]]]--; }
            total++;
            depth = 0; v = order[s];
            if (total >= bestFlow) break;
            continue;
          }
          let moved = false;
          for (; iter[v] < net.first[v + 1]; iter[v]++) {
            const a = iter[v];
            if (flow[a] < 1 && level[net.to[a]] === level[v] + 1) { path[depth++] = a; v = net.to[a]; moved = true; break; }
          }
          if (moved) continue;
          if (depth === 0) break;
          v = net.to[net.rev[path[--depth]]];
          iter[v]++;
        }
      }
      if (total >= bestFlow) break;
    }
    if (total >= bestFlow) continue;
    bestFlow = total;
    const side = new Uint8Array(n);
    for (let i = 0; i < n; i++) side[i] = level[i] >= 0 ? 0 : 1;
    const cutA = new Set<number>(), cutB = new Set<number>();
    for (let i = 0; i < n; i++) if (side[i] === 0) for (let a = net.first[i]; a < net.first[i + 1]; a++) if (side[net.to[a]] === 1) { cutA.add(i); cutB.add(net.to[a]); }
    for (const v of cutA.size <= cutB.size ? cutA : cutB) side[v] = 2;
    best = side;
    if (total === 0) break;
  }
  return best!;
}

function minDegree(n: number, first: Int32Array, to: Int32Array): number[] {
  const mask = new Int32Array(n), order: number[] = [];
  for (let i = 0; i < n; i++) for (let a = first[i]; a < first[i + 1]; a++) mask[i] |= 1 << to[a];
  let left = (1 << n) - 1;
  const count = (b: number) => { let c = 0; for (; b; b &= b - 1) c++; return c; };
  while (left) {
    let v = -1, min = 99;
    for (let i = 0; i < n; i++) if (left & (1 << i)) { const c = count(mask[i] & left); if (c < min) { min = c; v = i; } }
    left &= ~(1 << v);
    const around = mask[v] & left;
    for (let i = 0; i < n; i++) if (around & (1 << i)) mask[i] |= around & ~(1 << i);
    order.push(v);
  }
  return order;
}
