import { AddressBook, buildIncoming, buildOrdered, decodeNetwork, decodeTransit, Distances, dullness, INF, MeetingFinder, NameBook, nearestNode, parseAddress, parseLot, placesByNode, rankReaching, recommend, tracePath, TransitFinder, walkTime, withIntercity, type Incoming, type Intercity, type Journey, type Leg, type Place, type Reaching, type RoadNetwork } from '@sairo/engine';
import { lineName } from './lines';
import type { AddressRequest, NameRequest, Found, Part, Rails, Reply, Request, Spot, WayRequest, Ways } from './protocol';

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
/** 노드 v에서 시작하는(tail) 도로는 edgeFirst[v] .. edgeFirst[v+1] */
let edgeFirst: Int32Array;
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
  if (between) nameStations(between);
  transit = new TransitFinder(between ? withIntercity(city, between) : city, venues);
  hops = findHops();
  edgeFirst = new Int32Array(g.n + 1);
  for (const v of g.tail) edgeFirst[v + 1]++;
  for (let v = 0; v < g.n; v++) edgeFirst[v + 1] += edgeFirst[v];
  incoming = buildIncoming(g.n, g.tail, g.head, g.forward, g.backward);
  // 선로를 못 읽으면 노선을 그리지 않고, 길은 역 사이를 곧게 잇는다.
  const track: Tracks = await fetch(new URL('/data/rails.bin', self.location.origin)).then((r) => new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).json()).catch(() => ({ names: {}, lines: [] }));
  post({ type: 'ready', places, rails: rails(track) });
})();
/** 장소 자료의 역 이름이 틀리면 열차 자료의 이름을 쓴다. KTX가 서는 김천구미역이 김천역으로 적혀 있다. */
function nameStations({ stops }: Intercity): void {
  for (const [name, lon, lat] of stops) if (name.endsWith('역')) for (const v of venues) if (v.name.endsWith('역') && meters(lon * 1e5, lat * 1e5, v.x * 1e5, v.y * 1e5) < 60) v.name = name;
}
ready.catch((e) => post({ type: 'failed', message: String(e) }));
/** 걷는 길은 빛을 그릴 때만 필요하므로, 사람들이 출발지를 고르는 동안 준비한다. */
const streets = ready.then(() => new Promise<number>((done) => setTimeout(() => {
  const before = performance.now();
  buildStreets();
  done(performance.now() - before);
})));

