import { play, type HelloOrder } from './squeeze';

// 지도를 읽느라 화면 쪽이 바빠도 끊기지 않게 따로 그린다.
let running: ReturnType<typeof play> | undefined;
self.onmessage = ({ data }: MessageEvent<HelloOrder>) => {
  if (data === 'leave') running?.leave();
  else running = play(data, (what) => self.postMessage(what));
};
