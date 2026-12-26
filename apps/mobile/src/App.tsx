import type { Goal, Place } from '@sairo/engine';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Found, Mode, Option, Problem, Reply, Request, Spot } from './protocol';
import { loadSaved, removeSpot, saveSpot } from './saved';
import { Icon } from './Icon';
import { Scene, type Padding } from './scene';

const COLORS = ['#ff6a5c', '#3fb4ff', '#ffc53d', '#3fdc9f', '#b18bff', '#ff8fd2'];
const REASON = { best: '추천', lively: '놀거리가 더 많은 곳', next: '다른 선택지' };
/** 놀거리 점수를 칸 수(1~5)와 말로 바꾼다. */
const fun = (hot: number) => (hot >= 85 ? { level: 5, text: '놀거리가 아주 많아요' } : hot >= 70 ? { level: 4, text: '놀거리가 많아요' } : hot >= 50 ? { level: 3, text: '놀거리가 어느 정도 있어요' } : hot >= 30 ? { level: 2, text: '놀거리가 적은 편이에요' } : { level: 1, text: '놀거리가 거의 없어요' });
type View = 'edit' | 'search' | 'pick' | 'playing' | 'result';
interface Person { color: string; spot: Spot | null; mode: Mode }
const MODE = { transit: '대중교통', car: '자동차' };

const duration = (minutes: number) => {
  const m = Math.max(1, Math.round(minutes));
  return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
};

