/** 만남 장소마다 놀거리 점수(hot, 0~100)를 매겨 places.bin에 넣는다. 방법과 한계는 docs/hot-places.md 참고. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Place } from '../../packages/engine/src/index.ts';
import { readCsvBytes, unzip } from './table.ts';

const root = new URL('../../', import.meta.url), raw = new URL('data/raw/hot/', root);
/** 앉아서 노는 곳: 일식, 양식, 제과점, 호프, 카페 */
const HANG = new Set(['CS100003', 'CS100004', 'CS100005', 'CS100009', 'CS100010']);
/** 구경할 것: 의류, 신발, 가방, 시계·귀금속, 화장품 */
const BROWSE = new Set(['CS300011', 'CS300014', 'CS300015', 'CS300017', 'CS300022']);
const CELL = 50, RADIUS = 500;

interface District { code: string; rings: [number, number][][] }

/** 상권 경계(SHP)와 번호(DBF)를 읽는다. 좌표는 중부원점 TM(m)이다. */
function readDistricts(): District[] {
  const files = [...unzip(new URL('seoul-districts.zip', raw), /\.(shp|dbf)$/)];
  const dbf = files.find(([n]) => n.endsWith('.dbf'))![1], shp = files.find(([n]) => n.endsWith('.shp'))![1];
  const header = dbf.readUInt16LE(8), size = dbf.readUInt16LE(10);
  let skip = 1, width = 0;
  for (let o = 32; dbf[o] !== 13; o += 32) {
    width = dbf[o + 16];
    if (dbf.toString('latin1', o, o + 11).split('\0')[0] === 'TRDAR_CD') break;
    skip += width;
  }
  const out: District[] = [];
  for (let p = 100, i = 0; p < shp.length; i++) {
    const at = p + 8, parts = shp.readInt32LE(at + 36), count = shp.readInt32LE(at + 40), points = at + 44 + 4 * parts;
    const rings = Array.from({ length: parts }, (_, r) => {
      const from = shp.readInt32LE(at + 44 + 4 * r), to = r + 1 < parts ? shp.readInt32LE(at + 48 + 4 * r) : count;
      return Array.from({ length: to - from }, (_, k): [number, number] => [shp.readDoubleLE(points + 16 * (from + k)), shp.readDoubleLE(points + 16 * (from + k) + 8)]);
    });
    const start = header + i * size + skip;
    out.push({ code: dbf.toString('latin1', start, start + width).trim(), rings });
    p = at + 2 * shp.readInt32BE(p + 4);
  }
  return out;
}

function inside(rings: [number, number][][], x: number, y: number): boolean {
  let odd = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  }
  return odd;
}

/** 경위도를 중부원점 TM 좌표(EPSG:5181, m)로 바꾼다. */
function project(lon: number, lat: number): [number, number] {
  const a = 6378137, f = 1 / 298.257222101, e = f * (2 - f), rad = Math.PI / 180, p = lat * rad;
  const meridian = (q: number) => a * ((1 - e / 4 - (3 * e * e) / 64) * q - ((3 * e) / 8 + (3 * e * e) / 32) * Math.sin(2 * q) + ((15 * e * e) / 256) * Math.sin(4 * q));
  const A = (lon - 127) * rad * Math.cos(p), T = Math.tan(p) ** 2, C = (e / (1 - e)) * Math.cos(p) ** 2, N = a / Math.sqrt(1 - e * Math.sin(p) ** 2);
  return [200000 + N * (A + ((1 - T + C) * A ** 3) / 6), 500000 + meridian(p) - meridian(38 * rad) + N * Math.tan(p) * ((A * A) / 2 + ((5 - T + 9 * C) * A ** 4) / 24)];
}

/** 값마다 목록에서 몇 % 위치인지(0~100, 클수록 큰 값) */
function percentiles(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  return values.map((v) => (50 * (sorted.findIndex((x) => x >= v) + sorted.findLastIndex((x) => x <= v) + 1)) / sorted.length);
}

