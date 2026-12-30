import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildHierarchy, dullness, MeetingFinder, placesByNode, recommend, type Place } from '../src/index.ts';

/** 일직선 도로 0—1—…—20, 한 칸에 1분, 1km 남짓 */
function line(places: [node: number, name: string, hot: number][], weigh = false) {
  const n = 21, range = Array.from({ length: n - 1 }, (_, i) => i);
  const edges = { tail: Int32Array.from(range), head: Int32Array.from(range, (i) => i + 1), forward: new Int32Array(n - 1).fill(600), backward: new Int32Array(n - 1).fill(600) };
  const { hierarchy, newId } = buildHierarchy(n, edges, Int32Array.from({ length: n }, (_, i) => i));
  const list: Place[] = places.map(([node, name, hot]) => ({ name, hot, food: 0, kind: 'station', x: 127 + node * 0.012, y: 37, node: newId[node] }));
  const byNode = placesByNode(list);
  const finder = new MeetingFinder(hierarchy, [...byNode.keys()], [...byNode.values()].map(dullness));
  return (a: number, b: number) => recommend((accept) => finder.search([newId[a], newId[b]], 'fair', accept, !weigh), (v) => byNode.get(v)!, weigh ? dullness : undefined).map((r) => `${r.reason} ${r.place.name}`);
}

test('첫 번째는 정답, 두 번째는 5분 안에서 더 번화한 곳이다', () => {
  const find = line([[10, '한가운데', 10], [11, '바로옆', 12], [13, '번화가', 80], [19, '먼번화가', 95]]);
  assert.deepEqual(find(0, 20), ['best 한가운데', 'lively 번화가', 'next 바로옆']);
});

test('놀거리를 함께 보면 조금 더 걸려도 할 것이 많은 곳이 첫 번째다', () => {
  // 한가운데는 10분 + 13.5분, 번화가는 13분 + 1.5분으로 친다. 먼번화가는 19분이라 놀거리가 많아도 밀린다.
  const places: [number, string, number][] = [[10, '한가운데', 10], [13, '번화가', 90], [19, '먼번화가', 100]];
  assert.deepEqual(line(places, true)(0, 20), ['best 번화가', 'next 먼번화가', 'next 한가운데']);
  assert.equal(line(places)(0, 20)[0], 'best 한가운데');
});

test('같은 자리에 장소가 여럿이면 번화한 이름을 쓴다', () => {
  assert.deepEqual(line([[10, '출구', 3], [10, '역', 50]])(0, 20), ['best 역']);
});

test('장소가 없으면 빈 목록이다', () => {
  assert.deepEqual(line([])(0, 20), []);
});
