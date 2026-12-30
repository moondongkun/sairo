/** 전국주차장정보표준데이터를 apps/mobile/public/data/parking.bin(gzip JSON)으로 줄인다. 항목 순서는 apps/mobile/src/parking.ts와 같다. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const root = new URL('../../', import.meta.url);
const rows: Record<string, string | null>[] = JSON.parse(readFileSync(new URL('data/raw/parking/parking.json', root), 'utf8'));
const number = (v: string | null) => (v?.trim() ? Number(v.replace(/,/g, '')) : NaN);
const FREE: Record<string, number> = { 무료: 0, 유료: 1, 혼합: 2, '유료+무료': 2 };
const dropped = { place: 0, twice: 0 };
let priced = 0, unknown = 0;

/** 운영시간. 하루 종일이면 '24', 쉬는 날이면 'x', 모르면 빈 글자 */
const hours = (open: string | null, close: string | null, runs: boolean): string => {
  if (!runs) return 'x';
  if (!open || !close) return '';
  if (/^(23:59|24:00|00:00)$/.test(close) && open === '00:00') return '24';
  return open === close ? '' : `${open}-${close === '23:59' ? '24:00' : close}`;
};

const seen = new Set<string>(), lots = [];
for (const r of rows) {
  const x = number(r.LONGITUDE), y = number(r.LATITUDE), free = FREE[r.PARKINGCHRGE_INFO ?? ''];
  // 좌표가 없거나 나라 밖이면 지도에 놓을 수 없다.
  if (!(x > 124 && x < 132 && y > 33 && y < 39) || free === undefined || !r.PRKPLCE_NM) { dropped.place++; continue; }
  const key = `${r.PRKPLCE_NM}${x.toFixed(4)}${y.toFixed(4)}`;
  if (seen.has(key)) { dropped.twice++; continue; }
  seen.add(key);
  const [base, baseFee, unit, unitFee] = [r.BASIC_TIME, r.BASIC_CHARGE, r.ADD_UNIT_TIME, r.ADD_UNIT_CHARGE].map(number);
  // 두 시간에 3만 원이 넘거나 추가 단위가 비면 잘못 적은 것으로 보고 요금을 싣지 않는다.
  const two = baseFee + Math.max(0, Math.ceil((120 - base) / unit)) * unitFee;
  const known = free !== 0 && base >= 0 && unit > 0 && baseFee >= 0 && unitFee >= 0 && two > 0 && two <= 30_000;
  if (free !== 0) known ? priced++ : unknown++;
  const day = number(r.DAY_CMMTKT), days = r.OPER_DAY || '평일토요일공휴일';
  lots.push([
    r.PRKPLCE_NM.trim(), Math.round(x * 1e5), Math.round(y * 1e5), free, known ? [base, baseFee, unit, unitFee] : 0, day > 0 && free !== 0 ? day : 0, number(r.PRKCMPRT) || 0,
    [hours(r.WEEKDAY_OPER_OPEN_HHMM, r.WEEKDAY_OPER_COLSE_HHMM, days.includes('평일')), hours(r.SAT_OPER_OPER_OPEN_HHMM, r.SAT_OPER_CLOSE_HHMM, days.includes('토요일')), hours(r.HOLIDAY_OPER_OPEN_HHMM, r.HOLIDAY_CLOSE_OPEN_HHMM, days.includes('공휴일'))].join('|'),
    (r.REFERENCE_DATE ?? '').slice(0, 7),
  ]);
}
const dir = new URL('apps/mobile/public/data/', root), bytes = gzipSync(JSON.stringify(lots), { level: 9 });
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('parking.bin', dir), bytes);
console.log(`주차장 ${lots.length.toLocaleString()}곳 (요금 있음 ${priced}, 유료인데 요금 모름 ${unknown}), 위치 없음 ${dropped.place}, 겹침 ${dropped.twice}, ${(bytes.length / 1000).toFixed(0)}KB`);
