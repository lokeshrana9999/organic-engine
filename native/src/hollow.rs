//! A swept shape made hollow, as in src/carriers/hollow.ts, and any shape seen from its other side, as in src/join/turned.ts.
use crate::field::Rest;
use crate::jet::*;
use crate::math::*;
use crate::read::{Reader, Table};
use crate::shapes::{Shape, S};
use crate::swept::surface;
use std::rc::Rc;

/// Steps by u and v for slopes that are taken by differences, and for bends.
const SMALL: f64 = 1e-4;
const STEP: f64 = 5e-4;

pub struct Hollow {
    outside: Rc<dyn Shape>,
    /// What the inner face is measured from.
    core: Rc<dyn Shape>,
    /// Thickness and its slope by v.
    wall: Table,
    /// Which end each rim closes, 0 or 1, in the order of the charts.
    rims: Vec<f64>,
    /// Where the length begins on that of the outside, how much longer it counts, and its mm.
    first: f64,
    k: f64,
    length: f64,
}
/// Middle of the wall at an opening, how it runs around, and the two directions of the circle that closes the wall there.
struct Hoop {
    middle: V,
    way: V,
    out: V,
    out1: V,
    ahead: V,
    half: f64,
    p: V,
}

fn around(u: f64) -> f64 {
    u - u.floor()
}

impl Hollow {
    pub fn new(r: &mut Reader, outside: Rc<dyn Shape>, core: Rc<dyn Shape>) -> Hollow {
        // Fields are read in the order they are written here.
        Hollow {
            outside,
            core,
            wall: Table::new(r),
            rims: r.numbers(),
            first: r.one(),
            k: r.one(),
            length: r.one(),
        }
    }
    /// The slopes of the inner face.
    fn slopes(&self, u: f64, v: f64) -> [V; 2] {
        let s = self.core.whole(u, v);
        let ([na, nb], [w, w1]) = (s.turns(), self.wall.read(v, 0));
        [mul(mad(s.a, na, -w), s.wide), mad(mad(s.b, nb, -w), s.n, -w1)]
    }
    fn inner(&self, u: f64, v: f64) -> S {
        let s = self.core.whole(u, v);
        let ([na, nb], [w, w1]) = (s.turns(), self.wall.read::<2>(v, 0));
        let (nu, du, dv) = (mul(na, s.wide), mul(mad(s.a, na, -w), s.wide), mad(mad(s.b, nb, -w), s.n, -w1));
        let p = mad(s.p, s.n, -w);
        if w1 == 0.0 {
            let [a, b] = surface(&s).k.map(|k| -k / (1.0 + w * k));
            return S {
                p,
                n: mul(s.n, -1.0),
                du,
                dv,
                k: if a > b { [a, b] } else { [b, a] },
                q: [dot(du, nu), dot(du, nb), dot(dv, nb)],
            };
        }
        let across = cross(dv, du);
        let n = if len(across) > 0.0 { unit(across) } else { mul(s.n, -1.0) };
        // A wall that gets thicker tilts the inner face, and then its bend is taken from how its slopes change.
        let at = v.max(STEP).min(1.0 - STEP);
        let by = |p: V, q: V| dot(sub(p, q), n) / (2.0 * STEP);
        let [r, l, f, b] = [(u + STEP, at), (u - STEP, at), (u, at + STEP), (u, at - STEP)].map(|(x, y)| self.slopes(around(x), y));
        let q = [by(r[0], l[0]), by(f[0], b[0]), by(f[1], b[1])];
        S {
            p,
            n,
            du,
            dv,
            k: principal(du, dv, q[0], q[1], q[2]),
            q,
        }
    }
    fn hoop(&self, u: f64, end: f64) -> Hoop {
        let s = self.core.whole(u, end);
        let half = self.wall.read::<1>(end, 0)[0] / 2.0;
        let out1 = mul(s.turns()[0], s.wide);
        let way = mad(mul(s.a, s.wide), out1, -half);
        let across = unit(cross(way, s.n));
        Hoop {
            middle: mad(s.p, s.n, -half),
            way,
            out: s.n,
            out1,
            ahead: if (dot(across, s.b) > 0.0) == (end == 1.0) {
                across
            } else {
                mul(across, -1.0)
            },
            half,
            p: s.p,
        }
    }
    fn rim(&self, u: f64, q: f64, end: f64) -> S {
        let h = self.hoop(u, end);
        let half = h.half;
        let (n, c) = (PI * q).sin_cos();
        let (normal, p) = if q == 0.0 {
            (h.out, h.p)
        } else if q == 1.0 {
            (mul(h.out, -1.0), mad(h.p, h.out, -2.0 * half))
        } else {
            let normal = unit(comb(c, h.out, n, h.ahead));
            (normal, mad(h.middle, normal, half))
        };
        let near = |x: f64| self.hoop(around(x), end);
        let by = |k: f64| sub(near(u + k * SMALL).ahead, near(u - k * SMALL).ahead);
        let turned = mul(comb(8.0, by(1.0), -1.0, by(2.0)), 1.0 / (12.0 * SMALL));
        let bent = mul(sub(near(u + STEP).way, near(u - STEP).way), 1.0 / (2.0 * STEP));
        // Around, the rim bends as a tube does about a line that bends itself.
        let line = dot(bent, normal) / dot(h.way, h.way);
        let (along, round) = (line / (1.0 - half * line), -1.0 / half);
        S {
            p,
            n: normal,
            du: add(h.way, comb(half * c, h.out1, half * n, turned)),
            dv: mul(comb(-n, h.out, c, h.ahead), PI * half),
            k: if along > round { [along, round] } else { [round, along] },
            q: [0.0; 3],
        }
    }
}

impl Shape for Hollow {
    fn eval(&self, chart: usize, u: f64, v: f64) -> S {
        let u = if u == 1.0 { 0.0 } else { u };
        match chart {
            0 => self.outside.eval(0, u, v),
            1 => self.inner(u, v),
            _ => self.rim(u, v, self.rims[chart - 2]),
        }
    }
    fn periodic(&self, _: usize) -> [bool; 2] {
        [true, false]
    }
    fn rest(&self, chart: usize, u: f64, v: f64) -> Rest {
        if chart > 1 {
            return Rest {
                along: still(self.rims[chart - 2]),
                edge: still(0.0),
                ..self.outside.rest(0, u, 0.5)
            };
        }
        let own = if chart == 1 { &self.core } else { &self.outside }.rest(0, u, v);
        let mut along = scaled(own.along, self.k);
        along[0] = (own.along[0] - self.first) * self.k;
        let nearer = if along[0] <= 0.5 {
            along
        } else {
            plus(still(1.0), scaled(along, -1.0))
        };
        Rest {
            along,
            across: own.across,
            edge: scaled(nearer, self.length),
        }
    }
}

/// The same surface facing the other way.
pub struct Turned(pub Rc<dyn Shape>);
impl Shape for Turned {
    fn eval(&self, chart: usize, u: f64, v: f64) -> S {
        let s = self.0.eval(chart, u, v);
        S {
            n: mul(s.n, -1.0),
            k: [-s.k[1], -s.k[0]],
            q: s.q.map(|x| -x),
            ..s
        }
    }
    fn periodic(&self, chart: usize) -> [bool; 2] {
        self.0.periodic(chart)
    }
    fn rest(&self, chart: usize, u: f64, v: f64) -> Rest {
        self.0.rest(chart, u, v)
    }
}
