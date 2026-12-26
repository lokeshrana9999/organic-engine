import re
p='lib.ts'; t=open(p,encoding='utf8').read()
t=t.replace("export const grad = (f: Field, h = 1e-5) => (p: V): V => [","export const grad = (f: Field, h = 1e-5): ((p: V) => V) => (f as any).g ?? ((p: V): V => [",1)
t=t.replace("- f([p[0], p[1], p[2] - h])) / (2 * h)];","- f([p[0], p[1], p[2] - h])) / (2 * h)]);",1)
# round
i=t.index("export const roundUnion"); j=t.index("/** Fillet left by a ball")
t=t[:i]+'''export const roundUnion = (a: Field, b: Field, f: number): Field => {
  const F: any = (p: V) => { const x = a(p), y = b(p); return Math.max(f, Math.min(x, y)) - Math.hypot(Math.max(f - x, 0), Math.max(f - y, 0)); };
  const ga = grad(a), gb = grad(b);
  F.g = (p: V): V => { const x = f - a(p), y = f - b(p); if (y <= 0) return ga(p); if (x <= 0) return gb(p); const l = Math.hypot(x, y); return add(mul(ga(p), x / l), mul(gb(p), y / l)); };
  return F;
};
'''+t[j:]
i=t.index("export function ballUnion"); j=t.index("export interface Shape")
t=t[:i]+'''export function ballUnion(a: Field, b: Field, f: number): Field {
  const ga = grad(a), gb = grad(b);
  /** Middle of the ball whose fillet p belongs to, if any. */
  const centre = (p: V, x: number, y: number): V | undefined => {
    if (x >= f || y >= f || Math.min(x, y) < -f) return undefined;
    // Newton, in the plane through p square to the line of centres.
    let c = p;
    for (let i = 0; i < 25; i++) {
      const A = ga(c), B = gb(c), T = cross(A, B), det = dot(T, T);
      if (det < 1e-8) return undefined;
      const ra = f - a(c), rb = f - b(c), rt = dot(sub(p, c), T);
      const s = mul(add(add(mul(cross(B, T), ra), mul(cross(T, A), rb)), mul(T, rt)), 1 / det), l = len(s);
      c = add(c, l > f ? mul(s, f / l) : s);
      if (l < 1e-8) break;
    }
    if (Math.abs(a(c) - f) > 1e-7 || Math.abs(b(c) - f) > 1e-7) return undefined;
    // p counts to the fillet when it lies between the two feet.
    const A = mul(ga(c), -1), B = mul(gb(c), -1), T = cross(A, B), d = sub(p, c);
    return dot(cross(A, d), T) < 0 || dot(cross(d, B), T) < 0 ? undefined : c;
  };
  const F: any = (p: V) => { const x = a(p), y = b(p), c = centre(p, x, y); return c ? f - len(sub(p, c)) : Math.min(x, y); };
  F.g = (p: V): V => { const x = a(p), y = b(p), c = centre(p, x, y); return c ? unit(sub(c, p)) : x < y ? ga(p) : gb(p); };
  return F;
}

'''+t[j:]
t=t.replace("edge, 0, 1e-6)","edge, 0, edge * .05)")
open(p,'w',encoding='utf8').write(t)
q='sweep.ts'; t=open(q,encoding='utf8').read()
t=t.replace("level(s, 0.14 * s.radius + 0.12, 2)","level(s, 0.3 * s.radius, 2)")
open(q,'w',encoding='utf8').write(t)
