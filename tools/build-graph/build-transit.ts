import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { encodeTransit, type Place } from '../../packages/engine/src/index.ts';
import { loadServices } from './services.ts';
import { buildTransit } from './transit.ts';

const root = new URL('../../', import.meta.url);
const places: Place[] = JSON.parse(gunzipSync(readFileSync(new URL('data/graph/places.bin', root))).toString());
const bytes = gzipSync(encodeTransit(buildTransit(loadServices(places.filter((p) => p.kind === 'station')))), { level: 9 });
for (const dir of ['data/graph/', 'apps/mobile/public/graph/']) {
  mkdirSync(new URL(dir, root), { recursive: true });
  writeFileSync(new URL(`${dir}transit.bin`, root), bytes);
}
console.log(`저장: 대중교통 ${(bytes.length / 1e6).toFixed(1)}MB`);
