import { readPbf, type Tags } from './pbf.ts';

/** 도로 등급별 [교외 속도, 도심 속도, 화면 등급]. 낮 시간을 가정한 추정값(km/h)이며 실시간 교통이 아니다. */
const ROADS: Record<string, [number, number, number]> = {
  motorway: [95, 70, 0], motorway_link: [45, 30, 0], trunk: [72, 42, 1], trunk_link: [40, 25, 1],
  primary: [58, 24, 2], primary_link: [35, 20, 2], secondary: [50, 22, 3], secondary_link: [30, 18, 3],
  tertiary: [42, 19, 4], tertiary_link: [28, 16, 4], unclassified: [32, 15, 5], residential: [22, 12, 5], living_street: [14, 9, 5],
};
/** 신호등에서 평균적으로 기다리는 시간(초). 교차로 한 곳에 신호등 점이 여러 개 있어 작게 잡는다. */
const SIGNAL_DELAY = 9;

export interface RawEdge { a: number; b: number; forward: number; backward: number; length: number; road: number; shape: number[] }
export interface RawPlace { name: string; kind: string; lon: number; lat: number }

export function roadOf(tags: Tags): { speed: number; urban: number; road: number; forward: boolean; backward: boolean } | null {
  const road = ROADS[tags.get('highway') ?? ''];
  if (!road || tags.get('area') === 'yes') return null;
  const access = tags.get('motorcar') ?? tags.get('motor_vehicle') ?? tags.get('vehicle') ?? tags.get('access');
  if (access === 'no' || access === 'private' || access === 'agricultural' || access === 'forestry') return null;
  const limit = parseInt(tags.get('maxspeed') ?? '', 10);
  const cap = limit >= 10 && limit <= 120 ? limit * 0.95 : Infinity;
  const oneway = tags.get('oneway');
  const implied = tags.get('highway') === 'motorway' || tags.get('junction') === 'roundabout' || tags.get('junction') === 'circular';
  const reverse = oneway === '-1' || oneway === 'reverse';
  const only = reverse || oneway === 'yes' || oneway === '1' || oneway === 'true' || (implied && oneway !== 'no');
  return { speed: Math.min(road[0], cap), urban: Math.min(road[1], cap), road: road[2], forward: !reverse, backward: reverse || !only };
}

