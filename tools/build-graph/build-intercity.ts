/**
 * 도시 사이를 다니는 열차와 버스를 apps/mobile/public/data/intercity.json으로 만든다.
 * 어떤 값이 자료이고 어떤 값이 추정인지는 docs/intercity.md에 적는다.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { allDistances, buildOrdered, decodeNetwork, INF, nearestNode, type Intercity, type Place } from '../../packages/engine/src/index.ts';
import { km, locate, type Stop } from './services.ts';
import { readCsv } from './table.ts';

const root = new URL('../../', import.meta.url), raw = new URL('data/raw/transit/', root);
const unpack = (name: string) => gunzipSync(readFileSync(new URL(`data/graph/${name}`, root)));
const places: Place[] = JSON.parse(unpack('places.bin').toString());

const lines: Intercity['lines'] = [], stops: Intercity['stops'] = [], runs: Intercity['runs'] = [];
const index = new Map<string, number>();
const stopOf = (s: Stop) => index.get(s.name) ?? (index.set(s.name, stops.push([s.name, s.x, s.y]) - 1), stops.length - 1);
const lineOf = (name: string, kind: 'train' | 'coach') => { const i = lines.findIndex((l) => l[0] === name); return i >= 0 ? i : lines.push([name, kind]) - 1; };
/** 표를 보고 나가므로 배차가 길어도 15분 넘게 기다리지 않는 것으로 친다. */
const waitFor = (perDay: number) => Math.round(Math.min((16 * 60) / perDay / 2, 15) * 10) / 10;
const both = (line: number, perDay: number, list: number[], minutes: number[]) => {
  const wait = waitFor(perDay), round = minutes.map((m) => Math.round(m * 10) / 10);
  runs.push({ line, wait, stops: list, minutes: round }, { line, wait, stops: [...list].reverse(), minutes: [...round].reverse() });
};

/**
 * 열차: [이름, 하루 한 방향 횟수, 정차역]. 역 사이 숫자는 그 구간의 평균 속도(km/h)다.
 * *가 붙은 역에는 모두 서고, 나머지에는 다섯 번에 두 번 서는 것으로 친다.
 */
