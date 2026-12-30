import { INF, type Hierarchy } from './cch.ts';

/**
 * fair: 가장 늦는 사람의 시간 최소(동점이면 합계).
 * quick: 합계 + 가장 늦는 사람의 시간 최소. 합계만 쓰면 2명일 때 한쪽 집 앞이 답이 된다.
 */
export type Goal = 'fair' | 'quick';

export interface Meeting {
  node: number;
  /** 사람별 이동시간 (0.1초) */
  times: number[];
}

/** 장소에 덧붙은 시간(extra)은 모두가 그만큼 더 걸린 것으로 친다. */
export function meetingCost(max: number, sum: number, people: number, extra: number, goal: Goal): number {
  return goal === 'fair' ? (max + extra) * FAIR_SCALE + sum : sum + max + (people + 1) * extra;
}

export interface SearchStats {
  expanded: number;
}

export const MAX_PEOPLE = 8;
const FAIR_SCALE = 2 ** 24;

/**
 * 여러 출발지의 최적 만남 장소를 정확하게 찾는다. 동작과 증명은 docs/algorithm.md 참고.
 */
export class MeetingFinder {
  readonly h: Hierarchy;
  /** v의 하위 구역은 [low[v], v]다 */
  readonly low: Int32Array;
  private readonly firstChild: Int32Array;
  private readonly sibling: Int32Array;
  private readonly roots: number[] = [];
  private readonly isPlace: Uint8Array;
  private readonly hasPlace: Uint8Array;
  /** 장소마다 덧붙는 시간(0.1초) */
  private readonly extra: Int32Array;
  /** v의 하위 구역 안 장소의 가장 작은 extra */
  private readonly leastExtra: Int32Array;
  /** 상향 간선 (v, u)마다: u에서 v의 하위 구역 안 가장 가까운 장소까지의 시간 */
  private readonly reach: Int32Array;
  private readonly dist: Int32Array;
  private readonly lower = new Float64Array(MAX_PEOPLE);
  private touched: number[] = [];
  private readonly heap = new Heap();

  constructor(h: Hierarchy, places: ArrayLike<number>, extra?: ArrayLike<number>) {
    const { n, first, head } = h;
    this.h = h;
    this.low = new Int32Array(n);
    this.firstChild = new Int32Array(n).fill(-1);
    this.sibling = new Int32Array(n).fill(-1);
    for (let v = 0; v < n; v++) this.low[v] = v;
    for (let v = 0; v < n; v++) {
      if (first[v] === first[v + 1]) {
        this.roots.push(v);
        continue;
      }
      const p = head[first[v]];
      if (this.low[v] < this.low[p]) this.low[p] = this.low[v];
      this.sibling[v] = this.firstChild[p];
      this.firstChild[p] = v;
    }
    this.isPlace = new Uint8Array(n);
    this.hasPlace = new Uint8Array(n);
    this.extra = new Int32Array(n);
    this.leastExtra = new Int32Array(n);
    this.reach = new Int32Array(head.length);
    this.dist = new Int32Array(n * MAX_PEOPLE).fill(INF);
    this.setPlaces(places, extra);
  }

  /** 후보 장소를 바꾼다. extra는 장소마다 덧붙일 시간(0.1초, 0 이상)이다. */
  setPlaces(places: ArrayLike<number>, extra?: ArrayLike<number>): void {
    const { n, first, head, down } = this.h;
    const { reach, isPlace, hasPlace, leastExtra } = this;
    isPlace.fill(0);
    hasPlace.fill(0);
    reach.fill(INF);
    this.extra.fill(0);
    leastExtra.fill(INF);
    for (let i = 0; i < places.length; i++) {
      isPlace[places[i]] = 1;
      this.extra[places[i]] = extra?.[i] ?? 0;
    }
    // inside[v]: v에서 v의 하위 구역 안 가장 가까운 장소까지의 시간
    const inside = new Int32Array(n).fill(INF);
    for (let v = 0; v < n; v++) {
      if (isPlace[v]) {
        inside[v] = 0;
        hasPlace[v] = 1;
        if (this.extra[v] < leastExtra[v]) leastExtra[v] = this.extra[v];
      }
      if (!hasPlace[v]) continue;
      const begin = first[v], end = first[v + 1];
      for (let a = begin; a < end; a++) {
        const viaV = down[a] + inside[v];
        if (viaV < reach[a]) reach[a] = viaV;
      }
      if (begin === end) continue;
      const parent = head[begin];
      hasPlace[parent] = 1;
      if (leastExtra[v] < leastExtra[parent]) leastExtra[parent] = leastExtra[v];
      if (reach[begin] < inside[parent]) inside[parent] = reach[begin];
      let p = first[parent];
      for (let a = begin + 1; a < end; a++) {
        while (head[p] !== head[a]) p++;
        if (reach[a] < reach[p]) reach[p] = reach[a];
      }
    }
  }

