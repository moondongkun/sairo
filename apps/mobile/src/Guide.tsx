import { useEffect, useRef, useState } from 'react';
import { cat } from './cat';
import { Icon } from './Icon';
import { lineName } from './lines';
import { distance, distanceBetween, duration } from './places';
import type { Way } from './protocol';

type Leg = Way['legs'][number];
export const rideName = (l: Leg) => (l.kind === 'bus' ? `${l.line}번 버스` : lineName(l.line));
const lengthOf = (l: Leg) => l.points.reduce((sum, [lon, lat], i) => sum + (i ? distanceBetween({ lon, lat }, { lon: l.points[i - 1][0], lat: l.points[i - 1][1] }) : 0), 0);
/** 구간의 끝에 닿았다고 보는 거리(m). 정류장과 역은 걸을 때보다 넓게 본다. */
const NEAR = { walk: 40, bus: 120, subway: 250, coach: 300, train: 400, car: 100 };
type Place = { lon: number; lat: number };
/** 지금 있는 곳에서 구간의 길까지 거리(m) */
function away(here: Place, { points }: Pick<Leg, 'points'>): number {
  const k = Math.cos((here.lat * Math.PI) / 180), flat = points.map(([lon, lat]) => [(lon - here.lon) * k * 111_195, (lat - here.lat) * 111_195]);
  let least = Infinity;
  flat.forEach(([x, y], i) => {
    const [u, v] = flat[i + 1] ?? [x, y], dx = u - x, dy = v - y, t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(x + dx * t, y + dy * t));
  });
  return least;
}
/** 지금 있는 곳에 맞는 단계. 지하에서 위치가 끊겨 구간 끝을 놓쳤으면 뒤 구간에서 찾는다. */
function stepAt(here: Place, legs: Leg[], step: number): number {
  const ended = (l: Leg) => distanceBetween(here, { lon: l.spots.at(-1)![0], lat: l.spots.at(-1)![1] }) <= NEAR[l.kind];
  if (ended(legs[step])) return step + 1;
  if (away(here, legs[step]) < 500) return step;
  const later = legs.findIndex((l, i) => i > step && away(here, l) <= NEAR[l.kind]);
  return later < 0 ? step : ended(legs[later]) ? later + 1 : later;
}
const clock = (at: number) => new Date(at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

/** 대중교통 길을 한 단계씩 안내한다. 위치는 기기 안에서만 쓴다. */
export function Guide({ way, to, show, me }: { way: Way; to: string; show: (step: number) => void; me: (lon: number, lat: number) => void }) {
  const { legs } = way, [step, setStep] = useState(0), [since, setSince] = useState(Date.now), [, tick] = useState(0);
  const [at, setAt] = useState<{ lon: number; lat: number } | null>(null), [problem, setProblem] = useState('');
  const leg = legs[step] as Leg | undefined, now = useRef(0), held = useRef<Place | 'here' | null>(null), ahead = useRef(0);
  now.current = step;
  const go = (next: number) => { setStep(next); setSince(Date.now()); };

  useEffect(() => show(step), [step]);
  useEffect(() => {
    const id = navigator.geolocation?.watchPosition(({ coords }) => {
      const here = { lon: coords.longitude, lat: coords.latitude }, l = legs[now.current];
      setProblem('');
      setAt(here);
      me(here.lon, here.lat);
      // 위치가 크게 흔들릴 때는 단계를 넘기지 않는다.
      if (!l || coords.accuracy > 200) return;
      const next = stepAt(here, legs, now.current), before = ahead.current;
      ahead.current = next;
      // 이전 단계로 돌아온 뒤에는 다른 곳으로 옮길 때까지 그대로 둔다.
      if (held.current === 'here') held.current = here;
      if (held.current && distanceBetween(here, held.current) > 2 * NEAR[l.kind]) held.current = null;
      // 단계를 건너뛸 때는 위치가 한 번 튄 것이 아닌지 두 번 확인한다.
      if (next === now.current || held.current || (next > now.current + 1 && before <= now.current + 1)) return;
      navigator.vibrate?.(200);
      now.current = next;
      go(next);
    }, (e) => setProblem(e.code === e.PERMISSION_DENIED ? '위치 권한이 없어서 단계를 직접 넘겨야 해요.' : '지금은 위치가 잡히지 않아요. 단계를 직접 넘겨 주세요.'), { enableHighAccuracy: true, maximumAge: 5000 });
    // 안내하는 동안 화면이 꺼지지 않게 한다. 지원하지 않는 기기에서는 그냥 둔다.
    let lock: WakeLockSentinel | undefined, gone = false;
    const hold = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { if (gone) void l.release(); else lock = l; }, () => {}); };
    hold();
    const timer = setInterval(() => tick((n) => n + 1), 20_000);
    document.addEventListener('visibilitychange', hold);
    return () => {
      gone = true;
      clearInterval(timer);
      if (id !== undefined) navigator.geolocation.clearWatch(id);
      document.removeEventListener('visibilitychange', hold);
      void lock?.release();
    };
  }, []);

  const end = leg && { lon: leg.spots.at(-1)![0], lat: leg.spots.at(-1)![1] };
  // 예상보다 늦어져도 도착 시각이 지난 시각이 되지 않게 한다.
  const arrive = Math.max(Date.now(), since + (leg?.minutes ?? 0) * 60_000) + legs.slice(step + 1).reduce((sum, l) => sum + l.minutes, 0) * 60_000;
  const next = legs[step + 1];
  // 탄 차가 어느 정류장 사이에 있는지로 남은 수를 센다. 다음 정류장에는 거의 닿아야 지난 것으로 본다. 노선에서 멀면 세지 않는다.
  let rest = leg ? leg.stops.length - 1 : 0;
  if (leg && at && leg.kind !== 'walk') {
    const gaps = leg.spots.slice(1).map((spot, i) => away(at, { points: [leg.spots[i], spot] })), least = Math.min(...gaps);
    const between = gaps.indexOf(least), [lon, lat] = leg.spots[between + 1];
    if (leg.spots.length === leg.stops.length && least < 1500) rest = leg.stops.length - 1 - between - (distanceBetween(at, { lon, lat }) < NEAR[leg.kind] / 2 ? 1 : 0);
  }
  return (
    <div className="guide">
      <div role="status" aria-live="polite">
        {leg ? (
          <>
            <h2>{leg.kind === 'walk' ? `${leg.to}까지 걷기` : `${rideName(leg)} 타기`}</h2>
            {leg.kind === 'walk'
              ? <p>{distance(at && end ? Math.min(distanceBetween(at, end) * 1.25, lengthOf(leg)) : lengthOf(leg))} 남았어요</p>
              : <p>{leg.from}에서 {leg.stops.length > 2 && leg.kind !== 'train' ? `${leg.stops[1]} 방면으로 ` : ''}타서 <b>{leg.to}</b>에서 내려요</p>}
            {leg.kind !== 'walk' && leg.kind !== 'train' && leg.stops.length > 2 && <p className="rest">{rest <= 1 ? '다음에 내려요' : `${rest}번째 ${leg.kind === 'bus' ? '정류장' : '역'}에서 내려요`}</p>}
          </>
        ) : <div className="arrived"><span className="cat" dangerouslySetInnerHTML={{ __html: cat('found') }} /><h2>{to}에 도착했어요</h2></div>}
      </div>
      {leg && (
        <>
          <ol className="progress" aria-label={`${legs.length}단계 가운데 ${step + 1}단계`}>{legs.map((l, i) => <li key={i} className={i < step ? 'done' : i === step ? 'now' : ''} style={{ flexGrow: Math.max(l.minutes, way.minutes / 12) }} />)}</ol>
          <div className="eta"><span>{clock(arrive)} 도착 예정</span><span>{duration((arrive - Date.now()) / 60_000)} 남음</span></div>
          <p className="note">{next ? `다음은 ${next.kind === 'walk' ? `${next.to}까지 걷기` : `${rideName(next)} 타기`}예요.` : '마지막 단계예요.'}{leg.kind === 'train' || leg.kind === 'coach' ? ' 출발 시각은 예매 앱에서 꼭 확인해 주세요.' : ''}</p>
        </>
      )}
      {problem && leg && <p className="note" role="status">{problem}</p>}
      <div className="row">
        {leg ? (
          <>
            <button className="secondary" disabled={!step} onClick={() => { held.current = 'here'; go(step - 1); }}><Icon name="back" />이전</button>
            <button className="primary" onClick={() => { held.current = null; go(step + 1); }}>{next ? '다음 단계' : '도착했어요'}</button>
          </>
        ) : <button className="primary" onClick={() => history.back()}>안내 끝내기</button>}
      </div>
    </div>
  );
}
