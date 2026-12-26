import { AttributionControl, LngLatBounds, Map as GlMap, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import mapWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Place } from '@sairo/engine';
import type { Found, Option, Spot } from './protocol';
import { WaveLayer } from './wave';

setWorkerUrl(mapWorker);

export interface Padding { top: number; bottom: number; left: number; right: number }

const NIGHT = '#0e1626';
const TILT = 56;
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
      this.map.addLayer(this.wave);
      this.map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
      this.map.addLayer({ id: 'routes-edge', type: 'line', source: 'routes', layout, paint: { 'line-color': NIGHT, 'line-width': 9 } });
      this.map.addLayer({ id: 'routes', type: 'line', source: 'routes', filter: ['!', ['get', 'walk']], layout, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
      this.map.addLayer({ id: 'routes-walk', type: 'line', source: 'routes', filter: ['get', 'walk'], layout, paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-dasharray': [0.1, 2] } });
      this.map.addSource('columns', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      this.map.addLayer({
        id: 'columns', type: 'fill-extrusion', source: 'columns',
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': 0.75, 'fill-extrusion-vertical-gradient': false },
      });
      this.map.on('moveend', () => this.drawColumns());
      done();
    }));
  }

  static async create(container: HTMLElement): Promise<Scene> {
    return new Scene(container, await loadStyle());
  }

  setVenues(places: Place[]): void {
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
      element.setAttribute('aria-label', `${spot.label} 출발지${move ? ', 끌어서 옮기기' : ''}`);
      const marker = new Marker({ element, draggable: !!move }).setLngLat([spot.lon, spot.lat]).addTo(this.map);
      if (move) marker.on('dragend', () => { const { lng, lat } = marker.getLngLat(); move(index, lng, lat); });
      this.starts.push(marker);
    });
  }

  fit(points: [number, number][], padding: Padding): void {
    if (!points.length) return;
    const bounds = new LngLatBounds(points[0], points[0]);
    for (const p of points) bounds.extend(p);
    // 기울이면 가까운 쪽이 커져 아래로 넘치므로 위아래를 더 비운다.
    this.map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    const room = this.tilted ? { ...padding, top: padding.top + 70, bottom: padding.bottom + 20 } : padding;
    this.map.fitBounds(bounds, { padding: room, maxZoom: 14, pitch: this.tilted ? TILT : 0, bearing: 0, duration: calm() ? 0 : 700 });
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
    (this.map.getSource('routes') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: option.routes.flatMap((parts, i) => parts.map(({ points, walk }) => ({ type: 'Feature' as const, properties: { color: colors[i], walk }, geometry: { type: 'LineString' as const, coordinates: points } }))),
    });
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
    (this.map.getSource('routes') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] });
  }
}
