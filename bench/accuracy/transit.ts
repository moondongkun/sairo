/** 만들어진 대중교통망을 공식 시각표와 견준다. 원본 자료(data/raw)가 필요하다. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { loadServices, km, type Service } from '../../tools/build-graph/services.ts';
import { readCsv } from '../../tools/build-graph/table.ts';
import { rideSeconds } from '../../tools/build-graph/transit.ts';

const root = new URL('../../', import.meta.url);
const places = JSON.parse(gunzipSync(readFileSync(new URL('data/graph/places.bin', root))).toString());
const services = loadServices(places.filter((p: { kind: string }) => p.kind === 'station'));
const seconds = (t: string) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };

/** 한 노선 안에서 갈아타지 않고 가는 시간 */
function within(s: Service, from: string, to: string): number {
  const time = s.stops.map((p) => (p.name === from ? 0 : Infinity));
  for (let changed = true; changed;) {
    changed = false;
    for (const [a, b, t] of s.rides) if (time[a] + t < time[b]) { time[b] = time[a] + t; changed = true; }
  }
  return Math.min(...s.stops.map((p, i) => (p.name === to ? time[i] : Infinity)));
}

function compare(city: string, trains: { line: string; calls: { name: string; t: number }[] }[]): void {
  let seed = 7;
  const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const ratios: number[] = [];
  let missing = 0;
  while (ratios.length < 1000) {
    const { line, calls } = trains[next(trains.length)];
    const i = next(calls.length), j = next(calls.length);
    if (j - i < 3 || calls[i].t < 7 * 3600 || calls[i].t > 22 * 3600) continue;
    const ours = Math.min(...services.filter((s) => s.name === line && s.mode === 'subway').map((s) => within(s, calls[i].name, calls[j].name)));
    if (ours === Infinity) { if (++missing > 200) break; continue; }
    ratios.push(ours / (calls[j].t - calls[i].t));
  }
  const errors = ratios.map((r) => Math.abs(r - 1)).sort((a, b) => a - b);
  console.log(`${city} 지하철 ${ratios.length}건: 평균 비율 ${(ratios.reduce((a, b) => a + b, 0) / ratios.length).toFixed(2)}, 중앙 오차 ${(errors[errors.length >> 1] * 100).toFixed(1)}%, p95 ${(errors[Math.floor(errors.length * 0.95)] * 100).toFixed(0)}%, 노선망에 없는 구간 ${missing}건`);
}

const seoul = new Map<string, { line: string; calls: { name: string; t: number }[] }>();
for (const r of readCsv(new URL('data/raw/transit/seoul-metro-timetable.csv', root))) {
  if (r['주중주말'] !== 'DAY') continue;
  const line = `${r['호선']}호선${r['급행여부'] === '1' ? ' 급행' : ''}`, key = `${line}${r['방향']}${r['열차코드']}`;
  if (!seoul.has(key)) seoul.set(key, { line, calls: [] });
  seoul.get(key)!.calls.push({ name: r['역사명'], t: seconds(r['열차출발시간'] || r['열차도착시간']) });
}
compare('서울', [...seoul.values()].map((t) => ({ ...t, calls: t.calls.sort((a, b) => a.t - b.t) })).filter((t) => t.calls.length > 5));
compare('부산', readCsv(new URL('data/raw/transit/busan-metro.csv', root)).filter((r) => r['요일구분'] === '평일').map((r) => {
  const part = (s: string) => s.split('+').map((x) => x.slice(x.indexOf('-') + 1)), leave = part(r['정거장출발시각']), arrive = part(r['정거장도착시각']);
  return { line: r['노선명'].replace('부산 도시철도', '부산'), calls: part(r['운행구간정거장']).map((name, i) => ({ name, t: seconds(leave[i].length > 1 ? leave[i] : arrive[i]) })).filter((c) => Number.isFinite(c.t)) };
}));

for (const [name, test] of [['서울', (s: Service) => s.stops[0].y > 37.42 && s.stops[0].y < 37.7 && s.stops[0].x > 126.8 && s.stops[0].x < 127.18], ['대구', (s: Service) => s.stops[0].y < 36.1 && s.stops[0].y > 35.6 && s.stops[0].x < 128.8 && s.stops[0].x > 128.3]] as const) {
  let distance = 0, time = 0;
  for (const s of services) if (s.mode === 'bus' && test(s)) for (const [a, b] of s.rides) { const d = km(s.stops[a], s.stops[b]); distance += d * 1.15; time += rideSeconds('bus', d); }
  console.log(`${name} 버스 모형의 평균 속도(정차 포함): ${((distance / time) * 3600).toFixed(1)}km/h`);
}
// 대구 시각표: 노선 전체를 도는 데 걸리는 시간
const daegu = new Map<string, { first: number[]; last: number[] }>();
for (const r of readCsv(new URL('data/raw/transit/daegu-bus.csv', root))) {
  if (r['시간표유형'] !== '평일') continue;
  const key = `${r['노선']}|${r['진행방향']}`, g = daegu.get(key) ?? { first: [], last: [] };
  g.first.push(seconds(r['첫차'])); g.last.push(seconds(r['막차']) < 10800 ? seconds(r['막차']) + 86400 : seconds(r['막차']));
  daegu.set(key, g);
}

// 서울 버스 실측으로 거리 모형을 맞추고(노선 번호 짝수), 나머지(홀수)로 검증한다.
const measuredHops = services.filter((s) => s.mode === 'bus').flatMap((s, i) => s.rides.filter(([, , t]) => t > 0).map(([a, b, t]) => ({ half: i % 2, d: km(s.stops[a], s.stops[b]), t })));
const report = (label: string, list: typeof measuredHops, f: (d: number) => number) => {
  const sum = list.reduce((s, h) => s + h.t, 0), ours = list.reduce((s, h) => s + f(h.d), 0), err = list.map((h) => Math.abs(f(h.d) - h.t)).sort((a, b) => a - b);
  console.log(`${label} ${list.length.toLocaleString()}구간: 합계 비율 ${(ours / sum).toFixed(2)}, 구간 중앙 오차 ${err[err.length >> 1].toFixed(0)}초`);
};
if (measuredHops.length) {
  const fit = measuredHops.filter((h) => h.half === 0 && h.d < 3), test = measuredHops.filter((h) => h.half === 1);
  const mx = fit.reduce((s, h) => s + h.d, 0) / fit.length, my = fit.reduce((s, h) => s + h.t, 0) / fit.length;
  const slope = fit.reduce((s, h) => s + (h.d - mx) * (h.t - my), 0) / fit.reduce((s, h) => s + (h.d - mx) ** 2, 0);
  console.log(`서울 버스 실측 맞춤: 정차 ${(my - slope * mx).toFixed(0)}초 + 1km당 ${slope.toFixed(0)}초`);
  report('지금 거리 모형, 검증 노선', test, (d) => rideSeconds('bus', d));
  report('맞춘 거리 모형, 검증 노선', test, (d) => my - slope * mx + slope * d);
}
