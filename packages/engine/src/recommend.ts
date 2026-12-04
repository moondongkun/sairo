import type { Meeting } from './meet.ts';

export interface Place {
  name: string;
  kind: 'station' | 'terminal' | 'area' | 'landmark';
  x: number;
  y: number;
  /** 500m 안 음식점·카페 수 */
  food: number;
  /** 만남 장소로 추천할 수 있으면 도로망 노드 번호 */
  node?: number;
}

export interface Recommendation extends Meeting {
  place: Place;
  /** best: 정답. lively: 조금 더 걸리지만 가장 번화한 곳. next: 떨어진 곳 중 다음으로 좋은 곳 */
  reason: 'best' | 'lively' | 'next';
}

/** 후보 노드마다 가장 번화한 장소 하나를 고른다. */
export function placesByNode(places: Place[]): Map<number, Place> {
  const map = new Map<number, Place>();
  for (const p of places) if (p.node !== undefined && (map.get(p.node)?.food ?? -1) < p.food) map.set(p.node, p);
  return map;
}

/** 좋은 장소부터 차례로 넘겨 주는 탐색. MeetingFinder.search나 rankPlaces를 쓴다. */
export type Search = (accept: (m: Meeting) => boolean) => void;

/** 첫 번째는 항상 정확한 최적해다. 나머지는 서로 떨어진 대안이다. */
export function recommend(search: Search, placeOf: (node: number) => Place): Recommendation[] {
  const found: (Meeting & { place: Place })[] = [];
  const late = (m: Meeting) => Math.max(...m.times);
  search((m) => {
    found.push({ ...m, place: placeOf(m.node) });
    // 가장 좋은 곳보다 5분(장거리는 10%) 넘게 늦어지면 충분히 봤다.
    return found.length < 60 && (found.length < 12 || late(m) <= late(found[0]) + Math.max(3000, late(found[0]) * 0.1));
  });
  if (!found.length) return [];
  const best = found[0], slack = Math.max(3000, late(best) * 0.1);
  const picked: Recommendation[] = [{ ...best, reason: 'best' }];
  const apart = (m: { place: Place }) => picked.every((p) => Math.hypot((p.place.x - m.place.x) * 88, (p.place.y - m.place.y) * 111) > 1);
  const lively = found.filter((m) => apart(m) && m.place.food > best.place.food * 1.3 && late(m) <= late(best) + slack).sort((a, b) => b.place.food - a.place.food)[0];
  if (lively) picked.push({ ...lively, reason: 'lively' });
  for (const m of found) {
    if (picked.length >= 3) break;
    if (apart(m)) picked.push({ ...m, reason: 'next' });
  }
  return picked;
}
