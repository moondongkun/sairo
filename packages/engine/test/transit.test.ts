import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOutgoing, dijkstra } from '../../../bench/baselines.ts';
import { decodeTransit, encodeTransit, INF, rankPlaces, rankReaching, TransitFinder, walkTime, withIntercity, type Intercity, type Place, type TransitNetwork } from '../src/index.ts';
import { random } from './network.ts';

/** 갈라지는 지하철, 순환 버스, 걷는 길이 섞인 대중교통망 */
function randomTransit(rnd: () => number): TransitNetwork {
  const int = (n: number) => Math.floor(rnd() * n), n = 5 + int(25), ints = (a: number[]) => Int32Array.from(a);
  const walks = Array.from({ length: n }, () => [] as [number, number][]);
  for (let i = int(n); i > 0; i--) { const a = int(n), b = int(n), t = 1 + int(300); if (a !== b) { walks[a].push([b, t]); walks[b].push([a, t]); } }
  const runFirst = [0], runLine: number[] = [], at: number[] = [], board: number[] = [], leave: number[] = [], links: [number, number][][] = [];
  const runs = 1 + int(8), railLines = int(runs + 1);
  for (let r = 0; r < runs; r++) {
    const len = 2 + int(8), base = at.length;
    for (let i = 0; i < len; i++) {
      at.push(int(n)); board.push(int(400)); leave.push(int(50));
      links.push(i + 1 < len ? [[base + i + 1, 1 + int(200)]] : []);
      if (r < railLines && rnd() < 0.3) links[base + i].push([base + int(len), 1 + int(200)]);
    }
    runFirst.push(at.length); runLine.push(r);
  }
  const csr = (lists: [number, number][][]) => { const first = [0]; for (const l of lists) first.push(first.at(-1)! + l.length); return { first: ints(first), to: ints(lists.flat().map((x) => x[0])), time: ints(lists.flat().map((x) => x[1])) }; };
  const w = csr(walks), l = csr(links);
  return {
    stops: { x: ints(Array.from({ length: n }, (_, i) => 12700000 + i * 5000)), y: new Int32Array(n).fill(3750000), station: new Uint8Array(n), name: Array.from({ length: n }, (_, i) => `정류장${i}`) },
    walkFirst: w.first, walkTo: w.to, walkTime: w.time, lines: Array.from({ length: runs }, (_, i) => `${i}번`), railLines, kinds: Uint8Array.from({ length: runs }, (_, i) => +(i >= railLines)),
    runFirst: ints(runFirst), runLine: ints(runLine), at: ints(at), board: ints(board), leave: ints(leave), linkFirst: l.first, linkTo: l.to, linkTime: l.time,
  };
}

/** 같은 망을 일반 그래프로 펼쳐 다익스트라로 푼다. */
function oracle(t: TransitNetwork, source: number): Int32Array {
  const n = t.stops.x.length, tail: number[] = [], head: number[] = [], time: number[] = [];
  const add = (a: number, b: number, w: number) => { tail.push(a); head.push(b); time.push(w); };
  for (let s = 0; s < n; s++) for (let w = t.walkFirst[s]; w < t.walkFirst[s + 1]; w++) add(s, t.walkTo[w], t.walkTime[w]);
  t.at.forEach((s, e) => {
    add(s, n + e, t.board[e]);
    add(n + e, s, t.leave[e]);
    for (let l = t.linkFirst[e]; l < t.linkFirst[e + 1]; l++) add(n + e, n + t.linkTo[l], t.linkTime[l]);
  });
  const dist = new Int32Array(n + t.at.length);
  dijkstra(buildOutgoing(dist.length, Int32Array.from(tail), Int32Array.from(head), Int32Array.from(time), new Int32Array(tail.length).fill(INF)), source, dist);
  return dist.subarray(0, n);
}

test('무작위 대중교통망 질의 10,000개에서 다익스트라 정답과 같다', () => {
  const rnd = random(42);
  for (let round = 0; round < 1000; round++) {
    const net = randomTransit(rnd), finder = new TransitFinder(net, []);
    for (let q = 0; q < 10; q++) {
      const stop = Math.floor(rnd() * net.stops.x.length);
      assert.deepEqual(finder.search([{ stop, time: 0 }]).time, Int32Array.from(oracle(net, stop)));
    }
  }
});

