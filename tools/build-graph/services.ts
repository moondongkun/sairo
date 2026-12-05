import { existsSync } from 'node:fs';
import { readCsv, readXlsx, unzip, type Row } from './table.ts';
import { readPbf, type Tags } from './pbf.ts';

export interface Stop { name: string; x: number; y: number; id?: string }
/** 한 방향으로 운행하는 노선 하나. wait는 그 정류장에서 기다리는 평균 시간(초)이다. */
export interface Service {
  mode: 'subway' | 'bus';
  name: string;
  stops: (Stop & { wait: number })[];
  /** [출발, 도착, 초]. 초가 -1이면 거리로 추정한다. */
  rides: [number, number, number][];
}

const raw = new URL('../../data/raw/', import.meta.url);
export const km = (a: Stop, b: Stop) => Math.hypot((a.x - b.x) * 88.5, (a.y - b.y) * 111.2);
/** 시각표가 없는 노선의 배차 간격(분). 운영사 안내를 바탕으로 한 어림값이다. */
const HEADWAY: [RegExp, number][] = [
  [/GTX|광역급행철도/, 10], [/신분당/, 7], [/수인|분당/, 9], [/경의/, 14], [/공항철도.*직통/, 40], [/공항철도/, 9], [/경춘/, 20], [/경강/, 18], [/서해/, 15],
  [/인천 도시철도/, 7], [/우이|신림|김포/, 5], [/용인|의정부/, 6], [/대구/, 7], [/대전|광주/, 9], [/부산김해/, 6], [/동해선/, 25], [/대경선/, 20],
];
/** 배차가 길면 시간표를 보고 나가므로 절반을 다 기다리지 않는다. */
const waitFor = (headway: number) => Math.min(headway / 2, 600);

export function loadServices(stations: Stop[]): Service[] {
  const places = new Map<string, Stop[]>();
  for (const s of stations) {
    const key = stationKey(s.name);
    places.set(key, [...(places.get(key) ?? []), s]);
  }
  const osm = osmRoutes();
  const groups: [string, Service[]][] = [
    ['서울 지하철 시각표', seoulMetro(places)], ['부산 도시철도 시각표', busanMetro(places)], ['그 밖의 도시철도(OSM)', osm.filter((s) => s.mode === 'subway')],
    ['서울 버스', seoulBus()], ['경기 버스', gyeonggiBus()], ['인천 버스', incheonBus()], ['부산 버스', busanBus()], ['대구 버스', daeguBus()], ['그 밖의 버스(OSM)', osm.filter((s) => s.mode === 'bus')],
  ];
  for (const [name, list] of groups) console.log(`${name}: 노선 ${list.length.toLocaleString()}개, 정차 ${list.reduce((n, s) => n + s.stops.length, 0).toLocaleString()}회`);
  return groups.flatMap((g) => g[1]);
}

function stationKey(name: string): string {
  return name.replace('국제금융.부산은행', '국제금융센터·부산은행').replace(/\(.*?\)/g, '').replace(/[·.\s]/g, '').replace(/역$/, '');
}

/** 이름이 같은 곳이 여럿이면 앞뒤 정차지와 이어지는 거리가 가장 짧은 조합을 고른다. 없으면 null. */
export function locate(names: string[], find: (name: string, i: number) => Stop[]): (Stop | null)[] {
  let before: { stop: Stop; cost: number; from: number }[] = [];
  const steps: { i: number; options: typeof before }[] = [];
  names.forEach((name, i) => {
    const options = find(name, i).map((stop) => {
      let cost = 0, from = -1;
      if (before.length) {
        cost = Infinity;
        before.forEach((b, j) => { const c = b.cost + km(b.stop, stop); if (c < cost) { cost = c; from = j; } });
      }
      return { stop, cost, from };
    });
    if (!options.length) return;
    steps.push({ i, options });
    before = options;
  });
  const result: (Stop | null)[] = names.map(() => null);
  let pick = before.reduce((best, o, j) => (o.cost < (before[best]?.cost ?? Infinity) ? j : best), 0);
  for (let s = steps.length - 1; s >= 0; s--) {
    const o = steps[s].options[pick];
    result[steps[s].i] = { ...o.stop, name: names[steps[s].i] };
    pick = o.from;
  }
  return result;
}

