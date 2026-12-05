import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildHierarchy, MeetingFinder, placesByNode, recommend, type Place } from '../src/index.ts';

/** 일직선 도로 0—1—…—20, 한 칸에 1분, 1km 남짓 */
function line(places: [node: number, name: string, food: number][]) {
  const n = 21, range = Array.from({ length: n - 1 }, (_, i) => i);
  const edges = { tail: Int32Array.from(range), head: Int32Array.from(range, (i) => i + 1), forward: new Int32Array(n - 1).fill(600), backward: new Int32Array(n - 1).fill(600) };
  const { hierarchy, newId } = buildHierarchy(n, edges, Int32Array.from({ length: n }, (_, i) => i));
  const list: Place[] = places.map(([node, name, food]) => ({ name, food, kind: 'station', x: 127 + node * 0.012, y: 37, node: newId[node] }));
  const byNode = placesByNode(list);
  const finder = new MeetingFinder(hierarchy, [...byNode.keys()]);
  return (a: number, b: number) => recommend((accept) => finder.search([newId[a], newId[b]], 'fair', accept), (v) => byNode.get(v)!).map((r) => `${r.reason} ${r.place.name}`);
}

test('첫 번째는 정답, 두 번째는 5분 안에서 더 번화한 곳이다', () => {
  const find = line([[10, '한가운데', 10], [11, '바로옆', 12], [13, '번화가', 300], [19, '먼번화가', 900]]);
  assert.deepEqual(find(0, 20), ['best 한가운데', 'lively 번화가', 'next 바로옆']);
});

test('같은 자리에 장소가 여럿이면 번화한 이름을 쓴다', () => {
  assert.deepEqual(line([[10, '출구', 3], [10, '역', 50]])(0, 20), ['best 역']);
});

test('장소가 없으면 빈 목록이다', () => {
  assert.deepEqual(line([])(0, 20), []);
});
