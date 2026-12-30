/**
 * 아파트, 건물, 학교 같은 곳의 이름을 apps/mobile/public/data/names.bin으로 만든다. build-address.ts를 먼저 실행한다. 설명은 docs/address.md.
 * --check를 붙이면 공동주택 단지의 이름을 여러 꼴로 바꿔 찾아, 얼마나 찾고 얼마나 걸리는지 잰다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AddressBook, encodeNames, NameBook, parseAddress, plainName, type Named } from '../../packages/engine/src/index.ts';
import { readPbf } from './pbf.ts';
import { readCsv, readLines, unzip } from './table.ts';

const root = new URL('../../', import.meta.url), raw = new URL('data/raw/', root), out = new URL('apps/mobile/public/data/', root), check = process.argv.includes('--check');
const book = new AddressBook(gunzipSync(readFileSync(new URL('address.bin', out))));
const gap = (x1: number, y1: number, x2: number, y2: number) => Math.hypot((x1 - x2) * Math.cos((y1 * Math.PI) / 18e6), y1 - y2) * 1.11195;
const inKorea = (x: number, y: number) => x > 124 && x < 132 && y > 33 && y < 39;
const plain = (s: string) => s.replace(/[시\s]/g, '');

const cells = new Map<number, number[]>(), cell = (x: number, y: number) => Math.floor(x / 300) * 100_000 + Math.floor(y / 300);
for (let i = 0; i < book.x.length; i++) { const k = cell(book.x[i], book.y[i]), l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); }
/** 3km 안에서 가장 가까운 주소. 큰 공원이나 산은 가운데에서 주소가 멀다. */
function nearest(x: number, y: number, ring = 1): number {
  let best = -1, min = 300 * ring;
  for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) for (const p of cells.get(cell(x + i * 300, y + j * 300)) ?? []) { const d = gap(x, y, book.x[p], book.y[p]); if (d < min) { min = d; best = p; } }
  return best < 0 && ring < 10 ? nearest(x, y, ring === 1 ? 3 : 10) : best;
}
/** 글에 적힌 도로명주소의 점. 같은 이름의 길이 여럿이면 좌표나 지역 이름으로 고른다. */
function pointOf(text: string, near: { x: number; y: number } | string): number {
  const a = parseAddress(text);
  if (!a?.main) return -1;
  const list = book.points(a);
  if (typeof near === 'string') {
    const words = near.split(' ').slice(0, 3).map(plain), hits = list.map((p) => ({ p, n: words.filter((w) => plain(book.point(p).region).includes(w)).length })).sort((p, q) => q.n - p.n);
    return hits[0]?.n >= 2 && hits[1]?.n !== hits[0].n ? hits[0].p : -1;
  }
  return list.map((p) => ({ p, d: gap(near.x, near.y, book.x[p], book.y[p]) })).filter(({ d }) => d < 1500).sort((p, q) => p.d - q.d)[0]?.p ?? -1;
}

const names: Named[] = [], same = new Map<string, Named[]>(), dongOf = new Map<number, string>(), counts: Record<string, number> = {};
/** 건물의 한 부분이거나 이름이 아닌 것 */
const JUNK = /^(제?\d+[동호층]?|[a-z]동?|.*(일부|좌측|우측|왼쪽|오른쪽|전부|전체|명칭없음|주건축물|부속|신축|공사|미정|없음|건립예정).*|상가|상가동|주택|빌딩|건물|근생|근린생활시설|다세대주택|다가구주택|단독주택|아파트|오피스텔|사무실|점포|학교|병원|교회|공장|창고|관리동|본관|별관)$/i;
function add(from: string, name: string, point: number, at: { x: number; y: number } | null, dong: string, fame: number): void {
  const tidy = name.replace(/\s*\([^)]*\)?/g, ' ').replace(/\s*제?\d+\s*동$/, '').replace(/\s+/g, ' ').trim(), key = plainName(tidy);
  if (!/[가-힣a-z]{2}/i.test(tidy) || key.length < 2 || tidy.length > 40 || JUNK.test(tidy.replace(/\s/g, ''))) return;
  let dx = 0, dy = 0;
  if (at && (point < 0 || gap(at.x, at.y, book.x[point], book.y[point]) > 100)) {
    if (point < 0) point = nearest(at.x, at.y);
    if (point < 0) return;
    dx = Math.round(at.x) - book.x[point]; dy = Math.round(at.y) - book.y[point];
  }
  if (point < 0) return;
  const x = book.x[point] + dx, y = book.y[point] + dy, known = same.get(key) ?? [];
  if (dong) dongOf.set(point, dong);
  // 한 단지가 여러 번 적혀 있다. 먼저 나온 자료를 남긴다.
  const twin = known.find((n) => gap(x, y, book.x[n.point] + n.dx, book.y[n.point] + n.dy) < 600);
  if (twin) { twin.fame = Math.max(twin.fame, fame); twin.dong ||= dong; return; }
  const entry = { name: tidy, dong, point, dx, dy, fame };
  names.push(entry);
  same.set(key, [...known, entry]);
  counts[from] = (counts[from] ?? 0) + 1;
}

