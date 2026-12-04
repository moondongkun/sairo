import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { buildHierarchy, encodeNetwork, INF, nearestNode, type RoadNetwork } from '../../packages/engine/src/index.ts';
import { extract, meters, type RawEdge, type RawPlace } from './extract.ts';
import { nestedDissection } from './order.ts';

const root = new URL('../../', import.meta.url);
const timed = <T>(name: string, run: () => T): T => { const t = performance.now(); const r = run(); console.log(`${name}: ${((performance.now() - t) / 1000).toFixed(1)}초`); return r; };

const raw = timed('OSM 읽기', () => extract(new URL('data/raw/south-korea-latest.osm.pbf', root).pathname.replace(/^\/([A-Z]:)/i, '$1')));
const edges = keepConnected(mergeChains(raw.edges, raw.lon.length), raw.lon.length);

const index = new Int32Array(raw.lon.length).fill(-1), nodes: number[] = [];
for (const e of edges) for (const v of [e.a, e.b]) if (index[v] < 0) { index[v] = nodes.length; nodes.push(v); }
const n = nodes.length;
console.log(`교차점 ${n.toLocaleString()}개, 구간 ${edges.length.toLocaleString()}개`);
const columns = {
  tail: Int32Array.from(edges, (e) => index[e.a]), head: Int32Array.from(edges, (e) => index[e.b]),
  forward: Int32Array.from(edges, (e) => (e.forward < 0 ? INF : e.forward)), backward: Int32Array.from(edges, (e) => (e.backward < 0 ? INF : e.backward)),
};
const rank = timed('구역 나누기', () => nestedDissection(n, columns.tail, columns.head, Float64Array.from(nodes, (v) => raw.lon[v] * 0.8), Float64Array.from(nodes, (v) => raw.lat[v])));
const { hierarchy, newId } = timed('계층 만들기', () => buildHierarchy(n, columns, rank));
console.log(`계층 간선 ${hierarchy.head.length.toLocaleString()}개`);

const x = new Int32Array(n), y = new Int32Array(n), snap = new Uint8Array(n);
nodes.forEach((v, i) => { x[newId[i]] = Math.round(raw.lon[v] / 100); y[newId[i]] = Math.round(raw.lat[v] / 100); });
// 간선을 새 번호의 작은 쪽 기준으로 정렬한다.
const sorted = edges.map((e) => {
  const a = newId[index[e.a]], b = newId[index[e.b]];
  if (a <= b) return { ...e, a, b };
  const shape: number[] = [];
  for (let i = e.shape.length - 2; i >= 0; i -= 2) shape.push(e.shape[i], e.shape[i + 1]);
  return { ...e, a: b, b: a, forward: e.backward, backward: e.forward, shape };
}).sort((p, q) => p.a - q.a || p.b - q.b);
const shapeFirst = new Int32Array(sorted.length + 1), shape: number[] = [];
sorted.forEach((e, i) => {
  if (e.road >= 2) snap[e.a] = snap[e.b] = 1;
  const line = [x[e.a], y[e.a], ...e.shape.map((c) => Math.round(c / 100)), x[e.b], y[e.b]];
  simplify(line, 9, shape);
  shapeFirst[i + 1] = shape.length / 2;
});
const network: RoadNetwork = {
  n, x, y, snap,
  tail: Int32Array.from(sorted, (e) => e.a), head: Int32Array.from(sorted, (e) => e.b),
  forward: Int32Array.from(sorted, (e) => (e.forward < 0 ? INF : e.forward)), backward: Int32Array.from(sorted, (e) => (e.backward < 0 ? INF : e.backward)),
  road: Uint8Array.from(sorted, (e) => e.road), shapeFirst, shape: Int32Array.from(shape),
};

