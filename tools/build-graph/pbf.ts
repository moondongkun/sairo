import { closeSync, openSync, readSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

export type Tags = Map<string, string>;
export interface Handler {
  /** 좌표 단위는 1e-7도. 태그가 없으면 null */
  node?: (id: number, lon: number, lat: number, tags: Tags | null) => void;
  way?: (id: number, refs: number[], tags: Tags) => void;
  /** type: 0 노드, 1 길, 2 관계 */
  relation?: (id: number, members: { type: number; ref: number; role: string }[], tags: Tags) => void;
}

class Reader {
  b: Uint8Array;
  p: number;
  end: number;
  constructor(b: Uint8Array, p = 0, end = b.length) { this.b = b; this.p = p; this.end = end; }
  uint(): number {
    let x = 0, scale = 1;
    for (;;) {
      const c = this.b[this.p++];
      x += (c & 127) * scale;
      if (c < 128) return x;
      scale *= 128;
    }
  }
  sint(): number { const x = this.uint(); return x % 2 ? -(x + 1) / 2 : x / 2; }
  sub(): Reader { const len = this.uint(); const r = new Reader(this.b, this.p, this.p + len); this.p += len; return r; }
  skip(type: number) {
    if (type === 0) this.uint();
    else if (type === 1) this.p += 8;
    else if (type === 2) { const len = this.uint(); this.p += len; }
    else if (type === 5) this.p += 4;
    else throw new Error(`알 수 없는 형식 ${type}`);
  }
  bytes(): Uint8Array { const r = this.sub(); return this.b.subarray(r.p, r.end); }
}

export function readPbf(path: string, handler: Handler): void {
  const fd = openSync(path, 'r');
  const read = (size: number) => {
    const buf = Buffer.allocUnsafe(size);
    let got = 0;
    while (got < size) { const k = readSync(fd, buf, got, size - got, null); if (!k) return null; got += k; }
    return buf;
  };
  for (;;) {
    const len = read(4);
    if (!len) break;
    const header = new Reader(read(len.readUInt32BE(0))!);
    let type = '', size = 0;
    while (header.p < header.end) {
      const t = header.uint();
      if (t >> 3 === 1) type = Buffer.from(header.bytes()).toString();
      else if (t >> 3 === 3) size = header.uint();
      else header.skip(t & 7);
    }
    const blob = new Reader(read(size)!);
    if (type !== 'OSMData') continue;
    let data: Uint8Array | null = null;
    while (blob.p < blob.end) {
      const t = blob.uint();
      if (t >> 3 === 1) data = blob.bytes();
      else if (t >> 3 === 3) data = inflateSync(blob.bytes());
      else blob.skip(t & 7);
    }
    if (!data) throw new Error('지원하지 않는 압축 방식');
    block(new Reader(data), handler);
  }
  closeSync(fd);
}

function block(r: Reader, handler: Handler): void {
  const raw: Uint8Array[] = [], text: string[] = [], groups: Reader[] = [];
  while (r.p < r.end) {
    const t = r.uint(), field = t >> 3;
    if (field === 1) { const s = r.sub(); while (s.p < s.end) { s.uint(); raw.push(s.bytes()); } }
    else if (field === 2) groups.push(r.sub());
    else if (field === 17) { if (r.uint() !== 100) throw new Error('지원하지 않는 좌표 단위'); }
    else r.skip(t & 7);
  }
  const str = (i: number) => (text[i] ??= Buffer.from(raw[i].buffer, raw[i].byteOffset, raw[i].length).toString());
  for (const g of groups) {
    while (g.p < g.end) {
      const t = g.uint(), field = t >> 3;
      if (field === 2 && handler.node) dense(g.sub(), str, handler.node);
      else if (field === 3 && handler.way) way(g.sub(), str, handler.way);
      else if (field === 4 && handler.relation) relation(g.sub(), str, handler.relation);
      else g.skip(t & 7);
    }
  }
}

function relation(r: Reader, str: (i: number) => string, emit: NonNullable<Handler['relation']>): void {
  let id = 0;
  const part: Record<number, Reader> = {};
  while (r.p < r.end) {
    const t = r.uint(), field = t >> 3;
    if (field === 1) id = r.uint();
    else if ([2, 3, 8, 9, 10].includes(field)) part[field] = r.sub();
    else r.skip(t & 7);
  }
  if (!part[2] || !part[9]) return;
  const tags: Tags = new Map();
  while (part[2].p < part[2].end) tags.set(str(part[2].uint()), str(part[3].uint()));
  const members = [];
  let ref = 0;
  while (part[9].p < part[9].end) members.push({ ref: (ref += part[9].sint()), role: str(part[8].uint()), type: part[10].uint() });
  emit(id, members, tags);
}

function dense(r: Reader, str: (i: number) => string, emit: NonNullable<Handler['node']>): void {
  let ids!: Reader, lats!: Reader, lons!: Reader, kv: Reader | null = null;
  while (r.p < r.end) {
    const t = r.uint(), field = t >> 3;
    if (field === 1) ids = r.sub();
    else if (field === 8) lats = r.sub();
    else if (field === 9) lons = r.sub();
    else if (field === 10) kv = r.sub();
    else r.skip(t & 7);
  }
  let id = 0, lat = 0, lon = 0;
  while (ids.p < ids.end) {
    id += ids.sint(); lat += lats.sint(); lon += lons.sint();
    let tags: Tags | null = null;
    if (kv && kv.p < kv.end) for (let k = kv.uint(); k; k = kv.uint()) (tags ??= new Map()).set(str(k), str(kv.uint()));
    emit(id, lon, lat, tags);
  }
}

function way(r: Reader, str: (i: number) => string, emit: NonNullable<Handler['way']>): void {
  let id = 0, keys: Reader | null = null, vals: Reader | null = null, refs: Reader | null = null;
  while (r.p < r.end) {
    const t = r.uint(), field = t >> 3;
    if (field === 1) id = r.uint();
    else if (field === 2) keys = r.sub();
    else if (field === 3) vals = r.sub();
    else if (field === 8) refs = r.sub();
    else r.skip(t & 7);
  }
  if (!keys || !vals || !refs) return;
  const tags: Tags = new Map();
  while (keys.p < keys.end) tags.set(str(keys.uint()), str(vals.uint()));
  const list: number[] = [];
  let ref = 0;
  while (refs.p < refs.end) list.push((ref += refs.sint()));
  emit(id, list, tags);
}