const seconds = (t: string) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };
const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1];
interface Call { name: string; arrive: number; leave: number }

/** 열차별 시각표를 구간별 소요시간과 배차로 요약한다. 낮(7~22시) 평일 기준. */
function summarize(name: string, trains: Call[][], places: Map<string, Stop[]>): Service | null {
  const longest = [...trains].sort((a, b) => b.length - a.length);
  const where = new Map<string, Stop>();
  for (const t of longest) {
    if (t.every((c) => where.has(c.name))) continue;
    locate(t.map((c) => c.name), (n) => where.has(n) ? [where.get(n)!] : places.get(stationKey(n)) ?? []).forEach((s) => s && where.set(s.name, s));
  }
  const index = new Map([...where.keys()].map((n, i) => [n, i]));
  const ride = new Map<string, number[]>(), out = new Map<string, number>(), into = new Map<string, number>();
  const missing = new Set(trains.flat().map((c) => c.name).filter((n) => !where.has(n)));
  // 위치를 못 찾은 역은 건너뛰고 앞뒤 역을 잇는다.
  for (const t of trains.map((calls) => calls.filter((c) => where.has(c.name)))) for (let i = 0; i + 1 < t.length; i++) {
    const a = t[i], b = t[i + 1];
    if (a.leave < 7 * 3600 || a.leave >= 22 * 3600) continue;
    const key = `${index.get(a.name)},${index.get(b.name)}`;
    ride.set(key, [...(ride.get(key) ?? []), b.leave - a.leave]);
    out.set(a.name, (out.get(a.name) ?? 0) + 1);
    into.set(b.name, (into.get(b.name) ?? 0) + 1);
  }
  if (missing.size) console.log(`  위치를 못 찾은 역 (${name}): ${[...missing].join(', ')}`);
  if (!ride.size) return null;
  const names = [...where.keys()], headway = (s: string) => 54000 / Math.max(1, out.get(s) ?? 0);
  const rides = [...ride].filter(([, t]) => t.length >= 5).map(([key, t]): [number, number, number] => {
    const [i, j] = key.split(',').map(Number), from = names[i];
    // 갈라지거나 중간에 끝나는 열차가 있으면, 그 구간으로 가는 열차를 더 기다려야 한다.
    const passing = Math.max(out.get(from) ?? 0, into.get(from) ?? 0);
    const extra = Math.max(0, waitFor(54000 / t.length) - waitFor(54000 / passing));
    return [i, j, Math.max(30, Math.round(median(t) + extra))];
  });
  return { mode: 'subway', name, stops: names.map((n) => ({ ...where.get(n)!, wait: waitFor(headway(n)) })), rides };
}

function seoulMetro(places: Map<string, Stop[]>): Service[] {
  const lines = new Map<string, Map<string, Call[]>>();
  for (const r of readCsv(new URL('transit/seoul-metro-timetable.csv', raw))) {
    if (r['주중주말'] !== 'DAY') continue;
    const line = `${r['호선']}호선${r['급행여부'] === '1' ? ' 급행' : ''}|${r['방향']}`;
    const arrive = r['열차도착시간'] || r['열차출발시간'], leave = r['열차출발시간'] || r['열차도착시간'];
    const trains = lines.get(line) ?? lines.set(line, new Map()).get(line)!;
    const calls = trains.get(r['열차코드']) ?? trains.set(r['열차코드'], []).get(r['열차코드'])!;
    calls.push({ name: r['역사명'], arrive: seconds(arrive), leave: seconds(leave) });
  }
  return [...lines].flatMap(([key, trains]) => summarize(key.split('|')[0], [...trains.values()].map((t) => t.sort((a, b) => a.leave - b.leave)), places) ?? []);
}

