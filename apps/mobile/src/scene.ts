import { AttributionControl, LngLat, LngLatBounds, Map as GlMap, Marker, ScaleControl, setWorkerUrl, type ExpressionSpecification, type FilterSpecification, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import mapWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Feature, Geometry } from 'geojson';
import type { Place } from '@sairo/engine';
import type { Found, Option, Spot, Way } from './protocol';
import { WaveLayer } from './wave';

setWorkerUrl(mapWorker);

export interface Padding { top: number; bottom: number; left: number; right: number }

/** 지도에서 고른 곳 */
export interface Seen extends Spot { kind: string }
export type Category = keyof typeof CATEGORY;
/** 배경 지도에 들어 있는 가게 분류를 만나서 할 일로 묶는다. */
export const CATEGORY: Record<'food' | 'cafe' | 'bar' | 'shop' | 'play', { label: string; color: string; classes: string[]; kinds: string[] }> = {
  food: { label: '음식점', color: '#ff9f5a', classes: ['restaurant', 'fast_food'], kinds: [] },
  cafe: { label: '카페', color: '#e0b48a', classes: ['cafe', 'bakery', 'ice_cream'], kinds: [] },
  bar: { label: '술집', color: '#c79bff', classes: ['bar', 'beer'], kinds: [] },
  shop: { label: '쇼핑', color: '#7cc4ff', classes: ['clothing_store'], kinds: ['cosmetics', 'jewelry', 'shoes', 'bag', 'mall', 'department_store', 'gift', 'books', 'boutique', 'watches', 'toys', 'variety_store'] },
  play: { label: '볼거리', color: '#6fe0b0', classes: ['cinema', 'museum'], kinds: ['cinema', 'theatre', 'museum', 'gallery', 'arts_centre', 'attraction', 'viewpoint', 'theme_park', 'zoo', 'aquarium', 'escape_game', 'karaoke_box', 'bowling_alley', 'amusement_arcade'] },
};
const ORDER = Object.keys(CATEGORY) as Category[];
const among = (c: Category): ExpressionSpecification => ['any', ['in', ['get', 'class'], ['literal', CATEGORY[c].classes]], ['in', ['get', 'subclass'], ['literal', CATEGORY[c].kinds]]];
const categoryOf = (p: Record<string, unknown>) => ORDER.find((c) => CATEGORY[c].classes.includes(String(p.class)) || CATEGORY[c].kinds.includes(String(p.subclass)));
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:ko'], ['get', 'name']];

/** 노선을 알아보기 쉽게 실제 노선도에 가까운 색을 쓴다. 어두운 색은 밤 지도에서 보이게 밝힌다. */
const RAIL: [RegExp, string][] = [
  [/^1호선/, '#4a6fd0'], [/^2호선/, '#3cb44a'], [/^3호선/, '#ef7c1c'], [/^4호선/, '#2fa8e0'], [/^5호선/, '#a065d8'], [/^6호선/, '#cd7c2f'], [/^7호선/, '#8a9a35'], [/^8호선/, '#ea3c78'], [/^9호선/, '#c4a968'],
  [/^부산 1/, '#f06a00'], [/^부산 2/, '#5fb95a'], [/^부산 3/, '#c79a55'], [/^부산 경량/, '#4a9bdc'], [/수인/, '#f5c02c'], [/경의/, '#6fc7a5'], [/신분당/, '#e0445c'], [/공항철도/, '#3f9fd8'], [/광역급행/, '#b06aa8'], [/경춘/, '#27b08a'], [/신림/, '#7a90d0'], [/우이/, '#c2c83c'], [/골드/, '#b8923a'], [/서해/, '#8fc744'], [/경강/, '#3f7fd8'], [/인천 도시철도 1/, '#7ca8e0'], [/인천 도시철도 2/, '#f2a86a'], [/대구 도시철도 1/, '#e8553f'], [/대구 도시철도 2/, '#3fae6a'], [/대구 도시철도 3/, '#f0b43a'],
];
const railColor = (line: string) => RAIL.find(([name]) => name.test(line))?.[1] ?? '#8f9db8';
const NONE = { type: 'FeatureCollection' as const, features: [] };

