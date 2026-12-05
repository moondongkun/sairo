import type { Goal, Place } from '@saijjeum/engine';

export type Mode = 'transit' | 'car';
export interface Spot { label: string; lon: number; lat: number }
/** 지도에 그리는 경로 한 구간 */
export interface Part { points: [number, number][]; walk: boolean }
export interface Option {
  name: string;
  lon: number;
  lat: number;
  reason: 'best' | 'lively' | 'next';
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
}
export type Problem = { kind: 'no-route' } | { kind: 'off-road' | 'no-stop'; index: number };

export type Request = { id: number; spots: (Spot & { mode: Mode })[]; goal: Goal };
export type Reply =
  | { type: 'ready'; places: Place[] }
  | { type: 'failed'; message: string }
  | { type: 'found'; id: number; found: Found }
  | { type: 'problem'; id: number; problem: Problem };
