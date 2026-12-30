/** 아파트, 건물, 학교 같은 곳을 이름으로 기기 안에서 찾는다. 자료 형식은 docs/address.md 참고. */
import type { AddressBook } from './address.ts';

export interface Named {
  name: string;
  /** 법정동·리 이름. 모르면 빈 글자 */
  dong: string;
  /** 주소 자료의 점 번호. 주소를 모르면 가장 가까운 점 */
  point: number;
  /** 그 점에서 떨어진 정도(1e-5도). 주소가 그 점과 같으면 0 */
  dx: number;
  dy: number;
  /** 얼마나 널리 알려진 곳인지 0~7. 이름이 비슷하게 맞을 때 앞에 둔다 */
  fame: number;
}
export interface NameHit {
  label: string;
  /** 시군구와 동, 주소 */
  detail: string;
  lon: number;
  lat: number;
  /** 글자가 조금 다르지만 비슷한 이름 */
  close: boolean;
}

/** 견줄 꼴로 바꾼다. 띄어쓰기와 부호, 대소문자, 흔히 빼고 부르는 "아파트"를 무시한다. */
export function plainName(name: string): string {
  const s = name.toLowerCase().replace(/[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g, ''), short = s.replace(/아파트/g, '');
  return short.length >= 2 ? short : s;
}

/** 주소 자료가 바뀌면 점 번호가 어긋난다. 그때는 읽지 않게 확인용 값을 함께 적는다. */
const stamp = (book: AddressBook) => { let h = book.x.length; for (let i = 0; i < book.x.length; i += 97) h = (Math.imul(h, 31) + book.x[i] + book.y[i]) | 0; return h >>> 0; };

/** 동 이름들, 이름들, 그리고 이름마다 점 번호의 차이, 동, 알려진 정도와 좌표 차이를 가변 길이 정수로 적는다. */
export function encodeNames(list: Named[], book: AddressBook): Uint8Array {
  const sorted = [...list].sort((a, b) => a.point - b.point || (a.name < b.name ? -1 : 1)), dongs = [...new Set(sorted.map((n) => n.dong))], at = new Map(dongs.map((d, i) => [d, i]));
  const text = new TextEncoder().encode(JSON.stringify([stamp(book), dongs, sorted.map((n) => n.name).join('\n')])), columns: number[][] = [[], [], [], []];
  const uint = (c: number[], v: number) => { for (; v > 127; v = Math.floor(v / 128)) c.push((v % 128) | 128); c.push(v); };
  const sint = (c: number[], v: number) => uint(c, v < 0 ? -2 * v - 1 : 2 * v);
  let point = 0, dong = 0;
  for (const n of sorted) {
    const moved = n.dx !== 0 || n.dy !== 0, d = at.get(n.dong)!;
    uint(columns[0], n.point - point);
    sint(columns[1], d - dong);
    columns[2].push(n.fame * 2 + +moved);
    if (moved) { sint(columns[3], n.dx); sint(columns[3], n.dy); }
    point = n.point; dong = d;
  }
  const parts = [text, ...columns.map((c) => Uint8Array.from(c))], out = new Uint8Array(4 * parts.length + parts.reduce((n, p) => n + p.length, 0)), view = new DataView(out.buffer);
  let to = 4 * parts.length;
  parts.forEach((p, i) => { view.setUint32(4 * i, p.length, true); out.set(p, to); to += p.length; });
  return out;
}

const FIRST = 0xac00;
/** 한글 한 글자를 첫소리, 가운뎃소리, 끝소리로 풀어 넣는다. 끝소리가 없으면 넣지 않는다. */
function jamo(code: number, out: number[]): void {
  if (code >= FIRST && code <= 0xd7a3) {
    const k = code - FIRST, last = k % 28;
    out.push(1 + Math.floor(k / 588), 21 + Math.floor((k % 588) / 28));
    if (last) out.push(42 + last);
  } else out.push(code < 128 ? 70 + (code % 58) : 0);
}

/**
 * 글 안에서 query와 가장 비슷한 부분을 찾아, 고쳐야 하는 낱소리의 수를 돌려준다(Myers의 비트 병렬 방법).
 * 낱소리 31개까지만 본다.
 */
export class Closeness {
  /** 이만큼까지 달라도 비슷하다고 본다. */
  readonly allow: number;
  private readonly size: number;
  private readonly masks = new Int32Array(128);

  constructor(query: string) {
    const units = spell(query);
    this.size = Math.min(31, units.length);
    for (let i = 0; i < this.size; i++) this.masks[units[i]] |= 1 << i;
    this.allow = this.size < 6 ? 0 : this.size < 9 ? 1 : this.size < 18 ? 2 : 3;
  }

  /** units의 [from, to) 구간(spell로 푼 것)에서 가장 비슷한 부분과의 차이 */
  of(units: Uint8Array, from = 0, to = units.length): number {
    const { masks, size } = this, top = 1 << (size - 1), all = size === 31 ? 0x7fffffff : (1 << size) - 1;
    let plus = all, minus = 0, now = size, best = size;
    for (let i = from; i < to; i++) {
      const eq = masks[units[i]], zero = (((eq & plus) + plus) ^ plus) | eq | minus;
      const up = (minus | ~(zero | plus)) & all, down = plus & zero;
      if (up & top) now++; else if (down & top) now--;
      const shifted = up << 1;
      plus = ((down << 1) | ~(zero | shifted)) & all;
      minus = shifted & zero & all;
      if (now < best) best = now;
    }
    return best;
  }
}

/** 글을 낱소리로 푼다. */
export function spell(text: string): Uint8Array {
  const units: number[] = [];
  for (let i = 0; i < text.length; i++) jamo(text.charCodeAt(i), units);
  return Uint8Array.from(units);
}

export class NameBook {
  private readonly book: AddressBook;
  private readonly names: string[];
  private readonly dongs: string[];
  /** 견줄 꼴의 이름을 줄바꿈으로 이은 것과 이름마다 시작하는 자리 */
  private readonly text: string;
  private readonly begin: Int32Array;
  private readonly point: Int32Array;
  private readonly dong: Int32Array;
  private readonly fame: Uint8Array;
  private readonly x: Int32Array;
  private readonly y: Int32Array;

  /** 이름을 낱소리로 푼 것과 이름마다 시작하는 자리. 비슷한 이름을 처음 찾을 때 만든다 */
  private sounds: { units: Uint8Array; first: Int32Array } | undefined;

  constructor(bytes: Uint8Array, book: AddressBook) {
    const view = new DataView(bytes.buffer, bytes.byteOffset), sizes = Array.from({ length: 5 }, (_, i) => view.getUint32(4 * i, true));
    let at = 20;
    const parts = sizes.map((n) => bytes.subarray(at, (at += n))), [mark, dongs, names] = JSON.parse(new TextDecoder().decode(parts[0])) as [number, string[], string];
    if (mark !== stamp(book)) throw new Error('이름 자료와 주소 자료의 짝이 맞지 않습니다');
    this.book = book;
    this.dongs = dongs;
    this.names = names.split('\n');
    const n = this.names.length, read = (b: Uint8Array) => { let p = 0; return () => { let v = 0, scale = 1; for (;;) { const c = b[p++]; v += (c & 127) * scale; if (c < 128) return v; scale *= 128; } }; };
    const [point, dong, , moved] = parts.slice(1).map(read), sign = (v: number) => (v % 2 ? -(v + 1) / 2 : v / 2);
    this.begin = new Int32Array(n + 1);
    this.point = new Int32Array(n); this.dong = new Int32Array(n); this.fame = new Uint8Array(n); this.x = new Int32Array(n); this.y = new Int32Array(n);
    const plain = this.names.map(plainName);
    this.text = plain.join('\n');
    for (let i = 0, p = 0, d = 0; i < n; i++) {
      const flags = parts[3][i];
      this.begin[i + 1] = this.begin[i] + plain[i].length + 1;
      this.point[i] = p += point();
      this.dong[i] = d += sign(dong());
      this.fame[i] = flags >> 1;
      this.x[i] = book.x[p] + (flags & 1 ? sign(moved()) : 0);
      this.y[i] = book.y[p] + (flags & 1 ? sign(moved()) : 0);
    }
  }

  get size(): number { return this.names.length; }

  /** 이름으로 찾는다. 띄어쓰기, 낱말 순서, 앞에 붙인 지역, 뒤의 동·호수는 달라도 된다. 없으면 글자가 조금 다른 이름을 찾는다. near를 주면 이름이 같은 곳 가운데 가까운 곳이 앞에 온다. */
  search(query: string, limit = 12, near?: { lon: number; lat: number }): NameHit[] {
    const clean = query.replace(/\([^)]*\)?/g, ' ').replace(/(?<=\s|^)(제?\d+[동층호]|[bB]\d+층?|\d+-\d+호)(?=\s|$)/g, ' ').trim();
    const words = clean.split(/\s+/).map(plainName).filter((w) => w && w !== '아파트'), whole = plainName(clean);
    if (whole.length < 2) return [];
    const found = new Map<number, number>();
    for (const i of this.having(whole)) found.set(i, this.score(i, whole));
    if (words.length > 1) for (const i of this.scattered(words)) if (!found.has(i)) found.set(i, this.score(i, words.reduce((a, b) => (b.length > a.length ? b : a))) - 300);
    const shown = new Map<string, number>();
    // 멀수록 조금씩 깎는다. 10km에 24점, 100km에 84점이라 이름이 얼마나 맞는지가 먼저다.
    const far = (i: number) => (near ? 35 * Math.log(1 + Math.hypot((this.x[i] / 1e5 - near.lon) * 88, (this.y[i] / 1e5 - near.lat) * 111) / 10) : 0);
    const rank = (scores: Map<number, number>, close: boolean) => [...scores].map(([i, v]): [number, number] => [i, v - far(i)]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).filter(([i]) => {
      // 한 건물에 "○○현대백화점"처럼 비슷한 이름이 수십 개 있기도 하다. 한 자리에서는 둘만 보여준다.
      const spot = `${this.x[i]},${this.y[i]}`, n = (shown.get(spot) ?? 0) + 1;
      shown.set(spot, n);
      return n <= 2;
    }).slice(0, limit).map(([i]) => this.hit(i, close));
    if (found.size) return rank(found, false);
    return rank(this.similar(whole, words), true);
  }

  /** 이름에 그 글자가 들어 있는 번호들 */
  private having(part: string): number[] {
    const out: number[] = [], { text, begin } = this;
    for (let p = text.indexOf(part); p >= 0;) {
      const i = this.owner(p);
      out.push(i);
      p = text.indexOf(part, begin[i + 1]);
    }
    return out;
  }
  private owner(p: number): number {
    let lo = 0, hi = this.names.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.begin[mid] <= p) lo = mid; else hi = mid - 1; }
    return lo;
  }
  private plain(i: number): string { return this.text.slice(this.begin[i], this.begin[i + 1] - 1); }
  /** 시군구, 동, 길 이름을 견줄 꼴로 이은 것 */
  private around(i: number): string {
    const { region, address } = this.book.point(this.point[i]);
    return plainName(`${region} ${this.dongs[this.dong[i]]} ${address}`);
  }

  /** 낱말마다 이름이나 주소에 들어 있는 것. 적어도 한 낱말은 이름에 있어야 한다. */
  private scattered(words: string[]): number[] {
    const lists = words.filter((w) => w.length > 1).map((w) => this.having(w)).filter((l) => l.length).sort((a, b) => a.length - b.length), out = new Set<number>();
    // 흔한 낱말만으로는 너무 많으니 드문 쪽부터 본다.
    for (const list of lists.slice(0, 2)) if (list.length < 40_000) for (const i of list) { const name = this.plain(i), rest = words.filter((w) => !name.includes(w)); if (!rest.length || rest.every((w) => this.around(i).includes(w))) out.add(i); }
    return [...out];
  }

  private listen(): { units: Uint8Array; first: Int32Array } {
    const { text } = this, all = new Uint8Array(text.length * 3), first = new Int32Array(this.names.length + 1), one: number[] = [];
    let n = 0, i = 0;
    for (let p = 0; p < text.length; p++) {
      const c = text.charCodeAt(p);
      if (c === 10) { first[++i] = n; continue; }
      one.length = 0;
      jamo(c, one);
      for (const u of one) all[n++] = u;
    }
    first[this.names.length] = n;
    return { units: all.slice(0, n), first };
  }

  private similar(whole: string, words: string[]): Map<number, number> {
    const out = new Map<number, number>(), { begin } = this, { units, first } = (this.sounds ??= this.listen());
    const look = (query: string, others: string[]) => {
      const near = new Closeness(query);
      if (!near.allow) return;
      for (let i = 0; i < this.names.length; i++) {
        const length = begin[i + 1] - 1 - begin[i];
        if (length * 2 < query.length) continue;
        const d = near.of(units, first[i], first[i + 1]);
        if (d > near.allow || (others.length && !others.every((w) => this.around(i).includes(w)))) continue;
        out.set(i, 1000 - 200 * d - 10 * Math.abs(length - query.length) + this.fame[i] * 5);
      }
    };
    look(whole, []);
    // "관악구 센타스퀘어"처럼 지역을 앞에 적은 경우
    if (!out.size && words.length > 1) for (const w of [...words].sort((a, b) => b.length - a.length).slice(0, 2)) look(w, words.filter((o) => o !== w));
    return out;
  }

  private score(i: number, part: string): number {
    const name = this.plain(i), at = name.indexOf(part);
    return (name === part ? 1000 : at === 0 ? 500 : 0) + this.fame[i] * 40 - Math.min(name.length, 40) * 6;
  }

  private hit(i: number, close: boolean): NameHit {
    const { region, address } = this.book.point(this.point[i]), exact = this.x[i] === this.book.x[this.point[i]] && this.y[i] === this.book.y[this.point[i]];
    return { label: this.names[i], detail: `${[...new Set(region.split(' '))].join(' ')}${this.dongs[this.dong[i]] ? ` ${this.dongs[this.dong[i]]}` : ''}${exact ? `, ${address}` : ''}`, lon: this.x[i] / 1e5, lat: this.y[i] / 1e5, close };
  }
}
