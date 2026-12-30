import { INF } from './cch.ts';
import { meetingCost, type Goal, type Meeting } from './meet.ts';
import type { Place } from './recommend.ts';

/**
 * 평일 낮의 대중교통망. 시간 단위는 0.1초다.
 * 정차(entry)는 노선 하나가 정류장 하나에 서는 것이다. 기다리는 시간은 평균값으로 정차마다 정해져 있다.
 */
export interface TransitNetwork {
  stops: { x: Int32Array; y: Int32Array; station: Uint8Array; name: string[] };
  walkFirst: Int32Array;
  walkTo: Int32Array;
  walkTime: Int32Array;
  /** 노선 이름. 앞의 railLines개가 지하철이다. */
  lines: string[];
  railLines: number;
  /** 노선마다 KINDS의 번호 */
  kinds: Uint8Array;
  /** 운행 r의 정차는 runFirst[r] .. runFirst[r+1] */
  runFirst: Int32Array;
  runLine: Int32Array;
  /** 정차마다: 정류장, 타기까지 걸리는 시간(대기 포함), 내리는 데 걸리는 시간 */
  at: Int32Array;
  board: Int32Array;
  leave: Int32Array;
  /** 정차 사이 이동. 갈라지는 노선도 나타낼 수 있다. */
  linkFirst: Int32Array;
  linkTo: Int32Array;
  linkTime: Int32Array;
}

export const KINDS = ['subway', 'bus', 'train', 'coach'] as const;

export interface Leg {
  kind: 'walk' | (typeof KINDS)[number];
  line: string;
  from: string;
  to: string;
  minutes: number;
  /** 탄 곳부터 내리는 곳까지 서는 곳. 걷기는 빈 목록이다. */
  stops: string[];
  /** 도 단위 좌표 */
  points: [number, number][];
}

/** 걷는 시간. 직선거리 1.25배를 초속 1.2m로 걷는다. */
export const walkTime = (meters: number) => Math.round((meters * 1.25 * 10) / 1.2);
const metersBetween = (x1: number, y1: number, x2: number, y2: number) => Math.hypot((x1 - x2) * Math.cos((y1 * Math.PI) / 18e6), y1 - y2) * 1.11195;
const ACCESS = 1000;
const FAR_ACCESS = 2500;
const BUCKET = 600;
const BAND = 1000;

export class TransitFinder {
  readonly net: TransitNetwork;
  readonly places: Place[];
  private readonly entryFirst: Int32Array;
  private readonly entries: Int32Array;
  /** 정류장을 위도 0.01도 띠로 나눈 것. 띠 안에서는 번호 순서다 */
  private readonly bandFirst: Int32Array;
  private readonly banded: Int32Array;
  private readonly south: number;
  /** 장소마다 걸어갈 수 있는 정류장과 걷는 시간 */
  private readonly near: { stop: number; time: number }[][];

  constructor(net: TransitNetwork, places: Place[]) {
    this.net = net;
    this.places = places;
    const n = net.stops.x.length;
    this.entryFirst = new Int32Array(n + 1);
    for (const s of net.at) this.entryFirst[s + 1]++;
    for (let s = 0; s < n; s++) this.entryFirst[s + 1] += this.entryFirst[s];
    const fill = this.entryFirst.slice();
    this.entries = new Int32Array(net.at.length);
    net.at.forEach((s, e) => { this.entries[fill[s]++] = e; });
    const { y } = net.stops, band = (s: number) => Math.floor(y[s] / BAND) - this.south;
    this.south = Math.floor(y.reduce((a, b) => Math.min(a, b), Infinity) / BAND);
    this.bandFirst = new Int32Array(Math.floor(y.reduce((a, b) => Math.max(a, b), -Infinity) / BAND) - this.south + 2);
    for (let s = 0; s < n; s++) this.bandFirst[band(s) + 1]++;
    for (let b = 1; b < this.bandFirst.length; b++) this.bandFirst[b] += this.bandFirst[b - 1];
    const next = this.bandFirst.slice();
    this.banded = new Int32Array(n);
    for (let s = 0; s < n; s++) this.banded[next[band(s)]++] = s;
    this.near = places.map((p) => this.around(p.x, p.y, 800));
  }

