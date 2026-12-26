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
