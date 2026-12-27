//! Any closed surface swept by a section along a route, as in src/carriers/sweep.ts. Route, section and outline come as tables, so
//! it does not matter how they were made.
use crate::change::{Change, First, STEP};
use crate::field::{Place, Rest};
use crate::jet::*;
use crate::math::*;
use crate::read::{Reader, Table};
use crate::shapes::{Shape, Whole, S};
use std::cell::RefCell;

/// Points a free section is described by.
const POINTS: usize = 96;
/// Curvature next to a pole is read this far from it, by v.
const NEAR_POLE: f64 = 1e-3;
/// Rings that are kept: around a place there are three of them.
const KEPT: usize = 4;

/// What a whole ring shares.
#[derive(Clone, Copy)]
struct Ring {
    v: f64,
    s: Jet,
    f: Jet,
    ratio: f64,
    share: Jet,
    /// Where the section is read, and whether it stays what it is there.
    at: f64,
    capped: bool,
    a: Jet,
    b: Jet,
    p: V,
    t: V,
    k: V,
    av: V,
    bv: V,
    a1: V,
    b1: V,
    a2: V,
    b2: V,
}
pub struct Swept {
    length: f64,
    free: bool,
    /// By station: point, tangent, bend, its rate and side.
    route: Table,
    /// By station: the roll, then both half axes; for a free section its half extents and then its controls with two derivatives.
    section: Table,
    /// By v: station, scale, ratio, share of a free section, and whether it is an end cap.
    outline: Table,
    change: Option<Change>,
    rings: RefCell<([Option<Ring>; KEPT], usize)>,
}

impl Swept {
    pub fn new(r: &mut Reader) -> Swept {
        // Fields are read in the order they are written here.
        Swept {
            length: r.one(),
            free: r.yes(),
            route: Table::new(r),
            section: Table::new(r),
            outline: Table::new(r),
            change: if r.yes() { Some(Change::new(r)) } else { None },
            rings: RefCell::new(([None; KEPT], 0)),
        }
    }

    fn ring(&self, v: f64) -> Ring {
        let mut kept = self.rings.borrow_mut();
        if let Some(ring) = kept.0.iter().flatten().find(|x| x.v == v) {
            return *ring;
        }
        let ring = self.ring_at(v);
        let next = kept.1;
        *kept = (kept.0, (next + 1) % KEPT);
        kept.0[next] = Some(ring);
        ring
    }
    fn ring_at(&self, v: f64) -> Ring {
        let [s, s1, s2, f, f1, f2, ratio, w, w1, w2, cap] = self.outline.read::<11>(v, 0);
        let [px, py, pz, tx, ty, tz, kx, ky, kz, jx, jy, jz, sx, sy, sz] = self.route.read::<15>(s, 0);
        let (p, t, k, j, side) = ([px, py, pz], [tx, ty, tz], [kx, ky, kz], [jx, jy, jz], [sx, sy, sz]);
        let other = cross(t, side);
        let (at, capped) = (s.max(0.0).min(self.length), cap > 0.5);
        let mut r = self.section.read::<3>(at, 0);
        let (mut a, mut b) = ([0.0; 3], [0.0; 3]);
        if !self.free {
            let y = self.section.read::<6>(at, 3);
            (a, b) = ([y[0], y[1], y[2]], [y[3], y[4], y[5]]);
        }
        // On a cap the section stays what it is at the end of the shape.
        if capped {
            [r, a, b] = [r, a, b].map(|x| [x[0], 0.0, 0.0]);
        }
        let (n, c) = r[0].sin_cos();
        let (av, bv) = (comb(c, side, n, other), comb(-n, side, c, other));
        let (ak, bk) = (dot(av, k), dot(bv, k));
        let (a1, b1) = (comb(r[1], bv, -ak, t), comb(-r[1], av, -bk, t));
        Ring {
            v,
            s: [s, s1, s2],
            f: [f, f1, f2],
            ratio,
            share: [w, w1, w2],
            at,
            capped,
            a,
            b,
            p,
            t,
            k,
            av,
            bv,
            a1,
            b1,
            a2: mad(comb3(r[2], bv, -r[1] * r[1], av, -ak, k), t, -2.0 * r[1] * bk - dot(av, j)),
            b2: mad(comb3(-r[2], av, -r[1] * r[1], bv, -bk, k), t, 2.0 * r[1] * ak - dot(bv, j)),
        }
    }

