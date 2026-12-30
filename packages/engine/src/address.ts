/** 도로명주소와 지번 주소를 기기 안에서 찾는다. 자료 형식은 docs/address.md 참고. */
/** 길 하나, 또는 지번이 붙는 동·리 하나 */
export interface Road {
  /** 시도와 시군구. 리는 읍면까지 */
  region: string;
  /** 길이나 동·리 이름. 산 번지는 "진관동 산"처럼 따로 둔다 */
  name: string;
  /** 번호 순서. 번호를 모르는 길은 main이 0인 점 하나만 있다. 좌표는 1e-5도 */
  points: { main: number; sub: number; x: number; y: number }[];
}
export interface AddressHit {
  label: string;
  region: string;
  lon: number;
  lat: number;
  /** exact는 자료에 있는 주소, near는 이웃 번호로 짐작한 자리, road는 번호 없이 길이나 동만 찾은 것 */
  match: 'exact' | 'near' | 'road';
}
export interface Address { words: string[]; /** 길 이름. 지번이면 동·리 이름 */ road: string; main: number; sub: number; /** 지번 주소 */ lot: boolean }

const ROAD = /^(?=.*[가-힣].*(?:로|길))[가-힣A-Za-z0-9.·]*[가-힣0-9](?:대로|로|길)(?:\d+번?[가-힣]?길)?$/;

