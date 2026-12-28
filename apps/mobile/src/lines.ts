import type { Theme } from './theme';

/** 노선을 알아보기 쉽게 실제 노선도에 가까운 색을 쓴다. 어두운 색은 어두운 지도에서 보이게 밝힌다. */
const LINES: [name: RegExp, color: string, badge: string][] = [
  [/^1호선/, '#4a6fd0', ''],
  [/^2호선/, '#3cb44a', ''],
  [/^3호선/, '#ef7c1c', ''],
  [/^4호선/, '#2fa8e0', ''],
  [/^5호선/, '#a065d8', ''],
  [/^6호선/, '#cd7c2f', ''],
  [/^7호선/, '#8a9a35', ''],
  [/^8호선/, '#ea3c78', ''],
  [/^9호선/, '#c4a968', ''],
  [/^부산 1/, '#f06a00', '부산 1호선'],
  [/^부산 2/, '#5fb95a', '부산 2호선'],
  [/^부산 3/, '#c79a55', '부산 3호선'],
  [/^부산 경량/, '#4a9bdc', '부산 4호선'],
  [/부산김해/, '#8a7fd0', '부산김해선'],
  [/동해선/, '#3f8fd8', '동해선'],
  [/수인/, '#f5c02c', '수인분당선'],
  [/경의/, '#6fc7a5', '경의중앙선'],
  [/신분당/, '#e0445c', '신분당선'],
  [/공항철도 직통/, '#3f9fd8', '공항철도 직통'],
  [/공항철도/, '#3f9fd8', '공항철도'],
  [/광역급행/, '#b06aa8', 'GTX-A'],
  [/경춘/, '#27b08a', '경춘선'],
  [/신림/, '#7a90d0', '신림선'],
  [/우이/, '#c2c83c', '우이신설선'],
  [/골드/, '#b8923a', '김포골드라인'],
  [/서해/, '#8fc744', '서해선'],
  [/경강/, '#3f7fd8', '경강선'],
  [/용인/, '#6fbf5a', '용인 에버라인'],
  [/의정부/, '#f0953a', '의정부 경전철'],
  [/인천 도시철도 1/, '#7ca8e0', '인천 1호선'],
  [/인천 도시철도 2/, '#f2a86a', '인천 2호선'],
  [/대구 도시철도 1/, '#e8553f', '대구 1호선'],
  [/대구 도시철도 2/, '#3fae6a', '대구 2호선'],
  [/대구 도시철도 3/, '#f0b43a', '대구 3호선'],
  [/대경선/, '#4f86d8', '대경선'],
  [/대전 도시철도 1/, '#3cae6a', '대전 1호선'],
  [/광주 도시철도 1/, '#3cae6a', '광주 1호선'],
  [/광주 도시철도 2/, '#e87a3a', '광주 2호선'],
  [/^KTX/, '#5b84d6', 'KTX'],
  [/^SRT/, '#a8577a', 'SRT'],
  [/^ITX/, '#d8604a', ''],
];
/** 이름표가 빈 글자면 노선 이름을 그대로 쓴다. */
const find = (line: string) => LINES.find(([name]) => name.test(line));
export const known = (line: string) => !!find(line);
export const lineColor = (line: string) => find(line)?.[1] ?? '#8f9db8';
/** 지도에 그릴 색. 회색을 섞어 구분은 되면서 튀지 않게 한다. */
export function mapColor(line: string, theme: Theme): string {
  const n = parseInt(lineColor(line).slice(1), 16), [own, gray] = theme === 'light' ? [0.76, 0x70] : [0.6, 0x86];
  return `#${[16, 8, 0].map((shift) => Math.round(((n >> shift) & 255) * own + gray * (1 - own)).toString(16).padStart(2, '0')).join('')}`;
}
/** 이름표에 쓰는 짧은 이름 */
export const lineName = (line: string) => find(line)?.[2] || line;
/** 역 표시에 넣는 짧은 이름. 번호가 있으면 번호만 쓴다. */
export const lineBadge = (line: string) => { const name = lineName(line); return name.match(/(\d+)호선/)?.[1] ?? name.replace(/철도$|라인$|선$| 경전철$/, ''); };
/** 이름표 글자색. 바탕과 4.5:1 이상이 되는 쪽을 고른다. */
export function inkOn(color: string): string {
  const n = parseInt(color.slice(1), 16), part = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const light = 0.2126 * part(n >> 16) + 0.7152 * part((n >> 8) & 255) + 0.0722 * part(n & 255);
  return 1.05 / (light + 0.05) >= 4.5 ? '#ffffff' : '#000000';
}