const NIGHT = '#0e1626';
const TILT = 56;
/** 길게 누른 것으로 보는 시간(ms) */
const HOLD = 480;
/** 빛기둥의 굵기와 가장 높은 기둥의 높이(화면 px). 지도를 확대해도 같은 크기로 보인다. */
const COLUMN = { radius: 7, height: 120 };
/** 지도를 못 받아도 도로 위의 빛은 그릴 수 있다. */
const EMPTY: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': NIGHT } }] };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

async function loadStyle(): Promise<StyleSpecification> {
  try {
    const response = await fetch('https://tiles.openfreemap.org/styles/dark', { signal: AbortSignal.timeout(6000) });
    if (!response.ok) return EMPTY;
    const style: StyleSpecification = await response.json();
    for (const layer of style.layers) {
      const water = layer.id.includes('water');
      if (layer.type === 'background') layer.paint = { 'background-color': NIGHT };
      else if (layer.type === 'fill') layer.paint = { 'fill-color': water ? '#070d19' : '#162036', 'fill-opacity': water ? 1 : 0.5 };
      else if (layer.type === 'line') layer.paint = { ...layer.paint, 'line-color': water ? '#070d19' : layer.id.includes('boundary') ? '#33496b' : '#26344e' };
      else if (layer.type === 'symbol') {
        if (layer.layout?.['text-field']) {
          layer.layout['text-field'] = ['coalesce', ['get', 'name:ko'], ['get', 'name']];
          delete layer.layout['icon-image'];
        }
        layer.paint = { 'text-color': '#93a7c4', 'text-halo-color': NIGHT, 'text-halo-width': 1.2 };
      }
    }
    return style;
  } catch {
    return EMPTY;
  }
}

/** 지도에 그려진 점을 장소로 바꾼다. */
function see(source: string, { properties, geometry: g }: { properties: Record<string, unknown> | null; geometry: Geometry }): Seen | null {
  const p = properties as Record<string, never>;
  if (g.type !== 'Point') return null;
  const [lon, lat] = source === 'stations' ? [p.lon, p.lat] : g.coordinates;
  if (source === 'parking') return { label: p.label, lon, lat, kind: '주차장' };
  if (source !== 'openmaptiles') return { label: p.label, lon, lat, kind: source === 'stations' ? '지하철역' : '저장한 장소' };
  const c = categoryOf(p);
  return { label: p['name:ko'] ?? p.name, lon, lat, kind: c ? CATEGORY[c].label : '장소' };
}

/** 놀거리 점수에 맞는 빛기둥 높이(화면 px) */
const columnHeight = (hot: number) => COLUMN.height * Math.max(0.08, (hot / 100) ** 1.6);

/** 지도와 그 위의 모든 표시를 맡는다. */
export class Scene {
  readonly map: GlMap;
  private readonly wave = new WaveLayer();
  private readonly loaded: Promise<void>;
  private starts: Marker[] = [];
  private meeting: Marker | null = null;
  private frame = 0;
  private tilted = false;
  private venues: Place[] = [];
  private chosen: Option | null = null;

