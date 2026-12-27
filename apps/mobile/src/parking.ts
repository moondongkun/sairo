import type { Spot } from './protocol';
import { distanceBetween } from './places';

/** 전국주차장정보표준데이터의 주차장 하나 */
export interface Lot extends Spot {
  /** 'part'는 때에 따라 무료이거나 유료인 곳 */
  price: 'free' | 'paid' | 'part';
  /** 기본시간(분), 기본요금, 추가 단위(분), 추가 요금. 모르면 null */
  fee: [number, number, number, number] | null;
  /** 1일권 요금. 없으면 0 */
  day: number;
  slots: number;
  /** 평일, 토요일, 공휴일 운영시간. '24'는 하루 종일, 'x'는 쉬는 날, 빈 글자는 모름 */
  hours: string[];
  /** 자료 기준 연월 */
  asof: string;
}
export const REACH = 1000;

type Row = [string, number, number, 0 | 1 | 2, Lot['fee'] | 0, number, number, string, string];
let lots: Promise<Lot[]> | undefined;
/** 처음 필요할 때 읽는다. 실패하면 다음에 다시 읽는다. */
export function loadParking(): Promise<Lot[]> {
  lots ??= (async () => {
    const response = await fetch('/data/parking.bin');
    if (!response.ok || !response.body) throw new Error(`parking.bin: ${response.status}`);
    const rows: Row[] = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
    return rows.map(([label, x, y, price, fee, day, slots, hours, asof]) => ({ label, lon: x / 1e5, lat: y / 1e5, price: (['free', 'paid', 'part'] as const)[price], fee: fee || null, day, slots, hours: hours.split('|'), asof }));
  })();
  lots.catch(() => { lots = undefined; });
  return lots;
}

export const lotsNear = (all: Lot[], at: { lon: number; lat: number }): (Lot & { meters: number })[] =>
  all.filter((l) => Math.abs(l.lat - at.lat) < 0.01).map((l) => ({ ...l, meters: distanceBetween(l, at) })).filter((l) => l.meters <= REACH).sort((a, b) => a.meters - b.meters);

/** 그 시간만큼 세웠을 때의 요금(원). 모르면 null */
export function feeFor(lot: Lot, minutes: number): number | null {
  if (lot.price === 'free') return 0;
  if (!lot.fee) return null;
  const [base, first, unit, more] = lot.fee;
  return first + Math.ceil(Math.max(0, minutes - base) / unit) * more;
}
export const won = (fee: number | null) => (fee === null ? '요금 모름' : fee === 0 ? '무료' : `${fee.toLocaleString('ko-KR')}원`);
export const opening = (hours: string) => (hours === '24' ? '하루 종일' : hours === 'x' ? '쉬는 날' : hours || '운영시간 모름');
/** 오늘의 운영시간. 공휴일은 알 수 없어 일요일만 휴일로 본다. */
export const today = (lot: Lot, day = new Date().getDay()) => opening(lot.hours[day === 0 ? 2 : day === 6 ? 1 : 0]);
