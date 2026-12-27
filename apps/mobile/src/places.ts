import type { Place } from '@sairo/engine';
import type { Mode, Spot } from './protocol';

/** 놀거리가 많은 곳이면 그렇다고 알린다. 아니면 빈 글자다. */
export const fun = (hot: number) => (hot >= 85 ? '놀거리가 아주 많아요' : hot >= 70 ? '놀거리가 많아요' : '');

export const duration = (minutes: number) => {
  const m = Math.max(1, Math.round(minutes));
  return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
};
export const distance = (meters: number) => (meters < 1000 ? `${Math.round(meters / 10) * 10}m` : `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)}km`);

type Point = { lon: number; lat: number };
/** 두 곳 사이의 직선거리(m) */
export const distanceBetween = (a: Point, b: Point) => Math.hypot((a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180), a.lat - b.lat) * 111_195;

const apart = (p: Place, lon: number, lat: number) => ((p.x - lon) * 0.8) ** 2 + (p.y - lat) ** 2;
export function nearest(places: Place[], lon: number, lat: number, accept: (p: Place) => boolean = () => true): Place | null {
  let best: Place | null = null, min = Infinity;
  for (const p of places) {
    const d = apart(p, lon, lat);
    if (d < min && accept(p)) {
      min = d;
      best = p;
    }
  }
  return best;
}
export const near = (places: Place[], lon: number, lat: number) => `${nearest(places, lon, lat)?.name ?? '고른 위치'} 근처`;
/** 같은 이름을 구분할 수 있게 가까운 시·군·구를 보여준다. */
export const region = (places: Place[], at: { x: number; y: number; name?: string }) => (/(시|군|구)$/.test(at.name ?? '') ? '' : nearest(places, at.x, at.y, (q) => q.kind === 'area' && /(시|군|구)$/.test(q.name))?.name ?? '');
/** 걸어서 갈 만한 거리(약 500m)에 점수가 있는 만남 장소가 있으면 그 점수를 쓴다. */
export function hotNear(places: Place[], lon: number, lat: number): Place | null {
  const p = nearest(places, lon, lat, (q) => q.hot !== undefined);
  return p && apart(p, lon, lat) < 0.0045 ** 2 ? p : null;
}

const point = (at: Spot) => `${encodeURIComponent(at.label.replaceAll(',', ' ').replaceAll('/', ' '))},${at.lat},${at.lon}`;
export const kakaoMap = (at: Spot) => `https://map.kakao.com/link/map/${point(at)}`;
export const kakaoSearch = (query: string) => `https://map.kakao.com/link/search/${encodeURIComponent(query)}`;
export const kakaoWay = (mode: Mode | 'walk', from: Spot, to: Spot) => `https://map.kakao.com/link/by/${{ car: 'car', transit: 'traffic', walk: 'walk' }[mode]}/${point(from)}/${point(to)}`;
export const naverReviews = (query: string) => `https://map.naver.com/p/search/${encodeURIComponent(query)}`;

/** 현재 위치를 묻는다. 위치는 기기 밖으로 보내지 않는다. */
export function locate(done: (lon: number, lat: number) => void, fail: (message: string) => void): void {
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => done(coords.longitude, coords.latitude),
    (e) => fail(e.code === e.PERMISSION_DENIED ? '위치 권한이 꺼져 있어요. 설정에서 켜거나 장소 이름으로 찾아 주세요.' : '현재 위치를 찾지 못했어요. 장소 이름으로 찾아 주세요.'),
    { enableHighAccuracy: true, timeout: 10000 },
  );
}
