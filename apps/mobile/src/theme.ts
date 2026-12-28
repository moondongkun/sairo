import type { LayerSpecification } from 'maplibre-gl';

export type Theme = 'light' | 'dark';

/** 사람마다 정해진 색. 값은 어두운 테마의 색이고, 밝은 테마에서는 tone으로 진하게 바꿔 쓴다. */
export const COLORS = ['#ff6a5c', '#3fb4ff', '#ffc53d', '#3fdc9f', '#b18bff', '#ff8fd2'];
/** 길찾기에서 걷는 길의 색 */
export const WALK = '#c9cdd4';
const DEEP: Record<string, string> = { '#ff6a5c': '#e8452f', '#3fb4ff': '#1479d4', '#ffc53d': '#c97a00', '#3fdc9f': '#0f8f63', '#b18bff': '#7f56e0', '#ff8fd2': '#cf4596', [WALK]: '#6b7078' };
export const tone = (color: string, theme: Theme) => (theme === 'light' ? DEEP[color] ?? color : color);

/** 배경 지도의 색 */
interface Ground { land: string; building: string; outline: string; park: string; wood: string; water: string; minor: string; major: string; majorEdge: string; motorway: string; motorwayEdge: string; path: string; rail: string; border: string; name: string }
/** 지도 위에 우리가 그리는 것의 색 */
interface Marks { ink: string; edge: string; block: [string, string, string]; station: string; change: [fill: string, stroke: string]; saved: string; other: string; fee: string; ruler: string; columns: [top: string, high: string, low: string, chosen: string] }

const GROUND: Record<Theme, Ground> = {
  light: { land: '#f0f0ed', building: '#e6e4df', outline: '#d8d6d0', park: '#d2eac4', wood: '#dcebd1', water: '#b3daf4', minor: '#ffffff', major: '#fff4d0', majorEdge: '#e3d3a2', motorway: '#ffd98a', motorwayEdge: '#dfb35a', path: '#d9d8d3', rail: '#c9c9c9', border: '#a9a9a9', name: '#4c5057' },
  dark: { land: '#222326', building: '#2a2b2f', outline: '#333438', park: '#25302a', wood: '#242c27', water: '#151b1f', minor: '#36383c', major: '#45474c', majorEdge: '#2a2b2e', motorway: '#5c554a', motorwayEdge: '#2e2b27', path: '#313236', rail: '#3b3d41', border: '#55575c', name: '#a6a9b0' },
};
/** 고대비에서는 땅과 도로의 차이를 키우고 글자를 가장 진하게 한다. */
const SHARP: Record<Theme, Partial<Ground>> = {
  light: { land: '#ffffff', building: '#efefef', outline: '#b5b5b5', minor: '#c3c6cb', major: '#a9adb4', majorEdge: '#7d828a', motorway: '#e0a63a', motorwayEdge: '#8f6410', border: '#555555', name: '#000000' },
  dark: { land: '#121214', building: '#1d1d20', outline: '#4a4b50', minor: '#5c5e64', major: '#7a7c83', majorEdge: '#121214', motorway: '#a08a5c', motorwayEdge: '#121214', border: '#a6a9b0', name: '#ffffff' },
};
export const MARKS: Record<Theme, Marks> = {
  light: { ink: '#1f2126', edge: '#ffffff', block: ['#dedfe3', '#cdd0d7', '#b7bcc7'], station: '#4a6fd0', change: ['#ffffff', '#3a3d43'], saved: '#8a5a00', other: '#5b6068', fee: '#00489c', ruler: '#1f2126', columns: ['#ff8a1f', '#d99a55', '#a8adb8', '#0071eb'] },
  dark: { ink: '#e4e6ea', edge: '#1a1b1d', block: ['#34353a', '#45474d', '#5d6068'], station: '#7f9ae0', change: ['#e4e6ea', '#1a1b1d'], saved: '#ffe27a', other: '#a6a9b0', fee: '#ffffff', ruler: '#ffffff', columns: ['#ffb340', '#b5854f', '#6c6f78', '#ffffff'] },
};
export const ground = (theme: Theme, contrast: boolean): Ground => ({ ...GROUND[theme], ...(contrast ? SHARP[theme] : {}) });

/** 배경 지도의 층마다 칠할 색. 바꿀 것이 없으면 빈 목록이다. */
export function coat({ id, type }: LayerSpecification, g: Ground): [property: string, value: string][] {
  if (type === 'background') return [['background-color', g.land]];
  if (type === 'symbol') return [['text-color', g.name], ['text-halo-color', g.land]];
  if (type === 'fill') {
    if (id === 'building') return [['fill-color', g.building], ['fill-outline-color', g.outline]];
    return [['fill-color', id.includes('water') ? g.water : id.includes('park') ? g.park : id.includes('wood') ? g.wood : g.land]];
  }
  if (type !== 'line') return [];
  const color = id.includes('water') ? g.water
    : id.includes('boundary') ? g.border
    : id.includes('dashline') ? g.land
    : id.includes('railway') ? g.rail
    : id.includes('motorway') ? (id.includes('casing') ? g.motorwayEdge : g.motorway)
    : id.includes('major') ? (id.includes('casing') ? g.majorEdge : id.includes('subtle') ? g.majorEdge : g.major)
    : id.includes('casing') ? g.outline
    : id.includes('path') ? g.path
    : id.includes('pier') ? g.land : g.minor;
  return [['line-color', color]];
}
