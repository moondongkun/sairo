import type { Goal, Place } from '@meetwave/engine';

export interface Spot { label: string; lon: number; lat: number }
export interface Option {
  name: string;
  lon: number;
  lat: number;
  reason: 'best' | 'lively' | 'next';
  /** 사람별 이동시간(분) */
  minutes: number[];
  /** 사람별 경로 좌표 */
  routes: [number, number][][];
}
export interface Found {
  options: Option[];
  searchMs: number;
  /** 사람별 [x0, y0, x1, y1, t0, t1, 굵기] 묶음. 좌표는 anchor 기준 메르카토르 */
  waves: Float32Array[];
  anchor: [number, number];
  /** 애니메이션이 끝나는 시각(분) */
  until: number;
}
export type Problem = { kind: 'no-route' } | { kind: 'off-road'; index: number };

export type Request = { id: number; spots: Spot[]; goal: Goal };
export type Reply =
  | { type: 'ready'; places: Place[] }
  | { type: 'failed'; message: string }
  | { type: 'found'; id: number; found: Found }
  | { type: 'problem'; id: number; problem: Problem };