test('열차와 시외버스를 더한 망도 다익스트라 정답과 같다', () => {
  const rnd = random(77), int = (n: number) => Math.floor(rnd() * n);
  let trains = 0;
  for (let round = 0; round < 500; round++) {
    const base = randomTransit(rnd), n = base.stops.x.length;
    // 절반은 있던 정류장과 같은 자리이고 절반은 새로 생긴다.
    const stops = Array.from({ length: 4 + int(4) }, (_, i): Intercity['stops'][number] => (i % 2 ? [`새역${i}`, 127 + rnd() * n * 0.05, 37.5] : [base.stops.name[int(n)], 127 + int(n) * 0.05, 37.5]));
    const runs = Array.from({ length: 1 + int(4) }, () => {
      const at = Array.from({ length: 2 + int(4) }, () => int(stops.length));
      return { line: int(2), wait: int(20), stops: at, minutes: at.slice(1).map(() => 1 + int(30)) };
    });
    const net = withIntercity(base, { lines: [['KTX', 'train'], ['시외버스', 'coach']], stops, runs });
    const finder = new TransitFinder(net, []);
    for (let q = 0; q < 5; q++) {
      const from = int(net.stops.x.length), found = finder.search([{ stop: from, time: 0 }]);
      assert.deepEqual(found.time, Int32Array.from(oracle(net, from)));
      trains += +(found.time.some((t, s) => s < n && t < INF && t < oracle(base, Math.min(from, n - 1))[s]));
    }
    assert.deepEqual(decodeTransit(encodeTransit(net)), net);
    // 더하기 전의 망은 바뀌지 않는다.
    assert.equal(base.stops.x.length, n);
  }
  assert.ok(trains > 100);
});

test('역 이름이 같고 가까우면 같은 역으로 보고, 새 역은 걸어서 이어진다', () => {
  const base = randomTransit(random(9)), x = base.stops.x[1] / 1e5;
  base.stops.name[1] = '서울역';
  const net = withIntercity(base, { lines: [['KTX', 'train']], stops: [['서울역', x + 0.001, 37.5], ['부산역', x + 0.0012, 37.501]], runs: [{ line: 0, wait: 10, stops: [0, 1], minutes: [160] }] });
  const n = base.stops.x.length;
  assert.equal(net.stops.x.length, n + 1);
  assert.equal(net.at.at(-2), 1);
  assert.ok(Array.from(net.walkTo.subarray(net.walkFirst[n], net.walkFirst[n + 1])).includes(1));
  const legs = new TransitFinder(net, []).from(x, 37.5)!;
  assert.ok(legs.labels.time[n] < INF);
});

test('길 안내의 구간을 더하면 전체 시간과 같고 끊기지 않는다', () => {
  const rnd = random(5);
  let rides = 0;
  for (let round = 0; round < 300; round++) {
    const net = randomTransit(rnd), x = (i: number) => net.stops.x[i] / 1e5;
    const places: Place[] = Array.from(net.stops.x, (_, i) => ({ name: `장소${i}`, kind: 'station', x: x(i), y: 37.5, food: 0 }));
    const journey = new TransitFinder(net, places).from(x(0), 37.5)!;
    places.forEach((_, p) => {
      const legs = journey.legs(p);
      if (journey.placeTimes[p] >= INF) return assert.deepEqual(legs, []);
      assert.ok(Math.abs(legs.reduce((s, l) => s + l.minutes, 0) * 600 - journey.placeTimes[p]) < 1e-6);
      legs.slice(1).forEach((l, i) => assert.deepEqual(l.points[0], legs[i].points.at(-1)));
      for (const l of legs) assert.equal(l.stops.length, l.kind === 'walk' ? 0 : l.points.length);
      rides += legs.filter((l) => l.kind !== 'walk').length;
      // 아무 곳까지 가는 길은 정류장을 더 멀리까지 보므로 같거나 더 빠르다.
      const way = journey.to(places[p])!;
      assert.ok(way.time <= journey.placeTimes[p]);
      assert.ok(Math.abs(way.legs.reduce((s, l) => s + l.minutes, 0) * 600 - way.time) < 1e-6);
      way.legs.slice(1).forEach((l, i) => assert.deepEqual(l.points[0], way.legs[i].points.at(-1)));
    });
  }
  assert.ok(rides > 1000);
});

