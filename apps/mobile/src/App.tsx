import type { Goal, Place } from '@sairo/engine';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { cat } from './cat';
import { Guide } from './Guide';
import { Hello } from './Hello';
import { Icon, type IconName } from './Icon';
import { feeFor, loadParking, lotsNear, opening, today, won, type Lot } from './parking';
import { Help, Note, SettingsPage } from './Pages';
import { distance, duration, fun, hotNear, kakaoMap, kakaoWay, locate, naverReviews, near, region } from './places';
import type { AddressRequest, Found, Mode, NameRequest, Problem, Rails, Reply, Request, Spot, Travel, WayRequest, Ways } from './protocol';
import { loadSaved, loadSettings, removeSpot, saveSettings, saveSpot } from './saved';
import { CATEGORY, Scene, type Category, type Padding, type Seen } from './scene';
import { LineTag, Rides } from './Rides';
import { Search } from './Search';
import { COLORS, ground, tone, type Theme } from './theme';

const REASON = { best: '추천', lively: '놀거리 많음', next: '' };
const MODE: Record<Travel, string> = { transit: '대중교통', car: '자동차', walk: '걷기' };
const GOALS: Record<Goal, { label: string; text: string }> = {
  fair: { label: '공평하게', text: '가장 오래 걸리는 사람의 시간을 줄여요.' },
  quick: { label: '빠르게', text: '모두의 이동시간을 합쳐서 줄여요. 한 사람은 더 걸릴 수 있어요.' },
};
/** 기기의 어두운 모드 */
const NIGHT = matchMedia('(prefers-color-scheme: dark)');
const watchNight = (changed: () => void) => { NIGHT.addEventListener('change', changed); return () => NIGHT.removeEventListener('change', changed); };

type View = 'edit' | 'search' | 'pick' | 'playing' | 'result' | 'place' | 'way' | 'guide' | 'parking' | 'near' | 'measure' | 'settings' | 'help';
/** 지도 위에 검색창과 단추를 띄우는 화면 */
const OPEN: View[] = ['edit', 'result', 'place', 'way', 'parking', 'near'];
/** 검색하거나 지도에서 고른 곳을 어디에 쓸지 */
type Aim = 'start' | 'from' | 'to' | 'look';
interface Person { color: string; /** 붙이지 않으면 빈 글자 */ name: string; spot: Spot | null; mode: Mode }
/** 이름이 없으면 출발지로 부른다. */
const called = (p: Person) => p.name.trim() || p.spot?.label || '';
type Answer<T> = Extract<Reply, { hits: unknown }> & { type: T };
interface Route { from: Spot | null; to: Spot | null; color: string }
const phone = () => innerWidth < 800;