  /** 좌표(도) 근처 정류장. 가까운 곳이 없으면 조금 더 멀리 찾는다. */
  around(lon: number, lat: number, radius = ACCESS): { stop: number; time: number }[] {
    const { x, y } = this.net.stops, px = lon * 1e5, py = lat * 1e5, out = [];
    const reach = radius / 1.11195, clamp = (b: number) => Math.min(this.bandFirst.length - 1, Math.max(0, b - this.south));
    for (let i = this.bandFirst[clamp(Math.floor((py - reach) / BAND))], end = this.bandFirst[clamp(Math.floor((py + reach) / BAND) + 1)]; i < end; i++) {
      const s = this.banded[i];
      if (Math.abs(y[s] - py) > reach) continue;
      const d = metersBetween(px, py, x[s], y[s]);
      if (d <= radius) out.push({ stop: s, time: walkTime(d) });
    }
    out.sort((a, b) => a.stop - b.stop);
    return out.length || radius !== ACCESS ? out : this.around(lon, lat, FAR_ACCESS);
  }

  /** 출발지에서 갈 수 있는 곳을 찾는다. limit(0.1초)을 주면 그 안에 닿는 곳만 먼저 찾고, 나중에 extend로 넓힌다. */
  from(lon: number, lat: number, limit = Infinity): Journey | null {
    const seeds = this.around(lon, lat);
    return seeds.length ? new Journey(this, lon, lat, seeds, limit) : null;
  }

  /** @internal */
  search(seeds: { stop: number; time: number }[], limit = Infinity): Labels {
    const n = this.net.stops.x.length, entries = this.net.at.length;
    const labels: Labels = {
      time: new Int32Array(n).fill(INF), walkedFrom: new Int32Array(n).fill(-1), rodeFrom: new Int32Array(n).fill(-1),
      aboard: new Int32Array(entries).fill(INF), previous: new Int32Array(entries).fill(-1), done: new Int32Array(n).fill(INF), buckets: [], next: 0,
    };
    for (const { stop, time } of seeds) if (time < labels.time[stop]) { labels.time[stop] = time; put(labels.buckets, stop, time); }
    this.extend(labels, limit);
    return labels;
  }

  /** @internal 하던 탐색을 limit까지 이어서 한다. limit 안의 시간은 모두 정확해지고, 그보다 큰 값은 더 줄어들 수 있다. */
  extend(labels: Labels, limit: number): void {
    const { net, entryFirst, entries } = this, { time, walkedFrom, rodeFrom, aboard, previous, done, buckets } = labels, riding: number[] = [];
    // 이른 시간부터 1분 단위로 처리한다. 같은 칸 안에서 더 빨라지면 다시 본다.
    for (; labels.next < buckets.length && labels.next * BUCKET <= limit; labels.next++) {
      const bucket = buckets[labels.next];
      for (let i = 0; i < bucket.length; i++) {
        const s = bucket[i], now = time[s];
        if (now >= done[s]) continue;
        done[s] = now;
        for (let w = net.walkFirst[s]; w < net.walkFirst[s + 1]; w++) {
          const u = net.walkTo[w], t = now + net.walkTime[w];
          if (t >= time[u]) continue;
          walkedFrom[u] = s; rodeFrom[u] = -1; time[u] = t;
          put(buckets, u, t);
        }
        for (let k = entryFirst[s]; k < entryFirst[s + 1]; k++) {
          const e = entries[k], t = now + net.board[e];
          if (t >= aboard[e]) continue;
          aboard[e] = t; previous[e] = -1;
          riding.push(e);
          while (riding.length) {
            // 갈림길이 아니면 한 번에 끝까지 간다.
            for (let f = riding.pop()!; f >= 0;) {
              const stop = net.at[f], out = aboard[f] + net.leave[f];
              if (out < time[stop]) { rodeFrom[stop] = f; walkedFrom[stop] = -1; time[stop] = out; put(buckets, stop, out); }
              let onward = -1;
              for (let l = net.linkFirst[f]; l < net.linkFirst[f + 1]; l++) {
                const g = net.linkTo[l], a = aboard[f] + net.linkTime[l];
                if (a >= aboard[g]) continue;
                aboard[g] = a; previous[g] = f;
                if (onward < 0) onward = g;
                else riding.push(g);
              }
              f = onward;
            }
          }
        }
      }
      buckets[labels.next] = [];
    }
  }