  /**
   * 좋은 장소부터 차례로 accept에 넘긴다. accept가 false를 돌려주면 멈춘다.
   * 순서대로 나오므로 원하는 개수만 찾고 끝낼 수 있다. timeOnly면 extra를 빼고 시간만 비교한다.
   */
  search(sources: ArrayLike<number>, goal: Goal, accept: (m: Meeting) => boolean, timeOnly = false): SearchStats {
    const k = sources.length;
    if (k < 1 || k > MAX_PEOPLE) throw new RangeError(`출발지는 1~${MAX_PEOPLE}개여야 합니다`);
    const { first, head, up, down } = this.h;
    const { dist, heap, firstChild, sibling, hasPlace, isPlace } = this;
    const K = MAX_PEOPLE;
    const weight = timeOnly ? 0 : 1;
    let expanded = 0;
    heap.clear();

    for (let i = 0; i < k; i++) {
      let v = sources[i];
      dist[v * K + i] = 0;
      for (;;) {
        this.touched.push(v);
        const dv = dist[v * K + i];
        const end = first[v + 1];
        if (dv < INF) {
          for (let a = first[v]; a < end; a++) {
            const at = head[a] * K + i;
            const d = dv + up[a];
            if (d < dist[at]) dist[at] = d;
          }
        }
        if (first[v] === end) break;
        v = head[first[v]];
      }
    }

    for (const r of this.roots) if (hasPlace[r]) this.pushCell(r, sources, k, goal, weight);

    while (heap.size > 0) {
      const key = heap.minKey();
      const item = heap.pop();
      if (item < 0) {
        const node = ~item;
        const times: number[] = [];
        for (let i = 0; i < k; i++) times.push(dist[node * K + i]);
        if (!accept({ node, times })) break;
        continue;
      }
      let v = item;
      // 자식이 바로 다음 순서면 힙을 거치지 않고 내려간다.
      for (;;) {
        expanded++;
        this.touched.push(v);
        const base = v * K;
        const end = first[v + 1];
        for (let a = first[v]; a < end; a++) {
          const w = down[a];
          if (w >= INF) continue;
          const from = head[a] * K;
          for (let i = 0; i < k; i++) {
            const d = dist[from + i] + w;
            if (d < dist[base + i]) dist[base + i] = d;
          }
        }
        if (isPlace[v]) {
          for (let i = 0; i < k; i++) this.lower[i] = dist[base + i];
          const cost = this.cost(k, goal, weight * this.extra[v]);
          if (cost < Infinity) heap.push(cost, ~v);
        }
        let only = -1, count = 0;
        for (let c = firstChild[v]; c >= 0; c = sibling[c]) {
          if (hasPlace[c]) {
            only = c;
            count++;
          }
        }
        if (count === 1) {
          const cost = this.cellCost(only, sources, k, goal, weight);
          if (cost === Infinity) break;
          if (cost <= key || heap.size === 0 || cost <= heap.minKey()) {
            v = only;
            continue;
          }
          heap.push(cost, only);
        } else if (count > 1) {
          for (let c = firstChild[v]; c >= 0; c = sibling[c]) if (hasPlace[c]) this.pushCell(c, sources, k, goal, weight);
        }
        break;
      }
    }

    for (const v of this.touched) dist.fill(INF, v * K, v * K + k);
    this.touched = [];
    return { expanded };
  }

  /** 가장 좋은 장소 하나. 모두가 갈 수 있는 장소가 없으면 null. */
  best(sources: ArrayLike<number>, goal: Goal = 'fair'): Meeting | null {
    let found: Meeting | null = null;
    this.search(sources, goal, (m) => {
      found = m;
      return false;
    });
    return found;
  }

  private pushCell(v: number, sources: ArrayLike<number>, k: number, goal: Goal, weight: number): void {
    const cost = this.cellCost(v, sources, k, goal, weight);
    if (cost < Infinity) this.heap.push(cost, v);
  }

  /** v의 하위 구역에 있는 어떤 장소도 이 값보다 좋을 수 없다. */
  private cellCost(v: number, sources: ArrayLike<number>, k: number, goal: Goal, weight: number): number {
    const { first, head } = this.h;
    const { dist, reach, lower, low } = this;
    const end = first[v + 1];
    for (let i = 0; i < k; i++) {
      const s = sources[i];
      lower[i] = s >= low[v] && s <= v ? 0 : INF;
    }
    for (let a = first[v]; a < end; a++) {
      const r = reach[a];
      if (r >= INF) continue;
      const from = head[a] * MAX_PEOPLE;
      for (let i = 0; i < k; i++) {
        const d = dist[from + i] + r;
        if (d < lower[i]) lower[i] = d;
      }
    }
    return this.cost(k, goal, weight * this.leastExtra[v]);
  }

  private cost(k: number, goal: Goal, extra: number): number {
    let max = 0, sum = 0;
    for (let i = 0; i < k; i++) {
      const d = this.lower[i];
      if (d > max) max = d;
      sum += d;
    }
    if (max >= INF) return Infinity;
    return meetingCost(max, sum, k, extra, goal);
  }
}

class Heap {
  size = 0;
  private keys = new Float64Array(1024);
  private items = new Int32Array(1024);

  clear(): void {
    this.size = 0;
  }

  minKey(): number {
    return this.keys[0];
  }

  push(key: number, item: number): void {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(this.size * 2);
      const items = new Int32Array(this.size * 2);
      keys.set(this.keys);
      items.set(this.items);
      this.keys = keys;
      this.items = items;
    }
    const { keys, items } = this;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      items[i] = items[p];
      i = p;
    }
    keys[i] = key;
    items[i] = item;
  }

  pop(): number {
    const { keys, items } = this;
    const result = items[0];
    const n = --this.size;
    const key = keys[n], item = items[n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      keys[i] = keys[c];
      items[i] = items[c];
      i = c;
    }
    keys[i] = key;
    items[i] = item;
    return result;
  }
}