const DONG = /^[가-힣0-9·]+(동|리|가|로)$/;
const homes = readCsv(new URL('address/apartments.csv', raw));
for (const r of homes.sort((a, b) => +b['세대수'] - +a['세대수'])) {
  const point = pointOf(r['도로명주소'], r['주소']);
  if (point < 0) continue;
  const size = +r['세대수'], dong = r['주소'].split(' ').findLast((w) => DONG.test(w)) ?? '';
  const titles = [r['단지명_건축물대장'], r['단지명_도로명주소'], r['단지명_공시가격']].filter(Boolean), kept: string[] = [];
  // 자료마다 이름이 다르면 모두 넣는다. "센터스퀘어"와 "센터스퀘어등촌"처럼 한쪽이 다른 쪽을 품으면 긴 것만 둔다.
  for (const t of titles.sort((a, b) => plainName(b).length - plainName(a).length)) if (!kept.some((k) => plainName(k).includes(plainName(t)))) kept.push(t);
  for (const t of kept) add('공동주택', t, point, null, dong, size >= 1000 ? 6 : size >= 300 ? 5 : size >= 100 ? 4 : r['단지종류'] === '1' ? 3 : 1);
}

for (const r of readCsv(new URL('address/lifts.csv', raw))) {
  const x = +r['경도'], y = +r['위도'];
  if (!inKorea(x, y)) continue;
  const at = { x: x * 1e5, y: y * 1e5 }, dong = r['건물주소'].match(/\(([가-힣0-9·]+(?:동|리|가|로))/)?.[1] ?? '';
  add('승강기 건물', r['건물명'], pointOf(r['건물주소'], at), at, dong, /(대학교|백화점|병원|구청|시청|터미널|아울렛|월드|공항)$/.test(r['건물명'].trim()) ? 6 : /(초등학교|중학교|고등학교|도서관|경찰서|호텔|아파트)$/.test(r['건물명'].trim()) ? 4 : 2);
}

const BUILDING = /(빌딩|타워|프라자|플라자|아파트|오피스텔|센터|센타|스퀘어|캐슬|팰리스|파크|하우스|맨션|빌라|빌|몰|시장|마트|백화점|호텔|병원|학교|회관|스테이트|자이|푸르지오|래미안|아이파크|편한세상|더샵|롯데캐슬|힐스테이트|상가|밸리|테크노|오피스|시티|타운|점|관)$/;
for (const [, bytes] of unzip(new URL('address/shops.zip', raw), /\.csv$/)) {
  let head: Map<string, number> | undefined;
  const seen = new Set<string>();
  for (const c of readLines(bytes)) {
    if (!head) { head = new Map(c.map((n, i) => [n.replace('\ufeff', ''), i])); continue; }
    const get = (n: string) => c[head!.get(n)!] ?? '', name = get('건물명'), id = `${name}|${get('도로명주소')}`, x = +get('경도'), y = +get('위도');
    if (seen.has(id) || !inKorea(x, y)) continue;
    seen.add(id);
    const point = pointOf(get('도로명주소'), { x: x * 1e5, y: y * 1e5 });
    if (point >= 0 && !dongOf.has(point)) dongOf.set(point, get('법정동명'));
    if (name.length >= 3 && BUILDING.test(name)) add('상가 건물', name, point, null, get('법정동명'), 1);
  }
}

const KINDS: Record<string, [RegExp, number]> = {
  amenity: [/^(school|hospital|university|college|library|townhall|police|theatre|cinema|community_centre|courthouse|place_of_worship|marketplace|arts_centre|exhibition_centre|events_venue|conference_centre|bus_station)$/, 4],
  leisure: [/^(park|stadium|sports_centre|water_park|garden|nature_reserve)$/, 4],
  tourism: [/^(hotel|attraction|museum|gallery|theme_park|zoo|aquarium|viewpoint)$/, 4],
  shop: [/^(mall|department_store|supermarket|wholesale)$/, 4],
  office: [/^(government|company|educational_institution)$/, 2],
  building: [/^(apartments|commercial|residential|public|university|school|office|retail|hotel|hospital|civic|government|stadium|train_station|yes)$/, 2],
  landuse: [/^(residential|commercial|retail|industrial|construction)$/, 3],
  historic: [/./, 3],
};
const spots: { name: string; refs: number[]; fame: number }[] = [], osm = new URL('south-korea-latest.osm.pbf', raw).pathname.replace(/^\/([A-Z]:)/i, '$1');
const kindOf = (t: ReadonlyMap<string, string>) => { const name = t.get('name:ko') ?? t.get('name'); if (!name || !/[가-힣]/.test(name)) return null; for (const [k, [ok, fame]] of Object.entries(KINDS)) if (ok.test(t.get(k) ?? '')) return { name, fame }; return null; };
readPbf(osm, { way(_id, refs, tags) { const k = kindOf(tags); if (k) spots.push({ ...k, refs: [refs[0], refs[refs.length >> 2], refs[refs.length >> 1], refs[(refs.length * 3) >> 2]] }); } });
const wanted = new Map<number, [number, number]>(spots.flatMap((s) => s.refs.map((r) => [r, [0, 0]])));
readPbf(osm, { node(id, x, y, tags) { const w = wanted.get(id); if (w) { w[0] = x / 100; w[1] = y / 100; } const k = tags && kindOf(tags); if (k) spots.push({ ...k, refs: [-id] }), wanted.set(-id, [x / 100, y / 100]); } });
for (const s of spots.sort((a, b) => b.fame - a.fame)) {
  // 넓은 곳은 둘레의 네 점을 평균해 가운데로 삼는다.
  const at = s.refs.map((r) => wanted.get(r)!).filter(([x]) => x > 0);
  if (at.length) add('OpenStreetMap', s.name, -1, { x: at.reduce((t, p) => t + p[0], 0) / at.length, y: at.reduce((t, p) => t + p[1], 0) / at.length }, '', s.fame);
}
for (const n of names) n.dong ||= dongOf.get(n.point) ?? '';

console.log(`자료 정리 ${(performance.now() / 1000).toFixed(0)}초`);
const bytes = encodeNames(names, book), packed = gzipSync(bytes, { level: 9 });
console.log(Object.entries(counts).map(([k, n]) => `${k} ${n.toLocaleString()}`).join(', '));
console.log(`이름 ${names.length.toLocaleString()}개, ${(packed.length / 1e6).toFixed(2)}MB`);
if (!check) writeFileSync(new URL('names.bin', out), packed);
else {
  const begin = performance.now(), all = new NameBook(bytes, book);
  console.log(`읽기 ${(performance.now() - begin).toFixed(0)}ms`);
  const tests = homes.filter((r, i) => i % 97 === 0 && +r['세대수'] >= 30 && r['단지명_건축물대장'].length > 3 && r['도로명주소']);
  const change = (s: string) => { const i = s.length >> 1, c = s.charCodeAt(i) - 0xac00; return c >= 0 && c < 11172 ? s.slice(0, i) + String.fromCharCode(0xac00 + (c + 28) % 11172) + s.slice(i + 1) : s; };
  const forms: Record<string, (r: Record<string, string>) => string> = {
    '이름 그대로': (r) => r['단지명_건축물대장'],
    '구와 이름': (r) => `${r['주소'].split(' ').find((w) => /[구군시]$/.test(w) && !/(특별|광역|자치)시$/.test(w)) ?? ''} ${r['단지명_건축물대장']}`,
    '동과 이름, 동·호수': (r) => `${r['주소'].split(' ').findLast((w) => DONG.test(w)) ?? ''} ${r['단지명_건축물대장']} 101동 1203호`,
    '모음 하나 틀림': (r) => `${r['주소'].split(' ').findLast((w) => DONG.test(w)) ?? ''} ${change(r['단지명_건축물대장'].replace(/\s|\(.*/g, ''))}`,
  };
  for (const [form, make] of Object.entries(forms)) {
    let first = 0, shown = 0, n = 0;
    const times: number[] = [];
    // 비슷한 이름은 오래 걸리니 넷에 하나만 잰다.
    for (const r of form === '모음 하나 틀림' ? tests.filter((_, i) => i % 4 === 0) : tests) {
      const point = pointOf(r['도로명주소'], r['주소']);
      if (point < 0) continue;
      n++;
      const t = performance.now(), hits = all.search(make(r));
      times.push(performance.now() - t);
      const at = hits.findIndex((h) => gap(h.lon * 1e5, h.lat * 1e5, book.x[point], book.y[point]) < 400);
      first += +(at === 0); shown += +(at >= 0);
    }
    times.sort((a, b) => a - b);
    console.log(`${form}: ${n}곳, 맨 위 ${((100 * first) / n).toFixed(0)}%, 목록 안 ${((100 * shown) / n).toFixed(0)}%, 중앙값 ${times[n >> 1].toFixed(0)}ms, p95 ${times[Math.floor(n * 0.95)].toFixed(0)}ms`);
  }
  for (const q of process.argv.slice(3)) { const t = performance.now(), hits = all.search(q, 4); console.log(`\n"${q}" ${(performance.now() - t).toFixed(0)}ms`); for (const h of hits) console.log(`  ${h.label}, ${h.detail}${h.close ? ' (비슷한 이름)' : ''}`); }
}