const TRAINS: [string, number, string][] = [
  ['KTX', 48, '행신* 45 서울* 90 광명 215 천안아산 215 오송 200 대전* 215 김천구미 215 서대구 110 동대구* 200 경주 180 울산 150 부산*'],
  ['KTX', 15, '행신* 45 서울* 90 광명 215 천안아산 215 오송 200 대전* 215 김천구미 215 서대구 110 동대구* 125 포항*'],
  ['KTX', 14, '행신* 45 서울* 90 광명 215 천안아산 215 오송 200 대전* 215 김천구미 215 서대구 110 동대구* 110 경산 110 밀양* 110 진영 110 창원중앙* 80 창원 70 마산* 110 진주*'],
  ['KTX', 23, '행신* 45 서울 60 용산* 90 광명 215 천안아산 215 오송 190 공주 190 익산* 215 정읍 215 광주송정* 110 나주* 120 목포*'],
  ['KTX', 20, '행신* 45 서울 60 용산* 90 광명 215 천안아산 215 오송 190 공주 190 익산* 110 전주* 115 남원 115 곡성 115 구례구 115 순천* 90 여천 80 여수엑스포*'],
  ['KTX', 18, '서울* 45 청량리* 70 상봉 100 덕소 130 양평 150 만종 155 횡성 160 둔내 160 평창 160 진부 150 강릉*'],
  ['KTX', 8, '청량리* 90 덕소 120 양평 130 서원주 100 원주* 130 제천* 130 단양 130 풍기 130 영주* 130 안동*'],
  ['KTX', 4, '판교* 110 부발* 130 가남 130 감곡장호원 130 앙성온천 130 충주* 130 살미 130 수안보온천 130 연풍 130 문경*'],
  ['SRT', 40, '수서* 135 동탄 160 평택지제 215 천안아산 215 오송 200 대전* 215 김천구미 215 서대구 110 동대구* 200 경주 180 울산 150 부산*'],
  ['SRT', 20, '수서* 135 동탄 160 평택지제 215 천안아산 215 오송 190 공주 190 익산* 215 정읍 215 광주송정* 110 나주* 120 목포*'],
  ['SRT', 2, '수서* 135 동탄 160 평택지제 215 천안아산 215 오송 190 공주 190 익산* 110 전주* 115 남원 115 순천* 90 여천 80 여수엑스포*'],
  ['SRT', 2, '수서* 135 동탄 160 평택지제 215 천안아산 215 오송 200 대전* 215 김천구미 215 서대구 110 동대구* 125 포항*'],
  ['SRT', 2, '수서* 135 동탄 160 평택지제 215 천안아산 215 오송 200 대전* 215 김천구미 215 서대구 110 동대구* 110 밀양* 110 창원중앙* 80 창원 70 마산* 110 진주*'],
  ['ITX-새마을', 11, '서울* 75 영등포* 95 수원* 105 평택 105 천안* 105 조치원 105 대전* 105 영동 100 김천* 105 구미* 105 왜관 100 대구* 60 동대구* 105 경산 105 밀양* 105 구포* 80 부산*'],
  ['ITX-새마을', 8, '용산* 75 영등포* 95 수원* 105 평택 105 천안* 105 조치원 100 서대전* 100 계룡 100 논산* 105 익산* 105 김제 105 정읍* 105 광주송정* 105 나주 105 목포*'],
  ['ITX-새마을', 6, '용산* 75 영등포* 95 수원* 105 평택 105 천안* 105 조치원 100 서대전* 100 계룡 100 논산* 105 익산* 95 전주* 95 남원* 95 곡성 95 구례구 95 순천* 85 여천 75 여수엑스포*'],
  ['ITX-새마을', 5, '용산* 75 영등포* 95 수원* 105 평택 105 천안* 95 아산 90 온양온천* 90 예산 90 삽교 90 홍성* 85 광천 85 대천* 85 서천 85 장항 85 군산* 80 익산*'],
  ['ITX-청춘', 18, '용산* 50 청량리* 70 평내호평 100 청평 100 가평* 105 남춘천* 90 춘천*'],
  ['무궁화호', 13, '서울* 70 영등포* 85 수원* 85 평택* 85 천안* 85 조치원* 85 신탄진 80 대전* 85 옥천 85 영동* 85 김천* 85 구미* 85 왜관 80 대구* 50 동대구* 85 경산 85 청도 85 밀양* 85 삼랑진 80 구포* 75 부산*'],
  ['무궁화호', 8, '용산* 70 영등포* 85 수원* 85 평택* 85 천안* 85 조치원* 80 서대전* 80 계룡 80 논산* 80 강경 80 익산* 85 김제 85 신태인 85 정읍* 85 장성 85 광주송정* 85 나주 85 목포*'],
  ['무궁화호', 10, '용산* 70 영등포* 85 수원* 85 평택* 85 천안* 85 조치원* 80 서대전* 80 계룡 80 논산* 80 익산* 75 전주* 75 남원* 75 곡성 75 구례구 75 순천* 75 여천 70 여수엑스포*'],
  ['무궁화호', 9, '용산* 70 영등포* 85 수원* 85 평택* 85 천안* 80 온양온천* 75 예산 75 홍성* 75 대천* 75 서천 75 군산* 70 익산*'],
  ['무궁화호', 6, '청량리* 75 덕소 80 양평* 80 용문 80 서원주 80 원주* 85 제천* 60 영월* 55 예미 55 민둥산* 55 사북 55 고한 55 태백* 50 도계 55 동해*'],
  ['무궁화호', 8, '대전* 80 신탄진 80 조치원* 75 오송 75 청주* 70 증평 70 음성 70 충주* 70 제천*'],
  ['무궁화호', 4, '청량리* 75 양평* 80 원주* 85 제천* 85 단양 85 풍기 85 영주* 85 안동* 85 의성 85 영천* 85 경주* 85 태화강* 80 신해운대 70 부전*'],
  ['누리로', 8, '동해* 60 묵호* 55 정동진* 60 강릉*'],
  ['누리로', 12, '동대구* 70 하양 80 영천* 85 경주* 85 태화강*'],
  ['누리로', 6, '동대구* 70 하양 80 영천* 80 안강 80 포항*'],
  ['무궁화호', 10, '동대구* 80 경산 80 밀양* 75 창원중앙* 70 창원 60 마산* 75 함안 75 진주* 75 하동 75 광양 70 순천*'],
];
/** 선로는 역 사이 직선보다 조금 길다. 서고 출발하는 데 드는 시간(분)과, 서지 않는 열차까지 평균한 비율 */
const TRACK = 1.06, HALT = 3.5, SOMETIMES = 0.4;
const station = new Map<string, Place[]>();
for (const p of places) if (p.kind === 'station') station.set(p.name, [...(station.get(p.name) ?? []), p]);
// OpenStreetMap에 이름이 다르게 적힌 역
const KNOWN: Record<string, Stop> = { 김천구미: { name: '김천구미역', x: 128.18069, y: 36.11303 }, 김천: { name: '김천역', x: 128.11503, y: 36.12384 }, 서대전: { name: '서대전역', x: 127.40312, y: 36.32248 } };
/** 확인용: 널리 알려진 대표 소요시간(분). 자료가 아니라 어림값이라 계산에는 쓰지 않는다. */
const USUAL: Record<string, [string, string, number][]> = {
  KTX: [['서울', '대전', 60], ['서울', '동대구', 105], ['서울', '부산', 160], ['서울', '포항', 150], ['서울', '진주', 210], ['용산', '광주송정', 115], ['용산', '목포', 155], ['용산', '전주', 100], ['용산', '여수엑스포', 185], ['서울', '강릉', 120], ['청량리', '안동', 125], ['판교', '충주', 65]],
  SRT: [['수서', '대전', 62], ['수서', '부산', 150], ['수서', '목포', 145]],
  'ITX-새마을': [['서울', '대전', 105], ['서울', '부산', 285], ['용산', '목포', 285]],
  'ITX-청춘': [['용산', '춘천', 78]],
  무궁화호: [['서울', '대전', 120], ['서울', '부산', 330], ['용산', '목포', 320], ['용산', '여수엑스포', 315], ['청량리', '동해', 255], ['청량리', '안동', 200], ['대전', '제천', 135]],
};
const report: string[] = [];
for (const [name, perDay, text] of TRAINS) {
  const parts = text.split(' '), names = parts.filter((_, i) => i % 2 === 0), speeds = parts.filter((_, i) => i % 2).map(Number);
  // 대구에도 용산역이 있듯이 이름이 겹치므로, 이어지는 거리가 가장 짧은 역을 고른다.
  const list = locate(names.map((n) => n.replace('*', '')), (n) => (KNOWN[n] ? [KNOWN[n]] : station.get(`${n}역`) ?? [])).map((found, i) => {
    const plain = names[i].replace('*', '');
    if (!found) throw new Error(`역을 찾지 못함: ${plain}`);
    return { ...found, name: `${plain}역`, always: names[i].endsWith('*') };
  });
  const minutes = speeds.map((v, i) => {
    const gap = km(list[i], list[i + 1]);
    if (gap > 80) console.log(`  먼 구간: ${name} ${list[i].name}–${list[i + 1].name} ${gap.toFixed(0)}km`);
    return (gap * TRACK * 60) / v + (list[i + 1].always ? 1 : SOMETIMES) * HALT;
  });
  both(lineOf(name, 'train'), perDay, list.map(stopOf), minutes);
  for (const [from, to, usual] of USUAL[name] ?? []) {
    const a = list.findIndex((s) => s.name === `${from}역`), b = list.findIndex((s) => s.name === `${to}역`);
    if (a < 0 || b < 0) continue;
    const mine = minutes.slice(a, b).reduce((x, y) => x + y, 0);
    report.push(`${name} ${from}–${to} ${mine.toFixed(0)}분 (보통 ${usual}분, ${Math.round((mine / usual - 1) * 100)}%)`);
  }
}
console.log(report.join('\n'));

