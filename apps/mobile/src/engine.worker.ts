import { AddressBook, allDistances, buildIncoming, buildOrdered, decodeNetwork, decodeTransit, dullness, INF, MeetingFinder, nearestNode, parseAddress, parseLot, placesByNode, rankPlaces, recommend, tracePath, TransitFinder, walkTime, withIntercity, type Incoming, type Intercity, type Journey, type Leg, type Place, type RoadNetwork } from '@sairo/engine';
import type { AddressRequest, Found, Part, Rails, Reply, Request, Spot, WayRequest, Ways } from './protocol';

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);

async function load(file: string): Promise<ArrayBuffer> {
  const response = await fetch(new URL(`/graph/${file}`, self.location.origin));
  if (!response.ok || !response.body) throw new Error(`${file}: ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let g: RoadNetwork, incoming: Incoming, finder: MeetingFinder, transit: TransitFinder;
/** 만남 장소와 그 도로 노드. 같은 순서다. */
let venues: Place[], venueNodes: number[];
/** 놀거리가 적은 만큼 덧붙는 시간. venues와 같은 순서다. */
let extra: number[];
/** 대중교통이 다니는 정류장 쌍 [출발, 도착, 지하철이면 1] */
let hops: Int32Array;
/** 걸을 수 있는 도로망(CSR). 시간은 0.1초 */
let walkFirst: Int32Array, walkTo: Int32Array, walkCost: Int32Array;
/** walkTo의 칸마다 도로 간선, 길을 되짚을 때 노드마다 들어온 칸 */
let walkEdge: Int32Array, walkedBy: Int32Array;
/** 정류장마다 가장 가까운 도로 노드와 거기까지 걷는 시간. 없으면 -1 */
let stopNode: Int32Array, stopGap: Int32Array;
/** 걸을 수 있는 노드를 약 1km 칸으로 나눈 격자 */
let grid: Map<number, number[]>;
/** 정류장에서 내린 뒤 빛으로 그릴 만큼 걷는 거리(m) */
const STROLL = 800;
const WALK_SPEED = 1.2;

const ready = (async () => {
  const [roads, text, lines] = await Promise.all([load('roads.bin'), load('places.bin'), load('transit.bin')]);
  const places: Place[] = JSON.parse(new TextDecoder().decode(text));
  g = decodeNetwork(new Uint8Array(roads));
  const byNode = placesByNode(places);
  venues = [...byNode.values()];
  venueNodes = [...byNode.keys()];
  extra = venues.map(dullness);
  finder = new MeetingFinder(buildOrdered(g.n, g), venueNodes, extra);
  const city = decodeTransit(new Uint8Array(lines));
  // 도시 사이 노선을 못 읽어도 도시 안에서는 쓸 수 있다.
  const between: Intercity | null = await fetch(new URL('/data/intercity.json', self.location.origin)).then((r) => r.json()).catch(() => null);
  transit = new TransitFinder(between ? withIntercity(city, between) : city, venues);
  hops = findHops();
  incoming = buildIncoming(g.n, g.tail, g.head, g.forward, g.backward);
  post({ type: 'ready', places, rails: rails() });
})();
ready.catch((e) => post({ type: 'failed', message: String(e) }));
/** 걷는 길은 빛을 그릴 때만 필요하므로, 사람들이 출발지를 고르는 동안 준비한다. */
const streets = ready.then(() => new Promise<number>((done) => setTimeout(() => {
  const before = performance.now();
  buildStreets();
  done(performance.now() - before);
})));

const books = new Map<string, Promise<AddressBook>>();
/** 주소 자료는 처음 찾을 때 읽는다. 실패하면 다음에 다시 읽는다. */
function book(file: 'address.bin' | 'lots.bin'): Promise<AddressBook> {
  let ready = books.get(file);
  if (!ready) {
    ready = (async () => {
      const response = await fetch(new URL(`/data/${file}`, self.location.origin));
      if (!response.ok || !response.body) throw new Error(`${file}: ${response.status}`);
      return new AddressBook(new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
    })();
    ready.catch(() => books.delete(file));
    books.set(file, ready);
  }
  return ready;
}
async function addresses(text: string) {
  try {
    const road = parseAddress(text), hits = road ? (await book('address.bin')).find(road) : [];
    if (hits.some((h) => h.match === 'exact')) return hits;
    // 종로구 세종로처럼 이름이 '로'로 끝나는 동도 있어, 길에 없는 번호는 지번에서도 찾는다.
    const lot = road ? (road.main ? { ...road, lot: true } : null) : parseLot(text);
    if (!lot) return hits;
    const lots = (await book('lots.bin')).find(lot);
    return road ? [...lots.filter((h) => h.match === 'exact'), ...hits] : lots;
  } catch { return null; }
}

self.onmessage = async ({ data }: MessageEvent<Request | WayRequest | AddressRequest>) => {
  if ('address' in data) return post({ type: 'addresses', id: data.id, hits: await addresses(data.address) });
  await ready;
  const streetsMs = await streets;
  if ('from' in data) return post({ type: 'ways', id: data.id, ways: ways(data) });
  const started = performance.now();
  const { id, spots, goal, lively } = data;
  const extraOf = lively ? dullness : undefined;
  const travels: Travel[] = [];
  for (const [index, spot] of spots.entries()) {
    const travel = spot.mode === 'car' ? drive(spot.lon, spot.lat) : ride(spot.lon, spot.lat);
    if (!travel) return post({ type: 'problem', id, problem: { kind: spot.mode === 'car' ? 'off-road' : 'no-stop', index } });
    travels.push(travel);
  }
  const sources = travels.map((t) => t.node);
  const picked = sources.every((s) => s >= 0)
    ? recommend((accept) => finder.search(sources, goal, accept, !lively), (v) => venues[venueNodes.indexOf(v)], extraOf)
    : recommend((accept) => rankPlaces(travels.map((t) => t.times()), goal, accept, lively ? extra : undefined), (i) => venues[i], extraOf);
  if (!picked.length) return post({ type: 'problem', id, problem: { kind: 'no-route' } });

  const options = picked.map((r) => {
    const venue = venues.indexOf(r.place);
    return {
      name: r.place.name, lon: r.place.x, lat: r.place.y, reason: r.reason, hot: r.place.hot,
      minutes: r.times.map((t) => t / 600),
      routes: travels.map((t) => t.route(venue)),
      rides: travels.map((t) => t.rides(venue)),
    };
  });
  const searched = performance.now();
  const until = Math.max(1, ...picked[0].times.map((t) => t / 600));
  const anchor = mercator(spots[0].lon * 1e5, spots[0].lat * 1e5);
  const waves = travels.map((t) => t.wave(until * 600, Math.floor(260_000 / travels.length), anchor));
  const found: Found = { options, waves, anchor, until, timing: { search: searched - started, waves: performance.now() - searched, streets: streetsMs } };
  post({ type: 'found', id, found }, waves.map((w) => w.buffer as ArrayBuffer));
};

/** 한 사람이 정한 수단으로 이동하는 방법 */
interface Travel {
  /** 자동차면 도로 노드, 아니면 -1 */
  node: number;
  /** 만남 장소마다 걸리는 시간 */
  times: () => ArrayLike<number>;
  route: (venue: number) => Part[];
  rides: (venue: number) => string[];
  wave: (limit: number, budget: number, anchor: [number, number]) => Float32Array;
}

/** 지도에 그릴 지하철 노선. 역과 역 사이를 이어 끊기지 않는 길로 만들고, 역마다 지나는 노선을 모은다. */
function rails(): Rails {
  const { net } = transit, { x, y, name } = net.stops, stops: Rails['stops'] = [], links = Array.from({ length: net.railLines }, () => new Map<number, Set<number>>());
  for (let run = 0; run < net.runLine.length; run++) {
    const line = net.runLine[run];
    // 급행은 일반 열차와 같은 선로라 겹쳐 그리지 않는다.
    if (line >= net.railLines || /급행$|직통/.test(net.lines[line])) continue;
    for (let e = net.runFirst[run]; e < net.runFirst[run + 1]; e++) for (let l = net.linkFirst[e]; l < net.linkFirst[e + 1]; l++) {
      const a = net.at[e], b = net.at[net.linkTo[l]];
      if (a !== b) for (const [p, q] of [[a, b], [b, a]]) links[line].set(p, (links[line].get(p) ?? new Set()).add(q));
    }
  }
  const lines = links.map((near, line) => {
    const paths: [number, number][][] = [], used = new Set<string>(), key = (a: number, b: number) => `${Math.min(a, b)} ${Math.max(a, b)}`;
    // 끝역과 갈림역에서 먼저 출발하고, 남은 고리는 아무 역에서나 출발한다.
    for (const start of [...near.keys()].sort((a, b) => +(near.get(a)!.size === 2) - +(near.get(b)!.size === 2))) for (const first of near.get(start)!) {
      if (used.has(key(start, first))) continue;
      const path = [start];
      for (let from = start, to: number | undefined = first; to !== undefined;) {
        used.add(key(from, to));
        path.push(to);
        const here: number = to, next: number[] = near.get(here)!.size === 2 ? [...near.get(here)!].filter((n) => !used.has(key(here, n))) : [];
        [from, to] = [here, next[0]];
      }
      paths.push(path.map((s) => [x[s] / 1e5, y[s] / 1e5]));
    }
    for (const s of near.keys()) {
      const same = stops.find((o) => o.label === name[s] && meters(o.lon * 1e5, o.lat * 1e5, x[s], y[s]) < 600);
      if (same) same.lines.push(net.lines[line]);
      else stops.push({ label: name[s], lon: x[s] / 1e5, lat: y[s] / 1e5, lines: [net.lines[line]] });
    }
    return { line: net.lines[line], paths };
  });
  return { lines: lines.filter((l) => l.paths.length), stops };
}

/** 두 곳 사이의 대중교통, 자동차, 걷는 길 */
function ways({ from, to }: WayRequest): Ways {
  const length = (points: [number, number][]) => points.reduce((sum, p, i) => sum + (i ? meters(points[i - 1][0] * 1e5, points[i - 1][1] * 1e5, p[0] * 1e5, p[1] * 1e5) : 0), 0);
  const whole = (kind: 'car' | 'walk', time: number, points: [number, number][]) => ({ minutes: time / 600, meters: length(points), legs: [{ kind, line: '', from: from.label, to: to.label, minutes: time / 600, stops: [], points }] });
  const start = nearestNode(g, from.lon, from.lat), end = nearestNode(g, to.lon, to.lat);
  let car = null;
  if (start >= 0 && end >= 0) {
    const dist = allDistances(finder.h, start);
    if (dist[end] < INF) car = whole('car', dist[end], line(dist, end));
  }
  const found = transit.from(from.lon, from.lat)?.to({ name: to.label, x: to.lon, y: to.lat });
  const legs = found?.legs.map((l) => ({ ...l, from: l.from === '출발지' ? from.label : l.from, points: drawn(l) }));
  if (legs) dropShortWalks(legs);
  const foot = walk(from, to);
  return { transit: found && legs ? { minutes: found.time / 600, meters: length(legs.flatMap((l) => l.points)), legs } : null, car, walk: foot && whole('walk', foot.time, foot.points) };
}

/** 역에서 바로 타는 것처럼 30m도 걷지 않는 구간은 옆 구간에 합친다. 전체 시간은 그대로다. */
function dropShortWalks(legs: { kind: string; minutes: number; points: [number, number][] }[]): void {
  for (let i = legs.length - 1; i >= 0 && legs.length > 1; i--) {
    const [x, y] = legs[i].points[0], [u, v] = legs[i].points.at(-1)!;
    if (legs[i].kind !== 'walk' || Math.hypot((x - u) * Math.cos((y * Math.PI) / 180), y - v) * 111_195 >= 30) continue;
    (legs[i + 1] ?? legs[i - 1]).minutes += legs[i].minutes;
    legs.splice(i, 1);
  }
}

/** 지도에 그릴 길. 걷기와 시외버스는 정류장 사이를 곧게 잇지 않고 도로를 따라 그린다. */
function drawn(l: Leg): [number, number][] {
  const a = l.points[0], b = l.points.at(-1)!;
  if (l.kind === 'walk') return walk({ label: '', lon: a[0], lat: a[1] }, { label: '', lon: b[0], lat: b[1] })?.points ?? l.points;
  if (l.kind !== 'coach') return l.points;
  const start = nearestNode(g, ...a), end = nearestNode(g, ...b);
  const road = start < 0 || end < 0 ? [] : line(allDistances(finder.h, start), end);
  return road.length ? [a, ...road, b] : l.points;
}

/** 길을 따라 걷는 가장 빠른 길. 30km보다 멀면 찾지 않는다. */
function walk(from: Spot, to: Spot): { time: number; points: [number, number][] } | null {
  const a: [number, number] = [from.lon, from.lat], b: [number, number] = [to.lon, to.lat];
  const gap = meters(a[0] * 1e5, a[1] * 1e5, b[0] * 1e5, b[1] * 1e5);
  if (gap > 30_000) return null;
  // 아주 가까우면 도로망보다 곧장 걷는 쪽이 맞다.
  if (gap < 150) return { time: walkTime(gap), points: [a, b] };
  const start = nearestWalkable(a[0] * 1e5, a[1] * 1e5), end = nearestWalkable(b[0] * 1e5, b[1] * 1e5);
  if (start.node < 0 || end.node < 0) return null;
  const time = new Int32Array(g.n).fill(INF), before = new Int32Array(g.n).fill(-1), heap = new MinHeap();
  time[start.node] = start.time;
  heap.push(start.time, start.node);
  while (heap.size) {
    const [t, v] = heap.pop();
    if (t > time[v]) continue;
    if (v === end.node) break;
    for (let k = walkFirst[v]; k < walkFirst[v + 1]; k++) {
      const u = walkTo[k], nt = t + walkCost[k];
      if (nt < time[u]) { time[u] = nt; before[u] = v; walkedBy[u] = k; heap.push(nt, u); }
    }
  }
  if (time[end.node] >= INF) return null;
  const points: [number, number][] = [b];
  for (let v = end.node; ; v = before[v]) {
    points.push([g.x[v] / 1e5, g.y[v] / 1e5]);
    if (before[v] < 0) break;
    const e = walkEdge[walkedBy[v]], bend = Array.from({ length: g.shapeFirst[e + 1] - g.shapeFirst[e] }, (_, i): [number, number] => [g.shape[2 * (g.shapeFirst[e] + i)] / 1e5, g.shape[2 * (g.shapeFirst[e] + i) + 1] / 1e5]);
    points.push(...(g.head[e] === v ? bend.reverse() : bend));
  }
  return { time: time[end.node] + end.time, points: [...points, a].reverse() };
}

function drive(lon: number, lat: number): Travel | null {
  const node = nearestNode(g, lon, lat);
  if (node < 0) return null;
  const dist = allDistances(finder.h, node);
  return {
    node,
    times: () => venueNodes.map((v) => dist[v]),
    route: (venue) => [{ points: line(dist, venueNodes[venue]), walk: false }],
    rides: () => [],
    wave: (limit, budget, anchor) => wave(dist, limit, budget, anchor),
  };
}

function ride(lon: number, lat: number): Travel | null {
  const journey = transit.from(lon, lat);
  return journey && {
    node: -1,
    times: () => journey.placeTimes,
    route: (venue) => journey.legs(venue).map((l) => ({ points: l.kind === 'coach' ? drawn(l) : l.points, walk: l.kind === 'walk' })),
    rides: (venue) => journey.legs(venue).filter((l) => l.kind !== 'walk').map((l) => (l.kind === 'bus' ? `${l.line}번` : l.line)),
    wave: (limit, budget, anchor) => transitWave(journey, lon, lat, limit, budget, anchor),
  };
}

function findHops(): Int32Array {
  const { net } = transit, seen = new Set<number>(), out: number[] = [], n = net.stops.x.length;
  // 지하철이 앞에 있으므로 겹치면 지하철로 남는다.
  for (let run = 0; run < net.runLine.length; run++) for (let e = net.runFirst[run]; e < net.runFirst[run + 1]; e++) for (let l = net.linkFirst[e]; l < net.linkFirst[e + 1]; l++) {
    const a = net.at[e], b = net.at[net.linkTo[l]], kind = net.kinds[net.runLine[run]], bus = kind === 1 || kind === 3;
    if (a === b || seen.has(a * n + b)) continue;
    // 정류장이 빠졌거나 고속도로를 타는 버스는 긴 직선이 되므로 그리지 않는다.
    if (bus && Math.hypot((net.stops.x[a] - net.stops.x[b]) * 0.8, net.stops.y[a] - net.stops.y[b]) > 1500) continue;
    seen.add(a * n + b);
    out.push(a, b, +!bus);
  }
  return Int32Array.from(out);
}

/** 탄 노선은 굵게, 출발지와 내린 정류장 주변의 걷는 길은 가늘게 그린다. */
function transitWave(journey: Journey, lon: number, lat: number, limit: number, budget: number, anchor: [number, number]): Float32Array {
  const { time, rodeFrom } = journey.labels, { x, y } = transit.net.stops, out: number[] = [];
  for (let i = 0; i < hops.length; i += 3) {
    const a = hops[i], b = hops[i + 1];
    if (time[a] > limit || time[b] <= time[a]) continue;
    const p = mercator(x[a], y[a]), q = mercator(x[b], y[b]);
    out.push(p[0] - anchor[0], p[1] - anchor[1], q[0] - anchor[0], q[1] - anchor[1], time[a] / 600, Math.min(time[b], time[a] + 18000) / 600, hops[i + 2] ? 1.6 : 0.35);
  }
  const seeds: number[] = [];
  const origin = nearestWalkable(lon * 1e5, lat * 1e5);
  if (origin.node >= 0) seeds.push(origin.node, origin.time, origin.time);
  for (let s = 0; s < time.length; s++) {
    // 걸어서 닿은 정류장에서 다시 걷기 시작하면 걷는 거리가 끝없이 이어진다.
    if (rodeFrom[s] < 0 || time[s] > limit || stopNode[s] < 0) continue;
    seeds.push(stopNode[s], time[s] + stopGap[s], stopGap[s]);
  }
  const streets = wave(stroll(seeds, limit), limit, Math.max(0, budget - out.length / 7), anchor, true);
  const all = new Float32Array(out.length + streets.length);
  all.set(streets);
  all.set(out, streets.length);
  return all;
}

function buildStreets(): void {
  const m = g.tail.length, degree = new Int32Array(g.n + 1);
  const walkable = (e: number) => g.road[e] >= 2;
  for (let e = 0; e < m; e++) if (walkable(e)) { degree[g.tail[e] + 1]++; degree[g.head[e] + 1]++; }
  for (let v = 0; v < g.n; v++) degree[v + 1] += degree[v];
  walkFirst = degree.slice();
  walkTo = new Int32Array(walkFirst[g.n]);
  walkCost = new Int32Array(walkFirst[g.n]);
  walkEdge = new Int32Array(walkFirst[g.n]);
  walkedBy = new Int32Array(g.n);
  const fill = walkFirst.slice(0, g.n);
  for (let e = 0; e < m; e++) {
    if (!walkable(e)) continue;
    const a = g.tail[e], b = g.head[e];
    let length = 0, px = g.x[a], py = g.y[a];
    for (let s = g.shapeFirst[e]; s <= g.shapeFirst[e + 1]; s++) {
      const nx = s < g.shapeFirst[e + 1] ? g.shape[2 * s] : g.x[b], ny = s < g.shapeFirst[e + 1] ? g.shape[2 * s + 1] : g.y[b];
      length += meters(px, py, nx, ny);
      px = nx; py = ny;
    }
    const cost = Math.max(1, Math.round((length / WALK_SPEED) * 10));
    walkEdge[fill[a]] = walkEdge[fill[b]] = e;
    walkTo[fill[a]] = b; walkCost[fill[a]++] = cost;
    walkTo[fill[b]] = a; walkCost[fill[b]++] = cost;
  }
  grid = new Map();
  for (let v = 0; v < g.n; v++) {
    if (walkFirst[v] === walkFirst[v + 1]) continue;
    const key = cell(g.x[v], g.y[v]), list = grid.get(key);
    if (list) list.push(v);
    else grid.set(key, [v]);
  }
  const { x, y } = transit.net.stops;
  stopNode = new Int32Array(x.length);
  stopGap = new Int32Array(x.length);
  for (let s = 0; s < x.length; s++) {
    const near = nearestWalkable(x[s], y[s]);
    stopNode[s] = near.node;
    stopGap[s] = near.time;
  }
}

const cell = (x: number, y: number) => Math.floor(x / 1000) * 100_000 + Math.floor(y / 1000);
const meters = (x1: number, y1: number, x2: number, y2: number) => Math.hypot((x1 - x2) * Math.cos((y1 * Math.PI) / 18e6), y1 - y2) * 1.11195;

/** 1e-5도 좌표에서 300m 안의 가장 가까운 걷는 길 노드 */
function nearestWalkable(px: number, py: number): { node: number; time: number } {
  let node = -1, min = 300;
  const cx = Math.floor(px / 1000), cy = Math.floor(py / 1000);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const v of grid.get((cx + i) * 100_000 + cy + j) ?? []) {
      const d = meters(px, py, g.x[v], g.y[v]);
      if (d < min) { min = d; node = v; }
    }
  }
  return { node, time: node < 0 ? 0 : Math.round((min / WALK_SPEED) * 10) };
}

/**
 * 여러 곳에서 동시에 걷기 시작했을 때 노드마다 처음 닿는 시각. 시작마다 STROLL까지만 걷는다.
 * seeds는 [노드, 도착 시각, 이미 걸은 시간] 묶음이다.
 */
function stroll(seeds: number[], limit: number): Int32Array {
  const reach = new Int32Array(g.n).fill(INF), cap = Math.round((STROLL / WALK_SPEED) * 10);
  const heap = new MinHeap();
  const walked = new Int32Array(g.n);
  for (let i = 0; i < seeds.length; i += 3) {
    const [v, t, w] = [seeds[i], seeds[i + 1], seeds[i + 2]];
    if (t < reach[v] && t <= limit) { reach[v] = t; walked[v] = w; heap.push(t, v); }
  }
  while (heap.size) {
    const [t, v] = heap.pop();
    if (t > reach[v]) continue;
    const w = walked[v];
    for (let k = walkFirst[v]; k < walkFirst[v + 1]; k++) {
      const u = walkTo[k], nt = t + walkCost[k], nw = w + walkCost[k];
      if (nw > cap || nt > limit || nt >= reach[u]) continue;
      reach[u] = nt;
      walked[u] = nw;
      heap.push(nt, u);
    }
  }
  return reach;
}

class MinHeap {
  private keys: number[] = [];
  private values: number[] = [];
  get size(): number { return this.keys.length; }
  push(key: number, value: number): void {
    const { keys, values } = this;
    let i = keys.length;
    keys.push(key); values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent]; values[i] = values[parent];
      i = parent;
    }
    keys[i] = key; values[i] = value;
  }
  pop(): [number, number] {
    const { keys, values } = this, top: [number, number] = [keys[0], values[0]];
    const key = keys.pop()!, value = values.pop()!, n = keys.length;
    if (n) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= key) break;
        keys[i] = keys[child]; values[i] = values[child];
        i = child;
      }
      keys[i] = key; values[i] = value;
    }
    return top;
  }
}

function line(dist: Int32Array, target: number): [number, number][] {
  const path = tracePath(incoming, dist, target);
  if (!path) return [];
  const at = (x: number, y: number): [number, number] => [x / 1e5, y / 1e5];
  const points = [at(g.x[path.nodes[0]], g.y[path.nodes[0]])];
  path.edges.forEach((e, i) => {
    const a = g.shapeFirst[e], b = g.shapeFirst[e + 1];
    if (path.nodes[i] === g.tail[e]) for (let s = a; s < b; s++) points.push(at(g.shape[2 * s], g.shape[2 * s + 1]));
    else for (let s = b - 1; s >= a; s--) points.push(at(g.shape[2 * s], g.shape[2 * s + 1]));
    const v = path.nodes[i + 1];
    points.push(at(g.x[v], g.y[v]));
  });
  return points;
}

/** 도착시간이 limit 안인 도로를 선분으로 만든다. 너무 많으면 작은 길부터 뺀다. walk면 걷는 길이라 가늘게 그린다. */
function wave(dist: Int32Array, limit: number, budget: number, anchor: [number, number], walk = false): Float32Array {
  const m = g.tail.length, count = new Int32Array(6);
  const lit = (e: number) => {
    const a = dist[g.tail[e]], b = dist[g.head[e]];
    return a < INF && b < INF && (a <= limit || b <= limit) && (!walk || g.road[e] >= 2);
  };
  for (let e = 0; e < m; e++) if (lit(e)) count[g.road[e]] += g.shapeFirst[e + 1] - g.shapeFirst[e] + 1;
  let smallest = 0, total = count[0];
  while (smallest < 5 && total + count[smallest + 1] <= budget) total += count[++smallest];
  const out = new Float32Array(total * 7);
  let p = 0;
  for (let e = 0; e < m; e++) {
    if (g.road[e] > smallest || !lit(e)) continue;
    const a = g.tail[e], b = g.head[e], t0 = dist[a] / 600, t1 = dist[b] / 600;
    const s0 = g.shapeFirst[e], pieces = g.shapeFirst[e + 1] - s0 + 1;
    let [x, y] = mercator(g.x[a], g.y[a]);
    for (let i = 1; i <= pieces; i++) {
      const s = s0 + i - 1;
      const [nx, ny] = i === pieces ? mercator(g.x[b], g.y[b]) : mercator(g.shape[2 * s], g.shape[2 * s + 1]);
      out[p++] = x - anchor[0]; out[p++] = y - anchor[1]; out[p++] = nx - anchor[0]; out[p++] = ny - anchor[1];
      out[p++] = t0 + ((t1 - t0) * (i - 1)) / pieces; out[p++] = t0 + ((t1 - t0) * i) / pieces;
      out[p++] = walk ? 0.2 : 1 - g.road[e] / 7;
      x = nx; y = ny;
    }
  }
  return out;
}

function mercator(x: number, y: number): [number, number] {
  return [(x / 1e5 + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 36e6)) / (2 * Math.PI)];
}
