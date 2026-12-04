import { allDistances, buildIncoming, buildOrdered, decodeNetwork, INF, MeetingFinder, nearestNode, placesByNode, recommend, tracePath, type Incoming, type Place, type RoadNetwork } from '@meetwave/engine';
import type { Found, Reply, Request } from './protocol';

const post = (reply: Reply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);

async function load(file: string): Promise<ArrayBuffer> {
  const response = await fetch(new URL(`/graph/${file}`, self.location.origin));
  if (!response.ok || !response.body) throw new Error(`${file}: ${response.status}`);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

let g: RoadNetwork, incoming: Incoming, finder: MeetingFinder, byNode: Map<number, Place>;

const ready = (async () => {
  const [roads, text] = await Promise.all([load('roads.bin'), load('places.bin')]);
  const places: Place[] = JSON.parse(new TextDecoder().decode(text));
  g = decodeNetwork(new Uint8Array(roads));
  byNode = placesByNode(places);
  finder = new MeetingFinder(buildOrdered(g.n, g), [...byNode.keys()]);
  incoming = buildIncoming(g.n, g.tail, g.head, g.forward, g.backward);
  post({ type: 'ready', places });
})();
ready.catch((e) => post({ type: 'failed', message: String(e) }));

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  await ready;
  const { id, spots, goal } = data;
  const sources = spots.map((s) => nearestNode(g, s.lon, s.lat));
  const index = sources.indexOf(-1);
  if (index >= 0) return post({ type: 'problem', id, problem: { kind: 'off-road', index } });
  const start = performance.now();
  const picked = recommend(finder, byNode, sources, goal);
  const searchMs = performance.now() - start;
  if (!picked.length) return post({ type: 'problem', id, problem: { kind: 'no-route' } });

  const dist = sources.map((s) => allDistances(finder.h, s));
  const options = picked.map((r) => ({
    name: r.place.name, lon: r.place.x, lat: r.place.y, reason: r.reason,
    minutes: r.times.map((t) => t / 600),
    routes: dist.map((d) => line(d, r.node)),
  }));
  const until = Math.max(1, ...picked[0].times.map((t) => t / 600));
  const anchor = mercator(g.x[sources[0]], g.y[sources[0]]);
  const waves = dist.map((d) => wave(d, until * 600, Math.floor(260_000 / dist.length), anchor));
  const found: Found = { options, searchMs, waves, anchor, until };
  post({ type: 'found', id, found }, waves.map((w) => w.buffer as ArrayBuffer));
};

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
