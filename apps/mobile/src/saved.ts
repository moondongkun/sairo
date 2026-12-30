import type { Spot } from './protocol';
import type { Theme } from './theme';

/** 사람이 이름을 붙여 저장한 정확한 위치. 기기 안(localStorage)에만 둔다. */
const KEY = 'sairo.saved';
/** 앱 이름을 바꾸기 전에 쓰던 키들. 새 키가 없으면 차례로 읽는다. */
const OLD_KEYS = ['spotonmid.saved', 'majung.saved'];

const isSpot = (s: Spot | null): s is Spot => typeof s?.label === 'string' && Number.isFinite(s.lon) && Number.isFinite(s.lat);

export function loadSaved(): Spot[] {
  try {
    const list: unknown = JSON.parse([KEY, ...OLD_KEYS].map((k) => localStorage.getItem(k)).find((v) => v !== null) ?? '[]');
    return Array.isArray(list) ? list.filter(isSpot) : [];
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

const RECENT = 'sairo.recent';
/** 최근에 고른 장소. 기기 안에만 둔다. */
export function loadRecent(): Spot[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]');
    return Array.isArray(list) ? list.filter(isSpot) : [];
  } catch {
    return [];
  }
}
export function addRecent({ label, lon, lat }: Spot): void {
  localStorage.setItem(RECENT, JSON.stringify([{ label, lon, lat }, ...loadRecent().filter((s) => s.label !== label || s.lon !== lon)].slice(0, 8)));
}
export const clearRecent = () => localStorage.removeItem(RECENT);

/** 추천과 지도의 설정 */
export interface Settings { lively: boolean; reviews: boolean; rails: boolean; /** 주차장을 모두 지도에 보인다 */ parking: boolean; contrast: boolean; /** 'system'은 기기 설정을 따른다 */ theme: 'system' | Theme }
const SETTINGS = 'sairo.settings', // 기기에서 대비 높이기를 켰으면 처음부터 고대비로 시작한다.
  DEFAULTS: Settings = { lively: true, reviews: true, rails: false, parking: false, contrast: matchMedia('(prefers-contrast: more)').matches, theme: 'system' };
export function loadSettings(): Settings {
  try {
    const kept = JSON.parse(localStorage.getItem(SETTINGS) ?? '{}') as Record<string, unknown>;
    const on = (key: 'lively' | 'reviews' | 'rails' | 'parking' | 'contrast') => (typeof kept?.[key] === 'boolean' ? (kept[key] as boolean) : DEFAULTS[key]);
    return { lively: on('lively'), reviews: on('reviews'), rails: on('rails'), parking: on('parking'), contrast: on('contrast'), theme: kept?.theme === 'light' || kept?.theme === 'dark' ? kept.theme : 'system' };
  } catch {
    return DEFAULTS;
  }
}
export const saveSettings = (s: Settings) => localStorage.setItem(SETTINGS, JSON.stringify(s));