    fn plain(&self, u: f64, v: f64) -> Whole {
        let g = self.ring(v);
        if self.free {
            return self.plain_free(&g, u);
        }
        let Ring { s, f, ratio, a, b, .. } = g;
        let (n, c) = (TAU * if u == 1.0 { 0.0 } else { u }).sin_cos();
        let q = comb(a[0] * c, g.av, b[0] * n, g.bv);
        let qu = comb(-a[0] * n, g.av, b[0] * c, g.bv);
        let qs = add(comb(a[1] * c, g.av, a[0] * c, g.a1), comb(b[1] * n, g.bv, b[0] * n, g.b1));
        let qus = add(comb(-a[1] * n, g.av, -a[0] * n, g.a1), comb(b[1] * c, g.bv, b[0] * c, g.b1));
        let qss = add(
            comb3(a[2] * c, g.av, 2.0 * a[1] * c, g.a1, a[0] * c, g.a2),
            comb3(b[2] * n, g.bv, 2.0 * b[1] * n, g.b1, b[0] * n, g.b2),
        );
        let drift = mad(g.t, qs, f[0]);
        let dv = comb(s[1], drift, f[1], q);
        let normal = unit(cross(qu, dv));
        // Close to a pole both parts of the ring's own term vanish; dv.n = 0 turns it into the finite expression.
        let ring = if f[0] < 0.5 && f[1] != 0.0 {
            ratio / f[1] * dot(drift, normal)
        } else {
            -dot(q, normal) / f[0]
        };
        let bent = add(
            comb3(s[1] * s[1], g.k, s[2], drift, f[2], q),
            comb(2.0 * f[1] * s[1], qs, f[0] * s[1] * s[1], qss),
        );
        Whole {
            p: mad(g.p, q, f[0]),
            n: normal,
            a: qu,
            b: dv,
            wide: TAU * f[0],
            forms: [ring, s[1] * dot(qus, normal), dot(bent, normal)],
            kept: 1.0,
            same: true,
            bent: None,
        }
    }

