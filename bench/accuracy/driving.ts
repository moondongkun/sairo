/** 자동차 이동시간을 비교 기준과 견준다. 기준값은 data/reference/driving.json에 두고 Git에 올리지 않는다. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { allDistances, buildOrdered, decodeNetwork, nearestNode } from '../../packages/engine/src/index.ts';

interface Trip { from: { name: string; x: number; y: number }; to: { name: string; x: number; y: number }; set: 'tune' | 'test' }
const read = (path: string) => readFileSync(new URL(path, import.meta.url));
const trips: Trip[] = JSON.parse(read('trips.json').toString());
const reference: number[] = JSON.parse(read('../../data/reference/driving.json').toString()).car;
const g = decodeNetwork(gunzipSync(read('../../data/graph/roads.bin'))), h = buildOrdered(g.n, g);
const rows = reference.map((expected, i) => {
  const { from, to, set } = trips[i];
  const ours = allDistances(h, nearestNode(g, from.x, from.y))[nearestNode(g, to.x, to.y)] / 600;
  return { set, trip: `${from.name} → ${to.name}`, expected, ours: Math.round(ours), ratio: ours / expected };
});
const only = process.argv[2];
for (const set of ['tune', 'test'].filter((s) => !only || s === only)) {
  const list = rows.filter((r) => r.set === set);
  if (process.argv.includes('-v')) for (const r of list) console.log(`  ${r.trip}: 기준 ${r.expected}분, 우리 ${r.ours}분`);
  const errors = list.map((r) => Math.abs(r.ratio - 1)).sort((a, b) => a - b);
  console.log(`${set} ${list.length}개: 평균 오차 ${(100 * errors.reduce((a, b) => a + b, 0) / list.length).toFixed(0)}%, 최대 ${(100 * errors.at(-1)!).toFixed(0)}%, 평균 비율 ${(list.reduce((s, r) => s + r.ratio, 0) / list.length).toFixed(2)}`);
}
