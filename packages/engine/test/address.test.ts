import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AddressBook, encodeAddresses, parseAddress, type Road } from '../src/index.ts';

const at = (main: number, sub: number, x: number, y = 3750000) => ({ main, sub, x, y });
const ROADS: Road[] = [
  { region: '서울특별시 은평구', name: '진관4로', points: [at(17, 0, 12690000), at(48, 0, 12690300), at(48, 8, 12690400), at(48, 51, 12690900), at(78, 0, 12691000)] },
  { region: '서울특별시 중구', name: '세종대로', points: [at(2, 0, 12697000), at(11, 0, 12697900), at(12, 0, 12698000)] },
  { region: '세종특별자치시', name: '세종대로', points: [at(5, 0, 12720000)] },
  { region: '서울특별시 강남구', name: '강남대로10길', points: [at(0, 0, 12702000)] },
];
const book = new AddressBook(encodeAddresses(ROADS));

test('주소를 여러 꼴로 적어도 길과 번호를 나눈다', () => {
  for (const text of ['진관4로 48-8', '진관4로48-8', '서울 은평구 진관4로 48 - 8', '서울특별시 은평구 진관4로 48-8 (진관동, 어느 아파트)', '진관4로 48-8 101동 203호']) {
    const a = parseAddress(text)!;
    assert.deepEqual([a.road, a.main, a.sub], ['진관4로', 48, 8], text);
  }
  assert.deepEqual(parseAddress('강남대로 10길 7')!.road, '강남대로10길');
  assert.deepEqual([parseAddress('진관4로')!.main, parseAddress('강남역'), parseAddress('')], [0, null, null]);
});

test('자료에 있는 주소는 그 자리를, 없는 번호는 이웃 번호로 짐작한 자리를 준다', () => {
  const exact = book.search('진관4로 48-8')[0];
  assert.deepEqual([exact.label, exact.region, exact.lon, exact.lat, exact.match], ['진관4로 48-8', '서울특별시 은평구', 126.904, 37.5, 'exact']);
  const sub = book.search('진관4로 48-9')[0];
  assert.deepEqual([sub.lon, sub.match], [126.904, 'near']);
  // 63번은 홀짝이 같은 이웃이 한쪽뿐이라 양쪽을 모두 써서 48과 78의 가운데가 된다.
  const between = book.search('진관4로 63')[0];
  assert.equal(between.match, 'near');
  assert.ok(between.lon > 126.909 && between.lon < 126.91);
  assert.equal(book.search('진관4로 300')[0].match, 'road');
  assert.equal(book.search('강남대로10길 7')[0].match, 'road');
  assert.equal(book.search('없는길 3').length, 0);
});

test('이름이 같은 길은 적은 지역이 먼저 나온다', () => {
  assert.equal(book.search('세종시 세종대로 5')[0].region, '세종특별자치시');
  assert.equal(book.search('서울 중구 세종대로 5')[0].region, '서울특별시 중구');
  assert.equal(book.search('세종대로 5').length, 2);
  assert.equal(book.search('진관')?.length, 0);
});

test('저장한 자료를 그대로 읽는다', () => {
  for (const r of ROADS) for (const p of r.points) if (p.main) {
    const hit = book.search(`${r.region} ${r.name} ${p.main}${p.sub ? `-${p.sub}` : ''}`)[0];
    assert.deepEqual([hit.region, hit.lon, hit.lat, hit.match], [r.region, p.x / 1e5, p.y / 1e5, 'exact']);
  }
});
