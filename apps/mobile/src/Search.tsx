import { Closeness, parseAddress, parseLot, plainName, spell, type AddressHit, type NameHit, type Place } from '@sairo/engine';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';
import { Note } from './Pages';
import { distanceBetween, locate, near, region } from './places';
import type { Spot } from './protocol';
import { addRecent, loadRecent, loadSaved, removeSpot } from './saved';

interface Props { places: Place[]; color?: string; label: string; choose: (s: Spot) => void; pick?: () => void; address: (text: string) => Promise<AddressHit[] | null>; /** 아파트와 건물 이름으로 찾는다 */ named: (name: string) => Promise<NameHit[] | null>; /** 출발하는 사람의 이름 */ who?: string; rename?: (name: string) => void; placed?: boolean }

/** 이름이나 주소로 장소를 찾는다. pick이 있으면 지도에서 고르거나 현재 위치를 쓸 수 있다. */
export function Search({ places, color, label, choose, pick, address, named, who, rename, placed }: Props) {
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
  const asked = useMemo(() => parseAddress(text) ?? parseLot(text), [text]);
  // 찾는 동안 앞의 결과를 지우지 않아 목록이 깜빡이지 않는다. null이면 자료를 읽지 못한 것이다.
  const [found, setFound] = useState<{ text: string; hits: AddressHit[] | null }>({ text: '', hits: [] });
  useEffect(() => {
    if (!asked) return setFound({ text, hits: [] });
    let old = false;
    const timer = setTimeout(() => void address(text).then((hits) => { if (!old) setFound({ text, hits }); }), 120);
    return () => { old = true; clearTimeout(timer); };
  }, [text]);
  const hits = asked ? found.hits ?? [] : [];
  const [buildings, setBuildings] = useState<{ text: string; hits: NameHit[] | null }>({ text: '', hits: [] });
  useEffect(() => {
    if (q.length < 2) return setBuildings({ text, hits: [] });
    let old = false;
    const timer = setTimeout(() => void named(text).then((hits) => { if (!old) setBuildings({ text, hits }); }), 160);
    return () => { old = true; clearTimeout(timer); };
  }, [text]);
  const looking = (!!asked && found.text !== text) || buildings.text !== text;
  // 역과 동네 목록에 이미 있는 곳은 뺀다.
  const names = q.length < 2 ? [] : (buildings.hits ?? []).filter((h) => !results.some((p) => plainName(p.name) === plainName(h.label) && distanceBetween({ lon: p.x, lat: p.y }, h) < 500));
  // 찾은 것이 없으면 글자가 조금 다른 역과 동네를 찾는다.
  const alike = useMemo(() => {
    if (results.length || q.length < 2) return [];
    const close = new Closeness(plainName(q));
    if (!close.allow) return [];
    return places.map((p) => ({ p, d: close.of(spell(plainName(p.name))) })).filter((x) => x.d <= close.allow)
      .sort((a, b) => a.d - b.d || +(b.p.kind === 'station') - +(a.p.kind === 'station') || a.p.name.length - b.p.name.length).slice(0, 4).map((x) => ({ ...x.p, region: region(places, x.p) }));
  }, [q, places, results]);
  const guesses = looking || hits.length || names.some((h) => !h.close) ? [] : alike, unsure = names.some((h) => h.close) || guesses.length > 0;
  const shown = names.length ? results.slice(0, 8) : results;
  const take = (spot: Spot) => {
    addRecent(spot);
    choose(spot);
  };
  return (
    <section className="page search" aria-label={label}>
      <div className="bar">
        <div className="field">
          {color ? <i style={{ background: color }} /> : <Icon name="search" />}
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="주소, 역, 아파트, 건물 이름" aria-label={`${label} 이름`} enterKeyHint="search" />
        </div>
        <button className="plain" onClick={() => history.back()}>닫기</button>
      </div>
      {rename && (
        <label className="field who">
          <span>이름</span>
          <input value={who} onChange={(e) => rename(e.target.value)} maxLength={8} placeholder="선택 (예: 민지)" aria-label="출발하는 사람 이름" enterKeyHint="done" onKeyDown={(e) => { if (e.key !== 'Enter' || e.nativeEvent.isComposing) return; if (placed) history.back(); else e.currentTarget.blur(); }} />
        </label>
      )}
      {pick && (
        <div className="row">
          <button className="secondary" onClick={() => { setStatus('현재 위치를 찾는 중이에요.'); locate((lon, lat) => choose({ lon, lat, label: near(places, lon, lat) }), setStatus); }}><Icon name="here" />현재 위치</button>
          <button className="secondary" onClick={pick}><Icon name="pin" />지도에서 고르기</button>
        </div>
      )}
      {status && <p className="message" role="status">{status}</p>}
      <div className="lists">
        {q && !looking && !hits.length && !results.length && !names.length && !guesses.length && !mine.length && <Note pose="lost">{(asked && !found.hits) || !buildings.hits ? '주소 자료를 읽지 못했어요. 가까운 역이나 동네 이름으로 찾아 주세요.' : `‘${text}’ 검색 결과가 없어요. 주소나 가까운 역, 건물 이름으로 찾아 주세요.`}</Note>}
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
        {!q && !recent.length && !mine.length && <Note pose="nap" role="status">아직 찾아본 곳이 없어요. 한 번 고른 곳은 여기에 남아요.</Note>}
        {!q && recent.length > 0 && (
          <ul className="group" aria-label="최근 검색">
            {recent.map((s) => (
              <li key={`${s.label}${s.lon}`}><button onClick={() => take(s)}>{s.label}<small>최근 검색</small></button></li>
            ))}
          </ul>
        )}
        {hits.length > 0 && (
          <ul className="group stacked" aria-label="주소 검색 결과">
            {hits.map((h) => (
              <li key={`${h.region}${h.label}`}><button onClick={() => take({ label: h.label, lon: h.lon, lat: h.lat })}>{h.label}<small>{h.region}{h.match === 'near' ? ', 이웃 번호로 짐작한 위치' : h.match === 'road' ? (asked!.main ? `, 이 번호는 자료에 없어 ${asked!.lot ? '동네' : '길'}만 찾았어요` : ', 길 가운데') : ''}</small></button></li>
            ))}
          </ul>
        )}
        {q && !looking && unsure && <p className="message" role="status">‘{text.trim()}’ 대신 비슷한 이름을 찾았어요.</p>}
        {results.length > 0 && (
          <ul className="group" aria-label="검색 결과">
            {shown.map((p) => (
              <li key={`${p.name}${p.x}${p.y}`}><button onClick={() => take({ label: p.name, lon: p.x, lat: p.y })}>{p.name}<small>{p.region}</small></button></li>
            ))}
          </ul>
        )}
        {guesses.length > 0 && (
          <ul className="group" aria-label="비슷한 역과 동네">
            {guesses.map((p) => (
              <li key={`${p.name}${p.x}${p.y}`}><button onClick={() => take({ label: p.name, lon: p.x, lat: p.y })}>{p.name}<small>{p.region}</small></button></li>
            ))}
          </ul>
        )}
        {names.length > 0 && (
          <ul className="group stacked" aria-label="건물 검색 결과">
            {names.map((h) => (
              <li key={`${h.label}${h.lon}${h.lat}`}><button onClick={() => take({ label: h.label, lon: h.lon, lat: h.lat })}>{h.label}<small>{h.detail}</small></button></li>
            ))}
          </ul>
        )}
      </div>
      {hits.some((h) => h.match !== 'exact') && asked!.main > 0 && pick && <p className="note">위치가 조금 다를 수 있어요. 고른 다음 지도에서 점을 끌어 맞출 수 있어요.</p>}
    </section>
  );
}