test('저장한 대중교통망을 그대로 읽는다', () => {
  const net = randomTransit(random(9));
  assert.deepEqual(decodeTransit(encodeTransit(net)), net);
});

test('가까우면 걸어가고, 정류장이 없으면 출발할 수 없다', () => {
  const net = randomTransit(random(3));
  const finder = new TransitFinder(net, [{ name: '옆', kind: 'station', x: 127.001, y: 37.5, food: 0 }]);
  const journey = finder.from(127, 37.5)!;
  assert.ok(journey.placeTimes[0] <= walkTime(90));
  assert.deepEqual(journey.legs(0).map((l) => l.kind), ['walk']);
  assert.equal(finder.from(131.87, 37.24), null);
});

test('장소 순위는 기준에 따라 정해지고 갈 수 없는 곳은 빠진다', () => {
  const order = (goal: 'fair' | 'quick') => { const out: number[] = []; rankPlaces([[30, 0, 29, 5], [30, 40, 31, INF]], goal, (m) => out.push(m.node) < 9); return out; };
  assert.deepEqual(order('fair'), [0, 2, 1]);
  assert.deepEqual(order('quick'), [1, 0, 2]);
  // 덧붙는 시간: 0번 30+15, 1번 40+0, 2번 31+5
  const weighed: number[] = [];
  rankPlaces([[30, 0, 29, 5], [30, 40, 31, INF]], 'fair', (m) => weighed.push(m.node) < 9, [15, 0, 5, 0]);
  assert.deepEqual(weighed, [2, 1, 0]);
});

test('범위를 넓혀 가며 찾아도 시간과 순위가 끝까지 찾은 것과 같다', () => {
  const rnd = random(56), int = (n: number) => Math.floor(rnd() * n);
  let early = 0;
  for (let round = 0; round < 3000; round++) {
    const net = randomTransit(rnd), n = net.stops.x.length;
    const places: Place[] = Array.from({ length: 1 + int(20) }, (_, i) => ({ name: `곳${i}`, kind: 'station', x: 127 + int(n * 50) / 1000, y: 37.5 + int(8) / 1000, food: 0 }));
    const finder = new TransitFinder(net, places), extra = places.map(() => int(500)), goal = rnd() < 0.5 ? 'fair' as const : 'quick' as const;
    const spots = Array.from({ length: 1 + int(4) }, () => [127 + int(n * 50) / 1000, 37.5] as const).filter(([x, y]) => finder.from(x, y));
    if (!spots.length) continue;
    const full = spots.map(([x, y]) => finder.from(x, y)!), first = 1 + int(2000), part = spots.map(([x, y]) => finder.from(x, y, rnd() < 0.5 ? 0 : first)!);
    const wanted = 1 + int(places.length + 2), run = (rank: (accept: (m: { node: number; times: number[] }) => boolean) => void) => { const out: unknown[] = []; rank((m) => out.push({ node: m.node, times: m.times }) < wanted); return out; };
    const expected = run((accept) => rankPlaces(full.map((j) => j.placeTimes), goal, accept, extra));
    assert.deepEqual(run((accept) => rankReaching(part.map((j) => ({ times: () => j.placeTimes, extend: (l) => j.extend(l) })), goal, accept, extra, first)), expected);
    part.forEach((j, i) => {
      if (j.labels.next < j.labels.buckets.length) early++;
      j.placeTimes.forEach((t, p) => { if (t < INF) { assert.equal(t, full[i].placeTimes[p]); assert.deepEqual(j.legs(p).reduce((sum, l) => sum + l.minutes, 0).toFixed(6), full[i].legs(p).reduce((sum, l) => sum + l.minutes, 0).toFixed(6)); } });
      const to = { name: '끝', x: 127 + int(n * 50) / 1000, y: 37.5 };
      assert.equal(j.to(to)?.time, full[i].to(to)?.time);
      j.extend(Infinity);
      assert.deepEqual(j.placeTimes, full[i].placeTimes);
    });
  }
  assert.ok(early > 0, '다 찾기 전에 끝나는 경우도 시험해야 한다');
});
