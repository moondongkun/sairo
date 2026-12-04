/** 사람이 눈으로 확인하는 현실 사례 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildOrdered, decodeNetwork, MeetingFinder, nearestNode, placesByNode, recommend, type Goal, type Place } from '../packages/engine/src/index.ts';

const load = (f: string) => gunzipSync(readFileSync(new URL(`../data/graph/${f}`, import.meta.url)));
const g = decodeNetwork(load('roads.bin')), h = buildOrdered(g.n, g);
const places: Place[] = JSON.parse(load('places.bin').toString());
const finder = new MeetingFinder(h, places.filter((p) => p.node !== undefined).map((p) => p.node!));
const at = placesByNode(places);
const find = (name: string) => places.find((p) => p.name === name) ?? (() => { throw new Error(`장소 없음: ${name}`); })();
const min = (t: number) => Math.round(t / 600);
for (const names of [['강남역', '홍대입구역'], ['서울역', '부산역'], ['수원역', '인천역', '의정부역'], ['서울역', '대전역'], ['잠실역', '신촌역', '노원역', '사당역'], ['대구역', '광주역'], ['해운대역', '서면역'], ['강릉역', '서울역'], ['천안역', '청주역', '세종특별자치시'], ['제주시', '서귀포시'], ['제주시', '서울역']]) {
  let s: number[];
  try { s = names.map((n) => { const p = find(n); return nearestNode(g, p.x, p.y); }); } catch (e) { console.log((e as Error).message); continue; }
  console.log(`\n${names.join(' + ')}`);
  for (const goal of ['fair', 'quick'] as Goal[]) {
    const list = recommend((accept) => finder.search(s, goal, accept), (v) => at.get(v)!).map((m) => `${m.reason} ${m.place.name}(${m.times.map(min).join('/')}분, 음식점 ${m.place.food})`);
    console.log(`  ${goal}: ${list.join('  ') || '만날 수 있는 장소 없음'}`);
  }
}