function busanMetro(places: Map<string, Stop[]>): Service[] {
  const near = new Map([...places].map(([k, v]) => [k, v.filter((s) => s.x > 128.7 && s.y < 35.6)]));
  const lines = new Map<string, Call[][]>();
  for (const r of readCsv(new URL('transit/busan-metro.csv', raw))) {
    if (r['요일구분'] !== '평일') continue;
    const part = (s: string) => s.split('+').map((x) => x.slice(x.indexOf('-') + 1));
    const names = part(r['운행구간정거장']), arrive = part(r['정거장도착시각']), leave = part(r['정거장출발시각']);
    const calls = names.map((name, i) => ({ name, arrive: seconds(arrive[i] || leave[i] || ''), leave: seconds(leave[i] || arrive[i] || '') })).filter((c) => Number.isFinite(c.leave) && Number.isFinite(c.arrive));
    const line = `${r['노선명'].replace('부산 도시철도', '부산')}|${+r['열차번호'] % 2}`; // 홀수와 짝수는 서로 반대 방향이다
    lines.set(line, [...(lines.get(line) ?? []), calls]);
  }
  return [...lines].flatMap(([key, trains]) => summarize(key.split('|')[0], trains, near) ?? []);
}

function chain(mode: Service['mode'], name: string, stops: Stop[], headway: number): Service[] {
  const clean = stops.filter((s, i) => i === 0 || s.x !== stops[i - 1].x || s.y !== stops[i - 1].y);
  const list: Service[] = [];
  let from = 0;
  // 좌표가 잘못됐거나 자료가 끊긴 곳에서 노선을 나눈다.
  for (let i = 1; i <= clean.length; i++) {
    if (i < clean.length && km(clean[i - 1], clean[i]) < (mode === 'bus' ? 35 : 45)) continue;
    const part = clean.slice(from, i);
    if (part.length > 1) list.push({ mode, name, stops: part.map((s) => ({ ...s, wait: waitFor(headway * 60) })), rides: part.slice(1).map((_, j) => [j, j + 1, -1]) });
    from = i;
  }
  return list;
}

const groupBy = (rows: Row[], key: (r: Row) => string) => { const m = new Map<string, Row[]>(); for (const r of rows) { const k = key(r); const g = m.get(k); if (g) g.push(r); else m.set(k, [r]); } return m; };
const PART_TIME = /출근|퇴근|예비|심야|막차|^N\d/;
let nationwide: Row[] | null = null;
const allStops = () => (nationwide ??= readCsv(new URL('transit/stops-nationwide.csv', raw)).filter((r) => +r['위도'] > 33 && +r['경도'] > 124));
const toStop = (r: Row): Stop => ({ name: r['정류장명'], x: +r['경도'], y: +r['위도'] });

/**
 * 서울 버스의 정류장 사이 실제 운행시간(초). 평일 10~17시 값의 중앙값이다.
 * 키는 `노선ID|출발정류장ID|도착정류장ID`
 */
export function seoulRunningTimes(): Map<string, number> {
  const path = new URL('transit/seoul-bus-running-times.zip', raw), times = new Map<string, number[]>();
  if (!existsSync(path)) return new Map();
  for (const [, file] of unzip(path, /\.csv$/)) {
    const lines = new TextDecoder('euc-kr').decode(file).split('\n');
    const cells = (line: string) => line.replace(/\r$/, '').split(',').map((c) => c.replace(/^"|"$/g, '').trim());
    const head = cells(lines[0].trim()), at = (n: string) => head.indexOf(n), hours = [10, 11, 12, 13, 14, 15, 16].map((h) => at(`운행시간_${h}시`));
    const [date, route, from, to] = ['기준_날짜', '노선_ID', '출발_정류장_ID', '도착_정류장_ID'].map(at);
    for (let i = 1; i < lines.length; i++) {
      const c = cells(lines[i]);
      if (c.length < head.length) continue;
      const day = new Date(`${c[date].slice(0, 4)}-${c[date].slice(4, 6)}-${c[date].slice(6, 8)}`).getDay();
      if (day === 0 || day === 6) continue;
      const key = `${c[route]}|${c[from]}|${c[to]}`, list = times.get(key) ?? times.set(key, []).get(key)!;
      for (const h of hours) if (+c[h] > 0) list.push(+c[h]);
    }
  }
  return new Map([...times].filter(([, t]) => t.length).map(([k, t]) => [k, median(t)]));
}