const places = timed('장소 고르기', () => choosePlaces(raw.places, raw.food, network));
const bytes = encodeNetwork(network), zipped = gzipSync(bytes, { level: 9 });
const json = JSON.stringify(places), zippedJson = gzipSync(json, { level: 9 });
for (const dir of ['data/graph/', 'apps/mobile/public/graph/']) {
  mkdirSync(new URL(dir, root), { recursive: true });
  // .gz로 끝나면 안드로이드 빌드가 압축을 풀어버리므로 .bin을 쓴다.
  writeFileSync(new URL(dir + 'roads.bin', root), zipped);
  writeFileSync(new URL(dir + 'places.bin', root), zippedJson);
}
console.log(`저장: 도로 ${(zipped.length / 1e6).toFixed(1)}MB, 장소 ${(zippedJson.length / 1e6).toFixed(1)}MB`);

/** 갈림길이 아닌 점을 없애 이어진 구간을 합친다. */
function mergeChains(list: RawEdge[], size: number): RawEdge[] {
  const degree = new Uint8Array(size), slots = new Int32Array(size * 2).fill(-1);
  const alive = list.filter((e) => e.a !== e.b);
  alive.forEach((e, i) => { for (const v of [e.a, e.b]) { if (degree[v] < 2) slots[2 * v + degree[v]] = i; if (degree[v] < 3) degree[v]++; } });
  const result: (RawEdge | null)[] = alive;
  for (let v = 0; v < size; v++) {
    if (degree[v] !== 2) continue;
    const i = slots[2 * v], j = slots[2 * v + 1], e = result[i]!, f = result[j]!;
    if (e.road !== f.road || e.length + f.length > (e.road === 0 ? 4000 : 500)) continue;
    const from = e.a === v ? e.b : e.a, to = f.a === v ? f.b : f.a;
    if (from === to) continue;
    const p = e.b === v ? e : flip(e), q = f.a === v ? f : flip(f);
    result[i] = {
      a: from, b: to, road: e.road, length: e.length + f.length,
      forward: p.forward < 0 || q.forward < 0 ? -1 : p.forward + q.forward,
      backward: p.backward < 0 || q.backward < 0 ? -1 : p.backward + q.backward,
      shape: [...p.shape, raw.lon[v], raw.lat[v], ...q.shape],
    };
    result[j] = null;
    degree[v] = 0;
    if (slots[2 * to] === j) slots[2 * to] = i;
    else if (slots[2 * to + 1] === j) slots[2 * to + 1] = i;
  }
  return result.filter((e): e is RawEdge => e !== null && (e.forward >= 0 || e.backward >= 0));
}

function flip(e: RawEdge): RawEdge {
  const shape: number[] = [];
  for (let i = e.shape.length - 2; i >= 0; i -= 2) shape.push(e.shape[i], e.shape[i + 1]);
  return { ...e, a: e.b, b: e.a, forward: e.backward, backward: e.forward, shape };
}

/** 서로 오갈 수 있는 큰 덩어리(육지, 제주 등)만 남긴다. */
function keepConnected(list: RawEdge[], size: number): RawEdge[] {
  const build = (reverse: boolean) => {
    const first = new Int32Array(size + 1), arcs: [number, number][] = [];
    for (const e of list) {
      if (e.forward >= 0) arcs.push(reverse ? [e.b, e.a] : [e.a, e.b]);
      if (e.backward >= 0) arcs.push(reverse ? [e.a, e.b] : [e.b, e.a]);
    }
    for (const [u] of arcs) first[u + 1]++;
    for (let v = 0; v < size; v++) first[v + 1] += first[v];
    const at = first.slice(), to = new Int32Array(arcs.length);
    for (const [u, v] of arcs) to[at[u]++] = v;
    return { first, to };
  };
  const g = build(false), r = build(true);
  const seen = new Uint8Array(size), finish: number[] = [], iter = g.first.slice(0, size);
  for (let s = 0; s < size; s++) {
    if (seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const v = stack[stack.length - 1];
      if (iter[v] < g.first[v + 1]) { const u = g.to[iter[v]++]; if (!seen[u]) { seen[u] = 1; stack.push(u); } }
      else { finish.push(v); stack.pop(); }
    }
  }
  const comp = new Int32Array(size).fill(-1), sizes: number[] = [];
  for (let i = finish.length - 1; i >= 0; i--) {
    if (comp[finish[i]] >= 0) continue;
    const id = sizes.length, stack = [finish[i]];
    comp[finish[i]] = id;
    let count = 0;
    while (stack.length) { const v = stack.pop()!; count++; for (let a = r.first[v]; a < r.first[v + 1]; a++) if (comp[r.to[a]] < 0) { comp[r.to[a]] = id; stack.push(r.to[a]); } }
    sizes.push(count);
  }
  console.log('연결된 덩어리:', sizes.filter((s) => s >= 300).sort((a, b) => b - a).join(', '));
  return list.filter((e) => comp[e.a] === comp[e.b] && sizes[comp[e.a]] >= 300);
}

