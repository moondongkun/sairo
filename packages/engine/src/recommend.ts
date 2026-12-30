import type { Meeting } from './meet.ts';

export interface Place {
  name: string;
  kind: 'station' | 'terminal' | 'area' | 'landmark';
  x: number;
  y: number;
  /** 500m 안 음식점·카페 수 */
  food: number;
  /** 놀거리 점수(0~100). 만남 장소에만 있다 */
  hot?: number;
  /** 만남 장소로 추천할 수 있으면 도로망 노드 번호 */
  node?: number;
}

export interface Recommendation extends Meeting {
  place: Place;
  /** best: 정답. lively: 조금 더 걸리지만 놀거리가 가장 많은 곳. next: 떨어진 곳 중 다음으로 좋은 곳 */
  reason: 'best' | 'lively' | 'next';
}

/** 할 것이 거의 없는 곳은 모두가 이만큼(0.1초 단위, 15분) 더 걸린 것으로 친다. */
const DULLEST = 9000;
const hot = (p: Place) => p.hot ?? 50;
/** 놀거리가 적을수록 커지는 덧붙는 시간(0.1초) */
export const dullness = (p: Place): number => Math.round(DULLEST * (1 - hot(p) / 100));

/** 후보 노드마다 놀거리가 가장 많은 장소 하나를 고른다. */
export function placesByNode(places: Place[]): Map<number, Place> {
  const map = new Map<number, Place>();
  for (const p of places) {
    if (p.node === undefined) continue;
    const old = map.get(p.node);
    if (!old || hot(p) > hot(old) || (hot(p) === hot(old) && p.food > old.food)) map.set(p.node, p);
  }
  return map;
}

/** 좋은 장소부터 차례로 넘겨 주는 탐색. MeetingFinder.search나 rankPlaces를 쓴다. */
export type Search = (accept: (m: Meeting) => boolean) => void;

/** 첫 번째는 항상 탐색 기준의 정확한 최적해다. 나머지는 서로 떨어진 대안이다. extraOf는 탐색에 쓴 덧붙는 시간이다. */
export function recommend(search: Search, placeOf: (node: number) => Place, extraOf: (p: Place) => number = () => 0): Recommendation[] {
  const found: (Meeting & { place: Place; late: number })[] = [];
  let limit = 0;
  search((m) => {
    const place = placeOf(m.node), late = Math.max(...m.times) + extraOf(place);
    // 가장 좋은 곳보다 5분(장거리는 10%) 넘게 나빠지면 충분히 봤다.
    if (!found.length) limit = late + Math.max(3000, late * 0.1);
    found.push({ ...m, place, late });
    return found.length < 60 && (found.length < 12 || late <= limit);
  });
  if (!found.length) return [];
  const best = found[0];
  const picked: Recommendation[] = [];
  const pick = ({ node, times, place }: Meeting & { place: Place }, reason: Recommendation['reason']) => picked.push({ node, times, place, reason });
  pick(best, 'best');
  const apart = (m: { place: Place }) => picked.every((p) => Math.hypot((p.place.x - m.place.x) * 88, (p.place.y - m.place.y) * 111) > 1);
  const lively = found.filter((m) => apart(m) && hot(m.place) >= hot(best.place) + 15 && m.late <= limit).sort((a, b) => hot(b.place) - hot(a.place))[0];
  if (lively) pick(lively, 'lively');
  for (const m of found) {
    if (picked.length >= 3) break;
    if (apart(m)) pick(m, 'next');
  }
  return picked;
}