export function App() {
  const [view, setView] = useState<View>('edit');
  const [people, setPeople] = useState<Person[]>(COLORS.slice(0, 2).map((color) => ({ color, spot: null, mode: 'transit' })));
  const [active, setActive] = useState(0);
  const [goal, setGoal] = useState<Goal>('fair');
  const [lively, setLively] = useState(true);
  const [three, setThree] = useState(false);
  const [close, setClose] = useState(false);
  const [low, setLow] = useState(false);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [broken, setBroken] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [option, setOption] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [message, setMessage] = useState('');
  const mapBox = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null);
  const scene = useRef<Scene | null>(null), worker = useRef<Worker | null>(null), request = useRef(0);
  const [scened, setScened] = useState(false);
  const colors = people.map((p) => p.color);

  useEffect(() => {
    let gone = false;
    void Scene.create(mapBox.current!).then((s) => {
      if (gone) s.destroy();
      else { scene.current = s; setScened(true); }
    });
    const w = (worker.current = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }));
    w.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
      if (data.type === 'ready') setPlaces(data.places);
      if (data.type === 'failed') setBroken(true);
    });
    // 안드로이드 뒤로 가기는 앱을 끄지 않고 첫 화면으로 간다.
    const back = () => {
      request.current++;
      scene.current?.clearResult();
      setView('edit');
    };
    addEventListener('popstate', back);
    return () => {
      gone = true;
      w.terminate();
      scene.current?.destroy();
      removeEventListener('popstate', back);
    };
  }, []);

  const open = (next: View) => {
    history.pushState(null, '');
    setMessage('');
    setLow(false);
    setClose(false);
    setView(next);
  };
  const padding = (): Padding => {
    const wide = innerWidth >= 800;
    return { top: 90, right: 60, left: wide ? 440 : 50, bottom: wide ? 60 : Math.min(innerHeight * 0.74, (panel.current?.offsetHeight || 340) + 40) };
  };
  const choose = (spot: Spot) => {
    setPeople(people.map((p, i) => (i === active ? { ...p, spot } : p)));
    history.back();
  };

  /** 지도에서 고를 때는 정확히 맞출 수 있게 크게 확대한다. */
  const pick = () => {
    const map = scene.current!.map, spot = people[active].spot, center = spot ? { lng: spot.lon, lat: spot.lat } : map.getCenter();
    map.jumpTo({ center, zoom: Math.max(map.getZoom(), 16.5) });
    setName('');
    setView('pick');
  };
  const [name, setName] = useState('');
  const pickHere = () => {
    const c = scene.current!.map.getCenter(), label = name.trim();
    const spot = { lon: c.lng, lat: c.lat, label: label || near(places!, c.lng, c.lat) };
    if (label) saveSpot(spot);
    choose(spot);
  };

  const find = () => {
    const w = worker.current!, id = ++request.current;
    open('playing');
    setMinutes(0);
    const listen = ({ data }: MessageEvent<Reply>) => {
      if (!('id' in data) || data.id !== id) return;
      w.removeEventListener('message', listen);
      if (id !== request.current) return;
      if (data.type === 'problem') {
        setMessage(explain(data.problem, people));
        history.back();
        return;
      }
      setFound(data.found);
      setOption(0);
      const left = innerWidth >= 800 ? 120 : 50;
      // 만나는 곳도 화면 안에 있어야 빛이 만나는 순간이 보인다.
      const best = data.found.options[0];
      scene.current?.fit([...people.map((p): [number, number] => [p.spot!.lon, p.spot!.lat]), [best.lon, best.lat]], { top: 110, bottom: 190, left, right: left });
      void scene.current?.play(data.found, colors, (m) => id === request.current && setMinutes(m)).then(() => id === request.current && setView('result'));
    };
    w.addEventListener('message', listen);
    w.postMessage({ id, goal, lively, spots: people.map((p) => ({ ...p.spot!, mode: p.mode })) } satisfies Request);
  };
  useEffect(() => { if (scened && places) scene.current?.setVenues(places); }, [scened, places]);
  const tilt = () => {
    void scene.current?.tilt(!three);
    // 폰에서는 시트를 접어 3D 지도를 볼 자리를 낸다.
    if (view === 'result' && innerWidth < 800) setLow(!three);
    setThree(!three);
  };
  // 입력 화면에서는 출발지 점을 끌어 옮길 수 있다.
  const moved = useRef(false);
  useEffect(() => scene.current?.setStarts(people, view === 'edit' && places ? (index, lon, lat) => {
    moved.current = true;
    setPeople((now) => now.map((p, i) => (i === index ? { ...p, spot: { lon, lat, label: near(places, lon, lat) } } : p)));
  } : undefined), [people, view, places]);
  // 패널 높이가 정해진 뒤에 맞춰야 출발지가 가려지지 않는다. 점을 끌어 옮긴 뒤에는 지도를 그대로 둔다.
  useEffect(() => {
    if (moved.current) { moved.current = false; return; }
    if (view === 'edit') scene.current?.fit(people.flatMap((p) => (p.spot ? [[p.spot.lon, p.spot.lat] as [number, number]] : [])), padding());
  }, [view, people]);
  useEffect(() => {
    if (view === 'result' && found) scene.current?.showOption(found.options[option], colors, padding(), close);
  }, [view, option, found, three, close, low]);

  const choice = found?.options[option];
  return (
    <>
      <div ref={mapBox} className="map" />
      {view === 'playing' && (
        <div className="clock">
          <strong>{duration(minutes)}</strong>
          <span>동시에 출발했을 때</span>
        </div>
      )}
      {(view === 'edit' || view === 'result') && scened && (
        <div className="controls">
          <button aria-pressed={three} aria-label="3D 지도" onClick={tilt}>{three ? '2D' : '3D'}</button>
          {view === 'result' && (
            <button aria-pressed={close} aria-label="장소 가까이 보기" onClick={() => setClose(!close)}><Icon name={close ? 'route' : 'zoom'} /></button>
          )}
        </div>
      )}
      {view === 'pick' && <div className="aim" style={{ background: people[active].color }} />}
      {view === 'search' && places && <Search places={places} color={people[active].color} choose={choose} pick={pick} />}

      <main ref={panel} className={`panel ${view}`} hidden={view === 'search' || view === 'playing'}>
        {view === 'edit' && (
          <>
            <h1>어디서 출발하나요?</h1>
            <div className="group">
              <ul className="people">
                {people.map((p, i) => (
                  <li key={p.color}>
                    <button className="where" disabled={!places} onClick={() => { setActive(i); open('search'); }}>
                      <i style={{ background: p.color }} />
                      <span className={p.spot ? '' : 'empty'}>{p.spot?.label ?? '출발지 입력'}</span>
                    </button>
                    <button className="mode" aria-label={`이동수단 ${MODE[p.mode]}, 눌러서 바꾸기`} onClick={() => setPeople(people.map((q, j) => (j === i ? { ...q, mode: q.mode === 'car' ? 'transit' : 'car' } : q)))}><Icon name={p.mode} />{MODE[p.mode]}</button>
                    {people.length > 2 && (
                      <button className="remove" aria-label={`${p.spot?.label ?? '빈 출발지'} 빼기`} onClick={() => setPeople(people.filter((_, j) => j !== i))}><Icon name="minus" /></button>
                    )}
                  </li>
                ))}
              </ul>
              {people.length < COLORS.length && (
                <button className="add" onClick={() => setPeople([...people, { color: COLORS.find((c) => !colors.includes(c))!, spot: null, mode: 'transit' }])}><Icon name="plus" />사람 추가</button>
              )}
            </div>
            {people.some((p) => p.spot) && <p className="note">지도에서 점을 끌어 출발지를 옮길 수 있어요.</p>}
            <fieldset className="goal">
              <legend>찾는 기준</legend>
              {([['fair', '공평하게'], ['quick', '빠르게']] as const).map(([value, label]) => (
                <label key={value}>
                  <input type="radio" name="goal" checked={goal === value} onChange={() => setGoal(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <label className="group switch">
              <span>놀거리 많은 곳 먼저<small>조금 더 걸려도 괜찮을 때 켜 두세요.</small></span>
              <input type="checkbox" role="switch" aria-label="놀거리 많은 곳 먼저" checked={lively} onChange={() => setLively(!lively)} />
            </label>
            {(message || broken) && <p className="message" role="alert">{broken ? '도로 데이터를 읽지 못했어요. 앱을 다시 열어 주세요.' : message}</p>}
            <button className="primary" disabled={!places || people.some((p) => !p.spot)} onClick={find}>{places || broken ? '중간지점 찾기' : '전국 도로 불러오는 중'}</button>
          </>
        )}
        {view === 'pick' && (
          <>
            <h1>지도를 움직여 위치를 맞추세요</h1>
            <label className="field">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="이름을 붙이면 저장돼요 (예: 우리 집)" aria-label="이 위치를 저장할 이름" enterKeyHint="done" />
            </label>
            <button className="primary" onClick={pickHere}>{name.trim() ? '저장하고 여기서 출발' : '여기서 출발'}</button>
          </>
        )}
        {view === 'result' && found && choice && (
          <>
            <button className="grabber" aria-label={low ? '결과 펼치기' : '결과 접기'} aria-expanded={!low} onClick={() => setLow(!low)} />
            <header className="chosen">
              <h1>{choice.name}</h1>
              <p>가장 오래 걸리는 사람이 {duration(Math.max(...choice.minutes))}</p>
              {choice.hot !== undefined && (
                <p className="fun">
                  <span className="meter" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= fun(choice.hot!).level ? 'on' : ''} />)}</span>
                  {fun(choice.hot).text}
                </p>
              )}
            </header>
            {!low && (
              <>
                <div className="options" role="group" aria-label="추천 장소">
                  {found.options.map((o, i) => (
                    <button key={o.name} aria-pressed={i === option} onClick={() => setOption(i)}>
                      {o.name}
                      <small>{REASON[o.reason]}</small>
                    </button>
                  ))}
                </div>
                <ul className="times group">
                  {people.map((p, i) => (
                    <li key={p.color}>
                      <a href={route(p, choice)} target="_blank" rel="noreferrer" aria-label={`${p.spot!.label}에서 가는 길을 카카오맵에서 보기`}>
                        <span>{p.spot!.label}</span>
                        <small>{p.mode === 'car' ? '자동차' : choice.rides[i].join(' → ') || '걷기'}</small>
                      </a>
                      <b>{duration(choice.minutes[i])}</b>
                      <i style={{ background: p.color, width: `${Math.max(2, (choice.minutes[i] / Math.max(...choice.minutes)) * 100)}%` }} />
                    </li>
                  ))}
                </ul>
                <div className="row">
                  <a className="primary" target="_blank" rel="noreferrer" href={`https://map.naver.com/p/search/${encodeURIComponent(`${choice.name} 맛집`)}`}>네이버 맛집 리뷰</a>
                  <a className="secondary" target="_blank" rel="noreferrer" href={`https://map.kakao.com/link/map/${point(choice.name, choice)}`}>카카오맵</a>
                </div>
                <button className="plain" onClick={() => history.back()}>출발지 바꾸기</button>
                <p className="note">시간은 평일 낮 평균으로 추정했어요. 놀거리는 서울은 저녁과 주말의 카드 결제, 다른 지역은 지도에 등록된 음식점 수로 추정해서 덜 정확해요.</p>
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}

function Search({ places, color, choose, pick }: { places: Place[]; color: string; choose: (s: Spot) => void; pick: () => void }) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [saved, setSaved] = useState(loadSaved);
  const q = text.replace(/\s/g, '');
  const mine = saved.filter((s) => s.label.replace(/\s/g, '').includes(q));
  const results = useMemo(() => {
    const q = text.replace(/\s/g, '');
    if (!q) return [];
    const score = (p: Place) => {
      const name = p.name.replace(/\s/g, ''), i = name.indexOf(q);
      if (i < 0) return -Infinity;
      return (i === 0 ? 1000 : 0) + (name === q || name === `${q}역` ? 1000 : 0) + (p.kind === 'station' ? 300 : 0) + Math.min(p.food, 300) - name.length * 5;
    };
    return places.map((p) => ({ p, s: score(p) })).filter((x) => x.s > -Infinity).sort((a, b) => b.s - a.s).slice(0, 30).map((x) => ({ ...x.p, region: region(places, x.p) }));
  }, [text, places]);
  const here = () => {
    setStatus('현재 위치를 찾는 중이에요.');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => choose({ lon: coords.longitude, lat: coords.latitude, label: near(places, coords.longitude, coords.latitude) }),
      (e) => setStatus(e.code === e.PERMISSION_DENIED ? '위치 권한이 꺼져 있어요. 설정에서 켜거나 장소 이름으로 찾아 주세요.' : '현재 위치를 찾지 못했어요. 장소 이름으로 찾아 주세요.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  return (
    <section className="search" aria-label="출발지 찾기">
      <div className="bar">
        <div className="field">
          <i style={{ background: color }} />
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="역, 동네, 학교 이름" aria-label="출발지 이름" enterKeyHint="search" />
        </div>
        <button className="plain" onClick={() => history.back()}>닫기</button>
      </div>
      <div className="row">
        <button className="secondary" onClick={here}><Icon name="here" />현재 위치</button>
        <button className="secondary" onClick={pick}><Icon name="pin" />지도에서 고르기</button>
      </div>
      {status && <p className="message" role="status">{status}</p>}
      {mine.length > 0 && (
        <ul className="saved group" aria-label="저장한 장소">
          {mine.map((s) => (
            <li key={s.label}>
              <button onClick={() => choose(s)}>{s.label}<small>저장한 장소</small></button>
              <button className="remove" aria-label={`${s.label} 지우기`} onClick={() => setSaved(removeSpot(s.label))}><Icon name="minus" /></button>
            </li>
          ))}
        </ul>
      )}
      {results.length > 0 && <ul className="group">
        {results.map((p) => (
          <li key={`${p.name}${p.x}${p.y}`}>
            <button onClick={() => choose({ label: p.name, lon: p.x, lat: p.y })}>{p.name}<small>{p.region}</small></button>
          </li>
        ))}
      </ul>}
      {text.trim() && !results.length && !mine.length && <p className="message">‘{text}’ 검색 결과가 없어요. 가까운 역이나 동네 이름으로 찾아 주세요.</p>}
    </section>
  );
}

function nearest(places: Place[], lon: number, lat: number, accept: (p: Place) => boolean): Place | null {
  let best: Place | null = null, min = Infinity;
  for (const p of places) {
    const d = ((p.x - lon) * 0.8) ** 2 + (p.y - lat) ** 2;
    if (d < min && accept(p)) {
      min = d;
      best = p;
    }
  }
  return best;
}
const near = (places: Place[], lon: number, lat: number) => `${nearest(places, lon, lat, () => true)?.name ?? '고른 위치'} 근처`;
/** 같은 이름을 구분할 수 있게 가까운 시·군·구를 보여준다. */
const region = (places: Place[], p: Place) => /(시|군|구)$/.test(p.name) ? '' : nearest(places, p.x, p.y, (q) => q.kind === 'area' && /(시|군|구)$/.test(q.name))?.name ?? '';

const point = (name: string, at: { lon: number; lat: number }) => `${encodeURIComponent(name.replaceAll(',', ' ').replaceAll('/', ' '))},${at.lat},${at.lon}`;
const route = (p: Person, to: Option) => `https://map.kakao.com/link/by/${p.mode === 'car' ? 'car' : 'traffic'}/${point(p.spot!.label, p.spot!)}/${point(to.name, to)}`;

function explain(problem: Problem, people: Person[]): string {
  if (problem.kind === 'no-stop') return `${people[problem.index].spot!.label}에는 걸어갈 수 있는 정류장이 없어요. 자동차로 바꾸거나 출발지를 옮겨 주세요.`;
  if (problem.kind === 'off-road') return `${people[problem.index].spot!.label}에는 가까운 도로가 없어요. 출발지를 바꿔 주세요.`;
  if (people.some((p) => p.mode === 'transit')) return '버스와 지하철로 함께 갈 수 있는 장소가 없어요. 서로 다른 도시라면 자동차로 바꿔 주세요.';
  return '도로로 함께 갈 수 있는 장소가 없어요. 섬과 육지가 섞여 있는지 확인해 주세요.';
}
