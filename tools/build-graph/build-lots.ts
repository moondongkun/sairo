/**
 * 지번 주소와 좌표를 apps/mobile/public/data/lots.bin으로 만든다. build-address.ts를 먼저 실행한다. 설명은 docs/address.md.
 * --check를 붙이면 CCTV와 주차장 자료를 빼고 만들어, 그 지번을 얼마나 가깝게 찾는지 잰다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AddressBook, encodeAddresses, parseAddress, parseLot, type Road } from '../../packages/engine/src/index.ts';
import { readCsv, readLines, unzip } from './table.ts';

const root = new URL('../../', import.meta.url), raw = new URL('data/raw/', root), out = new URL('apps/mobile/public/data/', root), check = process.argv.includes('--check');
interface Dong { region: string; name: string; points: Map<number, [number, number]>; x: number; y: number }
const dongs = new Map<string, Dong>(), byName = new Map<string, Dong[]>();
const gap = (x1: number, y1: number, x2: number, y2: number) => Math.hypot((x1 - x2) * Math.cos((y1 * Math.PI) / 180), y1 - y2) * 111_195;
const code = (main: number, sub: number) => main * 10_000 + sub;
const inKorea = (x: number, y: number) => x > 124 && x < 132 && y > 33 && y < 39;
const plain = (s: string) => s.replace(/[시\s]/g, '');
const count = () => [...dongs.values()].reduce((n, d) => n + d.points.size, 0);

function dongOf(region: string, name: string, x: number, y: number): Dong {
  const key = `${region}|${name}`;
  let d = dongs.get(key);
  if (!d) {
    dongs.set(key, (d = { region, name, points: new Map(), x, y }));
    byName.set(name, [...(byName.get(name) ?? []), d]);
  }
  return d;
}

for (const [, bytes] of unzip(new URL('address/shops.zip', raw), /\.csv$/)) {
  let head: Map<string, number> | undefined;
  for (const c of readLines(bytes)) {
    if (!head) { head = new Map(c.map((n, i) => [n.replace('\ufeff', ''), i])); continue; }
    const get = (n: string) => c[head!.get(n)!] ?? '', x = +get('경도'), y = +get('위도'), lot = parseLot(get('지번주소'));
    if (!lot || !inKorea(x, y)) continue;
    const points = dongOf(lot.words.join(' '), lot.road, x, y).points, key = code(lot.main, lot.sub);
    if (!points.has(key)) points.set(key, [x, y]);
  }
}
console.log(`상가에서 동·리 ${dongs.size.toLocaleString()}개, 지번 ${count().toLocaleString()}개`);

/** 이름이 같은 동 가운데 지역 이름이 가장 많이 맞는 곳. 산 번지는 같은 동의 땅 번지에서 지역을 얻는다. */
function match(text: string): { dong: Dong; key: number } | undefined {
  const lot = parseLot(text);
  if (!lot) return;
  const name = lot.road.replace(/ 산$/, '');
  let best: Dong | undefined, most = 0;
  for (const d of byName.get(name) ?? []) {
    const region = plain(d.region), n = lot.words.reduce((sum, w) => sum + +region.includes(plain(w)), 0);
    if (n > most) { most = n; best = d; }
  }
  if (!best || most < Math.min(2, lot.words.length)) return;
  return { dong: name === lot.road ? best : dongOf(best.region, lot.road, best.x, best.y), key: code(lot.main, lot.sub) };
}
function add(text: string, x: number, y: number): boolean {
  const m = inKorea(x, y) ? match(text) : undefined;
  // 좌표를 잘못 적은 줄을 거른다.
  if (!m || gap(x, y, m.dong.x, m.dong.y) > 8000) return false;
  if (!m.dong.points.has(m.key)) m.dong.points.set(m.key, [x, y]);
  return true;
}

// 공동주택 자료에는 좌표가 없다. 함께 적힌 도로명주소의 좌표를 쓴다.
const book = new AddressBook(gunzipSync(readFileSync(new URL('address.bin', out))));
let homes = 0;
const apartments = readCsv(new URL('address/apartments.csv', raw));
for (const r of apartments) {
  const road = parseAddress(r['도로명주소']), m = road?.main ? match(r['주소']) : undefined;
  if (!road || !m) continue;
  const hit = book.find({ ...road, words: r['주소'].split(' ') }, 30).filter((h) => h.match === 'exact').map((h) => ({ h, d: gap(h.lon, h.lat, m.dong.x, m.dong.y) })).sort((a, b) => a.d - b.d)[0];
  if (hit && hit.d < 5000 && !m.dong.points.has(m.key)) { m.dong.points.set(m.key, [hit.h.lon, hit.h.lat]); homes++; }
}
console.log(`공동주택 ${apartments.length.toLocaleString()}동에서 지번 ${homes.toLocaleString()}개를 더해 ${count().toLocaleString()}개`);

const spots = [['address/cctv.json', 'cctv'], ['parking/parking.json', '주차장']].flatMap(([file, from]) => (JSON.parse(readFileSync(new URL(file, raw), 'utf8')) as Record<string, string>[]).filter((r) => r.LNMADR).map((r) => ({ from, text: r.LNMADR, x: +r.LONGITUDE, y: +r.LATITUDE })));
if (!check) { for (const s of spots) add(s.text, s.x, s.y); console.log(`CCTV와 주차장까지 ${count().toLocaleString()}개`); }

const encode = (skip = (_: number) => false) => encodeAddresses([...dongs.values()].map((d): Road => ({ region: d.region, name: d.name, points: [...d.points].filter(([k]) => !skip(k)).sort((a, b) => a[0] - b[0]).map(([k, [x, y]]) => ({ main: Math.floor(k / 10_000), sub: k % 10_000, x: Math.round(x * 1e5), y: Math.round(y * 1e5) })) })).filter((d) => d.points.length));
const bytes = encode(), packed = gzipSync(bytes, { level: 9 });
console.log(`동·리 ${dongs.size.toLocaleString()}개, 지번 ${count().toLocaleString()}개, ${(packed.length / 1e6).toFixed(2)}MB`);

if (check) {
  const measure = (title: string, lots: AddressBook, tests: { text: string; x: number; y: number }[]) => {
    const errors: Record<string, number[]> = { exact: [], near: [], road: [] };
    let none = 0;
    for (const t of tests) { const h = lots.search(t.text)[0]; if (h) errors[h.match].push(gap(h.lon, h.lat, t.x, t.y)); else none++; }
    console.log(`${title}: ${tests.length}개, 못 찾음 ${none}`);
    for (const [k, e] of Object.entries(errors)) { e.sort((a, b) => a - b); console.log(' ', k, e.length, [0.5, 0.75, 0.9, 0.95].map((q) => `${q * 100}%: ${e[Math.floor(e.length * q)]?.toFixed(0)}m`).join(', ')); }
  };
  const all = new AddressBook(bytes);
  for (const from of ['cctv', '주차장']) measure(from, all, spots.filter((s) => s.from === from && parseLot(s.text) && inKorea(s.x, s.y)));
  // 있는 지번의 5%를 빼고, 뺀 지번을 짐작하게 한다.
  const out5 = (k: number) => (k * 2654435761) % 4294967296 < 4294967296 * 0.05;
  measure('뺀 지번 5%', new AddressBook(encode(out5)), [...dongs.values()].flatMap((d) => [...d.points].filter(([k]) => out5(k)).map(([k, [x, y]]) => ({ text: `${d.region} ${d.name} ${Math.floor(k / 10_000)}-${k % 10_000}`, x, y }))));
} else writeFileSync(new URL('lots.bin', out), packed);