export function App() {
  const [view, setView] = useState<View>('edit');
  const [people, setPeople] = useState<Person[]>(COLORS.slice(0, 2).map((color) => ({ color, name: '', spot: null, mode: 'transit' })));
  const [active, setActive] = useState(0);
  const [aim, setAim] = useState<Aim>('start');
  const [goal, setGoal] = useState<Goal>('fair');
  const [settings, setSettings] = useState(loadSettings);
  const [three, setThree] = useState(false);
  const [close, setClose] = useState(false);
  const [low, setLow] = useState(false);
  const [tools, setTools] = useState(false);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [broken, setBroken] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [option, setOption] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [message, setMessage] = useState('');
  const [toast, setToast] = useState('');
  const [saved, setSaved] = useState(loadSaved);
  const [place, setPlace] = useState<Seen & { zoom?: number } | null>(null);
  const [route, setRoute] = useState<Route>({ from: null, to: null, color: COLORS[1] });
  const [travel, setTravel] = useState<Travel>('transit');
  const [ways, setWays] = useState<Ways | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [shops, setShops] = useState<(Seen & { meters: number })[]>([]);
  /** 주차장을 찾은 곳과 그 주변 주차장. 읽는 중이면 null, 읽지 못하면 'failed' */
  const [lots, setLots] = useState<(Lot & { meters: number })[] | 'failed' | null>(null);
  /** 나라 전체의 주차장. 지도에 모두 보기를 켰을 때 읽는다 */
  const [allLots, setAllLots] = useState<Lot[] | null>(null);
  const [stay, setStay] = useState(120);
  const [lot, setLot] = useState(-1);
  const [ruler, setRuler] = useState<[number, number][]>([]);
  const mapBox = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null);
  const scene = useRef<Scene | null>(null), worker = useRef<Worker | null>(null), request = useRef(0), wayRequest = useRef(0);
  const [scened, setScened] = useState(false), [painted, setPainted] = useState(false), [hello, setHello] = useState(true);
  const colors = people.map((p) => p.color);
  const night = useSyncExternalStore(watchNight, () => NIGHT.matches), theme: Theme = settings.theme === 'system' ? (night ? 'dark' : 'light') : settings.theme;
  /** 뒤로 가면 돌아갈 화면들. 브라우저 기록마다 몇 번째 화면인지 적어 두어, 여러 칸을 한 번에 돌아가도 어긋나지 않는다. */
  const stack = useRef<{ view: View; low: boolean }[]>([]);
  /** 출발지가 모두 보이게 지도를 다시 맞출지. 사람이 지도를 움직인 뒤에는 그대로 둔다. */
  const refit = useRef(false);

  useEffect(() => {
    let gone = false;
    void Scene.create(mapBox.current!, theme, settings.contrast).then((s) => {
      if (gone) s.destroy();
      else { scene.current = s; setScened(true); void s.painted.then(() => setPainted(true)); }
    });
    const w = (worker.current = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }));
    w.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
      if (data.type === 'ready') { setPlaces(data.places); rails.current = data.rails; }
      if (data.type === 'failed') setBroken(true);
      if (data.type === 'ways' && data.id === wayRequest.current) setWays(data.ways);
    });
    // 안드로이드 뒤로 가기는 앱을 끄지 않고 앞 화면으로 간다.
    const back = (e: PopStateEvent) => {
      const depth = Number(e.state?.depth) || 0;
      // 앞으로 가기로는 떠난 화면을 되살릴 수 없으므로 제자리로 돌아온다.
      if (depth > stack.current.length) return history.go(stack.current.length - depth);
      if (depth === stack.current.length) return;
      const to = stack.current[depth];
      stack.current = stack.current.slice(0, depth);
      if (to.view === 'edit') {
        request.current++;
        scene.current?.clearResult();
      }
      if (to.view !== 'near') setCategory(null);
      setTools(false);
      setLow(to.low);
      setView(to.view);
    };
    history.replaceState({ depth: 0 }, '');
    addEventListener('popstate', back);
    return () => {
      gone = true;
      w.terminate();
      scene.current?.destroy();
      removeEventListener('popstate', back);
    };
  }, []);
  const rails = useRef<Rails>({ lines: [], stops: [] });
  const asked = useRef(0);
  /** 작업자에게 주소나 이름을 물어본다. */
  const ask = <T extends 'addresses' | 'names'>(type: T, body: { address: string } | Omit<NameRequest, 'id'>) => new Promise<Answer<T>['hits']>((done) => {
    const w = worker.current!, id = ++asked.current;
    const listen = ({ data }: MessageEvent<Reply>) => {
      if (data.type !== type || (data as Answer<T>).id !== id) return;
      w.removeEventListener('message', listen);
      done((data as Answer<T>).hits as never);
    };
    w.addEventListener('message', listen);
    w.postMessage({ ...body, id } satisfies AddressRequest | NameRequest);
  });
  const address = (text: string) => ask('addresses', { address: text });
  /** 이름이 같은 곳이 여럿이면 보고 있는 지도에서 가까운 곳을 앞에 둔다. */
  const named = (name: string) => {
    const map = scene.current?.map, c = map && map.getZoom() > 8 ? map.getCenter() : null;
    return ask('names', { name, near: c && { lon: c.lng, lat: c.lat } });
  };

  const open = (next: View) => {
    stack.current.push({ view, low });
    history.pushState({ depth: stack.current.length }, '');
    setMessage('');
    setTools(false);
    setLow(false);
    setClose(false);
    setView(next);
  };
  const goHome = () => {
    refit.current = true;
    if (stack.current.length) history.go(-stack.current.length);
  };
  const padding = (): Padding => {
    if (!phone()) return { top: 140, right: 80, left: 440, bottom: 60 };
    const top = view === 'edit' ? 100 : 130;
    return { top, right: 60, left: 50, bottom: Math.min(innerHeight - top - 70, (panel.current?.offsetHeight || 340) + 40) };
  };
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const search = (next: Aim) => { setAim(next); open('search'); };
  const choose = (spot: Spot) => {
    if (aim === 'look') {
      setPlace({ ...spot, kind: '', zoom: 15.5 });
      setView('place');
      return;
    }
    if (aim === 'start') {
      setPeople(people.map((p, i) => (i === active ? { ...p, spot } : p)));
      refit.current = true;
    } else setRoute({ ...route, [aim]: spot });
    // 지도에서 골랐으면 검색 화면까지 두 칸 돌아간다.
    history.go(view === 'pick' ? -2 : -1);
  };

  /** 지도에서 고를 때는 정확히 맞출 수 있게 크게 확대한다. */
  const pick = () => {
    const map = scene.current!.map, spot = aim === 'start' ? people[active].spot : null, center = spot ? { lng: spot.lon, lat: spot.lat } : map.getCenter();
    map.jumpTo({ center, zoom: Math.max(map.getZoom(), 16.5), padding: { top: 0, bottom: 0, left: 0, right: 0 } });
    setName('');
    open('pick');
  };
  const [name, setName] = useState('');
  const pickHere = () => {
    const c = scene.current!.map.getCenter(), label = name.trim();
    const spot = { lon: c.lng, lat: c.lat, label: label || near(places!, c.lng, c.lat) };
    if (label) setSaved(saveSpot(spot));
    choose(spot);
  };

  const find = () => {
    const w = worker.current!, id = ++request.current;
    open('playing');
    setMinutes(0);
    const listen = ({ data }: MessageEvent<Reply>) => {
      if ((data.type !== 'found' && data.type !== 'problem') || data.id !== id) return;
      w.removeEventListener('message', listen);
      if (id !== request.current) return;
      if (data.type === 'problem') {
        setMessage(explain(data.problem, people));
        history.back();
        return;
      }
      setFound(data.found);
      setOption(0);
      const left = phone() ? 50 : 120;
      // 만나는 곳도 화면 안에 있어야 빛이 만나는 순간이 보인다.
      const best = data.found.options[0];
      scene.current?.fit([...people.map((p): [number, number] => [p.spot!.lon, p.spot!.lat]), [best.lon, best.lat]], { top: 110, bottom: 190, left, right: left });
      void scene.current?.play(data.found, colors, (m) => id === request.current && setMinutes(m)).then(() => id === request.current && setView('result'));
    };
    w.addEventListener('message', listen);
    refit.current = true;
    w.postMessage({ id, goal, lively: settings.lively, spots: people.map((p) => ({ ...p.spot!, mode: p.mode })) } satisfies Request);
  };
  useEffect(() => {
    if (!scened || !places) return;
    scene.current?.setVenues(places);
    scene.current?.setRails(rails.current);
  }, [scened, places]);
  useEffect(() => { if (scened) scene.current?.showRails(settings.rails); }, [scened, settings.rails]);
  useEffect(() => {
    if (!settings.parking || allLots) return;
    loadParking().then(setAllLots, () => { setToast('주차장 자료를 읽지 못했어요'); change({ ...settings, parking: false }); });
  }, [settings.parking]);
  // 가까운 주차장 목록을 볼 때와 거리를 잴 때는 겹치지 않게 치운다.
  const lotsShown = settings.parking && view !== 'parking' && view !== 'measure' ? allLots : null;
  useEffect(() => { if (scened) scene.current?.showLots(lotsShown && lotsShown.map((l) => ({ label: l.label, lon: l.lon, lat: l.lat, fee: won(feeFor(l, 120)) }))); }, [scened, lotsShown]);
  useEffect(() => { if (scened) scene.current?.setSaved(saved); }, [scened, saved]);
  useEffect(() => { if (scened) scene.current?.setRuler(view === 'measure' ? ruler : []); }, [scened, view, ruler]);
  useLayoutEffect(() => { document.documentElement.classList.toggle('contrast', settings.contrast); }, [settings.contrast]);
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ground(theme, settings.contrast).land);
    if (Capacitor.isNativePlatform()) void SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
  }, [theme, settings.contrast]);
  useEffect(() => { if (scened) scene.current?.setTheme(theme, settings.contrast); }, [scened, theme, settings.contrast]);
  const change = (next: typeof settings) => { saveSettings(next); setSettings(next); };
  const tilt = () => {
    void scene.current?.tilt(!three);
    // 폰에서는 시트를 접어 3D 지도를 볼 자리를 낸다.
    if (view === 'result' && phone()) setLow(!three);
    setThree(!three);
  };

  const showPlace = (seen: Seen & { zoom?: number }) => {
    setPlace(seen);
    if (view !== 'place') open('place');
  };
  // 지도에 등록한 함수가 언제나 지금 화면의 상태를 보게 한다.
  useEffect(() => {
    const s = scene.current;
    if (!s || !places) return;
    const measure = (lon: number, lat: number) => setRuler([...ruler, [lon, lat]]);
    s.onHold = (lon, lat) => {
      if (view === 'measure') measure(lon, lat);
      else if (view === 'pick') s.map.easeTo({ center: [lon, lat] });
      else if (OPEN.includes(view)) showPlace({ label: near(places, lon, lat), lon, lat, kind: '고른 위치' });
    };
    s.onTap = (lon, lat, seen) => {
      if (view === 'measure') measure(lon, lat);
      else if (!OPEN.includes(view)) return;
      else if (tools) setTools(false);
      else if (seen && view === 'parking' && seen.kind === '주차장' && Array.isArray(lots)) { setLow(false); setLot(lots.findIndex((l) => l.label === seen.label && sameSpot(l, seen))); }
      else if (seen) showPlace(seen);
      else if (phone() && (view === 'edit' || view === 'result' || view === 'near')) setLow(true);
    };
    s.onRest = view === 'near' && category ? () => setShops(s.shops(category)) : undefined;
  });

  // 입력 화면에서는 출발지 점을 끌어 옮길 수 있다.
  useEffect(() => scene.current?.setStarts(people, view === 'edit' && places ? (index, lon, lat) => {
    setPeople((now) => now.map((p, i) => (i === index ? { ...p, spot: { lon, lat, label: near(places, lon, lat) } } : p)));
  } : undefined), [people, view, places, scened]);
  // 패널 높이가 정해진 뒤에 맞춰야 출발지가 가려지지 않는다.
  useEffect(() => {
    if (view !== 'edit' || !refit.current) return;
    refit.current = false;
    scene.current?.fit(people.flatMap((p) => (p.spot ? [[p.spot.lon, p.spot.lat] as [number, number]] : [])), padding());
  }, [view, people]);
  useEffect(() => {
    if (view === 'result' && found) scene.current?.showOption(found.options[option], colors, padding(), close);
  }, [view, option, found, three, close, low]);
  useEffect(() => {
    if (view !== 'place' || !place) return scene.current?.setPin(null);
    scene.current?.setPin(place);
    scene.current?.look(place, padding(), place.zoom);
  }, [view, place]);

  const startWay = (to: Spot, person?: Person) => {
    const from = person ?? people.find((p) => p.spot);
    setRoute({ from: from?.spot ?? null, to, color: from?.color ?? COLORS[1] });
    setTravel(from?.mode ?? 'transit');
    open('way');
  };
  useEffect(() => {
    setWays(null);
    if (!route.from || !route.to) return;
    worker.current?.postMessage({ id: ++wayRequest.current, from: route.from, to: route.to } satisfies WayRequest);
  }, [route]);
  const way = ways?.[travel];
  useEffect(() => {
    if (view !== 'way') return;
    if (way) scene.current?.showWay(way, route.color, padding());
    else scene.current?.hideResult();
  }, [view, way, low]);

  // 차로 가는 사람이 있을 때만 주차장을 읽는다.
  const parkAt = view === 'way' ? (travel === 'car' ? route.to : null) : view === 'result' && people.some((p) => p.mode === 'car') ? found?.options[option] ?? null : null;
  const parkKey = parkAt && `${parkAt.lon},${parkAt.lat}`, parked = useRef<{ lon: number; lat: number; label: string } | null>(null);
  useEffect(() => {
    if (!parkAt) return;
    let old = false;
    parked.current = { lon: parkAt.lon, lat: parkAt.lat, label: 'name' in parkAt ? parkAt.name : parkAt.label };
    setLots(null);
    setLot(-1);
    loadParking().then((all) => { if (!old) setLots(lotsNear(all, parkAt)); }, () => { if (!old) setLots('failed'); });
    return () => { old = true; };
  }, [parkKey]);
  useEffect(() => {
    if (!scened) return;
    const list = view === 'parking' && Array.isArray(lots) ? lots : [];
    scene.current?.setParking(list.map((l) => ({ label: l.label, lon: l.lon, lat: l.lat, fee: won(feeFor(l, stay)) })));
  }, [scened, view, lots, stay]);
  useEffect(() => {
    if (view !== 'parking') return;
    const list = Array.isArray(lots) ? lots : [], at = parked.current;
    if (list[lot]) scene.current?.look(list[lot], padding(), 16.5);
    else if (at) scene.current?.fit([at, ...list.slice(0, 5)].map((l) => [l.lon, l.lat]), padding(), 16);
  }, [view, lot]);

  const showNear = (next: Category) => {
    if (view === 'near' && next === category) return history.back();
    setCategory(next);
    setShops([]);
    if (view === 'near') return;
    const at = view === 'result' && found ? found.options[option] : view === 'place' ? place : null;
    open('near');
    const c = scene.current!.map.getCenter();
    nearAt.current = at ?? { lon: c.lng, lat: c.lat };
  };
  const nearAt = useRef<{ lon: number; lat: number } | null>(null);
  useEffect(() => { if (scened) scene.current?.showCategory(category); }, [scened, category]);
  useEffect(() => {
    if (view !== 'near') return;
    if (nearAt.current) scene.current?.look(nearAt.current, padding(), 15.6);
    nearAt.current = null;
  }, [view]);

  const startHere = (spot: Spot) => {
    const empty = people.findIndex((p) => !p.spot), full = empty < 0 && people.length === COLORS.length;
    const index = empty >= 0 ? empty : full ? active : people.length;
    const { label, lon, lat } = spot, next = { label, lon, lat };
    setPeople(index === people.length ? [...people, { color: COLORS.find((c) => !colors.includes(c))!, name: '', spot: next, mode: 'transit' }] : people.map((p, i) => (i === index ? { ...p, spot: next } : p)));
    setToast(`${label}에서 출발하는 것으로 넣었어요`);
    goHome();
  };
  const toggleSaved = (spot: Spot) => {
    const same = saved.find((s) => sameSpot(s, spot));
    if (same) { setSaved(removeSpot(same.label)); setToast('저장한 장소에서 뺐어요'); return; }
    // 체인점처럼 이름이 같은 다른 곳을 덮어쓰지 않는다.
    let label = spot.label;
    for (let n = 2; saved.some((s) => s.label === label); n++) label = `${spot.label} ${n}`;
    setSaved(saveSpot({ label, lon: spot.lon, lat: spot.lat }));
    setToast('저장했어요');
  };
  const share = async (title: string, spot: Spot) => {
    const url = kakaoMap(spot);
    try {
      if (navigator.share) return await navigator.share({ title, text: title, url });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(`${title}\n${url}`);
      setToast('링크를 복사했어요');
    } catch {
      setToast('링크를 복사하지 못했어요');
    }
  };
  const goToMe = () => {
    setToast('현재 위치를 찾는 중이에요');
    locate((lon, lat) => {
      setToast('');
      scene.current?.setMe(lon, lat);
      scene.current?.look({ lon, lat }, padding(), 15);
    }, setToast);
  };

  const sheet = useSheet(panel, low, setLow, view);
  const choice = found?.options[option], choiceSpot = choice && { label: choice.name, lon: choice.lon, lat: choice.lat };
  const ready = !!places && people.every((p) => p.spot);
  const review = (spot: Spot, kind: string) => naverReviews(kind === '고른 위치' || !kind || kind === '지하철역' ? `${spot.label.replace(/ 근처$/, '')} 맛집` : `${region(places!, { x: spot.lon, y: spot.lat })} ${spot.label}`.trim());
  const chips = OPEN.includes(view) && !(view === 'edit' && !low && phone());
  const placeLot = view === 'place' && place?.kind === '주차장' ? (allLots ?? (Array.isArray(lots) ? lots : [])).find((l) => l.label === place.label && sameSpot(l, place)) : undefined;
  const around = place && places ? hotNear(places, place.lon, place.lat) : null;
  const driving = (
    <button className="group park" disabled={!Array.isArray(lots) || !lots.length} onClick={() => open('parking')}>
      <Icon name="parking" />
      <span>주차장{Array.isArray(lots) && lots.length > 0 ? ` ${lots.length}곳` : ''}<small>{parkingNote(lots)}</small></span>
      {Array.isArray(lots) && lots.length > 0 && <Icon name="next" />}
    </button>
  );
  const goers = people.filter((p) => p.spot);
  const grip = (title: string, detail?: ReactNode, closable = false) => (
    <div className="grip" {...sheet}>
      <button className="grabber" aria-label={low ? '펼치기' : '접기'} aria-expanded={!low} onClick={() => setLow(!low)} />
      <header>
        <div><h1>{title}</h1>{detail}</div>
        {closable && <button className="round" aria-label="닫기" onClick={() => history.back()}><Icon name="close" /></button>}
      </header>
    </div>
  );

  return (
    <>
      {hello && <Hello ready={painted} gone={() => setHello(false)} />}
      <div className={`stage${chips ? ' chipped' : ''}${OPEN.includes(view) ? '' : ' bare'}${view === 'measure' ? ' measuring' : ''}`}><div ref={mapBox} className="map" /></div>
      {view === 'playing' && (
        <div className="clock">
          <span className="cat" dangerouslySetInnerHTML={{ __html: cat('look') }} />
          <strong>{duration(minutes)}</strong>
          <span>동시에 출발했을 때</span>
          <button onClick={() => history.back()}>그만 찾기</button>
        </div>
      )}
      {OPEN.includes(view) && scened && (
        <>
          <div className="top">
            <div className="bar">
              <button className="find" disabled={!places} onClick={() => search('look')}><Icon name="search" />장소 검색</button>
              <button className="round" aria-label="설정" onClick={() => open('settings')}><Icon name="settings" /></button>
            </div>
            {chips && (
              <div className="chips" role="group" aria-label="주변 보기">
                {(Object.keys(CATEGORY) as Category[]).map((c) => (
                  <button key={c} aria-pressed={category === c} onClick={() => showNear(c)}><i style={{ background: CATEGORY[c].color[theme] }} />{CATEGORY[c].label}</button>
                ))}
              </div>
            )}
          </div>
          <div className="controls">
            <button aria-pressed={three} aria-label="3D 지도" onClick={tilt}>{three ? '2D' : '3D'}</button>
            <button aria-label="현재 위치로 이동" onClick={goToMe}><Icon name="locate" /></button>
            <button aria-expanded={tools} aria-label="지도 도구" onClick={() => setTools(!tools)}><Icon name="layers" /></button>
          </div>
          {view === 'result' && (
            <div className="controls beside">
              <button aria-pressed={close} aria-label="장소 가까이 보기" onClick={() => setClose(!close)}><Icon name={close ? 'route' : 'zoom'} /></button>
            </div>
          )}
          {tools && (
            <div className="menu">
              <button aria-pressed={settings.rails} onClick={() => { change({ ...settings, rails: !settings.rails }); setTools(false); }}><Icon name="transit" />지하철 노선{settings.rails && <Icon name="check" />}</button>
              <button aria-pressed={settings.parking} onClick={() => { if (!settings.parking) setToast('요금은 2시간 기준이에요'); change({ ...settings, parking: !settings.parking }); setTools(false); }}><Icon name="parking" />주차장{settings.parking && <Icon name="check" />}</button>
              <button onClick={() => { setRuler([]); open('measure'); }}><Icon name="ruler" />거리 재기</button>
            </div>
          )}
        </>
      )}
      {view === 'pick' && <div className="aim" style={{ background: tone(aim === 'start' ? people[active].color : route.color, theme) }} />}
      {toast && <p className="toast" role="status">{toast}</p>}

      <main ref={panel} className={`panel ${view}${low ? ' low' : ''}`} hidden={['search', 'playing', 'settings', 'help'].includes(view)}>
        {view === 'edit' && (
          <>
            {grip('어디서 출발하나요?', low && <p>{goers.map(called).join(', ') || '지도를 길게 눌러 출발지를 고를 수 있어요'}</p>)}
            {!low && !hello && <div className="host" dangerouslySetInnerHTML={{ __html: cat(people.every((p) => p.spot) ? 'glad' : 'peek') }} />}
            {!low && (
              <>
                <div className="group">
                  <ul className="people">
                    {people.map((p, i) => (
                      <li key={p.color}>
                        <button className="where" disabled={!places} onClick={() => { setActive(i); search('start'); }}>
                          <i data-n={i + 1} style={{ background: tone(p.color, theme) }} />
                          <span className={p.spot || p.name.trim() ? '' : 'empty'}>{p.name.trim() || p.spot?.label || '출발지 입력'}{p.name.trim() && <small>{p.spot?.label ?? '출발지 입력'}</small>}</span>
                        </button>
                        <button className="mode" aria-label={`이동수단 ${MODE[p.mode]}, 눌러서 바꾸기`} onClick={() => setPeople(people.map((q, j) => (j === i ? { ...q, mode: q.mode === 'car' ? 'transit' : 'car' } : q)))}><Icon name={p.mode} />{MODE[p.mode]}</button>
                        {people.length > 2 && (
                          <button className="remove" aria-label={`${called(p) || '빈 출발지'} 빼기`} onClick={() => setPeople(people.filter((_, j) => j !== i))}><Icon name="minus" /></button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {people.length < COLORS.length && (
                    <button className="add" onClick={() => setPeople([...people, { color: COLORS.find((c) => !colors.includes(c))!, name: '', spot: null, mode: 'transit' }])}><Icon name="plus" />사람 추가</button>
                  )}
                </div>
                <div className="choice">
                  <fieldset className="segments">
                    <legend>찾는 기준</legend>
                    {(Object.keys(GOALS) as Goal[]).map((value) => (
                      <label key={value}>
                        <input type="radio" name="goal" checked={goal === value} onChange={() => setGoal(value)} aria-describedby="goal-text" />
                        <span>{GOALS[value].label}</span>
                      </label>
                    ))}
                  </fieldset>
                  <p className="note" id="goal-text">{GOALS[goal].text}</p>
                </div>
                <button className="why" onClick={() => open('help')}>
                  {settings.lively
                    ? <span>놀거리 많은 곳을 먼저 추천해요<small>놀거리는 밥집, 카페, 술집, 옷 가게예요</small></span>
                    : <span>이동시간만 보고 추천해요<small>설정에서 놀거리 추천을 껐어요</small></span>}
                  <Icon name="info" />
                </button>
              </>
            )}
            {(message || broken) && <Note pose="lost" role="alert">{broken ? '도로 데이터를 읽지 못했어요. 앱을 다시 열어 주세요.' : message}</Note>}
            {(!low || ready) && <button className="primary" disabled={!ready} onClick={find}>{places || broken ? '중간지점 찾기' : '전국 도로 불러오는 중'}</button>}
          </>
        )}
        {view === 'pick' && (
          <>
            <header>
              <div><h1>지도를 움직여 위치를 맞추세요</h1></div>
              <button className="round" aria-label="닫기" onClick={() => history.back()}><Icon name="close" /></button>
            </header>
            <label className="field">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="이름을 붙이면 저장돼요 (예: 우리 집)" aria-label="이 위치를 저장할 이름" enterKeyHint="done" />
            </label>
            <button className="primary" onClick={pickHere}>{aim === 'start' ? (name.trim() ? '저장하고 여기서 출발' : '여기서 출발') : name.trim() ? '저장하고 이 위치 쓰기' : '이 위치 쓰기'}</button>
          </>
        )}
        {view === 'place' && place && places && (
          <>
            {grip(place.label, <p>{[place.kind, region(places, { x: place.lon, y: place.lat, name: place.label }), around && fun(around.hot!)].filter(Boolean).join(', ')}</p>, true)}
            {!low && (
              <>
                <button className="primary" onClick={() => startHere(place)}>여기서 출발</button>
                <div className="tiles">
                  <Tile icon="route" label="길찾기" act={() => startWay(place)} />
                  <Tile icon="star" label={saved.some((s) => sameSpot(s, place)) ? '저장됨' : '저장'} on={saved.some((s) => sameSpot(s, place))} act={() => toggleSaved(place)} />
                  <Tile icon="share" label="공유" act={() => void share(place.label, place)} />
                  {settings.reviews && place.kind !== '주차장' && <Tile icon="review" label="리뷰" name="네이버 리뷰" href={review(place, place.kind)} />}
                  <Tile icon="map" label="카카오맵" href={kakaoMap(place)} />
                </div>
                {placeLot && <div className="group"><LotInfo lot={placeLot} full /></div>}
              </>
            )}
          </>
        )}
        {view === 'way' && (
          <>
            {grip('길찾기', low && way ? <p>{MODE[travel]} {duration(way.minutes)}</p> : undefined, true)}
            {!low && (
              <>
                {choiceSpot && route.to && sameSpot(route.to, choiceSpot) && goers.length > 1 && (
                  <div className="whose" role="group" aria-label="누구의 길인지">
                    {goers.map((p) => (
                      <button key={p.color} aria-pressed={p.color === route.color} onClick={() => { setRoute({ from: p.spot, to: route.to, color: p.color }); setTravel(p.mode); }}><i style={{ background: tone(p.color, theme) }} />{called(p)}</button>
                    ))}
                  </div>
                )}
                <div className="group ends">
                  <div>
                    <button onClick={() => search('from')}><small>출발</small><span className={route.from ? '' : 'empty'}>{route.from?.label ?? '출발지 입력'}</span></button>
                    <button onClick={() => search('to')}><small>도착</small><span className={route.to ? '' : 'empty'}>{route.to?.label ?? '도착지 입력'}</span></button>
                  </div>
                  <button className="swap" aria-label="출발과 도착 바꾸기" onClick={() => setRoute({ ...route, from: route.to, to: route.from })}><Icon name="swap" /></button>
                </div>
                <fieldset className="segments tall">
                  <legend>이동수단</legend>
                  {(['transit', 'car', 'walk'] as const).map((m) => (
                    <label key={m}>
                      <input type="radio" name="travel" checked={travel === m} onChange={() => setTravel(m)} />
                      <span>{MODE[m]}<small>{ways ? (ways[m] ? duration(ways[m].minutes) : '길 없음') : route.from && route.to ? '찾는 중' : '-'}</small></span>
                    </label>
                  ))}
                </fieldset>
                {way && travel === 'transit' && (
                  <ol className="group steps">
                    {way.legs.map((l, i) => (
                      <li key={i}><Icon name={l.kind === 'walk' ? 'walk' : 'transit'} /><span>{l.kind === 'walk' ? `${l.to}까지 걷기` : <><LineTag line={l.kind === 'bus' ? `${l.line}번` : l.line} /> 타고 {l.to}</>}{l.kind !== 'walk' && <small>{l.from}에서 타요{l.stops.length > 2 && l.kind !== 'train' ? `, ${l.stops.length - 1}개 ${l.kind === 'bus' ? '정류장' : '역'} 이동` : ''}</small>}</span><b>{duration(l.minutes)}</b></li>
                    ))}
                  </ol>
                )}
                {way && travel !== 'transit' && <p className="note">{distance(way.meters)}예요. {travel === 'car' ? '평일 낮 평균으로 추정한 시간이에요.' : '큰길을 따라 걷는 길이라 골목보다 돌아갈 수 있어요.'}</p>}
                {way && travel === 'transit' && way.legs.some((l) => l.kind === 'train' || l.kind === 'coach') && <p className="note">열차와 시외버스 시간은 평균으로 짐작한 값이에요. 출발 시각은 예매 앱에서 확인해 주세요.</p>}
                {way && travel === 'car' && driving}
                {way && travel === 'transit' && <button className="primary" onClick={() => open('guide')}>길 안내 시작</button>}
                {ways && !way && <Note pose="lost">{travel === 'walk' ? '걸어가기에는 너무 멀거나 이어진 길이 없어요.' : travel === 'transit' ? '대중교통으로 갈 수 없어요. 자동차로 확인해 주세요.' : '도로로 이어지지 않는 곳이에요.'}</Note>}
                {route.from && route.to && <a className="secondary" target="_blank" rel="noreferrer" href={kakaoWay(travel, route.from, route.to)}>카카오맵에서 열기</a>}
              </>
            )}
          </>
        )}
        {view === 'guide' && way && route.to && (
          <>
            <button className="round leave" aria-label="안내 닫기" onClick={() => history.back()}><Icon name="close" /></button>
            <Guide way={way} to={route.to.label} show={(step) => scene.current?.showWay(way, route.color, padding(), step)} me={(lon, lat) => scene.current?.setMe(lon, lat)} />
          </>
        )}
        {view === 'parking' && Array.isArray(lots) && (
          <>
            {grip('주차장', <p>{parked.current?.label}에서 1km 안에 {lots.length}곳</p>, true)}
            {!low && (
              <>
                <fieldset className="segments">
                  <legend>세워 둘 시간</legend>
                  {[60, 120, 240].map((m) => (
                    <label key={m}><input type="radio" name="stay" checked={stay === m} onChange={() => setStay(m)} /><span>{m / 60}시간</span></label>
                  ))}
                </fieldset>
                <ul className="group lots">
                  {lots.map((l, i) => (
                    <li key={`${l.label}${l.lon}${l.lat}`} ref={(el) => { if (i === lot) el?.scrollIntoView({ block: 'nearest' }); }}>
                      <button aria-expanded={i === lot} onClick={() => setLot(i === lot ? -1 : i)}>
                        <span>{l.label}<small>{distance(l.meters)}, 오늘 {today(l)}</small></span>
                        <b className={feeFor(l, stay) === null ? 'unknown' : ''}>{won(feeFor(l, stay))}</b>
                      </button>
                      {i === lot && (
                        <LotInfo lot={l} />
                      )}
                    </li>
                  ))}
                </ul>
                <p className="note">공영주차장 위주의 자료라 민간 주차장은 빠진 곳이 많아요. 빈자리는 알 수 없고, 요금은 현장과 다를 수 있어요.</p>
              </>
            )}
          </>
        )}
        {view === 'near' && category && (
          <>
            {grip(`주변 ${CATEGORY[category].label}`, <p>{shops.length ? `이 화면에 ${shops.length}곳` : '이 화면에는 없어요'}</p>, true)}
            {!low && (shops.length > 0 ? (
              <ul className="group shops">
                {shops.slice(0, 40).map((s) => (
                  <li key={`${s.label}${s.lon}${s.lat}`}><button onClick={() => showPlace(s)}><span>{s.label}</span><small>{distance(s.meters)}</small></button></li>
                ))}
              </ul>
            ) : <Note pose="lost" role="status">지도를 옮기거나 확대해 보세요. OpenStreetMap에 등록된 가게만 보여요.</Note>)}
          </>
        )}
        {view === 'measure' && (
          <>
            <header>
              <div><h1>{ruler.length > 1 ? distance(length(ruler)) : '거리 재기'}</h1><p role="status">{ruler.length > 1 ? '직선으로 이은 거리예요' : ruler.length ? '다음 지점을 눌러 주세요' : '지도에서 시작할 지점을 눌러 주세요'}</p></div>
              <button className="round" aria-label="닫기" onClick={() => history.back()}><Icon name="close" /></button>
            </header>
            {ruler.length > 0 && (
              <div className="row">
                <button className="secondary" onClick={() => setRuler(ruler.slice(0, -1))}><Icon name="undo" />하나 지우기</button>
                <button className="secondary" onClick={() => setRuler([])}>모두 지우기</button>
              </div>
            )}
          </>
        )}
        {view === 'result' && found && choice && choiceSpot && (
          <>
            {grip(choice.name, (
              <>
                {low && <p>가장 오래 걸리는 사람이 {duration(Math.max(...choice.minutes))}</p>}
                {choice.hot !== undefined && fun(choice.hot) && <p className="fun">{fun(choice.hot)}</p>}
              </>
            ), true)}
            {!low && (
              <>
                <div className="options" role="group" aria-label="추천 장소">
                  {found.options.map((o, i) => (
                    <button key={o.name} aria-pressed={i === option} onClick={() => setOption(i)}>
                      {o.name}
                      <small>최대 {duration(Math.max(...o.minutes))}{REASON[o.reason] && `, ${REASON[o.reason]}`}</small>
                    </button>
                  ))}
                </div>
                <ul className="times group">
                  {people.map((p, i) => (
                    <li key={p.color}>
                      <button aria-label={`${p.name.trim() ? `${p.name.trim()}, ` : ''}${p.spot!.label}에서 가는 길 보기, ${duration(choice.minutes[i])}`} onClick={() => startWay(choiceSpot, p)}>
                        <div>
                          <em data-n={i + 1} style={{ background: tone(p.color, theme) }} />
                          <span>{called(p)}</span>
                          <small>{p.mode === 'car' ? '자동차' : choice.rides[i].length ? <Rides rides={choice.rides[i]} /> : '걷기'}</small>
                        </div>
                        <b>{duration(choice.minutes[i])}</b>
                        <Icon name="next" />
                        <i style={{ background: tone(p.color, theme), width: `${Math.max(2, (choice.minutes[i] / Math.max(...choice.minutes)) * 100)}%` }} />
                      </button>
                    </li>
                  ))}
                </ul>
                {people.some((p) => p.mode === 'car') && driving}
                <button className="primary" onClick={() => startWay(choiceSpot, people.find((p) => p.mode === 'transit') ?? people[0])}><Icon name="route" />길 안내</button>
                <div className="tiles">
                  {settings.reviews && <Tile icon="review" label="리뷰" name="네이버 맛집 리뷰" href={review(choiceSpot, '')} />}
                  <Tile icon="nearby" label="주변" name="주변 음식점 보기" act={() => showNear('food')} />
                  <Tile icon="star" label={saved.some((s) => sameSpot(s, choiceSpot)) ? '저장됨' : '저장'} on={saved.some((s) => sameSpot(s, choiceSpot))} act={() => toggleSaved(choiceSpot)} />
                  <Tile icon="share" label="공유" act={() => void share(`${choice.name}에서 만나요`, choiceSpot)} />
                  <Tile icon="map" label="카카오맵" href={kakaoMap(choiceSpot)} />
                </div>
                <button className="plain" onClick={goHome}>출발지 바꾸기</button>
                <button className="plain small" onClick={() => open('help')}>추천 기준 알아보기</button>
              </>
            )}
          </>
        )}
      </main>
      {view === 'search' && places && <Search key={aim} places={places} color={aim === 'start' ? tone(people[active].color, theme) : undefined} label={{ start: '출발지', from: '출발지', to: '도착지', look: '장소' }[aim]} choose={choose} address={address} named={named} {...(aim === 'start' && { who: people[active].name, placed: !!people[active].spot, rename: (n: string) => setPeople(people.map((p, i) => (i === active ? { ...p, name: n } : p))) })} pick={aim === 'look' ? undefined : pick} />}
      {view === 'settings' && <SettingsPage settings={settings} change={change} help={() => open('help')} />}
      {view === 'help' && <Help />}
    </>
  );
}

/** 주차장 하나의 요금과 운영시간 */
function LotInfo({ lot: l, full }: { lot: Lot; /** 지도 링크를 뺀다 */ full?: boolean }) {
  return (
    <div className="lot">
      <dl>
        {l.fee && [60, 120, 240].map((m) => <div key={m}><dt>{m / 60}시간</dt><dd>{won(feeFor(l, m))}</dd></div>)}
        {l.day > 0 && <div><dt>하루</dt><dd>{won(l.day)}</dd></div>}
      </dl>
      {l.fee && <p>{l.fee[0] > 0 ? `처음 ${l.fee[0]}분 ${won(l.fee[1])}, 그 뒤 ` : ''}{l.fee[2]}분마다 {won(l.fee[3])}</p>}
      {l.price === 'part' && <p>시간이나 요일에 따라 무료일 때가 있어요.</p>}
      <p>{new Set(l.hours).size === 1 ? `매일 ${opening(l.hours[0])}` : `평일 ${opening(l.hours[0])}, 토요일 ${opening(l.hours[1])}, 공휴일 ${opening(l.hours[2])}`}</p>
      <p>{l.slots ? `${l.slots.toLocaleString('ko-KR')}대, ` : ''}{l.asof.replace(/-0?/, '년 ')}월 자료</p>
      {!full && <a className="secondary" target="_blank" rel="noreferrer" href={kakaoMap(l)}>카카오맵에서 보기</a>}
    </div>
  );
}

function Tile({ icon, label, name, on, act, href }: { icon: IconName; label: string; name?: string; on?: boolean; act?: () => void; href?: string }) {
  const inside = <><Icon name={icon} />{label}</>;
  return href
    ? <a href={href} target="_blank" rel="noreferrer" aria-label={name}>{inside}</a>
    : <button className={on ? 'on' : ''} aria-pressed={on} aria-label={name} onClick={act}>{inside}</button>;
}

/** 손잡이를 끌거나 눌러 시트를 접고 편다. 높이가 바뀔 때는 있던 자리에서 미끄러진다. */
function useSheet(panel: { current: HTMLElement | null }, low: boolean, setLow: (low: boolean) => void, view: View) {
  const top = useRef(0), last = useRef(view), dragged = useRef(false);
  // 앞 화면에서 내려 둔 자리가 남아 제목이 가려지지 않게 한다.
  useLayoutEffect(() => { panel.current?.scrollTo(0, 0); }, [view]);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || !phone()) return;
    const from = top.current - el.getBoundingClientRect().top;
    if (last.current === view && top.current && Math.abs(from) > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    last.current = view;
  }, [low, view]);
  const down = (e: PointerEvent) => {
    const el = panel.current;
    dragged.current = false;
    top.current = el?.getBoundingClientRect().top ?? 0;
    if (!el || !phone() || !e.isPrimary) return;
    const start = e.clientY;
    let dy = 0;
    // 빠르게 튕기면 첫 움직임부터 손잡이 밖이므로 창 전체에서 듣는다.
    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      dy = m.clientY - start;
      if (Math.abs(dy) < 6 && !dragged.current) return;
      dragged.current = true;
      // 더 갈 수 없는 쪽으로는 조금만 따라간다.
      el.style.transform = `translateY(${low ? dy / (dy < 0 ? 3 : 8) : dy / (dy > 0 ? 1 : 8)}px)`;
    };
    const end = (u: globalThis.PointerEvent) => {
      if (u.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (!dragged.current) return;
      top.current = el.getBoundingClientRect().top;
      el.style.transform = '';
      if (low ? dy < -40 : dy > 50) return setLow(!low);
      el.animate([{ transform: `translateY(${top.current - el.getBoundingClientRect().top}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };
  // 끌고 나서 손잡이 위에서 손을 떼도 한 번 더 눌리지 않게 한다.
  const click = (e: MouseEvent) => { if (dragged.current) { e.stopPropagation(); dragged.current = false; } };
  return { onPointerDown: down, onClickCapture: click };
}

const sameSpot = (a: Spot, b: Spot) => Math.abs(a.lon - b.lon) < 1e-5 && Math.abs(a.lat - b.lat) < 1e-5;
const length = (points: [number, number][]) => points.reduce((sum, [x, y], i) => sum + (i ? Math.hypot((x - points[i - 1][0]) * Math.cos((y * Math.PI) / 180), y - points[i - 1][1]) * 111195 : 0), 0);

function parkingNote(lots: (Lot & { meters: number })[] | 'failed' | null): string {
  if (lots === 'failed') return '주차장 자료를 읽지 못했어요';
  if (!lots) return '찾는 중';
  if (!lots.length) return '1km 안에 자료가 있는 주차장이 없어요';
  const fees = lots.map((l) => feeFor(l, 120)).filter((f) => f !== null);
  const least = Math.min(...fees), price = !fees.length ? '' : !least ? ', 무료인 곳 있음' : `, 2시간 ${won(least)}${fees.some((f) => f > least) ? '부터' : ''}`;
  return `가까운 곳 ${distance(lots[0].meters)}${price}`;
}

function explain(problem: Problem, people: Person[]): string {
  if (problem.kind === 'no-stop') return `${people[problem.index].spot!.label}에는 걸어갈 수 있는 정류장이 없어요. 자동차로 바꾸거나 출발지를 옮겨 주세요.`;
  if (problem.kind === 'off-road') return `${people[problem.index].spot!.label}에는 가까운 도로가 없어요. 출발지를 바꿔 주세요.`;
  if (people.some((p) => p.mode === 'transit')) return '대중교통으로 함께 갈 수 있는 장소가 없어요. 자동차로 바꿔 주세요.';
  return '도로로 함께 갈 수 있는 장소가 없어요. 섬과 육지가 섞여 있는지 확인해 주세요.';
}
