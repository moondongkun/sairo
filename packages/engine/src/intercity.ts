import { KINDS, walkTime, type TransitNetwork } from './transit.ts';

/** 도시 사이를 다니는 열차와 버스. 도시 안 교통망에 더해서 쓴다. */
export interface Intercity {
  lines: [name: string, kind: 'train' | 'coach'][];
  /** 이름, 경도, 위도 */
  stops: [string, number, number][];
  /** 한 방향 운행. minutes는 이웃한 정차지 사이의 시간(서는 시간 포함)이고 wait는 기다리는 시간이다. */
  runs: { line: number; wait: number; stops: number[]; minutes: number[] }[];
}

/** 표를 확인하고 승강장까지 가는 시간, 내려서 나오는 시간(분) */
const ENTER = 5, EXIT = 2;
const SAME = 600, WALK = 450;

/** 도시 사이 노선을 더한 새 교통망을 만든다. 원래 망은 그대로 둔다. */
export function withIntercity(net: TransitNetwork, add: Intercity): TransitNetwork {
  const n = net.stops.x.length, x = Array.from(net.stops.x), y = Array.from(net.stops.y), station = Array.from(net.stops.station), name = [...net.stops.name];
  const gap = (a: number, b: number) => Math.hypot((x[a] - x[b]) * Math.cos((y[a] * Math.PI) / 18e6), y[a] - y[b]) * 1.11195;
  const walks: [number, number, number][] = [];
  const stopOf = add.stops.map(([label, lon, lat]) => {
    const me = x.push(Math.round(lon * 1e5)) - 1;
    y.push(Math.round(lat * 1e5));
    const near: { s: number; d: number }[] = [];
    let same = -1, min = SAME;
    for (let s = 0; s < me; s++) {
      if (Math.abs(y[s] - y[me]) * 1.11195 > SAME) continue;
      const d = gap(me, s);
      if (name[s] === label && d <= min) { min = d; same = s; }
      if (d <= WALK) near.push({ s, d });
    }
    if (same >= 0) { x.pop(); y.pop(); return same; }
    name.push(label);
    station.push(1);
    for (const { s, d } of near) { const t = Math.max(50, walkTime(d)); walks.push([me, s, t], [s, me, t]); }
    return me;
  });

  // 걷는 길을 정류장 순서로 다시 묶는다.
  const extra = new Map<number, [number, number][]>();
  for (const [a, b, t] of walks) extra.set(a, [...(extra.get(a) ?? []), [b, t]]);
  const walkFirst = [0], walkTo: number[] = [], walkSpan: number[] = [];
  for (let s = 0; s < x.length; s++) {
    if (s < n) for (let w = net.walkFirst[s]; w < net.walkFirst[s + 1]; w++) { walkTo.push(net.walkTo[w]); walkSpan.push(net.walkTime[w]); }
    for (const [b, t] of extra.get(s) ?? []) { walkTo.push(b); walkSpan.push(t); }
    walkFirst.push(walkTo.length);
  }

  const runFirst = Array.from(net.runFirst), runLine = Array.from(net.runLine), at = Array.from(net.at), board = Array.from(net.board), leave = Array.from(net.leave);
  const linkFirst = Array.from(net.linkFirst), linkTo = Array.from(net.linkTo), linkTime = Array.from(net.linkTime);
  for (const run of add.runs) {
    run.stops.forEach((s, i) => {
      at.push(stopOf[s]);
      board.push(Math.round((run.wait + ENTER) * 600));
      leave.push(EXIT * 600);
      if (i < run.minutes.length) { linkTo.push(at.length); linkTime.push(Math.round(run.minutes[i] * 600)); }
      linkFirst.push(linkTo.length);
    });
    runFirst.push(at.length);
    runLine.push(net.lines.length + run.line);
  }
  const ints = (a: number[]) => Int32Array.from(a);
  return {
    stops: { x: ints(x), y: ints(y), station: Uint8Array.from(station), name },
    walkFirst: ints(walkFirst), walkTo: ints(walkTo), walkTime: ints(walkSpan),
    lines: [...net.lines, ...add.lines.map((l) => l[0])], railLines: net.railLines,
    kinds: Uint8Array.from([...net.kinds, ...add.lines.map((l) => KINDS.indexOf(l[1]))]),
    runFirst: ints(runFirst), runLine: ints(runLine), at: ints(at), board: ints(board), leave: ints(leave),
    linkFirst: ints(linkFirst), linkTo: ints(linkTo), linkTime: ints(linkTime),
  };
}