function seoulBus(): Service[] {
  const headway = new Map(readXlsx(new URL('transit/seoul-bus-routes.xlsx', raw)).map((r) => [r['ROUTE_ID'], +r['CARALC']]));
  const measured = seoulRunningTimes();
  return [...groupBy(readXlsx(new URL('transit/seoul-bus-stops.xlsx', raw)), (r) => r['ROUTE_ID'])].flatMap(([id, rows]) => {
    if (PART_TIME.test(rows[0]['노선명'])) return [];
    rows.sort((a, b) => +a['순번'] - +b['순번']);
    const valid = rows.filter((r) => +r['X좌표'] > 124);
    return chain('bus', rows[0]['노선명'], valid.map((r) => ({ name: r['정류소명'], x: +r['X좌표'], y: +r['Y좌표'], id: r['NODE_ID'] })), headway.get(id) || 12).map((s) => ({
      ...s,
      // 실제 운행시간이 있으면 쓴다.
      rides: s.rides.map(([a, b]): [number, number, number] => [a, b, measured.get(`${id}|${s.stops[a].id}|${s.stops[b].id}`) ?? -1]),
    }));
  });
}

function gyeonggiBus(): Service[] {
  const names = new Map(readCsv(new URL('transit/gyeonggi-bus-routes.csv', raw)).map((r) => [r['노선ID'], r['노선명']]));
  const where = new Map(allStops().map((r) => [r['정류장번호'].replace(/^[A-Z]+/, ''), toStop(r)]));
  const seen = new Set<string>();
  return [...groupBy(readCsv(new URL('transit/gyeonggi-bus-stops.csv', raw)), (r) => r['노선아이디'])].flatMap(([id, rows]) => {
    const name = names.get(id);
    if (!name || !id.startsWith('2') || PART_TIME.test(name)) return [];
    rows.sort((a, b) => +a['정류장순서'] - +b['정류장순서']);
    const key = rows.map((r) => r['정류장아이디']).join();
    if (seen.has(key)) return [];
    seen.add(key);
    return chain('bus', name, rows.flatMap((r) => where.get(r['정류장아이디']) ?? []), 20);
  });
}

function incheonBus(): Service[] {
  const byId = new Map(allStops().map((r) => [r['정류장번호'].replace(/^[A-Z]+/, ''), toStop(r)]));
  const byNumber = new Map(allStops().filter((r) => r['도시명'].includes('인천')).map((r) => [r['모바일단축번호'], toStop(r)]));
  return [...groupBy(readCsv(new URL('transit/incheon-bus.csv', raw)), (r) => r['노선아이디'])].flatMap(([, rows]) => PART_TIME.test(rows[0]['노선번호']) ? [] : chain('bus', rows[0]['노선번호'], rows.sort((a, b) => +a['순번'] - +b['순번']).flatMap((r) => byId.get(r['정류소아이디']) ?? byNumber.get(r['정류소번호']) ?? []), 15));
}

function busanBus(): Service[] {
  const byName = groupBy(allStops().filter((r) => /부산|양산|김해/.test(r['도시명'])), (r) => r['정류장명'].replace(/\s/g, ''));
  return [...groupBy(readCsv(new URL('transit/busan-bus.csv', raw)), (r) => r['노선번호'])].flatMap(([name, rows]) => {
    rows.sort((a, b) => +a['정류장순서'] - +b['정류장순서']);
    return chain('bus', name, locate(rows.map((r) => r['정류장명']), (n) => (byName.get(n.replace(/\s/g, '')) ?? []).map(toStop)).filter((s) => s !== null), 15);
  });
}