  private constructor(container: HTMLElement, style: StyleSpecification) {
    this.map = new GlMap({ container, style, center: [127.4, 36.6], zoom: 6.3, minZoom: 5, maxPitch: 70, dragRotate: false, touchPitch: false, pitchWithRotate: true, attributionControl: false, maxBounds: [[121, 31], [134, 41]] });
    this.map.addControl(new AttributionControl({ compact: true, customAttribution: style === EMPTY ? '© OpenStreetMap contributors' : undefined }), 'top-left');
    this.map.addControl(new ScaleControl({ maxWidth: 80 }), 'top-left');
    this.listen();
    this.map.touchZoomRotate.disableRotation();
    this.loaded = new Promise((done) => this.map.once('load', () => {
      if (style.sources.openmaptiles) this.map.addLayer({
        id: 'buildings', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13.5, layout: { visibility: 'none' },
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#25324c', 60, '#34466a', 200, '#4b6190'],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.5, ['coalesce', ['get', 'render_height'], 8]],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.85,
        },
      });
      const names = !!style.sources.openmaptiles;
      const text = (field: ExpressionSpecification, size = 12) => ({ 'text-field': field, 'text-font': ['Noto Sans Regular'], 'text-size': size, 'text-offset': [0, 0.8] as [number, number], 'text-anchor': 'top' as const, 'text-max-width': 8, 'text-optional': true });
      const ink = { 'text-color': '#dbe6f8', 'text-halo-color': NIGHT, 'text-halo-width': 1.4 };
      this.map.addSource('rails', { type: 'geojson', data: NONE });
      this.map.addLayer({ id: 'rails', type: 'line', source: 'rails', layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.5, 14, 5] } });
      this.map.addLayer(this.wave);
      if (names) {
        const color: ExpressionSpecification = ['case', ...ORDER.flatMap((c) => [among(c), CATEGORY[c].color]), '#93a7c4'] as unknown as ExpressionSpecification;
        this.map.addLayer({ id: 'shops', type: 'circle', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 14, filter: this.shopFilter(), paint: { 'circle-color': color, 'circle-radius': 3.5, 'circle-stroke-color': NIGHT, 'circle-stroke-width': 1 } });
        this.map.addLayer({ id: 'shop-names', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 15.5, filter: this.shopFilter(), layout: text(NAME), paint: { ...ink, 'text-color': color } });
      }
      this.map.addSource('stations', { type: 'geojson', data: NONE });
      this.map.addLayer({ id: 'stations', type: 'circle', source: 'stations', minzoom: 11.5, paint: { 'circle-color': '#fff', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11.5, 2, 15, 5], 'circle-stroke-color': '#4a6fd0', 'circle-stroke-width': 2 } });
      if (names) this.map.addLayer({ id: 'station-names', type: 'symbol', source: 'stations', minzoom: 12.5, layout: text(['get', 'label'], 13), paint: ink });
      this.map.addSource('saved', { type: 'geojson', data: NONE });
      this.map.addLayer({ id: 'saved', type: 'circle', source: 'saved', paint: { 'circle-color': '#ffcc00', 'circle-radius': 7, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
      if (names) this.map.addLayer({ id: 'saved-names', type: 'symbol', source: 'saved', layout: text(['get', 'label'], 13), paint: { ...ink, 'text-color': '#ffe27a' } });
      this.map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
      this.map.addLayer({ id: 'routes-edge', type: 'line', source: 'routes', layout, paint: { 'line-color': NIGHT, 'line-width': 9 } });
      this.map.addLayer({ id: 'routes', type: 'line', source: 'routes', filter: ['!', ['get', 'walk']], layout, paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-opacity': ['get', 'seen'] } });
      this.map.addLayer({ id: 'routes-walk', type: 'line', source: 'routes', filter: ['get', 'walk'], layout, paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-dasharray': [0.1, 2], 'line-opacity': ['get', 'seen'] } });
      this.map.addSource('parking', { type: 'geojson', data: NONE });
      this.map.addLayer({ id: 'parking', type: 'circle', source: 'parking', paint: { 'circle-color': '#0071eb', 'circle-radius': 10, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      if (names) {
        this.map.addLayer({ id: 'parking-sign', type: 'symbol', source: 'parking', layout: { 'text-field': 'P', 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': '#fff' } });
        this.map.addLayer({ id: 'parking-names', type: 'symbol', source: 'parking', layout: { ...text(['get', 'fee'], 13), 'text-offset': [0, 1] }, paint: { ...ink, 'text-color': '#fff' } });
      }
      this.map.addSource('ruler', { type: 'geojson', data: NONE });
      this.map.addLayer({ id: 'ruler', type: 'line', source: 'ruler', layout, paint: { 'line-color': '#fff', 'line-width': 3, 'line-dasharray': [1, 1.6] } });
      this.map.addLayer({ id: 'ruler-dots', type: 'circle', source: 'ruler', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-color': '#fff', 'circle-radius': 6, 'circle-stroke-color': '#0071eb', 'circle-stroke-width': 3 } });
      this.map.addSource('columns', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      this.map.addLayer({
        id: 'columns', type: 'fill-extrusion', source: 'columns',
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': 0.75, 'fill-extrusion-vertical-gradient': false },
      });
      this.map.on('moveend', () => this.drawColumns());
      this.map.on('idle', () => this.onRest?.());
      done();
    }));
  }

  static async create(container: HTMLElement): Promise<Scene> {
    return new Scene(container, await loadStyle());
  }

  /** 지도를 길게 눌렀을 때, 짧게 눌렀을 때(그 자리에 표시된 곳), 지도가 멈췄을 때 부른다. */
  onHold?: (lon: number, lat: number) => void;
  onTap?: (lon: number, lat: number, seen: Seen | null) => void;
  onRest?: () => void;
  /** 길게 누른 손을 뗄 때 생기는 click과 contextmenu를 무시한다. */
  private held = false;
  private pin: Marker | null = null;
  private me: Marker | null = null;
  private category: Category | null = null;

  /** 길게 누르기. 손가락이 움직이거나 하나 더 닿으면 지도를 움직이려는 것으로 본다. */
  private listen(): void {
    const box = this.map.getCanvasContainer();
    let timer = 0, since = 0, x = 0, y = 0;
    const stop = () => { clearTimeout(timer); since = 0; };
    const onMarker = (e: Event) => (e.target as Element).closest?.('.maplibregl-marker');
    box.addEventListener('pointerdown', (e) => {
      stop();
      this.held = false;
      if (!e.isPrimary || e.button || onMarker(e)) return;
      [x, y] = [e.clientX, e.clientY];
      since = e.timeStamp;
      timer = window.setTimeout(() => hold(), HOLD);
    });
    const hold = () => {
      stop();
      this.held = true;
      navigator.vibrate?.(12);
      const { lng, lat } = this.map.unproject([x, y]);
      this.onHold?.(lng, lat);
    };
    addEventListener('pointermove', (e) => { if (!e.isPrimary || Math.hypot(e.clientX - x, e.clientY - y) > 9) stop(); });
    // 기기가 바빠 타이머가 늦어도, 실제로 누른 시간이 길면 길게 누른 것이다.
    addEventListener('pointerup', (e) => { if (since && e.timeStamp - since >= HOLD) hold(); else stop(); });
    addEventListener('pointercancel', stop);
    // 마우스는 오른쪽 단추로도 고른다. 안드로이드에서는 길게 누르는 중에 생기므로 타이머를 대신한다.
    box.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      stop();
      if (onMarker(e) || this.held) return;
      [x, y] = [e.clientX, e.clientY];
      hold();
    });
    this.map.on('click', (e) => {
      if (this.held || onMarker(e.originalEvent)) return;
      const { x: px, y: py } = e.point, layers = ['parking', 'parking-names', 'saved', 'saved-names', 'stations', 'station-names', 'shops', 'shop-names'].filter((id) => this.map.getLayer(id));
      const at = this.map.queryRenderedFeatures([[px - 14, py - 14], [px + 14, py + 14]], { layers }), seen = at.map((f) => see(f.source, f)).find((s) => s);
      this.onTap?.(e.lngLat.lng, e.lngLat.lat, seen ?? null);
    });
  }

  private shopFilter(): FilterSpecification {
    const shown = this.category ? among(this.category) : ['any', ...ORDER.map(among)];
    return ['all', ['has', 'name'], shown] as FilterSpecification;
  }

  /** 한 가지 분류만 남긴다. null이면 모두 보여준다. */
  showCategory(category: Category | null): void {
    this.category = category;
    void this.loaded.then(() => {
      for (const id of ['shops', 'shop-names']) if (this.map.getLayer(id)) this.map.setFilter(id, this.shopFilter());
      if (this.map.getLayer('shops')) this.map.setPaintProperty('shops', 'circle-radius', category ? 5 : 3.5);
    });
  }

  /** 지금 화면에 보이는 가게를 가운데에서 가까운 순서로 돌려준다. */
  shops(category: Category): (Seen & { meters: number })[] {
    if (!this.map.getLayer('shops')) return [];
    const bounds = this.map.getBounds(), center = this.map.getCenter(), found = new Map<string, Seen & { meters: number }>();
    for (const f of this.map.querySourceFeatures('openmaptiles', { sourceLayer: 'poi', filter: ['all', ['has', 'name'], among(category)] as FilterSpecification })) {
      const s = see('openmaptiles', f);
      if (!s || !bounds.contains([s.lon, s.lat])) continue;
      // 이웃한 지도 조각에 같은 가게가 겹쳐 들어 있다.
      found.set(`${s.label} ${s.lon.toFixed(4)} ${s.lat.toFixed(4)}`, { ...s, meters: center.distanceTo(new LngLat(s.lon, s.lat)) });
    }
    return [...found.values()].sort((a, b) => a.meters - b.meters);
  }

  /** 고대비에서는 지도 글자와 도로를 밝힌다. 끄면 원래 색으로 돌아간다. */
  setContrast(on: boolean): void {
    void this.loaded.then(() => {
      const { map } = this;
      for (const layer of map.getStyle().layers) {
        if (!('source' in layer) || layer.source !== 'openmaptiles' || layer['source-layer'] === 'poi') continue;
        const water = layer.id.includes('water');
        if (layer.type === 'symbol') map.setPaintProperty(layer.id, 'text-color', on ? '#ffffff' : '#93a7c4');
        if (layer.type === 'line' && !water) map.setPaintProperty(layer.id, 'line-color', layer.id.includes('boundary') ? (on ? '#8fa9d0' : '#33496b') : on ? '#4a6088' : '#26344e');
      }
    });
  }

  setRails(lines: { line: string; hops: [number, number][][] }[]): void {
    void this.loaded.then(() => this.fill('rails', lines.map(({ line, hops }) => ({ type: 'Feature', properties: { color: railColor(line) }, geometry: { type: 'MultiLineString', coordinates: hops } }))));
  }
  showRails(on: boolean): void {
    void this.loaded.then(() => this.map.setLayoutProperty('rails', 'visibility', on ? 'visible' : 'none'));
  }
  setSaved(spots: Spot[]): void {
    void this.loaded.then(() => this.fill('saved', spots.map((s) => ({ type: 'Feature', properties: { label: s.label }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }))));
  }
  setParking(lots: (Spot & { fee: string })[]): void {
    void this.loaded.then(() => this.fill('parking', lots.map((l) => ({ type: 'Feature', properties: { label: l.label, fee: l.fee }, geometry: { type: 'Point', coordinates: [l.lon, l.lat] } }))));
  }
  setRuler(points: [number, number][]): void {
    void this.loaded.then(() => this.fill('ruler', [
      ...(points.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: points } }] : []),
      ...points.map((p) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: p } })),
    ]));
  }
  private fill(source: string, features: Feature[]): void {
    (this.map.getSource(source) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
  }

  /** 고른 곳에 핀을 꽂는다. */
  setPin(at: { lon: number; lat: number } | null): void {
    this.pin?.remove();
    this.pin = null;
    if (!at) return;
    const element = document.createElement('div');
    element.className = 'pin';
    element.appendChild(document.createElement('div'));
    this.pin = new Marker({ element, anchor: 'bottom' }).setLngLat([at.lon, at.lat]).addTo(this.map);
  }
  setMe(lon: number, lat: number): void {
    const element = document.createElement('div');
    element.className = 'me';
    element.setAttribute('aria-label', '현재 위치');
    this.me?.remove();
    this.me = new Marker({ element }).setLngLat([lon, lat]).addTo(this.map);
  }

  /** 한 곳을 시트에 가리지 않는 자리의 가운데에 둔다. */
  look(at: { lon: number; lat: number }, padding: Padding, zoom = 0): void {
    this.map.easeTo({ center: [at.lon, at.lat], zoom: Math.max(zoom, this.map.getZoom()), padding, duration: calm() ? 0 : 500 });
  }

  /** 두 곳 사이의 길을 그린다. 중간지점의 빛과 표시는 잠시 치운다. step을 주면 그 구간만 밝게 두고 가까이 본다. */
  showWay(way: Way, color: string, padding: Padding, step?: number): void {
    this.hideResult();
    this.drawRoutes(way.legs.map(({ points, kind }, i) => ({ color: kind === 'walk' ? '#c9d6ea' : color, walk: kind === 'walk', points, faint: step !== undefined && i !== step })));
    const leg = step === undefined ? undefined : way.legs[step];
    this.fit(leg ? leg.points : step === undefined ? way.legs.flatMap((l) => l.points) : [way.legs.at(-1)!.points.at(-1)!], padding, leg || step !== undefined ? 17 : 14);
  }
  hideResult(): void {
    this.wave.hidden = true;
    this.meeting?.remove();
    this.drawRoutes([]);
  }
  private drawRoutes(parts: { color: string; walk: boolean; points: [number, number][]; faint?: boolean }[]): void {
    this.fill('routes', parts.map(({ color, walk, points, faint }) => ({ type: 'Feature', properties: { color, walk, seen: faint ? 0.35 : 1 }, geometry: { type: 'LineString', coordinates: points } })));
  }

  setVenues(places: Place[]): void {
    void this.loaded.then(() => this.fill('stations', places.filter((p) => p.kind === 'station').map((p) => ({ type: 'Feature', properties: { label: p.name, lon: p.x, lat: p.y }, geometry: { type: 'Point', coordinates: [p.x, p.y] } }))));
    this.venues = places.filter((p) => p.node !== undefined && p.hot !== undefined);
    void this.loaded.then(() => this.drawColumns());
  }

  /** 3D로 기울이고 건물과 놀거리 빛기둥을 세운다. */
  async tilt(on: boolean): Promise<void> {
    this.tilted = on;
    const { map } = this;
    for (const control of [map.dragRotate, map.touchPitch]) if (on) control.enable(); else control.disable();
    if (on) map.touchZoomRotate.enableRotation(); else map.touchZoomRotate.disableRotation();
    await this.loaded;
    if (map.getLayer('buildings')) map.setLayoutProperty('buildings', 'visibility', on ? 'visible' : 'none');
    map.easeTo({ pitch: on ? TILT : 0, bearing: 0, duration: calm() ? 0 : 700 });
    this.drawColumns();
  }

  /** 놀거리가 많을수록 높은 빛기둥. 화면에 보이는 곳 가운데 점수가 높은 순서로 세운다. */
  private drawColumns(): void {
    const source = this.map.getSource('columns') as GeoJSONSource | undefined;
    if (!source) return;
    const bounds = this.map.getBounds(), chosen = this.chosen;
    const same = (p: Place) => !!chosen && p.name === chosen.name && p.x === chosen.lon;
    const shown = this.tilted ? this.venues.filter((p) => same(p) || (p.hot! >= 50 && bounds.contains([p.x, p.y]))).sort((a, b) => +same(b) - +same(a) || b.hot! - a.hot!).slice(0, 70) : [];
    source.setData({
      type: 'FeatureCollection',
      features: shown.map((p) => {
        const scale = (78271.5 * Math.cos((p.y * Math.PI) / 180)) / 2 ** this.map.getZoom();
        const radius = scale * COLUMN.radius * (same(p) ? 1.35 : 1), ring = Array.from({ length: 25 }, (_, i): [number, number] => {
          const a = (i / 24) * 2 * Math.PI;
          return [p.x + (Math.cos(a) * radius) / (111320 * Math.cos((p.y * Math.PI) / 180)), p.y + (Math.sin(a) * radius) / 111320];
        });
        const color = same(p) ? '#ffffff' : p.hot! >= 85 ? '#ffb340' : p.hot! >= 65 ? '#b07f4e' : '#5b678a';
        return { type: 'Feature' as const, properties: { color, height: columnHeight(p.hot!) * scale }, geometry: { type: 'Polygon' as const, coordinates: [ring] } };
      }),
    });
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.map.remove();
  }

  /** 출발지 점을 그린다. move를 주면 점을 끌어 옮길 수 있다. */
  setStarts(people: { spot: Spot | null; color: string }[], move?: (index: number, lon: number, lat: number) => void): void {
    this.starts.forEach((m) => m.remove());
    this.starts = [];
    people.forEach(({ spot, color }, index) => {
      if (!spot) return;
      const element = document.createElement('div');
      element.className = move ? 'start movable' : 'start';
      element.style.background = color;
      element.dataset.n = String(index + 1);
      element.setAttribute('aria-label', `${spot.label} 출발지${move ? ', 끌어서 옮기기' : ''}`);
      const marker = new Marker({ element, draggable: !!move }).setLngLat([spot.lon, spot.lat]).addTo(this.map);
      if (move) marker.on('dragend', () => { const { lng, lat } = marker.getLngLat(); move(index, lng, lat); });
      this.starts.push(marker);
    });
  }

  fit(points: [number, number][], padding: Padding, maxZoom = 14): void {
    if (!points.length) return;
    const bounds = new LngLatBounds(points[0], points[0]);
    for (const p of points) bounds.extend(p);
    // 기울이면 가까운 쪽이 커져 아래로 넘치므로 위아래를 더 비운다.
    this.map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    const room = this.tilted ? { ...padding, top: padding.top + 70, bottom: padding.bottom + 20 } : padding;
    this.map.fitBounds(bounds, { padding: room, maxZoom, pitch: this.tilted ? TILT : 0, bearing: 0, duration: calm() ? 0 : 700 });
  }

  /** 빛이 퍼지는 과정을 재생한다. tick에는 지난 이동시간(분)을 넘긴다. */
  async play(found: Found, colors: string[], tick: (minutes: number) => void): Promise<void> {
    await this.loaded;
    this.clearResult();
    this.wave.show(found, colors);
    if (!calm()) {
      this.wave.rest = 0.3;
      const start = performance.now() + 500;
      await new Promise<void>((done) => {
        const step = (now: number) => {
          const t = Math.min(1, Math.max(0, (now - start) / 3600));
          this.wave.now = found.until * t;
          tick(this.wave.now);
          this.map.triggerRepaint();
          if (t < 1) this.frame = requestAnimationFrame(step);
          else done();
        };
        this.frame = requestAnimationFrame(step);
      });
      this.pulse(found.options[0]);
      // 결과 패널이 올라오기 전에 만나는 순간을 잠깐 보여준다.
      await new Promise((done) => setTimeout(done, 700));
    }
    this.wave.now = found.until * 2;
    this.wave.rest = 0.1;
    this.map.triggerRepaint();
  }

  /** 모두가 처음 만나는 순간, 그 장소에서 빛이 한 번 퍼진다. */
  private pulse(at: Option): void {
    // 지도가 마커 위치를 transform으로 정하므로 안쪽 요소를 움직인다.
    const element = document.createElement('div'), ring = element.appendChild(document.createElement('div'));
    ring.className = 'pulse';
    ring.addEventListener('animationend', () => marker.remove(), { once: true });
    const marker = new Marker({ element }).setLngLat([at.lon, at.lat]).addTo(this.map);
  }

  /** 고른 장소와 길을 보여준다. close면 장소 주변을 크게 본다. */
  showOption(option: Option, colors: string[], padding: Padding, close = false): void {
    this.chosen = option;
    this.wave.hidden = false;
    this.drawRoutes(option.routes.flatMap((parts, i) => parts.map((p) => ({ ...p, color: colors[i] }))));
    this.meeting?.remove();
    const element = document.createElement('div');
    element.className = 'meeting';
    element.textContent = option.name;
    this.meeting = new Marker({ element, anchor: 'bottom', offset: [0, this.tilted ? -columnHeight(option.hot ?? 0) * Math.sin((TILT * Math.PI) / 180) - 8 : -6] }).setLngLat([option.lon, option.lat]).addTo(this.map);
    this.drawColumns();
    if (close) this.map.easeTo({ center: [option.lon, option.lat], zoom: 15.6, pitch: this.tilted ? TILT : 0, bearing: this.tilted ? -20 : 0, padding, duration: calm() ? 0 : 900 });
    else this.fit([[option.lon, option.lat], ...option.routes.flat().flatMap((p) => p.points)], padding);
  }

  clearResult(): void {
    cancelAnimationFrame(this.frame);
    this.wave.clear();
    this.meeting?.remove();
    this.meeting = null;
    this.chosen = null;
    this.drawColumns();
    this.wave.hidden = false;
    this.drawRoutes([]);
  }
}
