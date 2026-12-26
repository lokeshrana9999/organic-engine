import { Curve } from './curve.js';

// Piecewise monotone address warp used by recipe transfer. It maps an address on the target leaf
// to the matching address on the leaf the recipe was made on, one side at a time:
//   v' = g(|v|)
//   u' = (1 - |v|) midrib(u) + |v| margin(u) + 4 |v| (1 - |v|) inner(u)
// `inner` lets landmarks inside the blade match exactly.

export class Warp {
  constructor(json) {
    this.json = json;
    const side = (s) => ({ midrib: new Curve(s.midrib), margin: new Curve(s.margin), v: new Curve(s.v), inner: new Curve(s.inner ?? [[0, 0], [1, 0]]) });
    this.left = side(json.left); this.right = side(json.right);
    this.u = 0; this.v = 0; this.uu = 0; this.uv = 0; this.vv = 0;
  }

  /** Target to source, with derivatives uu = du'/du, uv = du'/dv, vv = dv'/dv. */
  eval(u, v, side = v) {
    if (u <= 0) { this.u = u; this.v = v; this.uu = 1; this.uv = 0; this.vv = 1; return this; }
    const s = side < 0 ? -1 : 1, w = side < 0 ? this.right : this.left, a = Math.abs(v);
    const m = w.midrib.eval(u), e = w.margin.eval(u), i = w.inner.eval(u), b = 4 * a * (1 - a);
    this.u = (1 - a) * m + a * e + b * i;
    this.uu = (1 - a) * w.midrib.slope + a * w.margin.slope + b * w.inner.slope;
    this.uv = s * (e - m + 4 * (1 - 2 * a) * i);
    this.v = s * w.v.eval(a); this.vv = w.v.slope;
    return this;
  }

  /** Source to target, by bisection on two monotone functions. */
  inverse(u, v, side = v) {
    if (u <= 0) return [u, v];
    const s = side < 0 ? -1 : 1, w = side < 0 ? this.right : this.left, a = Math.abs(v);
    const solve = (f, goal) => {
      let lo = 0, hi = 1;
      if (f(0) >= goal) return 0;
      if (f(1) <= goal) return 1;
      for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (f(mid) < goal) lo = mid; else hi = mid; }
      return (lo + hi) / 2;
    };
    const va = solve((q) => w.v.eval(q), a);
    return [solve((q) => this.eval(q, s * va, s).u, u), s * va];
  }
}

/** Several transfers in a row: apply the warps one after another, target first. */
class WarpChain {
  constructor(list) { this.list = list.map((w) => new Warp(w)); this.u = 0; this.v = 0; this.uu = 1; this.uv = 0; this.vv = 1; }

  eval(u, v, side = v) {
    let uu = 1, uv = 0, vv = 1;
    for (const w of this.list) {
      w.eval(u, v, side); u = w.u; v = w.v;
      uv = w.uu * uv + w.uv * vv; uu *= w.uu; vv *= w.vv;
    }
    this.u = u; this.v = v; this.uu = uu; this.uv = uv; this.vv = vv;
    return this;
  }

  inverse(u, v, side = v) { return this.list.reduceRight(([a, b], w) => w.inverse(a, b, side), [u, v]); }
}

/** What is wrong with a stored warp (or list of warps), or null. */
export function warpProblem(json) {
  const list = Array.isArray(json) ? json : [json], number = (q) => typeof q === 'number' && Number.isFinite(q);
  if (!list.length) return 'the list is empty';
  for (const w of list) for (const side of ['left', 'right']) {
    for (const key of ['midrib', 'margin', 'v', 'inner']) {
      const t = w?.[side]?.[key];
      if (key === 'inner' && t === undefined && w?.[side]) continue;
      if (!Array.isArray(t) || t.length < 2 || !t.every((k) => Array.isArray(k) && number(k[0]) && number(k[1])) || t.some((k, i) => i && !(k[0] > t[i - 1][0])) || t[0][0] !== 0 || t[t.length - 1][0] !== 1) return `${side}.${key} must be [target, source] knots rising from 0 to 1`;
      if (key !== 'inner' && (t[0][1] !== 0 || t[t.length - 1][1] !== 1 || t.some((k, i) => i && !(k[1] > t[i - 1][1])))) return `${side}.${key} must rise from 0 to 1`;
    }
    const near = reversal(new Warp({ left: w[side], right: w[side] }));
    if (near !== null) return `the ${side} half reverses the order of rows near u = ${near.toFixed(2)}`;
  }
  return null;
}

/** u of the first place, on a grid of 21 x 199 addresses, where a warp stops being monotone, or null. */
export function reversal(warp) {
  for (let j = 0; j <= 20; j++) for (let i = 1; i < 200; i++) if (!(warp.eval(i / 200, j / 20, 1).uu > 0) || !(warp.vv > 0)) return i / 200;
  return null;
}

/** @param {object|object[]|null} json one warp, a list of warps (target first) or nothing */
export const makeWarp = (json) => (!json ? null : Array.isArray(json) ? new WarpChain(json) : new Warp(json));
