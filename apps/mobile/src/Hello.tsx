import { useEffect, useRef, useState } from 'react';
import { play, type HelloOrder } from './squeeze';

/** 지도를 기다리는 가장 긴 시간(ms) */
const LONGEST = 7000;

/** 앱을 여는 화면. 지도를 불러오는 동안 쏙이가 가로로 난 틈을 비집고 올라오고, 다 되면 틈이 위아래로 열린다. 누르면 바로 넘어간다. */
export function Hello({ ready, gone }: { ready: boolean; gone: () => void }) {
  const [out, setOut] = useState(false), [skip, setSkip] = useState(false);
  const box = useRef<HTMLDivElement>(null), part = useRef(() => {}), still = useRef(matchMedia('(prefers-reduced-motion: reduce)').matches).current;
  useEffect(() => {
    // 캔버스는 한 번만 넘길 수 있어서 여기서 만든다.
    const canvas = document.createElement('canvas'), { clientWidth: width, clientHeight: height } = box.current!;
    box.current!.prepend(canvas);
    const order = { width, height, ratio: Math.min(devicePixelRatio, 3), still }, hear = (what: 'out' | 'gone') => (what === 'out' ? setOut(true) : gone());
    let stop: () => void;
    if (canvas.transferControlToOffscreen) {
      const worker = new Worker(new URL('./squeeze.worker.ts', import.meta.url), { type: 'module' }), sheet = canvas.transferControlToOffscreen();
      worker.onmessage = ({ data }: MessageEvent<'out' | 'gone'>) => hear(data);
      worker.postMessage({ ...order, canvas: sheet } satisfies HelloOrder, [sheet]);
      part.current = () => worker.postMessage('leave' satisfies HelloOrder);
      stop = () => worker.terminate();
    } else {
      const show = play({ ...order, canvas }, hear);
      part.current = show.leave;
      stop = show.stop;
    }
    const timer = setTimeout(() => setSkip(true), LONGEST);
    return () => { clearTimeout(timer); stop(); canvas.remove(); };
  }, []);
  const leave = skip || (ready && out);
  useEffect(() => {
    if (!leave) return;
    part.current();
    // 그림이 멈춰 있어도 화면은 반드시 걷는다.
    const timer = setTimeout(gone, still ? 300 : 1200);
    return () => clearTimeout(timer);
  }, [leave]);
  return <div ref={box} className={`hello${leave ? ' leave' : ''}`} onClick={() => setSkip(true)}><p role="status">지도를 펼치고 있어요</p></div>;
}
