/** 지하철 노선마다 역 사이의 실제 선로를 OSM에서 찾아 apps/mobile/public/data/rails.bin(gzip JSON)으로 쓴다. transit.bin 다음에 실행한다. */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { decodeTransit } from '../../packages/engine/src/index.ts';
import { readPbf } from './pbf.ts';

const root = new URL('../../', import.meta.url);
const pbf = new URL('data/raw/south-korea-latest.osm.pbf', root).pathname.replace(/^\/([A-Z]:)/i, '$1');
const net = decodeTransit(new Uint8Array(gunzipSync(readFileSync(new URL('apps/mobile/public/graph/transit.bin', root)))));
const { x: X, y: Y, name: NAME } = net.stops;
const meters = (x1: number, y1: number, x2: number, y2: number) => Math.hypot((x1 - x2) * Math.cos((y1 * Math.PI) / 18e6), y1 - y2) * 1.11195;

/** 우리 노선 이름과 OSM 이름을 맞춘다. */
const plain = (name: string) => name.split(/[:：(]/)[0].replace(/서울 지하철|수도권 전철|경량|급행|특급|일반열차|직통열차/g, '').replace(/부산 도시철도/, '부산').replace(/수인분당/, '수인·분당').replace(/\s+/g, ' ').trim();
const station = (name: string) => name.replace(/\(.*?\)|[·.\s]/g, '').replace(/역$/, '');

// 1. 선로와 노선 관계
const USABLE = new Set(['subway', 'rail', 'light_rail', 'monorail', 'construction', 'tram']);
const ways = new Map<number, number[]>(), routes: { name: string; ways: number[]; stops: number[] }[] = [];
readPbf(pbf, {
  way(id, refs, tags) { if (USABLE.has(tags.get('railway') ?? '')) ways.set(id, refs); },
  relation(_id, members, tags) {
    const name = tags.get('name:ko') ?? tags.get('name');
    if (tags.get('type') !== 'route' || !name || !['subway', 'light_rail', 'monorail', 'train', 'tram'].includes(tags.get('route') ?? '')) return;
    routes.push({ name: plain(name), ways: members.filter((m) => m.type === 1 && !/^platform/.test(m.role)).map((m) => m.ref), stops: members.filter((m) => m.type === 0 && /^stop/.test(m.role)).map((m) => m.ref) });
  },
});
const index = new Map<number, number>();
for (const refs of ways.values()) for (const r of refs) if (!index.has(r)) index.set(r, index.size);
const n = index.size, px = new Float64Array(n), py = new Float64Array(n), label: string[] = [];
readPbf(pbf, { node(id, lon, lat, tags) {
  const i = index.get(id);
  if (i === undefined) return;
  px[i] = lon / 100; py[i] = lat / 100;
  if (tags) label[i] = station(tags.get('name:ko') ?? tags.get('name') ?? '');
} });
interface Edge { to: number; m: number; way: number }
const near: Edge[][] = Array.from({ length: n }, () => []);
for (const [way, refs] of ways) for (let i = 1; i < refs.length; i++) {
  const a = index.get(refs[i - 1])!, b = index.get(refs[i])!, m = meters(px[a], py[a], px[b], py[b]);
  near[a].push({ to: b, m, way }); near[b].push({ to: a, m, way });
}
const cell = (x: number, y: number) => Math.floor(x / 500) * 100_000 + Math.floor(y / 500), grid = new Map<number, number[]>();
for (let i = 0; i < n; i++) { const k = cell(px[i], py[i]), list = grid.get(k); if (list) list.push(i); else grid.set(k, [i]); }

/** 역에서 타고 내릴 수 있는 선로 위의 점과 붙는 비용. 노선 관계의 정차 위치가 있으면 그것만 쓴다. */
function platforms(s: number, own: Set<number>, stops: Set<number>): [number, number][] {
  const around: [number, number][] = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (const i of grid.get(cell(X[s] + dx * 500, Y[s] + dy * 500)) ?? []) {
    const d = meters(X[s], Y[s], px[i], py[i]);
    if (d < 700) around.push([i, d]);
  }
  const exact = around.filter(([i]) => stops.has(i) && label[i] === station(NAME[s]));
  // 이웃 역에 같은 이름이 잘못 붙은 곳이 있어, 가장 가까운 자리보다 훨씬 먼 것은 뺀다.
  const nearest = Math.min(...exact.map(([, d]) => d));
  if (exact.length) return exact.filter(([, d]) => d < nearest + 250).map(([i]) => [i, 0]);
  const mine = around.filter(([i, d]) => d < 400 && near[i].some((e) => own.has(e.way)));
  return (mine.length ? mine : around.filter(([, d]) => d < 150)).map(([i, d]) => [i, d * 2]);
}

/** 역을 차례로 지나는 선로. 앞 역에서 멈춘 자리에서 이어 가므로 선이 옆 선로로 튀지 않는다. 못 찾은 구간은 곧게 잇는다. */
function trace(path: number[], own: Set<number>, stops: Set<number>): { at: number[]; shape: number[]; missed: number } {
  type Step = { nodes: [number, number][]; from: Map<number, number>; joined: boolean };
  const steps: Step[] = [{ nodes: platforms(path[0], own, stops), from: new Map(), joined: false }];
  for (let i = 1; i < path.length; i++) {
    const goals = new Map(platforms(path[i], own, stops)), from = new Map<number, number>(), cost = new Map<number, number>(), heap: [number, number][] = [], done = new Set<number>(), found: [number, number][] = [];
    const push = (c: number, v: number) => { let k = heap.push([c, v]) - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; for (let k = 0; ;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break; [heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return top; };
    const before = steps[i - 1].nodes, low = Math.min(...before.map(([, c]) => c)), limit = low + 1500 + 3 * meters(X[path[i - 1]], Y[path[i - 1]], X[path[i]], Y[path[i]]);
    for (const [v, c] of before) { cost.set(v, c); push(c, v); }
    while (heap.length && done.size < 200_000) {
      const [c, v] = pop();
      if (c > limit) break;
      if (done.has(v)) continue;
      done.add(v);
      const goal = goals.get(v);
      if (goal !== undefined) { found.push([v, c + goal]); if (found.length === goals.size) break; }
      // 다른 노선의 선로는 빠진 곳을 메울 때만 쓴다.
      for (const e of near[v]) { const t = c + e.m * (own.has(e.way) ? 1 : 3); if (t < (cost.get(e.to) ?? Infinity)) { cost.set(e.to, t); from.set(e.to, v); push(t, e.to); } }
    }
    for (const [v] of before) if (!done.has(v) || cost.get(v) === before.find(([w]) => w === v)![1]) from.delete(v);
    steps.push(found.length ? { nodes: found, from, joined: true } : { nodes: goals.size ? [...goals] : [], from, joined: false });
  }
  // 끝에서부터 되짚는다.
  const back: [number, number][] = [], at: number[] = [];
  let missed = 0, v = -1;
  const best = (s: Step) => s.nodes.reduce((a, b) => (b[1] < a[1] ? b : a), [-1, Infinity])[0];
  for (let i = path.length - 1; i >= 0; i--) {
    if (v < 0) { v = best(steps[i]); back.push(v < 0 ? [X[path[i]], Y[path[i]]] : [px[v], py[v]]); }
    at.push(back.length - 1);
    if (!i) break;
    if (!steps[i].joined) { missed++; v = -1; continue; }
    for (let to = steps[i].from.get(v); to !== undefined; to = steps[i].from.get(v)) { v = to; back.push([px[v], py[v]]); }
  }
  const line = back.reverse(), stopsAt = at.map((k) => back.length - 1 - k).reverse(), keep = new Set(stopsAt);
  for (let i = 1; i < stopsAt.length; i++) thin(line, stopsAt[i - 1], stopsAt[i], keep);
  const kept = [...keep].sort((a, b) => a - b), where = new Map(kept.map((k, i) => [k, i]));
  return { at: stopsAt.map((k) => where.get(k)!), shape: kept.flatMap((k) => line[k].map(Math.round)), missed };
}
/** 선에서 2m 넘게 벗어나는 점만 남긴다. */
function thin(line: [number, number][], a: number, b: number, keep: Set<number>): void {
  let worst = 2, pick = -1;
  const [ax, ay] = line[a], k = Math.cos((ay * Math.PI) / 18e6), ux = (line[b][0] - ax) * k, uy = line[b][1] - ay, size = ux * ux + uy * uy;
  for (let i = a + 1; i < b; i++) {
    const vx = (line[i][0] - ax) * k, vy = line[i][1] - ay, t = size ? Math.max(0, Math.min(1, (vx * ux + vy * uy) / size)) : 0, d = Math.hypot(vx - t * ux, vy - t * uy) * 1.11195;
    if (d > worst) { worst = d; pick = i; }
  }
  if (pick < 0) return;
  keep.add(pick);
  thin(line, a, pick, keep); thin(line, pick, b, keep);
}

// 2. 노선마다 역을 이은 길을 선로에 맞춘다.
const links = Array.from({ length: net.railLines }, () => new Map<number, Set<number>>());
for (let run = 0; run < net.runLine.length; run++) {
  const line = net.runLine[run];
  if (line >= net.railLines) continue;
  for (let e = net.runFirst[run]; e < net.runFirst[run + 1]; e++) for (let l = net.linkFirst[e]; l < net.linkFirst[e + 1]; l++) {
    const a = net.at[e], b = net.at[net.linkTo[l]];
    if (a !== b) for (const [p, q] of [[a, b], [b, a]]) links[line].set(p, (links[line].get(p) ?? new Set()).add(q));
  }
}
const lines = links.flatMap((near, i) => {
  if (!near.size) return [];
  const name = net.lines[i], mine = routes.filter((r) => r.name.startsWith(plain(name)));
  const own = new Set(mine.flatMap((r) => r.ways)), stops = new Set(mine.flatMap((r) => r.stops.flatMap((s) => index.get(s) ?? [])));
  const used = new Set<string>(), key = (a: number, b: number) => `${Math.min(a, b)} ${Math.max(a, b)}`, paths: { stops: number[]; at: number[]; shape: number[] }[] = [];
  let hops = 0, missed = 0, far = 0, longest = 0, straight = 0, long = 0;
  // 끝역과 갈림역에서 먼저 출발하고, 남은 고리는 아무 역에서나 출발한다.
  for (const start of [...near.keys()].sort((a, b) => +(near.get(a)!.size === 2) - +(near.get(b)!.size === 2))) for (const first of near.get(start)!) {
    if (used.has(key(start, first))) continue;
    const path = [start];
    for (let from = start, to: number | undefined = first; to !== undefined;) {
      used.add(key(from, to));
      path.push(to);
      const here: number = to, next: number[] = near.get(here)!.size === 2 ? [...near.get(here)!].filter((s) => !used.has(key(here, s))) : [];
      [from, to] = [here, next[0]];
    }
    const t = trace(path, own, stops);
    hops += path.length - 1; missed += t.missed;
    path.forEach((s, k) => {
      far = Math.max(far, meters(X[s], Y[s], t.shape[2 * t.at[k]], t.shape[2 * t.at[k] + 1]));
      if (!k) return;
      let m = 0;
      for (let j = t.at[k - 1] + 1; j <= t.at[k]; j++) m += meters(t.shape[2 * j - 2], t.shape[2 * j - 1], t.shape[2 * j], t.shape[2 * j + 1]);
      const direct = meters(X[path[k - 1]], Y[path[k - 1]], X[s], Y[s]);
      straight += direct; long += m;
      if (m / direct > longest) longest = m / direct;
      if (m > direct * 1.6 + 300) console.log(`  돌아감: ${name} ${NAME[path[k - 1]]}-${NAME[s]} ${Math.round(m)}m, 직선 ${Math.round(direct)}m`);
    });
    // 좌표는 앞 점과의 차이로 적는다.
    const { shape } = t;
    paths.push({ stops: path.flatMap((s) => [X[s], Y[s]]), at: t.at, shape: shape.map((v, k) => (k < 2 ? v : v - shape[k - 2])) });
  }
  console.log(`${name}: ${hops}구간, 못 찾음 ${missed}, 역에서 선까지 최대 ${Math.round(far)}m, 직선의 ${(long / straight).toFixed(2)}배(최대 ${longest.toFixed(2)}), 정차 위치 ${stops.size}`);
  return [{ line: name, paths }];
});
// 이름은 좌표로 찾는다.
const names = Object.fromEntries(links.flatMap((near) => [...near.keys()].map((s) => [`${X[s]},${Y[s]}`, NAME[s]])));
const out = gzipSync(JSON.stringify({ names, lines }), { level: 9 });
writeFileSync(new URL('apps/mobile/public/data/rails.bin', root), out);
console.log(`rails.bin ${(out.length / 1024).toFixed(0)}KB, 점 ${lines.reduce((s, l) => s + l.paths.reduce((t, p) => t + p.shape.length / 2, 0), 0)}개`);
