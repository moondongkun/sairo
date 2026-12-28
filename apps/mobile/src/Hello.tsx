import { useEffect, useState } from 'react';
import { ACCENT, head, neck, paw, WALLS } from './cat';

const draw = (box: string, inner: string) => ({ __html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" aria-hidden="true">${inner}</svg>` });
const FACE = draw('-70 -70 140 125', head('open', ACCENT)), BLINK = draw('-70 -70 140 125', head('shut', ACCENT));
const NECK = draw('-34 0 68 700', neck(720)), PAW = draw('-17 -20 34 40', paw(0, 0));
/** 틈을 비집고 나오는 데 걸리는 시간, 벽이 열리는 시간, 지도를 기다리는 가장 긴 시간(ms) */
const SQUEEZE = 1500, OPEN = 650, LONGEST = 7000;

/** 앱을 여는 화면. 지도를 불러오는 동안 쏙이가 두 벽 사이를 비집고 나오고, 다 되면 벽이 열린다. 누르면 바로 넘어간다. */
export function Hello({ ready, gone }: { ready: boolean; gone: () => void }) {
  const [out, setOut] = useState(false), [late, setLate] = useState(false), [skip, setSkip] = useState(false);
  useEffect(() => {
    const timers = [setTimeout(() => setOut(true), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SQUEEZE), setTimeout(() => setLate(true), LONGEST)];
    return () => timers.forEach(clearTimeout);
  }, []);
  const leave = skip || late || (ready && out);
  useEffect(() => {
    if (!leave) return;
    const timer = setTimeout(gone, OPEN);
    return () => clearTimeout(timer);
  }, [leave]);
  return (
    <div className={`hello${leave ? ' leave' : ''}`} onClick={() => setSkip(true)}>
      <div className="gap" style={{ background: WALLS[2] }} />
      <div className="neck" dangerouslySetInnerHTML={NECK} />
      <div className="wall left" style={{ background: WALLS[0] }} />
      <div className="wall right" style={{ background: WALLS[1] }} />
      <div className="face"><div><span dangerouslySetInnerHTML={FACE} /><span className="blink" dangerouslySetInnerHTML={BLINK} /></div></div>
      <div className="paw left"><span dangerouslySetInnerHTML={PAW} /></div>
      <div className="paw right"><span dangerouslySetInnerHTML={PAW} /></div>
      <p role="status">지도를 펼치고 있어요</p>
    </div>
  );
}
