import type { Place } from '@sairo/engine';
import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { locate, near, region } from './places';
import type { Spot } from './protocol';
import { addRecent, loadRecent, loadSaved, removeSpot } from './saved';

interface Props { places: Place[]; color?: string; label: string; choose: (s: Spot) => void; pick?: () => void }

/** 이름으로 장소를 찾는다. pick이 있으면 지도에서 고르거나 현재 위치를 쓸 수 있다. */
export function Search({ places, color, label, choose, pick }: Props) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [saved, setSaved] = useState(loadSaved);
  const [recent] = useState(loadRecent);
  const q = text.replace(/\s/g, '');
  const mine = saved.filter((s) => s.label.replace(/\s/g, '').includes(q));
  const results = useMemo(() => {
    if (!q) return [];
    const score = (p: Place) => {
      const name = p.name.replace(/\s/g, ''), i = name.indexOf(q);
      if (i < 0) return -Infinity;
      return (i === 0 ? 1000 : 0) + (name === q || name === `${q}역` ? 1000 : 0) + (p.kind === 'station' ? 300 : 0) + Math.min(p.food, 300) - name.length * 5;
    };
    return places.map((p) => ({ p, s: score(p) })).filter((x) => x.s > -Infinity).sort((a, b) => b.s - a.s).slice(0, 30).map((x) => ({ ...x.p, region: region(places, x.p) }));
  }, [q, places]);
  const take = (spot: Spot) => {
    addRecent(spot);
    choose(spot);
  };
  return (
    <section className="page search" aria-label={label}>
      <div className="bar">
        <div className="field">
          {color ? <i style={{ background: color }} /> : <Icon name="search" />}
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="역, 동네, 학교 이름" aria-label={`${label} 이름`} enterKeyHint="search" />
        </div>
        <button className="plain" onClick={() => history.back()}>닫기</button>
      </div>
      {pick && (
        <div className="row">
          <button className="secondary" onClick={() => { setStatus('현재 위치를 찾는 중이에요.'); locate((lon, lat) => choose({ lon, lat, label: near(places, lon, lat) }), setStatus); }}><Icon name="here" />현재 위치</button>
          <button className="secondary" onClick={pick}><Icon name="pin" />지도에서 고르기</button>
        </div>
      )}
      {status && <p className="message" role="status">{status}</p>}
      <div className="lists">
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
        {!q && recent.length > 0 && (
          <ul className="group" aria-label="최근 검색">
            {recent.map((s) => (
              <li key={`${s.label}${s.lon}`}><button onClick={() => take(s)}>{s.label}<small>최근 검색</small></button></li>
            ))}
          </ul>
        )}
        {results.length > 0 && (
          <ul className="group" aria-label="검색 결과">
            {results.map((p) => (
              <li key={`${p.name}${p.x}${p.y}`}><button onClick={() => take({ label: p.name, lon: p.x, lat: p.y })}>{p.name}<small>{p.region}</small></button></li>
            ))}
          </ul>
        )}
      </div>
      {q && !results.length && !mine.length && <p className="message">‘{text}’ 검색 결과가 없어요. 가까운 역이나 동네 이름으로 찾아 주세요.</p>}
    </section>
  );
}
