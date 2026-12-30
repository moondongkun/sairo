/**
 * 앱의 작업자(engine.worker.ts)를 Node에서 그대로 띄워 단계마다 걸리는 시간을 잰다.
 * 결과 지문은 추천과 경로로 만든다. 속도만 고쳤다면 앞뒤의 지문이 같아야 한다.
 * node bench/app.ts [질의 수]
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

interface Spot { label: string; lon: number; lat: number; mode: 'car' | 'transit' }
type Reply = { type: string; places: { name: string; kind: string; x: number; y: number }[]; found: { options: unknown[]; timing: { search: number; waves: number; streets: number } }; ways: unknown };

// 앱 코드는 확장자 없이 불러온다.
registerHooks({ resolve: (name, context, next) => {
  const file = name.startsWith('.') && context.parentURL ? new URL(`${name}.ts`, context.parentURL) : null;
  return next(file && existsSync(fileURLToPath(file)) ? file.href : name, context);
} });
const files = new URL('../apps/mobile/public', import.meta.url).href, replies: Reply[] = [], waiting: ((r: Reply) => void)[] = [];
const page = globalThis as unknown as { self: unknown; location: unknown; fetch: unknown; postMessage: (r: Reply) => void; onmessage: (e: { data: unknown }) => void };
page.self = page;
Object.defineProperty(page, 'location', { value: { origin: 'http://app' }, configurable: true });
page.fetch = async (url: URL) => new Response(readFileSync(new URL(files + new URL(url).pathname)));
page.postMessage = (r) => { const w = waiting.shift(); if (w) w(r); else replies.push(r); };
const reply = () => new Promise<Reply>((done) => { const r = replies.shift(); if (r) done(r); else waiting.push(done); });

const count = Number(process.argv[2] ?? 30), begin = performance.now();
await import('../apps/mobile/src/engine.worker.ts');
const { type, places } = await reply();
if (type !== 'ready') throw new Error('도로 데이터를 읽지 못했습니다. apps/mobile/public/graph/를 확인하세요');
const ready = performance.now() - begin;

let seed = 20261230;
const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const stations = places.filter((p) => p.kind === 'station'), seoul = stations.filter((p) => p.x > 126.8 && p.x < 127.18 && p.y > 37.43 && p.y < 37.69);
const spot = (list: typeof places, mode: Spot['mode'] = 'transit'): Spot => { const p = list[Math.floor(rnd() * list.length)]; return { label: p.name, lon: p.x + (rnd() - 0.5) * 0.01, lat: p.y + (rnd() - 0.5) * 0.01, mode }; };
const group = (list: typeof places, ...modes: Spot['mode'][]) => () => modes.map((m) => spot(list, m));
const cases: Record<string, () => Spot[]> = {
  '서울, 대중교통 2명': group(seoul, 'transit', 'transit'),
  '서울, 대중교통 4명': group(seoul, 'transit', 'transit', 'transit', 'transit'),
  '서울, 자동차 2명': group(seoul, 'car', 'car'),
  '서울, 자동차 4명': group(seoul, 'car', 'car', 'car', 'car'),
  '서울, 섞어서 3명': group(seoul, 'car', 'transit', 'transit'),
  '전국, 자동차 4명': group(stations, 'car', 'car', 'car', 'car'),
  '전국, 대중교통 2명': group(stations, 'transit', 'transit'),
};
const print = createHash('sha1'), at = (t: number[], q: number) => t.sort((a, b) => a - b)[Math.floor(t.length * q)]?.toFixed(0) ?? '-';
let id = 0, streets = 0;
console.log('| 질의 | 찾기 | 빛 만들기 | 합계 중앙값 / p95 (ms) |\n|---|---|---|---|');
for (const [name, make] of Object.entries(cases)) {
  const search: number[] = [], waves: number[] = [], all: number[] = [];
  // 앞의 몇 번은 JIT 준비용이라 재지 않는다.
  for (let i = -3; i < count; i++) {
    const t = performance.now();
    page.onmessage({ data: { id: ++id, spots: make(), goal: i % 2 ? 'fair' : 'quick', lively: true } });
    const r = await reply(), spent = performance.now() - t;
    print.update(JSON.stringify(r.found?.options ?? r.type));
    if (!r.found) continue;
    streets = r.found.timing.streets;
    if (i >= 0) { search.push(r.found.timing.search); waves.push(r.found.timing.waves); all.push(spent); }
  }
  console.log(`| ${name} | ${at(search, 0.5)} | ${at(waves, 0.5)} | ${at(all, 0.5)} / ${at(all, 0.95)} |`);
}
const ways: number[] = [];
for (let i = -3; i < count; i++) {
  const t = performance.now();
  page.onmessage({ data: { id: ++id, from: spot(seoul), to: spot(seoul) } });
  print.update(JSON.stringify((await reply()).ways));
  if (i >= 0) ways.push(performance.now() - t);
}
console.log(`| 서울, 길찾기 | | | ${at(ways, 0.5)} / ${at(ways, 0.95)} |`);
console.log(`\n앱을 켤 때: 준비 ${ready.toFixed(0)}ms, 걷는 길 ${streets.toFixed(0)}ms. 결과 지문 ${print.digest('hex').slice(0, 12)}`);
process.exit(0);
