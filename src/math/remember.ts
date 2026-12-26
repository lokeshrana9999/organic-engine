// Points that shapes have worked out and may be asked for again while a mesh is made. All shapes of a thread share one limit,
// so the memory this takes does not grow with the number of shapes that are around.

/** What all stores of a thread may hold together. Then they are all emptied. */
const MOST = 100_000;
let held = 0;
const filled = new Set<{ clear(): void }>();

function count(store: { clear(): void }): void {
  if (++held > MOST) { for (const s of filled) s.clear(); filled.clear(); held = 1; }
  filled.add(store);
}

/** The values of a function of two numbers. It must always give the same for the same two. */
export class Remembered<V> {
  private readonly rows = new Map<number, Map<number, V>>();
  private readonly make: (a: number, b: number) => V;
  constructor(make: (a: number, b: number) => V) { this.make = make; }

  /** Quickest when neighbouring calls share `b`. */
  at(a: number, b: number): V {
    const known = this.rows.get(b)?.get(a);
    if (known !== undefined) return known;
    const made = this.make(a, b);
    count(this.rows);
    let row = this.rows.get(b);
    if (!row) this.rows.set(b, row = new Map());
    row.set(a, made);
    return made;
  }
}

const numbers = new WeakMap<object, number>();
let given = 0;
/** A number for an object that stays the same as long as the object is around, to name it in a key. */
export function numberOf(o: object): number {
  let n = numbers.get(o);
  if (n === undefined) numbers.set(o, n = ++given);
  return n;
}

/**
 * Finished work of a thread by everything it was made from. What was asked for longest ago goes when the weights together pass
 * the limit. Only for work that always comes out the same from the same key: a kept result must not differ from a new one.
 */
export class Shelf<V> {
  private readonly held = new Map<string, { value: V; weight: number }>();
  private total = 0;
  private readonly limit: number;
  private readonly weigh: (value: V) => number;
  constructor(limit: number, weigh: (value: V) => number = () => 1) { this.limit = limit; this.weigh = weigh; }

  get(key: string, make: () => V): V {
    const known = this.held.get(key);
    if (known) { this.held.delete(key); this.held.set(key, known); return known.value; }
    const value = make(), weight = this.weigh(value);
    this.held.set(key, { value, weight });
    this.total += weight;
    for (const [old, { weight: less }] of this.held) {
      if (this.total <= this.limit || old === key) break;
      this.held.delete(old);
      this.total -= less;
    }
    return value;
  }
}
