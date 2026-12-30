import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AddressBook, Closeness, encodeAddresses, encodeNames, NameBook, plainName, spell, type Named } from '../src/index.ts';

const at = (main: number, sub: number, x: number, y: number) => ({ main, sub, x, y });
const book = new AddressBook(encodeAddresses([
  { region: '서울특별시 관악구', name: '신림로', points: [at(99, 0, 12694000, 3747000), at(101, 2, 12694100, 3747100)] },
  { region: '서울특별시 강남구', name: '삼성로', points: [at(212, 0, 12706000, 3749900)] },
  { region: '부산광역시 북구', name: '만덕대로', points: [at(39, 0, 12901000, 3521000)] },
]));
const point = (road: string, main: number) => book.points({ words: [], road, main, sub: road === '신림로' && main === 101 ? 2 : 0 } as never)[0];
const entry = (name: string, dong: string, road: string, main: number, fame = 3, dx = 0, dy = 0): Named => ({ name, dong, point: point(road, main), dx, dy, fame });
const bytes = encodeNames([
  entry('센터스퀘어 서울대점', '신림동', '신림로', 99), entry('신림현대아파트', '신림동', '신림로', 101),
  entry('은마아파트', '대치동', '삼성로', 212, 6), entry('은마상가', '대치동', '삼성로', 212, 1, 120, -340), entry('은마아파트', '덕천동', '만덕대로', 39, 4),
], book), names = new NameBook(bytes, book);
const labels = (q: string) => names.search(q).map((h) => h.label);

test('저장한 이름과 좌표를 그대로 읽는다', () => {
  assert.equal(names.size, 5);
  assert.deepEqual(names.search('은마상가')[0], { label: '은마상가', detail: '서울특별시 강남구 대치동', lon: 127.0612, lat: 37.4956, close: false });
  assert.deepEqual(names.search('센터스퀘어')[0], { label: '센터스퀘어 서울대점', detail: '서울특별시 관악구 신림동, 신림로 99', lon: 126.94, lat: 37.47, close: false });
});

test('띄어쓰기, 낱말 순서, 지역, 동·호수가 달라도 찾는다', () => {
  for (const q of ['센터스퀘어 서울대점', '센터스퀘어서울대점', '서울대점 센터스퀘어', '관악구 센터스퀘어', '신림동 센터스퀘어 서울대점 101동 1203호', '센터 스퀘어']) assert.equal(labels(q)[0], '센터스퀘어 서울대점', q);
  assert.equal(labels('신림동 현대 아파트')[0], '신림현대아파트');
  assert.deepEqual(names.search('덕천동 은마아파트').map((h) => h.detail), ['부산광역시 북구 덕천동, 만덕대로 39']);
  assert.deepEqual(labels(''), []);
  assert.deepEqual(labels('가'), []);
});

test('글자가 조금 틀리면 비슷한 이름이라고 알려 준다', () => {
  for (const q of ['센터스퀘어 사울대점', '샌터스퀘어 서울대점', '관악구 센타스퀘어']) { const [h] = names.search(q); assert.equal(h?.label, '센터스퀘어 서울대점', q); assert.equal(h.close, true); }
  assert.deepEqual(labels('전혀다른이름입니다'), []);
});

test('이름이 같으면 가까운 곳이 앞에 온다', () => {
  assert.match(names.search('은마아파트')[0].detail, /강남구/);
  assert.match(names.search('은마아파트', 12, { lon: 129, lat: 35.2 })[0].detail, /부산/);
});

test('주소 자료와 짝이 맞지 않으면 읽지 않는다', () => {
  const other = new AddressBook(encodeAddresses([{ region: '서울특별시 관악구', name: '신림로', points: [at(99, 0, 12694000, 3747000)] }]));
  assert.throws(() => new NameBook(bytes, other));
});

test('비슷한 정도는 하나씩 견주어 구한 정답과 같다', () => {
  let seed = 7;
  const int = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x7fffffff) * n) % n; };
  const word = (n: number) => Array.from({ length: n }, () => '가각나너노서사센샌터타ab1'[int(14)]).join('');
  for (let round = 0; round < 3000; round++) {
    const query = word(1 + int(16)), text = word(int(14)), a = [...spell(query)].slice(0, 31), b = spell(text);
    // 글의 어느 부분과 견주어도 되는 편집 거리
    let row = a.map((_, i) => i + 1), best = a.length;
    row.unshift(0);
    for (const u of b) {
      const next = [0];
      for (let i = 1; i <= a.length; i++) next.push(Math.min(row[i] + 1, next[i - 1] + 1, row[i - 1] + +(a[i - 1] !== u)));
      row = next;
      best = Math.min(best, row[a.length]);
    }
    assert.equal(new Closeness(query).of(b), best, `${query} / ${text}`);
  }
  assert.equal(plainName('래미안 아파트 (주)'), '래미안주');
});