const FOOD = new Set(['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'cinema', 'ice_cream']);

function placeKind(t: Tags): string | null {
  if (!t.get('name')) return null;
  if ((t.get('railway') === 'station' || t.get('railway') === 'halt') && !t.has('disused')) return 'station';
  if (t.get('amenity') === 'bus_station') return 'terminal';
  const place = t.get('place');
  if (place && ['city', 'town', 'borough', 'suburb', 'quarter', 'neighbourhood', 'village', 'island'].includes(place)) return 'area';
  if (['university', 'college', 'hospital', 'townhall', 'theatre', 'library'].includes(t.get('amenity') ?? '')) return 'landmark';
  if (['mall', 'department_store'].includes(t.get('shop') ?? '')) return 'landmark';
  if (['attraction', 'museum', 'theme_park', 'zoo', 'aquarium'].includes(t.get('tourism') ?? '')) return 'landmark';
  if (t.get('aeroway') === 'aerodrome' || t.get('leisure') === 'stadium') return 'landmark';
  return null;
}

export function extract(path: string) {
  interface Way { refs: number[]; speed: number; urban: number; road: number; forward: boolean; backward: boolean }
  const ways: Way[] = [];
  const named: { ref: number; name: string; kind: string }[] = [];
  let refCount = 0;
  readPbf(path, {
    way(_id, refs, tags) {
      const r = roadOf(tags);
      if (r && refs.length > 1) { ways.push({ refs, ...r }); refCount += refs.length; return; }
      const kind = placeKind(tags);
      if (kind) { named.push({ ref: refs[0], name: koreanName(tags), kind }); refCount++; }
    },
  });
  console.log(`도로 ${ways.length.toLocaleString()}개`);

  const all = new Float64Array(refCount);
  let k = 0;
  for (const w of ways) for (const r of w.refs) all[k++] = r;
  for (const p of named) all[k++] = p.ref;
  all.sort();
  k = 0;
  for (let i = 0; i < all.length; i++) if (i === 0 || all[i] !== all[i - 1]) all[k++] = all[i];
  const ids = all.subarray(0, k);
  const lon = new Int32Array(k), lat = new Int32Array(k), signal = new Uint8Array(k), found = new Uint8Array(k);
  const places: RawPlace[] = [], food: number[] = [];
  let p = 0;
  readPbf(path, {
    node(id, x, y, tags) {
      while (p < k && ids[p] < id) p++;
      if (p < k && ids[p] === id) {
        lon[p] = x; lat[p] = y; found[p] = 1;
        if (tags?.get('highway') === 'traffic_signals') signal[p] = 1;
      }
      if (!tags) return;
      if (FOOD.has(tags.get('amenity') ?? '')) food.push(x / 1e7, y / 1e7);
      const kind = placeKind(tags);
      if (kind) places.push({ name: koreanName(tags), kind, lon: x / 1e7, lat: y / 1e7 });
    },
  });
  const indexOf = (id: number) => { let lo = 0, hi = k - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (ids[mid] < id) lo = mid + 1; else hi = mid; } return lo; };
  for (const w of named) { const i = indexOf(w.ref); if (found[i]) places.push({ name: w.name, kind: w.kind, lon: lon[i] / 1e7, lat: lat[i] / 1e7 }); }

  const use = new Uint8Array(k);
  const local = ways.map((w) => Int32Array.from(w.refs.map(indexOf).filter((i) => found[i])));
  for (const l of local) l.forEach((i, j) => { use[i] = Math.min(3, use[i] + (j === 0 || j === l.length - 1 ? 2 : 1)); });
  // 교차점이 촘촘할수록 도심으로 본다: 1km²에 40개 이하면 교외, 160개 이상이면 도심
  const grid = new Map<number, number>();
  const cell = (i: number, dx = 0, dy = 0) => (Math.floor(lat[i] / 90000) + dy) * 100000 + Math.floor(lon[i] / 113000) + dx;
  for (let i = 0; i < k; i++) if (use[i] > 1) grid.set(cell(i), (grid.get(cell(i)) ?? 0) + 1);
  const density = (i: number) => {
    let sum = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) sum += grid.get(cell(i, dx, dy)) ?? 0;
    return Math.min(1, Math.max(0, (sum / 9 - 40) / 120));
  };
  const edges: RawEdge[] = [];
  let signals = 0;
  for (let i = 0; i < k; i++) signals += signal[i];
  for (let w = 0; w < ways.length; w++) {
    const { speed, urban, road, forward, backward } = ways[w], l = local[w];
    if (l.length < 2) continue;
    let start = 0, length = 0, wait = 0, shape: number[] = [];
    for (let j = 1; j < l.length; j++) {
      const a = l[j - 1], b = l[j];
      length += meters(lon[a], lat[a], lon[b], lat[b]);
      if (signal[b]) wait += SIGNAL_DELAY;
      if (use[b] > 1 || j === l.length - 1) {
        const city = density(b);
        const pace = (1 - city) / speed + city / urban;
        const time = Math.max(1, Math.round((length * 3.6 * pace + wait * (1 - city)) * 10));
        edges.push({ a: l[start], b, forward: forward ? time : -1, backward: backward ? time : -1, length, road, shape });
        start = j; length = 0; wait = 0; shape = [];
      } else shape.push(lon[b], lat[b]);
    }
  }
  console.log(`구간 ${edges.length.toLocaleString()}개, 신호등 ${signals.toLocaleString()}개, 장소 ${places.length.toLocaleString()}개, 음식점·카페 ${(food.length / 2).toLocaleString()}개`);
  return { edges, lon, lat, places, food };
}

function koreanName(t: Tags): string { return (t.get('name:ko') ?? t.get('name')!).trim(); }

/** 1e-7도 단위 좌표 사이 거리(m) */
export function meters(x1: number, y1: number, x2: number, y2: number): number {
  const dy = (y2 - y1) * 0.0111195, dx = (x2 - x1) * 0.0111195 * Math.cos(((y1 + y2) / 2) * 1.745329e-9);
  return Math.hypot(dx, dy);
}