/** "서울 은평구 진관4로 48-8", "진관4로48-8"을 나눈다. 도로명이 없으면 null */
export function parseAddress(text: string): Address | null {
  const clean = text.replace(/\(.*$/, '').replace(/,/g, ' ').replace(/\s*-\s*/g, '-').trim();
  // 길 이름 뒤에 붙여 쓴 번호를 뗀다. "강남대로10길"처럼 뒤에 길이 이어지면 이름의 일부다.
  const spaced = clean.replace(/(로|길)\s+(\d+번?[가-힣]?길)/g, '$1$2').replace(/(로|길)(\d+(?:-\d+)?)(?=\s|$)/g, '$1 $2');
  const words = spaced.split(/\s+/);
  const at = words.findLastIndex((w) => ROAD.test(w));
  if (at < 0) return null;
  const rest = words.slice(at + 1).filter((w) => w !== '지하'), number = rest[0]?.match(/^(\d+)(?:-(\d+))?(?:번지?|호)?$/);
  return { words: words.slice(0, at), road: words[at], main: number ? +number[1] : 0, sub: +(number?.[2] ?? 0), lot: false };
}

const DONG = /^[가-힣]+\d*(?:동|리|가)$|^[가-힣]+(?:로|동)\d가$/;

/** "은평구 진관동 산 12-3", "진관동12-3번지"를 나눈다. 동·리 바로 뒤에 번호가 없으면 null */
export function parseLot(text: string): Address | null {
  const clean = text.replace(/\(.*$/, '').replace(/,/g, ' ').replace(/\s*-\s*/g, '-').trim();
  const words = clean.replace(/(동|리|가)\s*산?\s*\d+(?:-\d+)?(?:번지)?(?=\s|$)/, (m, end: string) => `${end}${m.includes('산') ? ' 산' : ''} ${m.replace(/[^\d-]/g, '')}`).split(/\s+/);
  for (let i = words.length - 2; i >= 0; i--) {
    if (!DONG.test(words[i])) continue;
    const hill = words[i + 1] === '산', number = words[i + 1 + +hill]?.match(/^(\d+)(?:-(\d+))?(?:번지?)?$/);
    if (number) return { words: words.slice(0, i), road: words[i] + (hill ? ' 산' : ''), main: +number[1], sub: +(number[2] ?? 0), lot: true };
  }
  return null;
}

/** 이름들, 길마다 지역과 점의 수, 점마다 번호와 앞 점과의 차이를 가변 길이 정수로 적는다. */
export function encodeAddresses(roads: Road[]): Uint8Array {
  const sorted = [...roads].sort((a, b) => (a.region < b.region ? -1 : a.region > b.region ? 1 : a.name < b.name ? -1 : 1));
  const regions = [...new Set(sorted.map((r) => r.region))], text = new TextEncoder().encode(JSON.stringify([regions, sorted.map((r) => r.name).join('\n')]));
  const columns: number[][] = [[], [], [], [], [], []];
  const uint = (c: number[], v: number) => { for (; v > 127; v = Math.floor(v / 128)) c.push((v % 128) | 128); c.push(v); };
  const sint = (c: number[], v: number) => uint(c, v < 0 ? -2 * v - 1 : 2 * v);
  let region = 0, x = 0, y = 0;
  for (const r of sorted) {
    const next = regions.indexOf(r.region);
    uint(columns[0], next - region);
    region = next;
    uint(columns[1], r.points.length);
    let main = 0, sub = 0;
    for (const p of r.points) {
      uint(columns[2], p.main - main);
      uint(columns[3], p.main === main ? p.sub - sub : p.sub);
      sint(columns[4], p.x - x);
      sint(columns[5], p.y - y);
      ({ main, sub, x, y } = p);
    }
  }
  const parts = [text, ...columns.map((c) => Uint8Array.from(c))], out = new Uint8Array(4 * parts.length + parts.reduce((n, p) => n + p.length, 0)), view = new DataView(out.buffer);
  let at = 4 * parts.length;
  parts.forEach((p, i) => { view.setUint32(4 * i, p.length, true); out.set(p, at); at += p.length; });
  return out;
}

/** 지역 이름을 견줄 꼴로 바꾼다. "수원시 장안구"와 "수원장안구"가 같아진다. */
const plain = (s: string) => s.replace(/(특별|광역|특별자치|통합특별)?시$|도$/, '').replace(/[시\s]/g, '');

/** 본번이 이만큼 안에서 떨어진 지번이면 그 근처로 본다. */
const LOT_GAP = 5;

export class AddressBook {
  private readonly regions: string[];
  private readonly names: string[];
  private readonly byName = new Map<string, number[]>();
  private readonly region: Uint16Array;
  private readonly first: Int32Array;
  private readonly main: Int32Array;
  private readonly sub: Int32Array;
  /** 점의 좌표(1e-5도). 점은 길 순서, 번호 순서로 늘어서 있다 */
  readonly x: Int32Array;
  readonly y: Int32Array;

  constructor(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset), sizes = Array.from({ length: 7 }, (_, i) => view.getUint32(4 * i, true));
    let at = 28;
    const parts = sizes.map((n) => bytes.subarray(at, (at += n)));
    const [regions, names] = JSON.parse(new TextDecoder().decode(parts[0])) as [string[], string];
    this.regions = regions;
    this.names = names.split('\n');
    this.names.forEach((n, r) => { const same = this.byName.get(n); if (same) same.push(r); else this.byName.set(n, [r]); });
    const read = (b: Uint8Array) => { let p = 0; return () => { let v = 0, scale = 1; for (;;) { const c = b[p++]; v += (c & 127) * scale; if (c < 128) return v; scale *= 128; } }; };
    const [region, count, main, sub, dx, dy] = parts.slice(1).map(read), sign = (v: number) => (v % 2 ? -(v + 1) / 2 : v / 2);
    const n = this.names.length;
    this.region = new Uint16Array(n);
    this.first = new Int32Array(n + 1);
    for (let r = 0, now = 0; r < n; r++) { this.region[r] = now += region(); this.first[r + 1] = this.first[r] + count(); }
    const total = this.first[n];
    this.main = new Int32Array(total); this.sub = new Int32Array(total); this.x = new Int32Array(total); this.y = new Int32Array(total);
    for (let r = 0, x = 0, y = 0; r < n; r++) for (let i = this.first[r], m = 0, s = 0; i < this.first[r + 1]; i++) {
      const step = main(), next = sub();
      s = step ? next : s + next;
      m += step;
      this.main[i] = m; this.sub[i] = s;
      this.x[i] = x += sign(dx()); this.y[i] = y += sign(dy());
    }
  }

  /** 점 하나의 주소. 번호를 모르는 길이면 길 이름만 준다. */
  point(i: number): { region: string; address: string } {
    let lo = 0, hi = this.names.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.first[mid] <= i) lo = mid; else hi = mid - 1; }
    return { region: this.regions[this.region[lo]], address: this.names[lo] + (this.main[i] ? ` ${this.main[i]}${this.sub[i] ? `-${this.sub[i]}` : ''}` : '') };
  }

  /** 이름과 번호가 정확히 같은 점들 */
  points({ road, main, sub }: Address): number[] {
    return (this.byName.get(road) ?? []).flatMap((r) => { const out = []; for (let i = this.first[r]; i < this.first[r + 1]; i++) if (this.main[i] === main && this.sub[i] === sub) out.push(i); return out; });
  }

  /** 주소로 찾는다. 이름이 정확히 같은 길이 먼저이고, 그다음은 그 글자로 시작하는 길이다. */
  search(text: string, limit = 12): AddressHit[] {
    const a = parseAddress(text) ?? parseLot(text);
    return a ? this.find(a, limit) : [];
  }

  find(a: Address, limit = 12): AddressHit[] {
    // 자료의 시도 이름이 바뀌었을 수 있어, 맞는 낱말이 많은 지역을 앞에 두기만 하고 빼지는 않는다.
    const words = a.words.map(plain).filter(Boolean), known = this.regions.map((r) => { const s = r.replace(/[시\s]/g, ''); return words.reduce((n, w) => n + +s.includes(w), 0); });
    let list = this.byName.get(a.road) ?? [];
    // "구로3동"처럼 행정동으로 적으면 숫자를 뺀 법정동으로 찾는다.
    if (!list.length && a.lot) list = this.byName.get(a.road.replace(/제?\d+동/, '동')) ?? [];
    if (!a.main) list = [...list, ...this.names.flatMap((n, r) => (n !== a.road && n.startsWith(a.road) ? [r] : []))];
    return list.map((r) => {
      const hit = this.locate(r, a);
      return { hit, score: +(this.names[r] === a.road) * 100 + known[this.region[r]] * 10 + (hit.match === 'exact' ? 2 : hit.match === 'near' ? 1 : 0) };
    }).sort((p, q) => q.score - p.score).slice(0, limit).map(({ hit }) => hit);
  }

  private locate(r: number, { main, sub, lot }: Address): AddressHit {
    const name = this.names[r], region = this.regions[this.region[r]], from = this.first[r], to = this.first[r + 1];
    const give = (x: number, y: number, match: AddressHit['match']): AddressHit => ({ label: match === 'road' ? name : `${name} ${main}${sub ? `-${sub}` : ''}`, region, lon: x / 1e5, lat: y / 1e5, match });
    const middle = (from + to) >> 1;
    if (!main || (to - from === 1 && !this.main[from])) return give(this.x[middle], this.y[middle], 'road');
    // 본번이 같으면 부번이 가장 가까운 곳을 쓴다.
    let same = -1;
    for (let i = from; i < to; i++) if (this.main[i] === main && (same < 0 || Math.abs(this.sub[i] - sub) < Math.abs(this.sub[same] - sub))) same = i;
    if (same >= 0) return give(this.x[same], this.y[same], this.sub[same] === sub ? 'exact' : 'near');
    if (lot) {
      // 지번은 순서대로 늘어서지 않지만 가까운 번호끼리 모여 있는 편이다. 가장 가까운 본번을 쓴다.
      let best = from;
      for (let i = from; i < to; i++) if (Math.abs(this.main[i] - main) < Math.abs(this.main[best] - main)) best = i;
      return give(this.x[best], this.y[best], Math.abs(this.main[best] - main) <= LOT_GAP ? 'near' : 'road');
    }
    // 길의 왼쪽은 홀수, 오른쪽은 짝수이고 번호 1은 약 10m다. 같은 쪽의 앞뒤 번호 사이를 나눈다.
    const around = (odd: boolean) => {
      let low = -1, high = -1;
      for (let i = from; i < to; i++) if (!odd || (this.main[i] - main) % 2 === 0) { if (this.main[i] < main) low = i; else if (high < 0) high = i; }
      return [low, high];
    };
    let [low, high] = around(true);
    if (low < 0 || high < 0) [low, high] = around(false);
    if (low >= 0 && high >= 0) {
      const t = (main - this.main[low]) / (this.main[high] - this.main[low]);
      return give(this.x[low] + t * (this.x[high] - this.x[low]), this.y[low] + t * (this.y[high] - this.y[low]), 'near');
    }
    const end = low >= 0 ? low : high;
    return give(this.x[end], this.y[end], Math.abs(this.main[end] - main) <= 20 ? 'near' : 'road');
  }
}