/** 자료에 적힌 터미널 이름 → 지도에 있는 터미널 */
const TERMINALS: Record<string, string> = {
  '서울(구의)': '동서울종합터미널', 동서울: '동서울종합터미널', '서울(경부)': '서울고속버스터미널', '서울(센트럴)': '센트럴시티터미널', '서울(남부)': '서울남부터미널',
  강릉: '강릉시외버스터미널', 강릉시외버스TR: '강릉시외버스터미널', 삼척: '삼척 터미널', 속초: '속초시외버스터미널', 원주: '원주종합버스터미널', 춘천: '춘천시외버스터미널', 홍천: '홍천시외버스터미널', 정선: '정선버스터미널',
  양구: '양구시외버스터미널', 인제: '인제시외버스터미널', 원통: '원통 버스터미널', 화천: '화천공용버스터미널', 간성: '간성터미널', 주문진: '주문진 버스 터미널', '주문진 종합 버스TR': '주문진 버스 터미널', 사창리: '사창리버스터미널', '철원(와수리)': '와수시외버스터미널', 와수리: '와수시외버스터미널', '철원(동송)': '동송시외버스공용터미널', 다목리: '다목시외버스터미널', 산양리: '산양리 버스터미널', 울진: '울진종합버스터미널', 후포: '후포터미널',
  '고양(백석)': '고양종합터미널', 인천: '인천종합터미널', '인천(관교)': '인천종합터미널', '인천종합 TR': '인천종합터미널', 성남: '성남종합버스터미널', 수원: '수원종합버스터미널', 안산: '안산시외버스터미널', 의정부: '의정부버스터미널', 평택: '평택시외버스터미널', 천안: '천안종합버스터미널', 청주: '청주시외버스터미널', 충주: '충주공용버스터미널', 제천: '제천시외버스터미널',
  '대전(동부)': '대전복합터미널 동관', 대전: '대전복합터미널 동관', 대전복합: '대전복합터미널 동관', '대구(북부)': '대구북부시외버스터미널', 동대구: '동대구터미널', 서대구: '서대구고속버스터미널', 전주: '전주시외버스터미널', 창원: '창원종합버스터미널', 포항: '포항시외버스터미널', 경주: '경주시외버스터미널', 울산: '울산시외버스터미널',
  '부산(동부)': '부산종합버스터미널', '부산(노포)': '부산종합버스터미널', '부산(사상)': '부산서부시외버스터미널', 김해: '김해 여객 터미널', 진주: '진주시외버스터미널',
  '중마(동광양)': '동광양(중마)버스터미널', '광양(광양읍)': '광양공영버스터미널', 순천: '순천종합버스터미널', 여수: '여수종합버스터미널', 목포: '목포종합버스터미널', 해남: '해남종합버스터미널', 완도: '완도공용버스터미널', 진도: '진도공용터미널', 장흥: '장흥시외버스터미널', 강진: '강진공용버스터미널', 보성: '보성공용터미널', 벌교: '벌교공용버스터미널',
};
const terminal = new Map(places.filter((p) => p.kind === 'terminal').map((p) => [p.name, p]));
/** 경기 광주와 헷갈리지 않게 광주광역시의 터미널은 좌표로 정한다. */
const GWANGJU: Stop = { name: '광주종합버스터미널(유스퀘어)', x: 126.87926, y: 35.16039 };
const where = (name: string): Stop | undefined => name === '광주' ? GWANGJU : terminal.get(TERMINALS[name] ?? '');