/** 선에서 tolerance보다 작게 벗어난 점을 뺀다 (Douglas-Peucker). 양 끝은 결과에 넣지 않는다. */
function simplify(line: number[], tolerance: number, out: number[]): void {
  const visit = (a: number, b: number) => {
    let far = -1, max = tolerance;
    const ax = line[2 * a], ay = line[2 * a + 1], dx = line[2 * b] - ax, dy = line[2 * b + 1] - ay, len = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const px = line[2 * i] - ax, py = line[2 * i + 1] - ay;
      const d = len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
      if (d > max) { max = d; far = i; }
    }
    if (far < 0) return;
    visit(a, far); out.push(line[2 * far], line[2 * far + 1]); visit(far, b);
  };
  visit(0, line.length / 2 - 1);
}

/** 검색용 장소와, 그중 만남 장소로 추천할 곳(node가 있는 곳)을 고른다. */
function choosePlaces(list: RawPlace[], food: number[], g: RoadNetwork) {
  const cell = (lon: number, lat: number) => `${Math.floor(lon / 0.006)},${Math.floor(lat / 0.005)}`;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < food.length; i += 2) { const c = cell(food[i], food[i + 1]); if (!grid.has(c)) grid.set(c, []); grid.get(c)!.push(i); }
  const around = (lon: number, lat: number) => {
    let count = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of grid.get(cell(lon + dx * 0.006, lat + dy * 0.005)) ?? []) if (meters(lon * 1e7, lat * 1e7, food[i] * 1e7, food[i + 1] * 1e7) < 500) count++;
    return count;
  };
  const order: Record<string, number> = { station: 0, terminal: 1, area: 2, landmark: 3 };
  const byName = new Map<string, RawPlace[]>(), kept: (RawPlace & { food: number })[] = [];
  for (const p of [...list].sort((a, b) => order[a.kind] - order[b.kind])) {
    const name = p.kind === 'station' ? p.name.replace(/\s*\(.*\)$/, '').replace(/역?$/, '역') : p.name;
    const same = byName.get(name) ?? [];
    if (same.some((q) => meters(p.lon * 1e7, p.lat * 1e7, q.lon * 1e7, q.lat * 1e7) < 1200)) continue;
    same.push(p);
    byName.set(name, same);
    kept.push({ ...p, name, food: around(p.lon, p.lat) });
  }
  const chosen: RawPlace[] = [];
  const out = kept.map((p) => {
    // 터미널은 이름으로 거르고, 시·군·구는 한 지점으로 볼 수 없어 추천하지 않는다.
    const usable = p.kind === 'station' || (p.kind === 'terminal' ? /터미널$/.test(p.name.replace(/\s*\(.*\)$/, '')) : p.kind === 'area' && !/(시|군|구|지구|아파트|방면\))$/.test(p.name));
    const need = !usable ? Infinity : p.kind === 'area' ? 20 : 5;
    let node = -1;
    if (p.food >= need && !(p.kind !== 'station' && chosen.some((q) => meters(p.lon * 1e7, p.lat * 1e7, q.lon * 1e7, q.lat * 1e7) < 600))) {
      node = nearestNode(g, p.lon, p.lat, 500);
      if (node >= 0) chosen.push(p);
    }
    return { name: p.name, kind: p.kind, x: +p.lon.toFixed(5), y: +p.lat.toFixed(5), food: p.food, ...(node >= 0 ? { node } : {}) };
  });
  console.log(`검색 장소 ${out.length.toLocaleString()}개, 만남 후보 ${chosen.length.toLocaleString()}개`);
  return out;
}