async function unpack(file: string): Promise<Uint8Array> {
  const response = await fetch(new URL(`/data/${file}`, self.location.origin));
  if (!response.ok || !response.body) throw new Error(`${file}: ${response.status}`);
  return new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
/** 찾기 자료는 처음 찾을 때 한 번만 읽는다. 실패하면 다음에 다시 읽는다. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let made: Promise<T> | undefined;
  return () => {
    if (!made) { made = load(); made.catch(() => { made = undefined; }); }
    return made;
  };
}
const roads = once(async () => new AddressBook(await unpack('address.bin')));
const lots = once(async () => new AddressBook(await unpack('lots.bin')));
const names = once(async () => { const [bytes, book] = await Promise.all([unpack('names.bin'), roads()]); return new NameBook(bytes, book); });

async function named({ name, near }: NameRequest) {
  try {
    // 번호까지 맞는 주소가 있으면 이름으로는 찾지 않는다.
    if ((await addresses(name))?.some((h) => h.match !== 'road')) return [];
    return (await names()).search(name, 12, near ?? undefined);
  } catch { return null; }
}
async function addresses(text: string) {
  try {
    const road = parseAddress(text), hits = road ? (await roads()).find(road) : [];
    if (hits.some((h) => h.match === 'exact')) return hits;
    // 종로구 세종로처럼 이름이 '로'로 끝나는 동도 있어, 길에 없는 번호는 지번에서도 찾는다.
    const lot = road ? (road.main ? { ...road, lot: true } : null) : parseLot(text);
    if (!lot) return hits;
    const found = (await lots()).find(lot);
    return road ? [...found.filter((h) => h.match === 'exact'), ...hits] : found;
  } catch { return null; }
}

self.onmessage = async ({ data }: MessageEvent<Request | WayRequest | AddressRequest | NameRequest>) => {
  if ('address' in data) return post({ type: 'addresses', id: data.id, hits: await addresses(data.address) });
  if ('name' in data) return post({ type: 'names', id: data.id, hits: await named(data) });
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
    : recommend((accept) => rankReaching(travels, goal, accept, lively ? extra : undefined), (i) => venues[i], extraOf);
  if (!picked.length) return post({ type: 'problem', id, problem: { kind: 'no-route' } });

  const until = Math.max(1, ...picked[0].times.map((t) => t / 600));
  travels.forEach((t, i) => t.prepare(Math.max(until * 600, ...picked.map((r) => r.times[i]))));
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
  const anchor = mercator(spots[0].lon * 1e5, spots[0].lat * 1e5);
  const waves = travels.map((t) => t.wave(until * 600, Math.floor(260_000 / travels.length), anchor));
  const found: Found = { options, waves, anchor, until, timing: { search: searched - started, waves: performance.now() - searched, streets: streetsMs } };
  post({ type: 'found', id, found }, waves.map((w) => w.buffer as ArrayBuffer));
};

/** 한 사람이 정한 수단으로 이동하는 방법 */
interface Travel extends Reaching {
  /** 자동차면 도로 노드, 아니면 -1 */
  node: number;
  /** 길과 빛을 그리기 전에 필요한 가장 긴 시간까지 한 번에 구한다. */
  prepare: (limit: number) => void;
  route: (venue: number) => Part[];
  rides: (venue: number) => string[];
  wave: (limit: number, budget: number, anchor: [number, number]) => Float32Array;
}

/** build-rails.ts가 만든 자료. 좌표는 1e-5도이고 shape는 앞 점과의 차이로 적혀 있다. */
interface Tracks { names: Record<string, string>; lines: { line: string; paths: { stops: number[]; at: number[]; shape: number[] }[] }[] }
/** 이웃한 역 사이의 선로. 노선까지 맞는 것과, 노선을 가리지 않는 것을 함께 넣는다. */
const tracks = new Map<string, [number, number][]>();

/** 선로 자료에서 지도에 그릴 노선과 역을 만들고, 역 사이의 선로를 tracks에 채운다. */
function rails({ names, lines }: Tracks): Rails {
  const stops: { label: string; x: number; y: number; lines: string[] }[] = [];
  const drawn = lines.map(({ line, paths }) => ({
    line,
    paths: paths.map(({ stops: ends, at, shape }) => {
      const points: [number, number][] = [];
      for (let i = 0, x = 0, y = 0; i < shape.length; i += 2) points.push([(x += shape[i]) / 1e5, (y += shape[i + 1]) / 1e5]);
      at.forEach((k, i) => {
        const here = `${ends[2 * i]},${ends[2 * i + 1]}`, label = names[here], x = points[k][0] * 1e5, y = points[k][1] * 1e5;
        if (i) {
          const before = `${ends[2 * i - 2]},${ends[2 * i - 1]}`, part = points.slice(at[i - 1], k + 1), back = [...part].reverse();
          for (const [name, value] of [[`${before} ${here}`, part], [`${here} ${before}`, back]] as const) {
            tracks.set(`${line} ${name}`, value);
            if (!tracks.has(name)) tracks.set(name, value);
          }
        }
        if (express(line)) return;
        // 노선마다 서는 자리가 70m 안이면 한자리로 본다.
        const stop = stops.find((s) => s.label === label && meters(s.x, s.y, x, y) < (s.lines.includes(line) ? 400 : 70));
        if (!stop) stops.push({ label, x, y, lines: [line] });
        else if (!stop.lines.includes(line)) stop.lines.push(line);
      });
      return points;
    }),
  }));
  // 멀리서 볼 때는 같은 역의 자리들을 하나로 모아 노선을 모두 적는다.
  const whole: typeof stops[] = [];
  for (const s of stops) {
    const same = whole.find((w) => w[0].label === s.label && meters(w[0].x, w[0].y, s.x, s.y) < 900);
    if (same) same.push(s); else whole.push([s]);
  }
  const mark = (s: { label: string; x: number; y: number }, lines: string[], from: 'far' | 'near') => ({ label: s.label, lon: s.x / 1e5, lat: s.y / 1e5, lines, from });
  return {
    // 급행은 일반 열차와 같은 선로라 겹쳐 그리지 않는다.
    lines: drawn.filter(({ line }) => !express(line)),
    stops: [...stops.map((s) => mark(s, s.lines, 'near')), ...whole.map((w) => mark({ label: w[0].label, x: w.reduce((t, s) => t + s.x, 0) / w.length, y: w.reduce((t, s) => t + s.y, 0) / w.length }, [...new Set(w.flatMap((s) => s.lines))], 'far'))],
  };
}
const express = (line: string) => /급행$|직통/.test(line);

/** 지하철 구간을 선로를 따라 그린다. 선로를 모르는 역 사이는 곧게 잇는다. */
function alongTracks(l: Leg): [number, number][] {
  const key = (p: [number, number]) => `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)}`;
  return l.points.slice(1).flatMap((p, i) => tracks.get(`${l.line} ${key(l.points[i])} ${key(p)}`) ?? [l.points[i], p]);
}

/** 구간마다 그릴 길. 선로와 역의 대표 위치가 조금 달라, 앞뒤 구간의 끝을 걷는 쪽에서 맞붙인다. */
function drawnLegs(legs: Leg[], draw = drawn): [number, number][][] {
  const paths = legs.map((l) => draw(l));
  for (let i = 1; i < paths.length; i++) {
    if (legs[i].kind === 'walk') paths[i] = [paths[i - 1].at(-1)!, ...paths[i]];
    else paths[i - 1] = [...paths[i - 1], paths[i][0]];
  }
  return paths;
}

/** 두 곳 사이의 대중교통, 자동차, 걷는 길 */
function ways({ from, to }: WayRequest): Ways {
  const length = (points: [number, number][]) => points.reduce((sum, p, i) => sum + (i ? meters(points[i - 1][0] * 1e5, points[i - 1][1] * 1e5, p[0] * 1e5, p[1] * 1e5) : 0), 0);
  const whole = (kind: 'car' | 'walk', time: number, points: [number, number][]) => ({ minutes: time / 600, meters: length(points), legs: [{ kind, line: '', from: from.label, to: to.label, minutes: time / 600, stops: [], points, spots: [points[0], points.at(-1)!] }] });
  const start = nearestNode(g, from.lon, from.lat), end = nearestNode(g, to.lon, to.lat);
  let car = null;
  if (start >= 0 && end >= 0) {
    const dist = roadFrom(start), time = dist.at(end);
    if (time < INF) car = whole('car', time, line(dist, end));
  }
  const found = transit.from(from.lon, from.lat, 0)?.to({ name: to.label, x: to.lon, y: to.lat });
  const paths = drawnLegs(found?.legs ?? []);
  const legs = found?.legs.map((l, i) => ({ ...l, from: l.from === '출발지' ? from.label : l.from, points: paths[i], spots: l.points }));
  if (legs) dropShortWalks(legs);
  const foot = walk(from, to);
  return { transit: found && legs ? { minutes: found.time / 600, meters: length(legs.flatMap((l) => l.points)), legs } : null, car, walk: foot && whole('walk', foot.time, foot.points) };
}

/** 역에서 바로 타는 것처럼 30m도 걷지 않는 구간은 옆 구간에 합친다. 승강장까지 그린 길은 남기고, 전체 시간은 그대로다. */
function dropShortWalks(legs: { kind: string; minutes: number; points: [number, number][]; spots: [number, number][] }[]): void {
  for (let i = legs.length - 1; i >= 0 && legs.length > 1; i--) {
    const [x, y] = legs[i].spots[0], [u, v] = legs[i].spots.at(-1)!;
    if (legs[i].kind !== 'walk' || Math.hypot((x - u) * Math.cos((y * Math.PI) / 180), y - v) * 111_195 >= 30) continue;
    const beside = legs[i + 1] ?? legs[i - 1];
    beside.minutes += legs[i].minutes;
    beside.points = legs[i + 1] ? [...legs[i].points, ...beside.points] : [...beside.points, ...legs[i].points];
    legs.splice(i, 1);
  }
}

/** 지도에 그릴 길. 걷기와 시외버스는 도로를, 지하철은 선로를 따라 그린다. */
function drawn(l: Leg): [number, number][] {
  const a = l.points[0], b = l.points.at(-1)!;
  if (l.kind === 'walk') return walk({ label: '', lon: a[0], lat: a[1] }, { label: '', lon: b[0], lat: b[1] })?.points ?? l.points;
  if (l.kind === 'subway') return alongTracks(l);
  if (l.kind !== 'coach') return l.points;
  const start = nearestNode(g, ...a), end = nearestNode(g, ...b);
  const road = start < 0 || end < 0 ? [] : line(roadFrom(start), end);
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

const roadFrom = (node: number) => new Distances(finder.h, finder.low, node);

function drive(lon: number, lat: number): Travel | null {
  const node = nearestNode(g, lon, lat);
  if (node < 0) return null;
  const dist = roadFrom(node);
  let times: number[] | undefined;
  return {
    node,
    times: () => (times ??= venueNodes.map((v) => dist.at(v))),
    extend: () => true,
    prepare: (limit) => void dist.within(limit),
    route: (venue) => [{ points: line(dist, venueNodes[venue]), walk: false }],
    rides: () => [],
    wave: (limit, budget, anchor) => wave(dist.within(limit).time, dist.spans, limit, budget, anchor, (v) => dist.at(v)),
  };
}

function ride(lon: number, lat: number): Travel | null {
  const journey = transit.from(lon, lat, 0);
  return journey && {
    node: -1,
    times: () => journey.placeTimes,
    extend: (limit) => journey.extend(limit),
    prepare: () => {},
    route: (venue) => {
      const legs = journey.legs(venue), paths = drawnLegs(legs, (l) => (l.kind === 'walk' ? l.points : drawn(l)));
      return legs.map((l, i) => ({ points: paths[i], walk: l.kind === 'walk' }));
    },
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
    const start = time[a] / 600, end = Math.min(time[b], time[a] + 18000) / 600, track = hops[i + 2] ? tracks.get(`${x[a]},${y[a]} ${x[b]},${y[b]}`) : undefined;
    const points = track ? track.map(([lon, lat]) => mercator(lon * 1e5, lat * 1e5)) : [mercator(x[a], y[a]), mercator(x[b], y[b])];
    const gap = (k: number) => Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]);
    let whole = 0, gone = 0;
    for (let k = 1; k < points.length; k++) whole += gap(k);
    for (let k = 1; k < points.length; k++) {
      const [p, q] = [points[k - 1], points[k]], from = gone / (whole || 1);
      gone += gap(k);
      out.push(p[0] - anchor[0], p[1] - anchor[1], q[0] - anchor[0], q[1] - anchor[1], start + (end - start) * from, start + (end - start) * (gone / (whole || 1)), hops[i + 2] ? 1.6 : 0.35);
    }
  }
  const seeds: number[] = [];
  const origin = nearestWalkable(lon * 1e5, lat * 1e5);
  if (origin.node >= 0) seeds.push(origin.node, origin.time, origin.time);
  for (let s = 0; s < time.length; s++) {
    // 걸어서 닿은 정류장에서 다시 걷기 시작하면 걷는 거리가 끝없이 이어진다.
    if (rodeFrom[s] < 0 || time[s] > limit || stopNode[s] < 0) continue;
    seeds.push(stopNode[s], time[s] + stopGap[s], stopGap[s]);
  }
  const strolled = stroll(seeds, limit), streets = wave(strolled, [0, g.n - 1], limit, Math.max(0, budget - out.length / 7), anchor, (v) => strolled[v], true);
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
  const cx = Math.floor(px / 1000), cy = Math.floor(py / 1000), scale = Math.cos((py * Math.PI) / 18e6);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const v of grid.get((cx + i) * 100_000 + cy + j) ?? []) {
      const dx = (px - g.x[v]) * scale, dy = py - g.y[v];
      if (Math.abs(dy) * 1.11195 >= min) continue;
      const d = Math.hypot(dx, dy) * 1.11195;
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

function line(dist: Distances, target: number): [number, number][] {
  const path = tracePath(incoming, dist.within(dist.at(target)).time, target);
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

/**
 * 도착시간이 limit 안인 도로를 선분으로 만든다. 너무 많으면 작은 길부터 뺀다. walk면 걷는 길이라 가늘게 그린다.
 * limit 안의 노드는 spans의 구간 안에만 있다. limit 밖으로 이어지는 도로는 그 끝의 시간을 at으로 묻는다.
 */
function wave(dist: Int32Array, spans: number[], limit: number, budget: number, anchor: [number, number], at: (v: number) => number, walk = false): Float32Array {
  const count = new Int32Array(6), lit: number[] = [], [ax, ay] = anchor;
  // 도로는 tail 번호 순서다.
  for (let i = 0; i < spans.length; i += 2) for (let a = spans[i]; a <= spans[i + 1]; a++) if (!walk || dist[a] < INF) for (let e = edgeFirst[a]; e < edgeFirst[a + 1]; e++) {
    const b = g.head[e];
    if ((walk && g.road[e] < 2) || (dist[a] > limit ? dist[b] > limit || at(a) >= INF : dist[b] > limit && at(b) >= INF)) continue;
    lit.push(e);
    count[g.road[e]] += g.shapeFirst[e + 1] - g.shapeFirst[e] + 1;
  }
  let smallest = 0, total = count[0];
  while (smallest < 5 && total + count[smallest + 1] <= budget) total += count[++smallest];
  const out = new Float32Array(total * 7);
  let p = 0;
  for (const e of lit) {
    if (g.road[e] > smallest) continue;
    const a = g.tail[e], b = g.head[e], t0 = dist[a] / 600, t1 = dist[b] / 600, bright = walk ? 0.2 : 1 - g.road[e] / 7;
    const s0 = g.shapeFirst[e], pieces = g.shapeFirst[e + 1] - s0 + 1;
    let x = east(g.x[a]) - ax, y = south(g.y[a]) - ay;
    for (let i = 1; i <= pieces; i++) {
      const s = s0 + i - 1, last = i === pieces, nx = east(last ? g.x[b] : g.shape[2 * s]) - ax, ny = south(last ? g.y[b] : g.shape[2 * s + 1]) - ay;
      out[p++] = x; out[p++] = y; out[p++] = nx; out[p++] = ny;
      out[p++] = t0 + ((t1 - t0) * (i - 1)) / pieces; out[p++] = t0 + ((t1 - t0) * i) / pieces;
      out[p++] = bright;
      x = nx; y = ny;
    }
  }
  return out;
}

/** 1e-5도를 메르카토르로 바꾼다. */
const east = (x: number) => (x / 1e5 + 180) / 360;
const south = (y: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 36e6)) / (2 * Math.PI);
const mercator = (x: number, y: number): [number, number] => [east(x), south(y)];