const g = decodeNetwork(new Uint8Array(unpack('roads.bin'))), h = buildOrdered(g.n, g);
const far = new Map<string, Int32Array>();
/** 자동차로 가는 시간(분). 이어진 길이 없으면 Infinity */
function drive(a: Stop, b: Stop): number {
  const from = nearestNode(g, a.x, a.y), to = nearestNode(g, b.x, b.y);
  const dist = far.get(a.name) ?? far.set(a.name, allDistances(h, from)).get(a.name)!;
  return dist[to] >= INF ? Infinity : dist[to] / 600;
}

/** 한국도로공사가 잰 서울 출발 버스의 이동시간(분)이 있는 고속버스 */
const EXPRESS: [string, string, string, number][] = [
  ['서울(경부)', '대전복합', '대전', 48], ['서울(경부)', '동대구', '대구', 40], ['서울(경부)', '울산', '울산', 20], ['서울(경부)', '부산(노포)', '부산', 40], ['서울(센트럴)', '광주', '광주', 60], ['서울(경부)', '강릉', '강릉', 30],
];
const measured = readCsv(new URL('expressway-bus-times.csv', raw))[0];
const ratios: number[] = [];
for (const [from, to, city, perDay] of EXPRESS) {
  const a = where(from)!, b = where(to)!, bus = +measured[`서울${city}버스소요시간`], car = drive(a, b);
  ratios.push(bus / car);
  console.log(`고속버스 서울–${city}: 버스 ${bus}분, 앱의 자동차 ${car.toFixed(0)}분, ${(bus / car).toFixed(2)}배`);
  both(lineOf('고속버스', 'coach'), perDay, [a, b].map(stopOf), [bus]);
}
/** 자료에 시간이 없는 노선은 자동차 시간에 위 비율의 중앙값을 곱한다. */
const SLOWER = ratios.sort((a, b) => a - b)[3];

