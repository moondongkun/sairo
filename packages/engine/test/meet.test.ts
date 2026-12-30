import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOutgoing, dijkstra, Phast, Simultaneous } from '../../../bench/baselines.ts';
import { allDistances, buildIncoming, Distances, INF, MeetingFinder, tracePath, type Goal } from '../src/index.ts';
import { random, randomNetwork } from './network.ts';

test('무작위 질의 10,000개에서 다익스트라 정답과 같다', () => {
  const rnd = random(20261205);
  let queries = 0, unreachable = 0;
  while (queries < 10_000) {
    const net = randomNetwork(rnd);
    const g = buildOutgoing(net.n, net.tail, net.head, net.forward, net.backward);
    const places: number[] = [];
    for (let v = 0; v < net.n; v++) if (rnd() < 0.25) places.push(v);
    const extra = places.map(() => (rnd() < 0.3 ? 0 : Math.floor(rnd() * 120)));
    const finder = new MeetingFinder(net.hierarchy, places, extra);
    const together = new Simultaneous(g, places);
    const phast = new Phast(net.hierarchy, places, false);
    const rphast = new Phast(net.hierarchy, places, true);
    const all = Array.from({ length: net.n }, (_, s) => { const d = new Int32Array(net.n); dijkstra(g, s, d); return d; });
    for (let q = 0; q < 20; q++, queries++) {
      const sources = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => Math.floor(rnd() * net.n));
      const goal: Goal = rnd() < 0.5 ? 'fair' : 'quick';
      // 덧붙는 시간을 넣은 순위와 시간만 본 순위를 번갈아 확인한다.
      const timeOnly = rnd() < 0.5;
      const cost = (times: number[], place: number) => {
        const max = Math.max(...times), sum = times.reduce((a, b) => a + b, 0), more = timeOnly ? 0 : extra[places.indexOf(place)];
        return goal === 'fair' ? [max + more, sum] : [sum + max + (times.length + 1) * more];
      };
      const reachable = places.map((p) => ({ p, t: sources.map((s) => all[s][p]) })).filter(({ t }) => t.every((x) => x < INF));
      const expected = reachable.map(({ p, t }) => cost(t, p)).sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0));
      const actual: number[][] = [];
      finder.search(sources, goal, (m) => {
        assert.deepEqual(m.times, sources.map((s) => all[s][m.node]));
        actual.push(cost(m.times, m.node));
        return true;
      }, timeOnly);
      // 첫 장소만이 아니라 전체 순위가 같아야 한다.
      assert.deepEqual(actual, expected);
      const fairest = reachable.length ? Math.min(...reachable.map(({ t }) => Math.max(...t))) : INF;
      if (!expected.length) unreachable++;
      assert.equal(together.run(sources), fairest);
      assert.equal(phast.run(sources), fairest);
      assert.equal(rphast.run(sources), fairest);
    }
  }
  assert.ok(unreachable > 0, '갈 수 없는 경우도 시험해야 한다');
});

test('전체 시간과 경로가 정확하다', () => {
  const rnd = random(7);
  for (let round = 0; round < 200; round++) {
    const net = randomNetwork(rnd, false);
    const g = buildOutgoing(net.n, net.tail, net.head, net.forward, net.backward);
    const incoming = buildIncoming(net.n, net.tail, net.head, net.forward, net.backward);
    const source = Math.floor(rnd() * net.n), expected = new Int32Array(net.n);
    dijkstra(g, source, expected);
    const dist = allDistances(net.hierarchy, source);
    assert.deepEqual(dist, expected);
    for (let t = 0; t < net.n; t++) {
      const path = tracePath(incoming, dist, t);
      if (dist[t] >= INF) { assert.equal(path, null); continue; }
      assert.ok(path, `경로가 없음: ${source} → ${t}`);
      assert.equal(path.nodes.at(-1), t);
      assert.equal(dist[path.nodes[0]], 0);
      assert.equal(path.edges.length, path.nodes.length - 1);
    }
  }
});

test('필요한 곳까지만 구한 시간도 다익스트라 정답과 같다', () => {
  const rnd = random(31);
  let skipped = 0;
  for (let round = 0; round < 3000; round++) {
    const net = randomNetwork(rnd), g = buildOutgoing(net.n, net.tail, net.head, net.forward, net.backward);
    const source = Math.floor(rnd() * net.n), expected = new Int32Array(net.n), { low } = new MeetingFinder(net.hierarchy, []);
    dijkstra(g, source, expected);
    const dist = new Distances(net.hierarchy, low, source);
    // 하나씩 묻기와 범위 넓히기를 섞는다.
    for (let step = 0; step < 4; step++) {
      const t = Math.floor(rnd() * net.n);
      assert.equal(dist.at(t), expected[t]);
      const limit = Math.floor(rnd() * 200) * (step + 1), inside = new Set<number>();
      dist.within(limit);
      for (let i = 0; i < dist.spans.length; i += 2) for (let v = dist.spans[i]; v <= dist.spans[i + 1]; v++) inside.add(v);
      skipped += net.n - inside.size;
      for (let v = 0; v < net.n; v++) {
        if (expected[v] <= limit) { assert.equal(dist.time[v], expected[v]); assert.ok(inside.has(v)); }
        else assert.ok(dist.time[v] > limit);
        // 건너뛴 곳에는 limit 안에 닿는 이웃이 없다.
        if (!inside.has(v)) for (let e = 0; e < net.tail.length; e++) if (net.tail[e] === v) assert.ok(expected[net.head[e]] > limit);
      }
    }
    for (let v = 0; v < net.n; v++) assert.equal(dist.at(v), expected[v]);
  }
  assert.ok(skipped > 0, '건너뛰는 경우도 시험해야 한다');
});

test('출발지 수가 범위를 벗어나면 거절한다', () => {
  const net = randomNetwork(random(1));
  const finder = new MeetingFinder(net.hierarchy, [0]);
  assert.throws(() => finder.best([]), RangeError);
  assert.throws(() => finder.best(Array(9).fill(0)), RangeError);
});