  /** @internal */
  placeAccess(place: number): { stop: number; time: number }[] {
    return this.near[place];
  }
}

function put(buckets: number[][], stop: number, time: number): void {
  const b = Math.floor(time / BUCKET);
  while (buckets.length <= b) buckets.push([]);
  buckets[b].push(stop);
}

interface Labels {
  time: Int32Array;
  walkedFrom: Int32Array;
  /** 내린 정차. 걸어서 왔으면 -1 */
  rodeFrom: Int32Array;
  previous: Int32Array;
  aboard: Int32Array;
  /** 정류장마다 마지막으로 처리한 시각, 1분 칸마다 처리할 정류장, 다음에 볼 칸 */
  done: Int32Array;
  buckets: number[][];
  next: number;
}

/** 한 사람이 출발지에서 대중교통으로 갈 수 있는 곳 */
export class Journey {
  readonly labels: Labels;
  /** 장소마다 걸리는 시간. 갈 수 없거나 아직 찾은 범위 밖이면 INF */
  readonly placeTimes: Int32Array;
  private readonly lastStop: Int32Array;
  private readonly finder: TransitFinder;
  private readonly start: [number, number];

  constructor(finder: TransitFinder, lon: number, lat: number, seeds: { stop: number; time: number }[], limit = Infinity) {
    this.finder = finder;
    this.start = [lon, lat];
    this.labels = finder.search(seeds, limit);
    this.lastStop = new Int32Array(finder.places.length);
    this.placeTimes = new Int32Array(finder.places.length);
    this.fill(limit);
  }

  /** limit 안에 닿는 곳까지 넓혀 찾는다. 갈 수 있는 곳을 다 찾았으면 true */
  extend(limit: number): boolean {
    if (this.complete) return true;
    this.finder.extend(this.labels, limit);
    this.fill(limit);
    return this.complete;
  }
  private get complete(): boolean { return this.labels.next >= this.labels.buckets.length; }

  private fill(limit: number): void {
    this.finder.places.forEach((p, i) => {
      const { time, stop } = this.reach(p, this.finder.placeAccess(i)), sure = time <= limit || this.complete;
      this.placeTimes[i] = sure ? time : INF;
      this.lastStop[i] = sure ? stop : -1;
    });
  }

  /** 장소까지 어떻게 가는지 구간별로 돌려준다. */
  legs(place: number): Leg[] {
    return this.placeTimes[place] >= INF ? [] : this.trace(this.finder.places[place], this.lastStop[place], this.placeTimes[place]);
  }

  /** 만남 장소가 아닌 아무 곳까지 가는 길. 갈 수 없으면 null */
  to(target: { name: string; x: number; y: number }): { time: number; legs: Leg[] } | null {
    const access = this.finder.around(target.x, target.y);
    let { time, stop } = this.reach(target, access);
    // 지금까지 찾은 범위 밖이면 그 시간까지만 더 찾는다.
    while (!this.complete && time > this.labels.next * BUCKET - 1) {
      this.extend(Math.min(time, (this.labels.next + 30) * BUCKET));
      ({ time, stop } = this.reach(target, access));
    }
    return time >= INF ? null : { time, legs: this.trace(target, stop, time) };
  }