const routes = new Map<string, { a: Stop; b: Stop; perDay: number }>(), unknown = new Set<string>();
const add = (from: string, to: string, perDay: number) => {
  const a = where(from), b = where(to);
  if (!a || !b) { for (const [n, s] of [[from, a], [to, b]] as const) if (!s) unknown.add(n); return; }
  const key = [a.name, b.name].sort().join('|'), old = routes.get(key);
  if (a.name !== b.name) routes.set(key, { a, b, perDay: Math.max(perDay, old?.perDay ?? 0) });
};
// 강원 자료에는 운행 횟수가 없어 하루 6번으로 친다.
for (const r of readCsv(new URL('gangwon-coaches.csv', raw))) add(r['기점'], r['종점'], 6);
const daily = new Map<string, number>();
for (const r of readCsv(new URL('gwangyang-coaches.csv', raw))) if (r['요일'] === '매일') { const k = `${r['출발지']}|${r['도착지']}`; daily.set(k, (daily.get(k) ?? 0) + 1); }
for (const [k, n] of daily) add(...(k.split('|') as [string, string]), n);
let skipped = 0;
for (const { a, b, perDay } of routes.values()) {
  const minutes = drive(a, b) * SLOWER;
  if (!Number.isFinite(minutes)) { skipped++; continue; }
  both(lineOf('시외버스', 'coach'), perDay, [a, b].map(stopOf), [minutes]);
}
console.log(`시외버스 ${routes.size - skipped}개 구간 (자동차의 ${SLOWER.toFixed(2)}배), 터미널을 못 찾은 곳: ${[...unknown].join(', ')}`);

const out: Intercity = { lines, stops: stops.map(([n, x, y]) => [n, +x.toFixed(5), +y.toFixed(5)]), runs };
const dir = new URL('apps/mobile/public/data/', root);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('intercity.json', dir), JSON.stringify(out));
console.log(`저장: 정차지 ${stops.length}곳, 운행 ${runs.length}개, ${(JSON.stringify(out).length / 1000).toFixed(0)}KB`);