    /// Point of a free section at u and its derivatives by u, from the controls that begin at a column.
    fn curve(&self, at: f64, u: f64, from: usize) -> [[f64; 2]; 3] {
        let x = u * POINTS as f64;
        let i = (x.floor() as usize).min(POINTS - 1);
        let t = x - i as f64;
        let r = 1.0 - t;
        let w = [
            [
                r * r * r / 6.0,
                (3.0 * t * t * t - 6.0 * t * t + 4.0) / 6.0,
                (-3.0 * t * t * t + 3.0 * t * t + 3.0 * t + 1.0) / 6.0,
                t * t * t / 6.0,
            ],
            [
                -r * r / 2.0,
                (3.0 * t * t - 4.0 * t) / 2.0,
                (-3.0 * t * t + 2.0 * t + 1.0) / 2.0,
                t * t / 2.0,
            ],
            [r, 3.0 * t - 2.0, 1.0 - 3.0 * t, t],
        ];
        let c: [[f64; 2]; 4] = std::array::from_fn(|k| self.section.read(at, from + 2 * ((i + k + POINTS - 1) % POINTS)));
        let mut scale = 1.0;
        w.map(|w| {
            let y = [0, 1].map(|d| (0..4).map(|k| w[k] * c[k][d]).sum::<f64>() * scale);
            scale *= POINTS as f64;
            y
        })
    }
    fn plain_free(&self, g: &Ring, u: f64) -> Whole {
        let Ring {
            s,
            f,
            ratio,
            share: w,
            at,
            capped,
            av,
            bv,
            a1,
            b1,
            a2,
            b2,
            t,
            ..
        } = *g;
        let u = if u == 1.0 { 0.0 } else { u };
        let half = self.section.read::<2>(at, 3);
        let (n, c) = (TAU * u).sin_cos();
        let (oval, oval_u) = ([half[0] * c, half[1] * n], [-TAU * half[0] * n, TAU * half[1] * c]);
        let [c0, cu, cuu] = self.curve(at, u, 5);
        let ([d0, du, _], [e0, ..]) = if capped {
            ([[0.0; 2]; 3], [[0.0; 2]; 3])
        } else {
            (self.curve(at, u, 5 + 2 * POINTS), self.curve(at, u, 5 + 4 * POINTS))
        };
        // By station first, then by v.
        let (dv, duv) = (d0.map(|x| x * s[1]), du.map(|x| x * s[1]));
        let evv: [f64; 2] = std::array::from_fn(|i| e0[i] * s[1] * s[1] + d0[i] * s[2]);
        // Section and oval mixed: value, by u, by v, by uv, by vv, and what is left of the second one by u beyond an oval's.
        let [x, y] = [0, 1].map(|i| {
            let (d, d1) = (c0[i] - oval[i], cu[i] - oval_u[i]);
            [
                w[0] * d + oval[i],
                w[0] * d1 + oval_u[i],
                w[0] * dv[i] + w[1] * d,
                w[0] * duv[i] + w[1] * d1,
                w[0] * evv[i] + 2.0 * w[1] * dv[i] + w[2] * d,
                cuu[i] + TAU * TAU * c0[i],
            ]
        });
        let turned = |p: f64, q: f64, r: f64, z: f64| add(comb(p, av, q, bv), comb(r * s[1], a1, z * s[1], b1));
        let (p, pu) = (comb(x[0], av, y[0], bv), comb(x[1], av, y[1], bv));
        let (pv, puv) = (turned(x[2], y[2], x[0], y[0]), turned(x[3], y[3], x[1], y[1]));
        let pvv = add(
            turned(x[4], y[4], 2.0 * x[2], 2.0 * y[2]),
            add(
                comb(x[0] * s[1] * s[1], a2, y[0] * s[1] * s[1], b2),
                comb(x[0] * s[2], a1, y[0] * s[2], b1),
            ),
        );
        let along = add(comb(s[1], t, f[1], p), mul(pv, f[0]));
        let normal = unit(cross(pu, along));
        let out = if f[0] < 0.5 && f[1] != 0.0 {
            -(ratio * dot(t, normal) + dot(pv, normal)) / f[1]
        } else {
            dot(p, normal) / f[0]
        };
        let rest = if f[0] > 0.0 {
            w[0] / f[0] * dot(comb(x[5], av, y[5], bv), normal)
        } else {
            0.0
        };
        let bent = add(comb3(s[1] * s[1], g.k, s[2], t, f[2], p), comb(2.0 * f[1], pv, f[0], pvv));
        Whole {
            p: mad(g.p, p, f[0]),
            n: normal,
            a: pu,
            b: along,
            wide: f[0],
            forms: [-TAU * TAU * out + rest, dot(puv, normal), dot(bent, normal)],
            kept: 1.0,
            same: true,
            bent: None,
        }
    }