function daeguBus(): Service[] {
  const where = new Map(allStops().map((r) => [r['정류장번호'], toStop(r)]));
  const rows = readCsv(new URL('transit/daegu-bus.csv', raw)).filter((r) => r['시간표유형'] === '평일');
  return [...groupBy(rows, (r) => `${r['노선']}|${r['진행방향']}`)].flatMap(([key, list]) => {
    // 정류장 순서가 없어 첫차나 막차 시각으로 세운다. 중간에서 출발하는 차가 있으면 순서가 꼬이므로 더 짧은 쪽을 고른다.
    const orders = ['첫차', '막차'].map((column) => {
      const stops = list.map((r) => ({ r, t: seconds(r[column]) < 3 * 3600 ? seconds(r[column]) + 86400 : seconds(r[column]) })).sort((a, b) => a.t - b.t).flatMap(({ r }) => where.get(`DGB${r['정류소ID']}`) ?? []);
      return { stops, length: stops.slice(1).reduce((n, s, i) => n + km(stops[i], s), 0) };
    });
    const best = orders[0].length <= orders[1].length ? orders[0] : orders[1];
    const headway = median(list.map((r) => +r['평균배차간격'] || 20));
    return chain('bus', key.split('|')[0], best.stops, headway);
  });
}

function osmRoutes(): Service[] {
  interface Found { mode: Service['mode']; name: string; headway: number; refs: number[] }
  const found: Found[] = [], wayStart = new Map<number, number>(), need = new Map<number, Stop | null>();
  const path = new URL('south-korea-latest.osm.pbf', raw).pathname.replace(/^\/([A-Z]:)/i, '$1');
  const rail = /GTX|광역급행철도|신분당|수인|분당선|경의|공항철도|경춘선|경강선|서해선|동해선 광역|대경선|도시철도|경전철|우이신설|신림선|골드라인/;
  readPbf(path, {
    relation(_id, members, tags: Tags) {
      const route = tags.get('route') ?? '', name = tags.get('name') ?? '';
      if (tags.get('type') !== 'route') return;
      const isRail = ['subway', 'light_rail', 'monorail', 'train'].includes(route) && rail.test(name) && !/^(서울 지하철|수도권 전철) [1-9]호선|^부산 도시철도 [1-4]호선|임시|셔틀/.test(name);
      const isBus = route === 'bus' && !PART_TIME.test(name) && !/서울|경기|인천|부산|대구/.test(`${tags.get('network') ?? ''}${tags.get('operator') ?? ''}`);
      if (!isRail && !isBus) return;
      const stops = members.filter((m) => /^stop/.test(m.role)), list = stops.length > 1 ? stops : members.filter((m) => /^platform/.test(m.role));
      if (list.length < 2) return;
      const headway = isRail ? HEADWAY.find(([r]) => r.test(name))?.[1] ?? 10 : +(tags.get('interval') ?? '').match(/^\d+$/)?.[0]! || 20;
      for (const m of list) if (m.type === 1) wayStart.set(m.ref, 0);
      found.push({ mode: isRail ? 'subway' : 'bus', name: isRail ? name.split(/[:：(]/)[0].trim() : tags.get('ref') ?? name, headway, refs: list.map((m) => (m.type === 1 ? -m.ref : m.ref)) });
    },
  });
  readPbf(path, { way(id, refs) { if (wayStart.has(id)) wayStart.set(id, refs[0]); } });
  for (const f of found) f.refs = f.refs.map((r) => (r < 0 ? wayStart.get(-r)! : r));
  for (const f of found) for (const r of f.refs) need.set(r, null);
  readPbf(path, { node(id, x, y, tags) { if (need.has(id)) need.set(id, { name: tags?.get('name:ko') ?? tags?.get('name') ?? '', x: x / 1e7, y: y / 1e7 }); } });

  const covered = new Set<string>();
  return found.sort((a, b) => b.refs.length - a.refs.length).flatMap((f) => {
    const stops = f.refs.flatMap((r) => need.get(r) ?? []);
    if (f.mode === 'subway') {
      // 같은 노선의 단축 운행은 이미 있는 구간만 다니면 뺀다.
      const pairs = stops.slice(1).map((s, i) => `${f.name}|${stops[i].name}|${s.name}`);
      if (pairs.every((p) => covered.has(p))) return [];
      pairs.forEach((p) => covered.add(p));
    } else if (stops.some((s) => (s.y > 36.9 && s.x < 127.9) || (s.x > 128.35 && s.x < 128.8 && s.y > 35.7 && s.y < 36.05) || (s.x > 128.8 && s.y < 35.4))) return []; // 공식 자료가 있는 지역
    return chain(f.mode, f.name, stops, f.headway);
  });
}
