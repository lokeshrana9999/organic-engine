// The surface point an address names, relief included: what CheckSubject.resolve asks for. It comes
// from the exact shapes and layers, never from a mesh, so it can show that a mesh has drifted.
import type { Carrier, CheckSubject, DetailLayer } from '../contract/types.ts';
import { mad } from '../math/vec.ts';

export function surfaceLookup(carriers: readonly Carrier[], layers: readonly DetailLayer[] = []): NonNullable<CheckSubject['resolve']> {
  const byName = new Map(carriers.map((c) => [c.part, c]));
  return (part, chart, u, v) => {
    const carrier = byName.get(part);
    if (!carrier?.charts.some((c) => c.id === chart)) return undefined;
    const s = carrier.evaluate(chart, u, v);
    return mad(s.point, s.normal, layers.reduce((h, l) => (l.part === part ? h + l.height(chart, u, v).h : h), 0));
  };
}