    /// The changed surface at a place, by the directions of the plain one. Its normal and forms are not worked out.
    fn first(&self, change: &Change, u: f64, v: f64) -> Whole {
        let mut w = self.plain(u, v);
        let rest = self.rest_at(u, v);
        let t = rest.along[0];
        let push = if change.pushes() {
            change.push(&Place::new(0, v, rest, &|| surface(&w)))
        } else {
            [0.0; 3]
        };
        let calm = change.calm(t);
        if calm && push == [0.0; 3] {
            return w;
        }
        let [h, hu, hv] = push;
        let [na, nb] = w.turns();
        let mut first = First {
            p: w.p,
            a: w.a,
            b: w.b,
            out: w.n,
        };
        let before = first.area();
        first.p = mad(w.p, w.n, h);
        first.a = mad(mad(w.a, w.n, if hu == 0.0 { 0.0 } else { hu / w.wide }), na, h);
        first.b = mad(mad(w.b, w.n, hv), nb, h);
        w.kept = first.area() / before;
        if !calm {
            let was = first.area();
            let [px, py, pz, tx, ty, tz] = self.route.read::<6>(t * self.length, 0);
            first = change.moved(t, [0.0, rest.along[2]], first, [px, py, pz], mul([tx, ty, tz], self.length));
            w.kept = w.kept.min(first.area() / was);
        }
        w.same = false;
        (w.p, w.a, w.b) = (first.p, first.a, first.b);
        w
    }
    fn changed(&self, change: &Change, u: f64, v: f64) -> Whole {
        let mut w = self.first(change, u, v);
        if w.same {
            return w;
        }
        w.n = unit(cross(w.a, w.b));
        let small = STEP * change.feature.min(self.length / 10.0).min(len(w.a) * TAU);
        // At a pole there is no going around it, so it bends as a place close by does.
        let y = v.max(NEAR_POLE).min(1.0 - NEAR_POLE);
        let f = if y == v { w } else { self.first(change, u, y) };
        let n = unit(cross(f.a, f.b));
        let (hu, hv) = ((small / (len(f.a) * f.wide)).min(1e-3), (small / len(f.b)).min(NEAR_POLE / 2.0));
        let at = |p: f64, q: f64| {
            let g = self.first(change, p - p.floor(), q);
            [mul(g.a, g.wide), g.b]
        };
        let (right, left, up, down) = (at(u + hu, y), at(u - hu, y), at(u, y + hv), at(u, y - hv));
        let by = |p: V, q: V, h: f64| dot(sub(p, q), n) / (2.0 * h);
        w.forms = [
            by(right[0], left[0], hu) / (f.wide * f.wide),
            by(up[0], down[0], hv) / f.wide,
            by(up[1], down[1], hv),
        ];
        w.bent = Some([f.a, f.b]);
        w
    }

    fn rest_at(&self, u: f64, v: f64) -> Rest {
        let s = self.outline.read::<3>(v, 0);
        let along = [s[0] / self.length, 0.0, s[1] / self.length, 0.0, 0.0, s[2] / self.length];
        let nearer = if along[0] <= 0.5 {
            along
        } else {
            plus(still(1.0), scaled(along, -1.0))
        };
        Rest {
            along,
            across: [if u == 1.0 { 0.0 } else { u }, 1.0, 0.0, 0.0, 0.0, 0.0],
            edge: scaled(nearer, self.length),
        }
    }
}

pub fn surface(w: &Whole) -> S {
    let [a, b] = w.bent.unwrap_or([w.a, w.b]);
    let [r, m, l] = w.forms;
    S {
        p: w.p,
        n: w.n,
        du: mul(w.a, w.wide),
        dv: w.b,
        k: principal(a, b, r, m, l),
        q: [w.wide * w.wide * r, w.wide * m, l],
    }
}

impl Shape for Swept {
    fn eval(&self, _: usize, u: f64, v: f64) -> S {
        surface(&self.whole(u, v))
    }
    fn periodic(&self, _: usize) -> [bool; 2] {
        [true, false]
    }
    fn whole(&self, u: f64, v: f64) -> Whole {
        match &self.change {
            Some(change) => self.changed(change, u, v),
            None => self.plain(u, v),
        }
    }
    fn rest(&self, _: usize, u: f64, v: f64) -> Rest {
        self.rest_at(u, v)
    }
}
