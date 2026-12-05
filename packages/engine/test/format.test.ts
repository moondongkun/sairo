import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeNetwork, encodeNetwork, INF, nearestNode, type RoadNetwork } from '../src/index.ts';

const network: RoadNetwork = {
  n: 4,
  x: Int32Array.of(12697800, 12697900, 12698000, 12912345),
  y: Int32Array.of(3756660, 3756600, 3756700, 3515789),
  snap: Uint8Array.of(1, 0, 1, 1),
  tail: Int32Array.of(0, 0, 1, 2),
  head: Int32Array.of(1, 2, 2, 3),
  forward: Int32Array.of(100, INF, 70, 9_000_000),
  backward: Int32Array.of(100, 55, INF, 300),
  road: Uint8Array.of(5, 0, 3, 1),
  shapeFirst: Int32Array.of(0, 2, 2, 3, 3),
  shape: Int32Array.of(12697850, 3756640, 12697860, 3756620, 12697950, 3756500),
};

test('저장한 도로망을 그대로 읽는다', () => {
  assert.deepEqual(decodeNetwork(encodeNetwork(network)), network);
});

test('버전이 다른 파일은 거절한다', () => {
  const bytes = encodeNetwork(network);
  bytes[0] = 99;
  assert.throws(() => decodeNetwork(bytes), /버전/);
});

test('가까운 출발 가능 노드를 찾고 고속도로와 먼 곳은 제외한다', () => {
  assert.equal(nearestNode(network, 126.979, 37.566), 0, '1번이 더 가깝지만 출발할 수 없는 노드다');
  assert.equal(nearestNode(network, 129.12, 35.158), 3);
  assert.equal(nearestNode(network, 131.87, 37.24), -1, '독도에는 도로가 없다');
});
