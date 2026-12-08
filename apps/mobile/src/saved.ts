import type { Spot } from './protocol';

/** 사람이 이름을 붙여 저장한 정확한 위치. 기기 안(localStorage)에만 둔다. */
const KEY = 'majung.saved';

export function loadSaved(): Spot[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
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
