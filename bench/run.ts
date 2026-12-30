import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { buildOrdered, decodeNetwork, dullness, INF, meetingCost, MeetingFinder, nearestNode, placesByNode, type Goal, type Place } from '../packages/engine/src/index.ts';
import { buildOutgoing, dijkstra, Phast, Simultaneous } from './baselines.ts';

const load = (f: string) => gunzipSync(readFileSync(new URL(`../data/graph/${f}`, import.meta.url)));
const clock = <T>(run: () => T): [T, number] => { const t = performance.now(); const r = run(); return [r, performance.now() - t]; };

const files = ['roads.bin', 'places.bin'].map(load);
const [g, decodeMs] = clock(() => decodeNetwork(files[0]));
const [h, buildMs] = clock(() => buildOrdered(g.n, g));
const places: Place[] = JSON.parse(files[1].toString());
const nodes = [...new Set(places.filter((p) => p.node !== undefined).map((p) => p.node!))];
const [finder, finderMs] = clock(() => new MeetingFinder(h, nodes));
// 앱이 기본으로 쓰는, 놀거리를 함께 보는 탐색
const byNode = placesByNode(places), extra = nodes.map((v) => dullness(byNode.get(v)!)), hotFinder = new MeetingFinder(h, nodes, extra), hotTimes: number[] = [];
console.log(`준비: 읽기 ${decodeMs.toFixed(0)}ms, 계층 ${buildMs.toFixed(0)}ms, 장소 ${finderMs.toFixed(0)}ms, 후보 ${nodes.length}곳`);

const out = buildOutgoing(g.n, g.tail, g.head, g.forward, g.backward);
const together = new Simultaneous(out, nodes), phast = new Phast(h, nodes, false), rphast = new Phast(h, nodes, true);
console.log(`RPHAST가 훑는 노드 ${rphast.order.length.toLocaleString()}개`);

let seed = 20261205;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
// 출발지는 사람이 사는 곳(지명) 근처에서 고른다. 제주·섬이 섞이면 만날 수 없는 질의도 생긴다.
const areas = places.filter((p) => p.kind === 'area').map((p) => ({ ...p, at: nearestNode(g, p.x, p.y) })).filter((p) => p.at >= 0);
const pick = () => areas[Math.floor(rnd() * areas.length)];
function sources(k: number, scope: string): number[] {
  if (scope === '전국') return Array.from({ length: k }, () => pick().at);
  for (;;) {
    const c = pick(), near = areas.filter((p) => Math.hypot((p.x - c.x) * 88, (p.y - c.y) * 111) < 15);
    if (near.length >= 20) return Array.from({ length: k }, () => near[Math.floor(rnd() * near.length)].at);
  }
}