  /** 가까우면 걷고, 아니면 내려서 걷는 시간까지 가장 빠른 정류장을 고른다. 걸어가면 stop은 -1 */
  private reach(p: { x: number; y: number }, access: { stop: number; time: number }[]): { time: number; stop: number } {
    const direct = metersBetween(this.start[0] * 1e5, this.start[1] * 1e5, p.x * 1e5, p.y * 1e5);
    let best = direct <= 2000 ? walkTime(direct) : INF, last = -1;
    for (const { stop, time } of access) {
      const t = this.labels.time[stop] + time;
      if (t < best) { best = t; last = stop; }
    }
    return { time: best, stop: last };
  }

  private trace(target: { name: string; x: number; y: number }, last: number, total: number): Leg[] {
    const { net } = this.finder, { time, walkedFrom, rodeFrom, previous, aboard } = this.labels, { stops } = net;
    const at = (s: number): [number, number] => [stops.x[s] / 1e5, stops.y[s] / 1e5];
    const legs: Leg[] = [];
    const walk = (from: string, to: string, t: number, a: [number, number], b: [number, number]) => {
      const next = legs.at(-1);
      // 뒤에서부터 만들므로 이어지는 걷기는 앞에 붙인다.
      if (next?.kind === 'walk') { next.from = from; next.minutes += t / 600; next.points.unshift(a); }
      else legs.push({ kind: 'walk', line: '', from, to, minutes: t / 600, stops: [], points: [a, b] });
    };
    let s = last;
    if (s < 0) walk('출발지', target.name, total, this.start, [target.x, target.y]);
    else walk(stops.name[s], target.name, total - time[s], at(s), [target.x, target.y]);
    while (s >= 0) {
      if (rodeFrom[s] >= 0) {
        let e = rodeFrom[s];
        const calls = [s];
        while (previous[e] >= 0) { e = previous[e]; calls.push(net.at[e]); }
        calls.reverse();
        const from = net.at[e], run = this.runOf(e), line = net.runLine[run];
        legs.push({ kind: KINDS[net.kinds[line]], line: net.lines[line], from: stops.name[from], to: stops.name[s], minutes: (time[s] - (aboard[e] - net.board[e])) / 600, stops: calls.map((c) => stops.name[c]), points: calls.map(at) });
        s = from;
      } else if (walkedFrom[s] >= 0) {
        walk(stops.name[walkedFrom[s]], stops.name[s], time[s] - time[walkedFrom[s]], at(walkedFrom[s]), at(s));
        s = walkedFrom[s];
      } else {
        walk('출발지', stops.name[s], time[s], this.start, at(s));
        break;
      }
    }
    return legs.reverse();
  }

  private runOf(entry: number): number {
    const { runFirst } = this.finder.net;
    let lo = 0, hi = runFirst.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (runFirst[mid] <= entry) lo = mid; else hi = mid - 1; }
    return lo;
  }
}

/** 사람마다 장소별 시간이 있을 때 좋은 순서로 accept에 넘긴다. node는 장소 번호, extra는 장소마다 덧붙일 시간이다. */
export function rankPlaces(times: ArrayLike<number>[], goal: Goal, accept: (m: Meeting) => boolean, extra?: ArrayLike<number>): void {
  const list: { node: number; cost: number }[] = [];
  for (let p = 0; p < times[0].length; p++) {
    let max = 0, sum = 0;
    for (const t of times) { max = Math.max(max, t[p]); sum += t[p]; }
    if (max < INF) list.push({ node: p, cost: meetingCost(max, sum, times.length, extra?.[p] ?? 0, goal) });
  }
  list.sort((a, b) => a.cost - b.cost);
  for (const { node } of list) if (!accept({ node, times: times.map((t) => t[node]) })) return;
}

/** 시간을 조금씩 넓혀 가며 구하는 사람. extend(limit)은 limit 안의 시간을 모두 정확하게 만들고, 더 넓힐 것이 없으면 true를 돌려준다. */
export interface Reaching { times: () => ArrayLike<number>; extend: (limit: number) => boolean }