/** 상권마다 저녁(17~24시)과 주말의 결제 건수를 센다. 점심 직장인이 많은 곳이 높게 나오지 않게 한다. */
const hang = new Map<string, number>(), browse = new Map<string, number>();
for (const bytes of unzip(new URL('seoul-district-sales.zip', raw), /\.csv$/).values()) for (const r of readCsvBytes(bytes)) {
  const kind = r['서비스_업종_코드'], code = r['상권_코드'];
  if (!HANG.has(kind) && !BROWSE.has(kind)) continue;
  const visits = +r['주말_매출_건수'] + +r['시간대_건수~21_매출_건수'] + +r['시간대_건수~24_매출_건수'];
  if (BROWSE.has(kind)) { browse.set(code, (browse.get(code) ?? 0) + visits); continue; }
  const ages = ['10', '20', '30', '40', '50', '60_이상'].map((a) => +r[`연령대_${a}_매출_건수`]), all = ages.reduce((a, b) => a + b, 0);
  hang.set(code, (hang.get(code) ?? 0) + (all ? (visits * (ages[1] + ages[2])) / all : 0));
}

/** 50m 칸마다 결제 건수를 고르게 나눈다. 겹치는 상권(관광특구 등)은 큰 값 하나만 쓴다. */
const grid = new Map<string, [number, number]>();
for (const { code, rings } of readDistricts()) {
  const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]), cells: string[] = [];
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)].map((v) => Math.floor(v / CELL)), [y0, y1] = [Math.min(...ys), Math.max(...ys)].map((v) => Math.floor(v / CELL));
  for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) if (inside(rings, (i + 0.5) * CELL, (j + 0.5) * CELL)) cells.push(`${i},${j}`);
  if (!cells.length) cells.push(`${(x0 + x1) >> 1},${(y0 + y1) >> 1}`);
  for (const c of cells) {
    const old = grid.get(c) ?? [0, 0];
    grid.set(c, [Math.max(old[0], (hang.get(code) ?? 0) / cells.length), Math.max(old[1], (browse.get(code) ?? 0) / cells.length)]);
  }
}

const places: Place[] = JSON.parse(gunzipSync(readFileSync(new URL('data/graph/places.bin', root))).toString());
const venues = places.filter((p) => p.node !== undefined);
const measured: { place: Place; hang: number; browse: number }[] = [], others: Place[] = [];
for (const place of venues) {
  const [x, y] = project(place.x, place.y);
  let a = 0, b = 0, covered = 0;
  for (let i = Math.floor((x - RADIUS) / CELL); i <= (x + RADIUS) / CELL; i++) for (let j = Math.floor((y - RADIUS) / CELL); j <= (y + RADIUS) / CELL; j++) {
    const c = grid.get(`${i},${j}`);
    if (!c || Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - y) > RADIUS) continue;
    a += c[0]; b += c[1]; covered++;
  }
  // 서울 경계 밖에서 서울 상권을 조금 걸친 곳까지 서울 기준으로 재면 0점에 가까워진다.
  if (covered >= 20) measured.push({ place, hang: a, browse: b });
  else others.push(place);
}
const hangRank = percentiles(measured.map((m) => m.hang)), browseRank = percentiles(measured.map((m) => m.browse));
percentiles(measured.map((_, i) => hangRank[i] + browseRank[i])).forEach((v, i) => { measured[i].place.hot = Math.round(v); });
// 서울 밖은 결제 자료가 없어 30km 안에서 OSM 음식점·카페 수의 순위를 쓴다. 덜 정확하므로 가운데로 당긴다.
for (const p of others) {
  const near = others.filter((q) => Math.hypot((p.x - q.x) * 88, (p.y - q.y) * 111) < 30);
  p.hot = near.length < 10 ? 50 : Math.round(50 + 0.6 * (percentiles(near.map((q) => q.food))[near.indexOf(p)] - 50));
}

const zipped = gzipSync(JSON.stringify(places), { level: 9 });
for (const dir of ['data/graph/', 'apps/mobile/public/graph/']) {
  mkdirSync(new URL(dir, root), { recursive: true });
  writeFileSync(new URL(`${dir}places.bin`, root), zipped);
}
console.log(`놀거리 점수: 결제 자료 ${measured.length}곳, OSM ${others.length}곳. 장소 ${(zipped.length / 1e6).toFixed(1)}MB`);