const names = ['다익스트라', '동시 확장', 'PHAST', 'RPHAST', '새 알고리즘'];
const rows: string[] = [];
const ours: number[] = [];
let queries = 0, wrong = 0, hotWrong = 0, unreachable = 0, longRatio = 0;
const dist = Array.from({ length: 6 }, () => new Int32Array(g.n));
for (const scope of ['같은 도시', '전국']) for (const k of [2, 4, 6]) {
  const times: number[][] = names.map(() => []);
  let expanded = 0;
  const count = 84;
  // 앞의 몇 번은 JIT 준비용이라 재지 않는다.
  for (let q = -10; q < count; q++) {
    const s = sources(k, scope);
    const [, a] = clock(() => s.forEach((v, i) => dijkstra(out, v, dist[i])));
    const [x, b] = clock(() => together.run(s));
    const [y, c] = clock(() => phast.run(s));
    const [z, d] = clock(() => rphast.run(s));
    const [m, e] = clock(() => finder.best(s));
    if (q < 0) continue;
    queries++;
    [a, b, c, d, e].forEach((t, i) => times[i].push(t));
    ours.push(e);
    hotTimes.push(clock(() => hotFinder.best(s))[1]);
    for (const goal of ['fair', 'quick'] as Goal[]) {
      const total = (t: number[], more: number) => meetingCost(Math.max(...t), t.reduce((p, q) => p + q, 0), t.length, more, goal);
      const truth = nodes.map((p, i) => ({ t: s.map((_, j) => dist[j][p]), more: extra[i] })).filter(({ t }) => t.every((v) => v < INF)).map(({ t, more }) => total(t, more)).sort((p, q) => p - q).slice(0, 5);
      const found: number[] = [];
      hotFinder.search(s, goal, (r) => found.push(total(r.times, extra[nodes.indexOf(r.node)])) < 5);
      if (JSON.stringify(truth) !== JSON.stringify(found)) { hotWrong++; break; }
    }
    let ok = true;
    for (const goal of ['fair', 'quick'] as Goal[]) {
      const score = (t: number[]) => Math.max(...t) * (goal === 'fair' ? 2 ** 24 : 1) + t.reduce((p, q) => p + q, 0);
      const truth = nodes.map((p) => s.map((_, i) => dist[i][p])).filter((t) => t.every((v) => v < INF)).map(score).sort((p, q) => p - q).slice(0, 5);
      const found: number[] = [];
      const stats = finder.search(s, goal, (r) => found.push(score(r.times)) < 5);
      if (goal === 'fair') expanded += stats.expanded;
      if (JSON.stringify(truth) !== JSON.stringify(found)) ok = false;
      if (goal === 'fair') {
        const best = truth.length ? Math.floor(truth[0] / 2 ** 24) : INF;
        if (!truth.length) unreachable++;
        if (x !== best || y !== best || z !== best || (m ? Math.max(...m.times) : INF) !== best) ok = false;
      }
    }
    if (!ok) wrong++;
  }
  const at = (t: number[], p: number) => [...t].sort((a, b) => a - b)[Math.min(t.length - 1, Math.floor(t.length * p))];
  rows.push(`| ${scope} | ${k}명 | ${times.map((t) => `${at(t, 0.5).toFixed(2)} / ${at(t, 0.95).toFixed(2)}`).join(' | ')} | ${Math.round(expanded / count).toLocaleString()} |`);
  if (scope === '전국') longRatio = Math.max(longRatio, 0) || Infinity, longRatio = Math.min(longRatio, at(times[1], 0.5) / at(times[4], 0.5));
  console.log(rows.at(-1));
}
const p95Of = (t: number[]) => [...t].sort((a, b) => a - b)[Math.floor(t.length * 0.95)], p95 = p95Of(ours), hotP95 = p95Of(hotTimes);
const mb = readFileSync(new URL('../data/graph/roads.bin', import.meta.url)).length / 1e6;
const check = (ok: boolean) => (ok ? '통과' : '**실패**');
const report = `# 성능 비교 결과

${new Date().toLocaleDateString('sv')}, ${cpus()[0].model.trim()}, Node ${process.version}. 교차점 ${g.n.toLocaleString()}개, 만남 후보 ${nodes.length.toLocaleString()}곳.
\`npm run bench\`로 다시 만든다.

| 기준 | 결과 | 판정 |
|---|---|---|
| 전국 질의 ${queries}개에서 정답과 불일치 0건 | ${wrong}건 (갈 수 없는 질의 ${unreachable}개 포함) | ${check(wrong === 0 && queries >= 500)} |
| p95 20ms 이하 | ${p95.toFixed(2)}ms | ${check(p95 <= 20)} |
| 놀거리를 함께 볼 때도 불일치 0건, p95 20ms 이하 | ${hotWrong}건, ${hotP95.toFixed(2)}ms | ${check(hotWrong === 0 && hotP95 <= 20)} |
| 전국 질의에서 동시 확장보다 10배 이상 빠름 | 최소 ${longRatio.toFixed(0)}배 | ${check(longRatio >= 10)} |
| 도로 데이터 60MB 이하 | ${mb.toFixed(1)}MB | ${check(mb <= 60)} |

시간은 중앙값 / p95, 단위 ms. 마지막 열은 상위 5곳을 찾는 동안 펼친 노드 수다.

| 범위 | 인원 | ${names.join(' | ')} | 펼친 노드 |
|---|---|---|---|---|---|---|---|
${rows.join('\n')}

앱을 켤 때 한 번: 읽기 ${decodeMs.toFixed(0)}ms, 계층 만들기 ${buildMs.toFixed(0)}ms, 장소 준비 ${finderMs.toFixed(0)}ms.
`;
mkdirSync(new URL('results/', import.meta.url), { recursive: true });
writeFileSync(new URL('results/latest.md', import.meta.url), report);
console.log(report);
