import { AttributionControl, LngLatBounds, Map as GlMap, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import mapWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Found, Option, Spot } from './protocol';
import { WaveLayer } from './wave';

setWorkerUrl(mapWorker);

export interface Padding { top: number; bottom: number; left: number; right: number }

const NIGHT = '#101d33';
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
      else if (layer.type === 'fill') layer.paint = { 'fill-color': water ? '#0a1426' : '#13223b', 'fill-opacity': water ? 1 : 0.5 };
      else if (layer.type === 'line') layer.paint = { ...layer.paint, 'line-color': water ? '#0a1426' : layer.id.includes('boundary') ? '#33496b' : '#22344f' };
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

/** 지도와 그 위의 모든 표시를 맡는다. */
export class Scene {
  readonly map: GlMap;
  private readonly wave = new WaveLayer();
  private readonly loaded: Promise<void>;
  private starts: Marker[] = [];
  private meeting: Marker | null = null;
  private frame = 0;

  private constructor(container: HTMLElement, style: StyleSpecification) {
    this.map = new GlMap({ container, style, center: [127.4, 36.6], zoom: 6.3, minZoom: 5, maxPitch: 0, dragRotate: false, attributionControl: false, maxBounds: [[121, 31], [134, 41]] });
    this.map.addControl(new AttributionControl({ compact: true, customAttribution: style === EMPTY ? '© OpenStreetMap contributors' : undefined }), 'top-left');
    this.map.touchZoomRotate.disableRotation();
    this.loaded = new Promise((done) => this.map.once('load', () => {
      this.map.addLayer(this.wave);
      this.map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
      this.map.addLayer({ id: 'routes-edge', type: 'line', source: 'routes', layout, paint: { 'line-color': NIGHT, 'line-width': 9 } });
      this.map.addLayer({ id: 'routes', type: 'line', source: 'routes', filter: ['!', ['get', 'walk']], layout, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
      this.map.addLayer({ id: 'routes-walk', type: 'line', source: 'routes', filter: ['get', 'walk'], layout, paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-dasharray': [0.1, 2] } });
      done();
    }));
  }

  static async create(container: HTMLElement): Promise<Scene> {
    return new Scene(container, await loadStyle());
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
    this.map.fitBounds(bounds, { padding, maxZoom: 14, duration: calm() ? 0 : 700 });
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

  showOption(option: Option, colors: string[], padding: Padding): void {
    (this.map.getSource('routes') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: option.routes.flatMap((parts, i) => parts.map(({ points, walk }) => ({ type: 'Feature' as const, properties: { color: colors[i], walk }, geometry: { type: 'LineString' as const, coordinates: points } }))),
    });
    this.meeting?.remove();
    const element = document.createElement('div');
    element.className = 'meeting';
    element.textContent = option.name;
    this.meeting = new Marker({ element, anchor: 'bottom' }).setLngLat([option.lon, option.lat]).addTo(this.map);
    this.fit([[option.lon, option.lat], ...option.routes.flat().flatMap((p) => p.points)], padding);
  }

  clearResult(): void {
    cancelAnimationFrame(this.frame);
    this.wave.clear();
    this.meeting?.remove();
    this.meeting = null;
    (this.map.getSource('routes') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] });
  }
}
