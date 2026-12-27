/**
 * 도로명주소와 좌표를 apps/mobile/public/data/address.bin으로 만든다. 형식과 정확도는 docs/address.md에 적는다.
 * --check를 붙이면 승강기 자료의 주소를 빼고 만들어, 그 주소를 얼마나 가깝게 찾는지 잰다.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { AddressBook, encodeAddresses, parseAddress, type Road } from '../../packages/engine/src/index.ts';
import { readPbf } from './pbf.ts';
import { readCsv, unzip } from './table.ts';

const root = new URL('../../', import.meta.url), raw = new URL('data/raw/', root), check = process.argv.includes('--check');
interface Draft { region: string; name: string; points: Map<number, [number, number]> }
const roads = new Map<string, Draft>(), byName = new Map<string, Draft[]>(), grid = new Map<string, { x: number; y: number; region: string }[]>();
const cell = (x: number, y: number) => `${Math.floor(x * 50)},${Math.floor(y * 50)}`;
const gap = (x1: number, y1: number, x2: number, y2: number) => Math.hypot((x1 - x2) * Math.cos((y1 * Math.PI) / 180), y1 - y2) * 111_195;
const code = (main: number, sub: number) => main * 10_000 + sub;
const inKorea = (x: number, y: number) => x > 124 && x < 132 && y > 33 && y < 39;
const makeRoad = (region: string, name: string): Draft => {
  const road: Draft = { region, name, points: new Map() };
  roads.set(`${region}|${name}`, road);
  byName.set(name, [...(byName.get(name) ?? []), road]);
  return road;
};

/** 큰 CSV를 한 줄씩 읽는다. */
function* lines(bytes: Buffer): Generator<string[]> {
  for (let from = 0; from < bytes.length;) {
    let to = bytes.indexOf(10, from);
    if (to < 0) to = bytes.length;
    const line = bytes.toString('utf8', from, to).trim(), out: string[] = [];
    from = to + 1;
    if (!line) continue;
    for (let i = 0; i <= line.length;) {
      const quoted = line[i] === '"';
      let end = quoted ? line.indexOf('"', i + 1) : line.indexOf(',', i);
      while (quoted && line[end + 1] === '"') end = line.indexOf('"', end + 2);
      if (end < 0) end = line.length;
      out.push(line.slice(quoted ? i + 1 : i, end));
      i = end + (quoted ? 2 : 1);
    }
    yield out;
  }
}

let rows = 0;
for (const [, bytes] of unzip(new URL('address/shops.zip', raw), /\.csv$/)) {
  let head: string[] | undefined;
  for (const c of lines(bytes)) {
    if (!head) { head = c.map((n) => n.replace('\ufeff', '')); continue; }
    const get = (n: string) => c[head!.indexOf(n)] ?? '', x = +get('경도'), y = +get('위도'), main = +get('건물본번지'), name = get('도로명').split(' ').at(-1)!;
    if (!main || !name || !inKorea(x, y)) continue;
    rows++;
    const region = `${get('시도명')} ${get('시군구명')}`.trim(), road = roads.get(`${region}|${name}`) ?? makeRoad(region, name), key = code(main, +get('건물부번지') || 0);
    if (road.points.has(key)) continue;
    road.points.set(key, [x, y]);
    const at = cell(x, y), near = grid.get(at) ?? [];
    if (near.length < 20) grid.set(at, [...near, { x, y, region }]);
  }
}
const count = () => [...roads.values()].reduce((n, r) => n + r.points.size, 0);
console.log(`상가 ${rows.toLocaleString()}곳에서 길 ${roads.size.toLocaleString()}개, 주소 ${count().toLocaleString()}개`);

/** 시군구 이름이 바뀐 곳이 있어, 이름이 같고 3km 안에 있는 길을 같은 길로 본다. */
function nearRoad(name: string, x: number, y: number): Draft | undefined {
  let best: Draft | undefined, min = 3000;
  for (const r of byName.get(name) ?? []) for (const [px, py] of r.points.values()) { const d = gap(x, y, px, py); if (d < min) { min = d; best = r; } }
  return best;
}
function regionAt(x: number, y: number): string | undefined {
  let region: string | undefined, min = Infinity;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const p of grid.get(cell(x + dx / 50, y + dy / 50)) ?? []) { const d = gap(x, y, p.x, p.y); if (d < min) { min = d; region = p.region; } }
  return region;
}
const add = (text: string, x: number, y: number): void => {
  const a = parseAddress(text);
  if (!a?.main || !inKorea(x, y)) return;
  let road = nearRoad(a.road, x, y);
  if (!road) { const region = regionAt(x, y); if (!region) return; road = roads.get(`${region}|${a.road}`) ?? makeRoad(region, a.road); }
  const key = code(a.main, a.sub);
  if (!road.points.has(key)) road.points.set(key, [x, y]);
};

