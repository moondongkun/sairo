import type { Spot } from './protocol';

/** 사람이 이름을 붙여 저장한 정확한 위치. 기기 안(localStorage)에만 둔다. */
const KEY = 'sairo.saved';
/** 앱 이름을 바꾸기 전에 쓰던 키들. 새 키가 없으면 차례로 읽는다. */
const OLD_KEYS = ['spotonmid.saved', 'majung.saved'];

export function loadSaved(): Spot[] {
  try {
    const list: unknown = JSON.parse([KEY, ...OLD_KEYS].map((k) => localStorage.getItem(k)).find((v) => v !== null) ?? '[]');
    return Array.isArray(list) ? list.filter((s): s is Spot => typeof s?.label === 'string' && Number.isFinite(s?.lon) && Number.isFinite(s?.lat)) : [];
  } catch {
    return [];
  }
}

/** 같은 이름이 있으면 새 위치로 바꾼다. */
export function saveSpot(spot: Spot): Spot[] {
  const list = [spot, ...loadSaved().filter((s) => s.label !== spot.label)];
  localStorage.setItem(KEY, JSON.stringify(list));
  return list;
}

export function removeSpot(label: string): Spot[] {
  const list = loadSaved().filter((s) => s.label !== label);
  localStorage.setItem(KEY, JSON.stringify(list));
  return list;
}
