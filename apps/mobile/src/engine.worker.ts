import { allDistances, buildIncoming, buildOrdered, decodeNetwork, decodeTransit, INF, MeetingFinder, nearestNode, placesByNode, rankPlaces, recommend, tracePath, TransitFinder, type Incoming, type Journey, type Place, type RoadNetwork } from '@saijjeum/engine';
import type { Found, Part, Reply, Request } from './protocol';

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);

async function load(file: string): Promise<ArrayBuffer> {
  const response = await fetch(new URL(`/graph/${file}`, self.location.origin));
  if (!response.ok || !response.body) throw new Error(`${file}: ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let g: RoadNetwork, incoming: Incoming, finder: MeetingFinder, transit: TransitFinder;
/** 만남 장소와 그 도로 노드. 같은 순서다. */
let venues: Place[], venueNodes: number[];
/** 대중교통이 다니는 정류장 쌍 [출발, 도착, 지하철이면 1] */
let hops: Int32Array;

const ready = (async () => {
  const [roads, text, lines] = await Promise.all([load('roads.bin'), load('places.bin'), load('transit.bin')]);
  const places: Place[] = JSON.parse(new TextDecoder().decode(text));
  g = decodeNetwork(new Uint8Array(roads));
  const byNode = placesByNode(places);
  venues = [...byNode.values()];
  venueNodes = [...byNode.keys()];
  finder = new MeetingFinder(buildOrdered(g.n, g), venueNodes);
  transit = new TransitFinder(decodeTransit(new Uint8Array(lines)), venues);
  hops = findHops();
  incoming = buildIncoming(g.n, g.tail, g.head, g.forward, g.backward);
  post({ type: 'ready', places });
})();
ready.catch((e) => post({ type: 'failed', message: String(e) }));

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  await ready;
  const { id, spots, goal } = data;
  const travels: Travel[] = [];
  for (const [index, spot] of spots.entries()) {
    const travel = spot.mode === 'car' ? drive(spot.lon, spot.lat) : ride(spot.lon, spot.lat);
    if (!travel) return post({ type: 'problem', id, problem: { kind: spot.mode === 'car' ? 'off-road' : 'no-stop', index } });
    travels.push(travel);
  }
  const sources = travels.map((t) => t.node);
  const picked = sources.every((s) => s >= 0)
    ? recommend((accept) => finder.search(sources, goal, accept), (v) => venues[venueNodes.indexOf(v)])
    : recommend((accept) => rankPlaces(travels.map((t) => t.times()), goal, accept), (i) => venues[i]);
  if (!picked.length) return post({ type: 'problem', id, problem: { kind: 'no-route' } });

  const options = picked.map((r) => {
    const venue = venues.indexOf(r.place);
    return {
      name: r.place.name, lon: r.place.x, lat: r.place.y, reason: r.reason,
      minutes: r.times.map((t) => t / 600),
      routes: travels.map((t) => t.route(venue)),
      rides: travels.map((t) => t.rides(venue)),
    };
  });
  const until = Math.max(1, ...picked[0].times.map((t) => t / 600));
  const anchor = mercator(spots[0].lon * 1e5, spots[0].lat * 1e5);
  const waves = travels.map((t) => t.wave(until * 600, Math.floor(260_000 / travels.length), anchor));
  const found: Found = { options, waves, anchor, until };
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
    route: (venue) => journey.legs(venue).map((l) => ({ points: l.points, walk: l.kind === 'walk' })),
    rides: (venue) => journey.legs(venue).filter((l) => l.kind !== 'walk').map((l) => (l.kind === 'bus' ? `${l.line}번` : l.line)),
    wave: (limit, _budget, anchor) => transitWave(journey, limit, anchor),
  };
}

function findHops(): Int32Array {
  const { net } = transit, seen = new Set<number>(), out: number[] = [], n = net.stops.x.length;
  // 지하철이 앞에 있으므로 겹치면 지하철로 남는다.
  for (let run = 0; run < net.runLine.length; run++) for (let e = net.runFirst[run]; e < net.runFirst[run + 1]; e++) for (let l = net.linkFirst[e]; l < net.linkFirst[e + 1]; l++) {
    const a = net.at[e], b = net.at[net.linkTo[l]], bus = net.runLine[run] >= net.railLines;
    if (a === b || seen.has(a * n + b)) continue;
    // 정류장이 빠졌거나 고속도로를 타는 버스는 긴 직선이 되므로 그리지 않는다.
    if (bus && Math.hypot((net.stops.x[a] - net.stops.x[b]) * 0.8, net.stops.y[a] - net.stops.y[b]) > 1500) continue;
    seen.add(a * n + b);
    out.push(a, b, +!bus);
  }
  return Int32Array.from(out);
}

function transitWave(journey: Journey, limit: number, anchor: [number, number]): Float32Array {
  const { time } = journey.labels, { x, y } = transit.net.stops, out: number[] = [];
  for (let i = 0; i < hops.length; i += 3) {
    const a = hops[i], b = hops[i + 1];
    if (time[a] > limit || time[b] <= time[a]) continue;
    const p = mercator(x[a], y[a]), q = mercator(x[b], y[b]);
    out.push(p[0] - anchor[0], p[1] - anchor[1], q[0] - anchor[0], q[1] - anchor[1], time[a] / 600, Math.min(time[b], time[a] + 18000) / 600, hops[i + 2] ? 1.6 : 0.35);
  }
  return Float32Array.from(out);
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

/** 도착시간이 limit 안인 도로를 선분으로 만든다. 너무 많으면 작은 길부터 뺀다. */
function wave(dist: Int32Array, limit: number, budget: number, anchor: [number, number]): Float32Array {
  const m = g.tail.length, count = new Int32Array(6);
  const lit = (e: number) => {
    const a = dist[g.tail[e]], b = dist[g.head[e]];
    return a < INF && b < INF && (a <= limit || b <= limit);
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
      out[p++] = 1 - g.road[e] / 7;
      x = nx; y = ny;
    }
  }
  return out;
}

function mercator(x: number, y: number): [number, number] {
  return [(x / 1e5 + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + (y * Math.PI) / 36e6)) / (2 * Math.PI)];
}
