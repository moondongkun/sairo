/** 공공데이터 원본을 data/raw/에 받는다. 이미 있으면 건너뛴다. */
import { createWriteStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const raw = new URL('../../data/raw/', import.meta.url);
const headers = { 'user-agent': 'Mozilla/5.0' };
for (const dir of ['transit/', 'hot/', 'parking/', 'address/']) mkdirSync(new URL(dir, raw), { recursive: true });

/** 공공데이터포털 파일데이터 번호 → 저장 이름 */
const PORTAL: Record<string, string> = {
  15067528: 'stops-nationwide.csv',
  15098251: 'seoul-metro-timetable.csv',
  15082980: 'busan-metro.csv',
  15048265: 'incheon-bus.csv',
  15060936: 'daegu-bus.csv',
  15123610: 'busan-bus.csv',
  15103539: 'expressway-bus-times.csv',
  15160531: 'gangwon-coaches.csv',
  15041760: 'gwangyang-coaches.csv',
};
/** 주소가 있는 파일데이터. 상가정보는 350MB다. 공동주택은 좌표 없이 지번과 도로명주소만 있다 */
const ADDRESS: Record<string, string> = { 15083033: 'shops.zip', 15156424: 'lifts.csv', 15106861: 'apartments.csv' };
/** 서울 열린데이터광장 [데이터셋, 파일 순번, infSeq] → 저장 이름 */
const SEOUL: [string, string, string, string][] = [
  ['OA-1095', '61', '2', 'seoul-bus-stops.xlsx'],
  ['OA-15262', '25', '2', 'seoul-bus-routes.xlsx'],
  ['OA-12034', '9', '1', 'seoul-metro-segments.csv'],
  // 정류장 사이 실제 운행시간(시간대별, 한 주)
  ['OA-21217', '261130', '3', 'seoul-bus-running-times.zip'],
];
/** 놀거리 점수에 쓰는 서울 상권분석서비스: 추정매출(2025년)과 상권 경계 */
const HOT: [string, string, string, string][] = [
  ['OA-15572', '51', '3', 'seoul-district-sales.zip'],
  ['OA-15560', '5', '3', 'seoul-districts.zip'],
];

async function save(name: string, request: () => Promise<Response>): Promise<void> {
  const target = new URL(name, raw);
  if (existsSync(target)) return console.log(`있음  ${name}`);
  const response = await request();
  if (!response.ok || !response.body || response.headers.get('content-type')?.includes('text/html')) throw new Error(`${name}: 받지 못함 (${response.status}, ${response.headers.get('content-type')})`);
  const part = new URL(`${name}.part`, raw);
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(part));
  renameSync(part, target);
  console.log(`받음  ${name}`);
}

async function portal(id: string): Promise<Response> {
  const page = await (await fetch(`https://www.data.go.kr/data/${id}/fileData.do`, { headers })).text();
  const detail = page.match(/uddi:[0-9a-f-]+[_0-9]*/)?.[0];
  if (!detail) throw new Error(`${id}: 파일 정보를 찾지 못함`);
  const info = await (await fetch(`https://www.data.go.kr/tcs/dss/selectFileDataDownload.do?publicDataPk=${id}&publicDataDetailPk=${encodeURIComponent(detail)}&recommendDataYn=Y`, { headers })).json();
  const file = info.fileDataRegistVO ?? info;
  return fetch(`https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=${info.atchFileId ?? file.atchFileId}&fileDetailSn=${info.fileDetailSn ?? file.fileDetailSn}&insertDataPrcus=N`, { headers });
}

/** 표준데이터는 파일이 없고 한 번에 만 줄씩 나누어 준다. */
async function standard(id: string): Promise<Response> {
  const session = { ...headers, 'x-requested-with': 'XMLHttpRequest', referer: `https://www.data.go.kr/data/${id}/standard.do` };
  const { totalCount, tableVO } = await (await fetch(`https://www.data.go.kr/download/columList.json?pk=${id}&ext=CSV`, { headers: session })).json(), rows: unknown[] = [];
  for (let page = 1; (page - 1) * 10_000 < totalCount; page++) {
    const query = new URLSearchParams({ publicDataPk: id, totalCount, svcTableNm: tableVO.svcTableNm, perPage: '10000', page: String(page) });
    for (const column of [tableVO.colNmList].flat()) query.append('colNmList', column);
    rows.push(...await (await fetch(`https://www.data.go.kr/download/standard.json?${query}`, { headers: session })).json());
  }
  if (rows.length !== Number(totalCount)) throw new Error(`${id}: ${totalCount}줄 가운데 ${rows.length}줄만 받음`);
  return new Response(JSON.stringify(rows));
}

/** 경기데이터드림은 활용 목적을 먼저 남겨야 받을 수 있다. U01은 프로그램 개발이다. */
async function gyeonggi(infId: string): Promise<Response> {
  const referer = `https://data.gg.go.kr/portal/data/service/selectServicePage.do?infId=${infId}&infSeq=1`;
  const page = await fetch(referer, { headers });
  const cookie = page.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const token = (await page.text()).match(/name="_csrf"[^>]*value="([^"]+)/)?.[1] ?? '';
  const session = { ...headers, cookie, referer, 'X-CSRF-TOKEN': token };
  await fetch('https://data.gg.go.kr/portal/data/sheet/saveInfUsePurp.do', { method: 'POST', headers: session, body: new URLSearchParams({ _csrf: token, infId, dsUsePurpsCd: 'U01', dsUsePurps: '' }) });
  return fetch(`https://data.gg.go.kr/portal/data/sheet/downloadSheetData.do?${new URLSearchParams({ _csrf: token, CSRFToken: token, rows: '100', infId, infSeq: '1', downloadType: 'C', loc: '' })}`, { headers: session });
}

const failed: string[] = [];
const attempt = async (job: Promise<void>) => job.catch((e) => { failed.push(String(e)); });
await attempt(save('south-korea-latest.osm.pbf', () => fetch('https://download.geofabrik.de/asia/south-korea-latest.osm.pbf', { headers })));
for (const [id, name] of Object.entries(PORTAL)) await attempt(save(`transit/${name}`, () => portal(id)));
for (const [id, name] of Object.entries(ADDRESS)) await attempt(save(`address/${name}`, () => portal(id)));
await attempt(save('address/cctv.json', () => standard('15013094')));
await attempt(save('parking/parking.json', () => standard('15012896')));
for (const [infId, seq, infSeq, name] of [...SEOUL.map(([a, b, c, d]) => [a, b, c, `transit/${d}`]), ...HOT.map(([a, b, c, d]) => [a, b, c, `hot/${d}`])]) await attempt(save(name, () => fetch('https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false', { method: 'POST', headers, body: new URLSearchParams({ infId, seq, infSeq }) })));
await attempt(save('transit/gyeonggi-bus-stops.csv', () => gyeonggi('TEXYY9BODHAA8QZ1ZZG233176356')));
await attempt(save('transit/gyeonggi-bus-routes.csv', () => gyeonggi('NY6BP8AQTV2KDB1EAJFK34349407')));
if (failed.length) {
  console.error(failed.join('\n'));
  process.exitCode = 1;
}
