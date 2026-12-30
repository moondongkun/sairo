import type { TransitNetwork } from '../../packages/engine/src/index.ts';
import { walkTime } from '../../packages/engine/src/index.ts';
import { km, type Service, type Stop } from './services.ts';

/** 시각표가 없는 구간의 시간을 거리로 추정하는 값. 시간은 초, 속도는 m/s */
export const SPEEDS = { busDwell: 51, busCity: 6.8, busFar: 15, railDwell: 60, rail: 15.5 };
export function rideSeconds(mode: Service['mode'], kilometers: number, s = SPEEDS): number {
  const m = kilometers * 1000;
  if (mode === 'subway') return s.railDwell + m / s.rail;
  // 정류장 사이가 먼 노선은 빠른 도로를 탄다.
  return s.busDwell + Math.min(m, 1500) / s.busCity + Math.max(0, m - 1500) / s.busFar;
}
/** 거리 입구에서 승강장까지 들어가고 나오는 시간(초). 버스는 거의 없다. */
const ENTER = { subway: 90, bus: 10 }, LEAVE = { subway: 45, bus: 1 };

export function buildTransit(services: Service[]): TransitNetwork {
  const stops: (Stop & { station: boolean })[] = [], grid = new Map<string, number[]>();
  const around = (x: number, y: number, put = -1) => {
    const cx = Math.floor(x / 0.006), cy = Math.floor(y / 0.005), out: number[] = [];
    if (put >= 0) { const k = `${cx},${cy}`; grid.set(k, [...(grid.get(k) ?? []), put]); return out; }
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(...(grid.get(`${cx + dx},${cy + dy}`) ?? []));
    return out;
  };
  /** 가까운 정류장은 한 곳으로 모은다. 역은 이름이 같을 때만 합친다. */
  const stopOf = (s: Stop, station: boolean): number => {
    const name = station ? `${s.name.replace(/\(.*?\)/g, '').replace(/역$/, '')}역` : s.name;
    let best = -1, min = station ? 0.5 : 0.06;
    for (const v of around(s.x, s.y)) {
      if (stops[v].station !== station || (station && stops[v].name !== name)) continue;
      const d = km(s, stops[v]);
      if (d < min) { min = d; best = v; }
    }
    if (best >= 0) return best;
    around(s.x, s.y, stops.length);
    return stops.push({ name, x: s.x, y: s.y, station }) - 1;
  };

  const ordered = [...services].sort((a, b) => Number(a.mode === 'bus') - Number(b.mode === 'bus'));
  const lines: string[] = [], lineOf = new Map<string, number>();
  let railLines = 0;
  const runFirst = [0], runLine: number[] = [], at: number[] = [], board: number[] = [], leave: number[] = [], linkFirst = [0], linkTo: number[] = [], linkTime: number[] = [];
  for (const s of ordered) {
    const key = `${s.mode}|${s.name}`, base = at.length;
    if (!lineOf.has(key)) lineOf.set(key, lines.push(s.name) - 1);
    if (s.mode === 'subway') railLines = lines.length;
    runLine.push(lineOf.get(key)!);
    const out: [number, number][][] = s.stops.map(() => []);
    for (const [a, b, t] of s.rides) out[a].push([b, Math.round(t > 0 ? t : rideSeconds(s.mode, km(s.stops[a], s.stops[b])))]);
    s.stops.forEach((p, i) => {
      at.push(stopOf(p, s.mode === 'subway'));
      board.push((Math.round(p.wait) + ENTER[s.mode]) * 10);
      leave.push(LEAVE[s.mode] * 10);
      for (const [b, t] of out[i]) { linkTo.push(base + b); linkTime.push(t * 10); }
      linkFirst.push(linkTo.length);
    });
    runFirst.push(at.length);
  }

  const walks = stops.map(() => new Map<number, number>());
  stops.forEach((a, v) => {
    const near = around(a.x, a.y).filter((u) => u !== v).map((u) => ({ u, d: km(a, stops[u]) })).filter((n) => n.d < 0.45).sort((p, q) => p.d - q.d);
    // 정류장은 가까운 곳 몇 개면 이어지지만, 역과의 환승은 모두 남긴다.
    near.forEach(({ u, d }, i) => {
      if (i >= 5 && !stops[u].station && !a.station) return;
      const t = Math.max(50, walkTime(d * 1000));
      walks[v].set(u, t);
      walks[u].set(v, t);
    });
  });
  const walkFirst = [0], walkTo: number[] = [], walkSpan: number[] = [];
  for (const w of walks) { for (const [u, t] of [...w].sort((a, b) => a[0] - b[0])) { walkTo.push(u); walkSpan.push(t); } walkFirst.push(walkTo.length); }
  console.log(`대중교통망: 정류장 ${stops.length.toLocaleString()}곳, 노선 ${lines.length.toLocaleString()}개, 정차 ${at.length.toLocaleString()}회`);
  const ints = (a: number[]) => Int32Array.from(a);
  return {
    stops: { x: ints(stops.map((s) => Math.round(s.x * 1e5))), y: ints(stops.map((s) => Math.round(s.y * 1e5))), station: Uint8Array.from(stops, (s) => +s.station), name: stops.map((s) => s.name.replace(/\s+/g, ' ')) },
    walkFirst: ints(walkFirst), walkTo: ints(walkTo), walkTime: ints(walkSpan), lines, railLines, kinds: Uint8Array.from(lines, (_, i) => +(i >= railLines)),
    runFirst: ints(runFirst), runLine: ints(runLine), at: ints(at), board: ints(board), leave: ints(leave),
    linkFirst: ints(linkFirst), linkTo: ints(linkTo), linkTime: ints(linkTime),
  };
}