/**
 * rankPlaces와 같은 순서로 넘기되, 순위를 정하는 데 필요한 시간까지만 구한다.
 * 아직 모르는 장소는 누군가 limit보다 오래 걸리므로, 그보다 좋은 것이 확실한 장소만 넘기고 모자라면 넓힌다.
 */
export function rankReaching(people: Reaching[], goal: Goal, accept: (m: Meeting) => boolean, extra?: ArrayLike<number>, limit = 36_000): void {
  for (let given = 0; ; limit *= 1.5) {
    const complete = people.map((p) => p.extend(limit)).every(Boolean), worst = complete ? Infinity : meetingCost(limit, limit, 1, 0, goal);
    let seen = 0, more = true;
    rankPlaces(people.map((p) => p.times()), goal, (m) => {
      if (seen++ < given) return true;
      const cost = meetingCost(Math.max(...m.times), m.times.reduce((a, b) => a + b, 0), m.times.length, extra?.[m.node] ?? 0, goal);
      if (cost > worst) return false;
      given++;
      return (more = accept(m));
    }, extra);
    if (complete || !more) return;
  }
}

const VERSION = 1;

export function encodeTransit(t: TransitNetwork): Uint8Array {
  const bytes: number[] = [];
  const uint = (v: number) => { while (v > 127) { bytes.push((v & 127) | 128); v >>>= 7; } bytes.push(v); };
  const sint = (v: number) => uint(v < 0 ? -v * 2 - 1 : v * 2);
  const delta = (a: Int32Array) => { uint(a.length); let p = 0; for (const v of a) { sint(v - p); p = v; } };
  const plain = (a: ArrayLike<number>) => { uint(a.length); for (let i = 0; i < a.length; i++) uint(a[i]); };
  const text = (list: string[]) => { const b = new TextEncoder().encode(list.join('\n')); uint(b.length); for (const c of b) bytes.push(c); };
  uint(VERSION);
  uint(t.railLines);
  text(t.lines); text(t.stops.name);
  delta(t.stops.x); delta(t.stops.y); plain(t.stops.station);
  delta(t.walkFirst); delta(t.walkTo); plain(t.walkTime);
  delta(t.runFirst); delta(t.runLine); delta(t.at); plain(t.board); plain(t.leave);
  delta(t.linkFirst); delta(t.linkTo); plain(t.linkTime);
  plain(t.kinds);
  return Uint8Array.from(bytes);
}

export function decodeTransit(buf: Uint8Array): TransitNetwork {
  let p = 0;
  const uint = () => { let x = 0; for (let s = 0; ; s += 7) { const c = buf[p++]; x |= (c & 127) << s; if (c < 128) return x; } };
  const sint = () => { const x = uint(); return x & 1 ? -((x + 1) >>> 1) : x >>> 1; };
  const delta = () => { const a = new Int32Array(uint()); for (let i = 0, v = 0; i < a.length; i++) a[i] = v += sint(); return a; };
  const plain = () => { const a = new Int32Array(uint()); for (let i = 0; i < a.length; i++) a[i] = uint(); return a; };
  const text = () => { const len = uint(); const s = new TextDecoder().decode(buf.subarray(p, p + len)); p += len; return s.split('\n'); };
  if (uint() !== VERSION) throw new Error('대중교통 데이터 버전이 앱과 맞지 않습니다');
  const railLines = uint(), lines = text(), name = text();
  const net = {
    railLines, lines, stops: { name, x: delta(), y: delta(), station: Uint8Array.from(plain()) },
    walkFirst: delta(), walkTo: delta(), walkTime: plain(),
    runFirst: delta(), runLine: delta(), at: delta(), board: plain(), leave: plain(),
    linkFirst: delta(), linkTo: delta(), linkTime: plain(),
  };
  // 종류가 없는 예전 파일에는 지하철과 버스만 있다.
  return { ...net, kinds: Uint8Array.from(p < buf.length ? plain() : lines.map((_, i) => +(i >= railLines))) };
}
