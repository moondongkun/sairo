import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildOutgoing, dijkstra, Phast, Simultaneous } from '../../../bench/baselines.ts';
import { allDistances, buildIncoming, INF, MeetingFinder, tracePath, type Goal } from '../src/index.ts';
import { random, randomNetwork } from './network.ts';

test('무작위 질의 10,000개에서 다익스트라 정답과 같다', () => {
  const rnd = random(20261205);
  let queries = 0, unreachable = 0;
  while (queries < 10_000) {
    const net = randomNetwork(rnd);
    const g = buildOutgoing(net.n, net.tail, net.head, net.forward, net.backward);
    const places: number[] = [];
    for (let v = 0; v < net.n; v++) if (rnd() < 0.25) places.push(v);
    const finder = new MeetingFinder(net.hierarchy, places);
    const together = new Simultaneous(g, places);
    const phast = new Phast(net.hierarchy, places, false);
    const rphast = new Phast(net.hierarchy, places, true);
    const all = Array.from({ length: net.n }, (_, s) => { const d = new Int32Array(net.n); dijkstra(g, s, d); return d; });
    for (let q = 0; q < 20; q++, queries++) {
      const sources = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => Math.floor(rnd() * net.n));
      const goal: Goal = rnd() < 0.5 ? 'fair' : 'quick';
      const expected = places
        .map((p) => sources.map((s) => all[s][p]))
        .filter((t) => t.every((x) => x < INF))
        .map((t) => ({ max: Math.max(...t), sum: t.reduce((a, b) => a + b, 0) }))
        .sort((a, b) => (goal === 'fair' ? a.max - b.max || a.sum - b.sum : a.sum + a.max - b.sum - b.max));
      const actual: { max: number; sum: number }[] = [];
      finder.search(sources, goal, (m) => {
        assert.deepEqual(m.times, sources.map((s) => all[s][m.node]));
        actual.push({ max: Math.max(...m.times), sum: m.times.reduce((a, b) => a + b, 0) });
        return true;
      });
      // 첫 장소만이 아니라 전체 순위가 같아야 한다.
      assert.deepEqual(actual.map((x) => (goal === 'fair' ? x : x.sum + x.max)), expected.map((x) => (goal === 'fair' ? x : x.sum + x.max)));
      const fairest = expected.length ? Math.min(...expected.map((x) => x.max)) : INF;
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

test('출발지 수가 범위를 벗어나면 거절한다', () => {
  const net = randomNetwork(random(1));
  const finder = new MeetingFinder(net.hierarchy, [0]);
  assert.throws(() => finder.best([]), RangeError);
  assert.throws(() => finder.best(Array(9).fill(0)), RangeError);
});