const lifts = readCsv(new URL('address/lifts.csv', raw)).map((r) => ({ text: r['건물주소'], x: +r['경도'], y: +r['위도'] }));
if (!check) for (const l of lifts) add(l.text, l.x, l.y);
console.log(`승강기 건물까지 ${count().toLocaleString()}개`);
for (const r of JSON.parse(readFileSync(new URL('parking/parking.json', raw), 'utf8'))) if (r.RDNMADR) add(r.RDNMADR, +r.LONGITUDE, +r.LATITUDE);

// OpenStreetMap: 건물 주소, 그리고 위 자료에 없는 길의 이름과 가운데 자리
const streets: { name: string; ref: number }[] = [], houses: { text: string; ref: number }[] = [], where = new Map<number, [number, number]>(), osm = new URL('south-korea-latest.osm.pbf', raw).pathname.replace(/^\/([A-Z]:)/i, '$1');
const addressOf = (t: ReadonlyMap<string, string>) => (t.get('addr:street') && t.get('addr:housenumber') ? `${t.get('addr:street')} ${t.get('addr:housenumber')}` : null);
readPbf(osm, {
  way(_id, refs, tags) {
    const name = tags.get('name:ko') ?? tags.get('name') ?? '', house = addressOf(tags);
    if (tags.has('highway') && /^[^\s]+(로|길)$/.test(name)) streets.push({ name, ref: refs[refs.length >> 1] });
    if (house) houses.push({ text: house, ref: refs[0] });
  },
});
const wanted = new Set([...streets, ...houses].map((s) => s.ref));
readPbf(osm, { node(id, x, y, tags) { if (wanted.has(id)) where.set(id, [x / 1e7, y / 1e7]); const house = tags && addressOf(tags); if (house) add(house, x / 1e7, y / 1e7); } });
for (const h of houses) { const at = where.get(h.ref); if (at) add(h.text, ...at); }
console.log(`OpenStreetMap 건물까지 ${count().toLocaleString()}개`);
let added = 0;
for (const s of streets) {
  const at = where.get(s.ref);
  if (!at || nearRoad(s.name, ...at)) continue;
  const region = regionAt(...at);
  // 번호를 모르는 길은 0번 하나만 둔다.
  if (region && !roads.has(`${region}|${s.name}`)) { makeRoad(region, s.name).points.set(0, at); added++; }
}
console.log(`OpenStreetMap에만 있는 길 ${added.toLocaleString()}개`);

const list: Road[] = [...roads.values()].map((r) => ({ region: r.region, name: r.name, points: [...r.points].sort((a, b) => a[0] - b[0]).map(([k, [x, y]]) => ({ main: Math.floor(k / 10_000), sub: k % 10_000, x: Math.round(x * 1e5), y: Math.round(y * 1e5) })) }));
const bytes = encodeAddresses(list), packed = gzipSync(bytes, { level: 9 });
console.log(`길 ${list.length.toLocaleString()}개, 주소 ${count().toLocaleString()}개, ${(packed.length / 1e6).toFixed(2)}MB`);

if (check) {
  const book = new AddressBook(bytes), errors: Record<string, number[]> = { exact: [], near: [], road: [] };
  let none = 0, tested = 0;
  for (const l of lifts.filter((_, i) => i % 7 === 0)) {
    if (!inKorea(l.x, l.y) || !parseAddress(l.text)?.main) continue;
    tested++;
    const hits = book.search(l.text), hit = hits.map((h) => ({ h, d: gap(h.lon, h.lat, l.x, l.y) }))[0];
    if (hit) errors[hit.h.match].push(hit.d); else none++;
  }
  console.log(`확인한 주소 ${tested}개, 못 찾음 ${none}`);
  for (const [k, e] of Object.entries(errors)) { e.sort((a, b) => a - b); console.log(k, e.length, [0.5, 0.75, 0.9, 0.95].map((q) => `${q * 100}%: ${e[Math.floor(e.length * q)]?.toFixed(0)}m`).join(', ')); }
} else {
  const dir = new URL('apps/mobile/public/data/', root);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('address.bin', dir), packed);
}
