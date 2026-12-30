import type { AddressHit, Goal, NameHit, Place } from '@sairo/engine';

export type Mode = 'transit' | 'car';
export interface Spot { label: string; lon: number; lat: number }
/** 지도에 그리는 경로 한 구간 */
export interface Part { points: [number, number][]; walk: boolean }
export interface Option {
  name: string;
  lon: number;
  lat: number;
  reason: 'best' | 'lively' | 'next';
  /** 놀거리 점수(0~100). 오래된 데이터에는 없다 */
  hot?: number;
  /** 사람별 이동시간(분) */
  minutes: number[];
  /** 사람별 경로 좌표 */
  routes: Part[][];
  /** 사람별로 타는 노선. 자동차면 빈 목록 */
  rides: string[][];
}
export interface Found {
  options: Option[];
  /** 사람별 [x0, y0, x1, y1, t0, t1, 굵기] 묶음. 좌표는 anchor 기준 메르카토르 */
  waves: Float32Array[];
  anchor: [number, number];
  /** 애니메이션이 끝나는 시각(분) */
  until: number;
  /** 워커에서 걸린 시간(ms): 장소 찾기와 경로, 빛 만들기, 앱을 켠 뒤 한 번 걷는 길 준비 */
  timing: { search: number; waves: number; streets: number };
}
export type Problem = { kind: 'no-route' } | { kind: 'off-road' | 'no-stop'; index: number };

/** 두 곳 사이를 한 가지 수단으로 가는 길 */
export interface Way { minutes: number; meters: number; legs: { kind: 'walk' | 'subway' | 'bus' | 'train' | 'coach' | 'car'; line: string; from: string; to: string; minutes: number; /** 타는 동안 서는 곳 */ stops: string[]; /** 지도에 그릴 선 */ points: [number, number][]; /** 서는 곳의 위치. 걷기와 자동차는 양 끝이다 */ spots: [number, number][] }[] }
/** 수단마다 가는 길. 갈 수 없으면 null */
export type Ways = Record<Travel, Way | null>;
export type Travel = Mode | 'walk';
export interface WayRequest { id: number; from: Spot; to: Spot }

export interface Rails {
  /** 노선마다 선로를 따라가는 길 */
  lines: { line: string; paths: [number, number][][] }[];
  /** 역 표시. far는 멀리서 볼 때 역마다 하나, near는 가까이서 볼 때 노선이 서는 자리마다 하나 */
  stops: (Spot & { lines: string[]; from: 'far' | 'near' })[];
}
export interface AddressRequest { id: number; address: string }
export interface NameRequest { id: number; name: string; /** 이름이 같으면 이곳에서 가까운 곳을 앞에 둔다 */ near: { lon: number; lat: number } | null }

export type Request = { id: number; spots: (Spot & { mode: Mode })[]; goal: Goal; /** 놀거리가 많은 곳을 앞에 둔다 */ lively: boolean };
export type Reply =
  | { type: 'ready'; places: Place[]; rails: Rails }
  | { type: 'addresses'; id: number; /** 주소 자료를 읽지 못하면 null */ hits: AddressHit[] | null }
  | { type: 'names'; id: number; /** 자료를 읽지 못하면 null */ hits: NameHit[] | null }
  | { type: 'ways'; id: number; ways: Ways }
  | { type: 'failed'; message: string }
  | { type: 'found'; id: number; found: Found }
  | { type: 'problem'; id: number; problem: Problem };
