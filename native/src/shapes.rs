//! What a shape can be asked, and the two exact shapes that have their own formulas all the way from their numbers: a round tube
//! (tube.ts, sweep.ts, curve.ts) and a sheet with even halves that does not curl (sheet.ts, spine.ts). All others are in
//! swept.rs and bent.rs.
use crate::field::Rest;
use crate::math::*;
/// A place on a surface: the point, the normal, the derivatives by u and v, and the two curvatures.
#[derive(Clone, Copy, Debug)]
pub struct S {
    pub p: V,
    pub n: V,
    pub du: V,
    pub dv: V,
    pub k: [f64; 2],
    /// Second derivatives along the normal, by uu, uv and vv: with them a search for the closest place takes fewer steps.
    pub q: [f64; 3],
}
pub trait Shape {
    fn eval(&self, chart: usize, u: f64, v: f64) -> S;
    fn periodic(&self, chart: usize) -> [bool; 2];
    /// What lies along, across and from the edge there, for fields.
    fn rest(&self, _chart: usize, _u: f64, _v: f64) -> Rest {
        panic!("this shape takes no fields")
    }
    /// For a closed surface: a place with directions that are there at a pole as well.
    fn whole(&self, _u: f64, _v: f64) -> Whole {
        panic!("this shape is not swept")
    }
    /// For a sheet: its middle surface by mm along and across.
    fn middle(&self, _s: f64, _w: f64) -> Middle {
        panic!("this shape is no sheet")
    }
}
/// A place of a closed surface: `a` once around over the scale `wide`, which falls to 0 at a pole, and `b` along.
#[derive(Clone, Copy)]
pub struct Whole {
    pub p: V,
    pub n: V,
    pub a: V,
    pub b: V,
    pub wide: f64,
    /// How much the surface bends towards its normal along a and a, a and b, b and b.
    pub forms: [f64; 3],
    /// Share of its area that is left where it was moved, and whether it was not.
    pub kept: f64,
    pub same: bool,
    /// The directions that the forms are for, where they were read beside a pole.
    pub bent: Option<[V; 2]>,
}
impl Whole {
    /// How the normal turns along both directions.
    pub fn turns(&self) -> [V; 2] {
        let [a, b] = self.bent.unwrap_or([self.a, self.b]);
        let (e, f, g) = (dot(a, a), dot(a, b), dot(b, b));
        let det = e * g - f * f;
        let turned = |x: f64, y: f64| comb(-(g * x - f * y) / det, a, -(e * y - f * x) / det, b);
        let [r, m, l] = self.forms;
        [turned(r, m), turned(m, l)]
    }
}
/// A place of the middle surface of a sheet by mm along and across.
#[derive(Clone, Copy)]
pub struct Middle {
    pub p: V,
    pub s: V,
    pub w: V,
    pub ss: V,
    pub sw: V,
    pub ww: V,
    pub n: V,
    pub ns: V,
    pub nw: V,
    /// Share of its length or area that is left there, and whether no change moved it.
    pub stretch: f64,
    pub same: bool,
}

// ------------------------------------------------------------ stem
struct Local {
    p: V,
    t: V,
    speed: f64,
    d2: V,
    bend: V,
}
pub struct Tube {
    ax: [Fun; 3],
    arc: Arc,
    jerk: Vec<V>,
    rad: Fun,
    flank: Arc,
    length: f64,
    pub total: f64,
    start: [f64; 4],
    end: [f64; 4],
    table: Vec<[[f64; 4]; DEGREE]>,
    straight: bool,
}
fn axes(ax: &[Fun; 3], t: f64) -> (V, V, V) {
    let (x, y, z) = (ax[0].at(t), ax[1].at(t), ax[2].at(t));
    ([x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]])
}
fn local(ax: &[Fun; 3], t: f64) -> Local {
    let (p, d1, d2) = axes(ax, t);
    let speed = len(d1);
    let tg = mul(d1, 1.0 / speed);
    Local {
        p,
        t: tg,
        speed,
        d2,
        bend: mul(reject(d2, tg), 1.0 / (speed * speed)),
    }
}
/// Carries a direction square to the curve from a to b without twist.
fn transport(ax: &[Fun; 3], side: V, a: f64, b: f64, p2: &Local) -> V {
    let h = b - a;
    if h == 0.0 {
        return side;
    }
    let (p0, p1) = (local(ax, a), local(ax, (a + b) / 2.0));
    let rate = |s: V, p: &Local| mul(p.t, -dot(s, p.bend) * p.speed);
    let k1 = rate(side, &p0);
    let k2 = rate(mad(side, k1, h / 2.0), &p1);
    let k3 = rate(mad(side, k2, h / 2.0), &p1);
    let k4 = rate(mad(side, k3, h), p2);
    unit(reject(mad(side, add(add(k1, k4), mul(add(k2, k3), 2.0)), h / 6.0), p2.t))
}
pub struct Ring {
    s: Jet,
    f: Jet,
    ratio: f64,
    p: V,
    a: Jet,
    t: V,
    k: V,
    av: V,
    bv: V,
    a1: V,
    b1: V,
    a2: V,
    b2: V,
}
impl Tube {
    pub fn new(points: &[V], rx: &[f64], ry: &[f64], up: V) -> Tube {
        let mut kn = vec![0.0];
        for i in 1..points.len() {
            kn.push(kn[i - 1] + dist(points[i - 1], points[i]));
        }
        let ax: [Fun; 3] = std::array::from_fn(|d| {
            let y: Vec<f64> = points.iter().map(|p| p[d]).collect();
            Fun::Herm {
                x: kn.clone(),
                m: natural(&kn, &y),
                y,
            }
        });
        let mut nodes = vec![0.0];
        for k in 1..kn.len() {
            let (a, w) = (kn[k - 1], kn[k] - kn[k - 1]);
            for i in 1..=48 {
                nodes.push(if i == 48 { kn[k] } else { a + w * i as f64 / 48.0 });
            }
        }
        let arc = Arc::new(nodes, |t| len(axes(&ax, t).1));
        let l = arc.total();
        let n = &arc.nodes;
        let mut sides = vec![unit(reject(up, local(&ax, 0.0).t))];
        for i in 1..n.len() {
            sides.push(transport(&ax, sides[i - 1], n[i - 1], n[i], &local(&ax, n[i])));
        }
        let jerk = (0..n.len() - 1)
            .map(|i| {
                let (a, w) = (n[i], n[i + 1] - n[i]);
                mul(sub(axes(&ax, a + 3.0 * w / 4.0).2, axes(&ax, a + w / 4.0).2), 2.0 / w)
            })
            .collect();
        let rad = monotone_free(rx, ry);
        let r = |s: f64| {
            let y = rad.at(s / l);
            [y[0], y[1] / l, y[2] / (l * l)]
        };
        let mut st: Vec<f64> = (0..=64).map(|i| i as f64 / 64.0).collect();
        st.extend(rx.iter().filter(|x| **x <= 1.0));
        let sp = |s: f64| {
            let q = r(s)[1];
            (1.0 + q * q).sqrt()
        };
        let flank = Arc::new(sorted(st).iter().map(|t| t * l).collect(), sp);
        let cap = |ring: f64, out: f64| {
            let sph = ring * (1.0 + out * out).sqrt();
            [ring, sph, 1f64.atan2(-out) * sph, ring * out]
        };
        let (start, end) = (cap(r(0.0)[0], -r(0.0)[1]), cap(r(l)[0], r(l)[1]));
        let total = start[2] + flank.total() + end[2];
        let sum = arc.sums.clone();
        let nodes = arc.nodes.clone();
        let table = (0..nodes.len() - 1)
            .map(|i| {
                fit(sum[i], sum[i + 1], |s| {
                    let t = arc.invert(s, |t| len(axes(&ax, t).1));
                    let q = transport(&ax, sides[i], nodes[i], t, &local(&ax, t));
                    [t, q[0], q[1], q[2]]
                })
            })
            .collect();
        Tube {
            table,
            straight: rx.len() <= 2,
            jerk,
            rad,
            flank,
            length: l,
            total,
            start,
            end,
            ax,
            arc,
        }
    }
    #[inline]
    fn r(&self, s: f64) -> Jet {
        let l = self.length;
        let y = self.rad.at(s / l);
        [y[0], y[1] / l, y[2] / (l * l)]
    }
    /// Station and size of the section at v, each with two derivatives; how fast it closes on a cap; and whether it is one.
    fn outline(&self, v: f64) -> (Jet, Jet, f64, bool) {
        let tt = self.total;
        let d = v * tt;
        let left = tt - d;
        if d < self.start[2] {
            let [ring, r, _, shift] = self.start;
            let (n, c) = (d / r).sin_cos();
            return (
                [-shift - r * c, n * tt, c / r * tt * tt],
                [r * n / ring, c / ring * tt, -n / (r * ring) * tt * tt],
                ring / r * tt,
                true,
            );
        }
        if left < self.end[2] {
            let [ring, r, _, shift] = self.end;
            let (n, c) = (left / r).sin_cos();
            return (
                [self.length + shift + r * c, n * tt, -c / r * tt * tt],
                [r * n / ring, -c / ring * tt, -n / (r * ring) * tt * tt],
                ring / r * tt,
                true,
            );
        }
        let d1 = (d - self.start[2]).min(self.flank.total());
        let s = if self.straight {
            d1 * self.length / self.flank.total()
        } else {
            self.flank.invert(d1, |s| {
                let q = self.r(s)[1];
                (1.0 + q * q).sqrt()
            })
        };
        let [_, r1, r2] = self.r(s);
        let e = 1.0 / (1.0 + r1 * r1).sqrt();
        ([s, e * tt, -r1 * r2 * e * e * e * e * tt * tt], [1.0, 0.0, 0.0], e * tt, false)
    }
    /// What all of a ring shares.
    pub fn ring(&self, v: f64) -> Ring {
        let (s, f, ratio, capped) = self.outline(v);
        let ins = s[0].max(0.0).min(self.length);
        let c = cell(&self.arc.sums, ins);
        let (lo, hi) = (self.arc.sums[c], self.arc.sums[c + 1]);
        let [t, x, y, w] = read(&self.table[c], (2.0 * ins - lo - hi) / (hi - lo));
        let p = local(&self.ax, t);
        let av = unit(reject([x, y, w], p.t));
        let bv = cross(p.t, av);
        let z = [0.0; 3];
        let (pt, k, j) = if s[0] != ins {
            (mad(p.p, p.t, s[0] - ins), z, z)
        } else {
            let d3 = self.jerk[c];
            let v = p.speed;
            let g = dot(p.d2, p.t);
            let gr = dot(d3, p.t) + v * dot(p.d2, p.bend);
            let inner = mad(mad(d3, p.t, -gr), p.bend, -g * v);
            (p.p, p.bend, mul(mad(mul(inner, 1.0 / (v * v)), p.bend, -2.0 * g / v), 1.0 / v))
        };
        let r = self.r(ins);
        let a = if capped { [r[0], 0.0, 0.0] } else { r };
        let (ak, bk) = (dot(av, k), dot(bv, k));
        Ring {
            s,
            f,
            ratio,
            p: pt,
            a,
            t: p.t,
            k,
            av,
            bv,
            a1: mul(p.t, -ak),
            b1: mul(p.t, -bk),
            a2: mad(mul(k, -ak), p.t, -dot(av, j)),
            b2: mad(mul(k, -bk), p.t, -dot(bv, j)),
        }
    }
    pub fn on(&self, g: &Ring, u: f64) -> S {
        let (n, c) = (TAU * if u == 1.0 { 0.0 } else { u }).sin_cos();
        let (a, s, f) = (g.a, g.s, g.f);
        let q = mul(comb(c, g.av, n, g.bv), a[0]);
        let qu = mul(comb(-n, g.av, c, g.bv), a[0]);
        let q1 = comb(c, g.a1, n, g.b1);
        let qs = comb(a[1] / a[0], q, a[0], q1);
        let qus = comb(a[1] / a[0], qu, a[0], comb(-n, g.a1, c, g.b1));
        let qss = add(comb(a[2] / a[0], q, 2.0 * a[1], q1), mul(comb(c, g.a2, n, g.b2), a[0]));
        let point = mad(g.p, q, f[0]);
        let drift = mad(g.t, qs, f[0]);
        let dv = comb(s[1], drift, f[1], q);
        let nn = unit(cross(qu, dv));
        let ring = if f[0] < 0.5 && f[1] != 0.0 {
            g.ratio / f[1] * dot(drift, nn)
        } else {
            -dot(q, nn) / f[0]
        };
        let al = add(
            comb3(s[1] * s[1], g.k, s[2], drift, f[2], q),
            comb(2.0 * f[1] * s[1], qs, f[0] * s[1] * s[1], qss),
        );
        let (mx, bb, h) = (s[1] * dot(qus, nn), dot(al, nn), TAU * f[0]);
        S {
            p: point,
            n: nn,
            du: mul(qu, h),
            dv,
            k: principal(qu, dv, ring, mx, bb),
            q: [h * h * ring, h * mx, bb],
        }
    }
}
impl Shape for Tube {
    fn periodic(&self, _: usize) -> [bool; 2] {
        [true, false]
    }
    fn eval(&self, _: usize, u: f64, v: f64) -> S {
        self.on(&self.ring(v), u)
    }
}

// ------------------------------------------------------------ leaf
#[derive(Clone, Copy)]
pub struct Frame {
    pub p: V,
    pub t: V,
    pub b: V,
    pub n: V,
}
pub struct Sheet {
    l: f64,
    half: f64,
    span: Fun,
    widest: f64,
    cup: Fun,
    rates: [Fun; 3],
    nodes: Vec<Frame>,
    cuts: Vec<f64>,
}
struct Edge {
    p: V,
    d1: V,
    bend: V,
    n: V,
    n1: V,
    out: V,
    out1: V,
}
pub struct SheetSpec {
    pub l: f64,
    pub width: Vec<[f64; 2]>,
    pub base_r: f64,
    pub tip_r: f64,
    pub thick: f64,
    pub pos: V,
    pub dir: V,
    pub facing: V,
    pub bend: Vec<[f64; 2]>,
    pub sway: Vec<[f64; 2]>,
    pub twist: Vec<[f64; 2]>,
    pub cup: Vec<[f64; 2]>,
}
/// Integrals over q from 0 to 1 of cos(aq), sin(aq) with their first two derivatives by a. The engine sums 32 points; without curl there is a formula.
#[inline(always)]
pub fn arc_integrals(a: f64) -> ([f64; 3], [f64; 3], f64, f64) {
    let (n, c) = a.sin_cos();
    if a.abs() < 0.3 {
        let z = a * a; // series: sum (-1)^k a^2k/(2k+1)! and a sum (-1)^k a^2k/(2k+2)!
        let x = 1.0 + z * (-1.0 / 6.0 + z * (1.0 / 120.0 + z * (-1.0 / 5040.0 + z * (1.0 / 362880.0 - z / 39916800.0))));
        let x1 = a * (-1.0 / 3.0 + z * (1.0 / 30.0 + z * (-1.0 / 840.0 + z * (1.0 / 45360.0 - z / 3991680.0))));
        let x2 = -1.0 / 3.0 + z * (1.0 / 10.0 + z * (-1.0 / 168.0 + z * (1.0 / 6480.0 - z / 443520.0)));
        let y = a * (0.5 + z * (-1.0 / 24.0 + z * (1.0 / 720.0 + z * (-1.0 / 40320.0 + z * (1.0 / 3628800.0 - z / 479001600.0)))));
        let y1 = 0.5 + z * (-1.0 / 8.0 + z * (1.0 / 144.0 + z * (-1.0 / 5760.0 + z * (1.0 / 403200.0 - z / 43545600.0))));
        let y2 = a * (-0.25 + z * (1.0 / 36.0 + z * (-1.0 / 960.0 + z * (1.0 / 50400.0 - z / 4354560.0))));
        return ([x, x1, x2], [y, y1, y2], c, n);
    }
    let i = 1.0 / a;
    let x = n * i;
    let x1 = (c - x) * i;
    let x2 = (-n - 2.0 * x1) * i;
    let y = (1.0 - c) * i;
    let y1 = (n - y) * i;
    let y2 = (c - 2.0 * y1) * i;
    ([x, x1, x2], [y, y1, y2], c, n)
}
impl Sheet {
    pub fn new(q: &SheetSpec) -> Sheet {
        let l = q.l;
        let at: Vec<f64> = q.width.iter().map(|r| r[0]).collect();
        let mut vals = vec![(q.base_r * l / 2.0).sqrt()];
        vals.extend(q.width.iter().map(|r| r[1] / 2.0 / (2.0 * (r[0] * (1.0 - r[0])).sqrt())));
        vals.push((q.tip_r * l / 2.0).sqrt());
        let mut xs = vec![0.0];
        xs.extend(&at);
        xs.push(1.0);
        let span = smooth(&xs, &vals);
        let mut widest: f64 = 0.0;
        for t in between(&[0.0, 1.0], 512).into_iter().chain(between(&xs, 64)) {
            widest = widest.max(span.at(t)[0] * 2.0 * (t * (1.0 - t)).sqrt());
        }
        let t = unit(q.dir);
        let n = unit(reject(q.facing, t));
        let b = cross(n, t);
        let k = DEG / l;
        let cols = |p: &[[f64; 2]], k: f64, d: f64| {
            steady(
                &p.iter().map(|r| r[0] * d).collect::<Vec<_>>(),
                &p.iter().map(|r| r[1] * k).collect::<Vec<_>>(),
            )
        };
        let rates = [cols(&q.bend, k, l), cols(&q.sway, k, l), cols(&q.twist, k, l)];
        let mut st = vec![0.0, l];
        for p in [&q.bend, &q.sway, &q.twist] {
            st.extend(p.iter().map(|r| r[0] * l));
        }
        let mut cuts: Vec<f64> = (0..=160).map(|i| l * i as f64 / 160.0).collect();
        cuts.extend(between(&st, 8));
        let cuts = sorted(cuts);
        let mut s = Sheet {
            l,
            half: q.thick / 2.0,
            span,
            widest,
            cup: cols(&q.cup, DEG, 1.0),
            rates,
            nodes: vec![Frame { p: q.pos, t, b, n }],
            cuts,
        };
        for i in 1..s.cuts.len() {
            let f = s.step(&s.nodes[i - 1], s.cuts[i - 1], s.cuts[i] - s.cuts[i - 1]);
            s.nodes.push(f);
        }
        s
    }
    fn turn(&self, f: &Frame, s: f64, h: f64, full: bool) -> Frame {
        const NODE: f64 = 0.28867513459481287;
        let rate = |x: f64| -> V { [self.rates[2].at(x)[0], -self.rates[0].at(x)[0], self.rates[1].at(x)[0]] };
        let (a, b) = (rate(s + h * (0.5 - NODE)), rate(s + h * (0.5 + NODE)));
        let w = mad(mul(add(a, b), h / 2.0), cross(a, b), NODE / 2.0 * h * h);
        let q = dot(w, w);
        if q == 0.0 {
            return *f;
        }
        let turn = q.sqrt();
        let (n, c) = turn.sin_cos();
        let hs = (turn / 2.0).sin();
        let v = 2.0 * hs * hs;
        let x = mul(w, 1.0 / turn);
        let mix = |p, q, r| comb3(p, f.t, q, f.b, r, f.n);
        let t = mix(c + v * x[0] * x[0], v * x[0] * x[1] + n * x[2], v * x[0] * x[2] - n * x[1]);
        if !full {
            return Frame { t, ..*f };
        }
        Frame {
            p: f.p,
            t,
            b: mix(v * x[0] * x[1] - n * x[2], c + v * x[1] * x[1], v * x[1] * x[2] + n * x[0]),
            n: mix(v * x[0] * x[2] + n * x[1], v * x[1] * x[2] - n * x[0], c + v * x[2] * x[2]),
        }
    }
    fn step(&self, f: &Frame, s: f64, h: f64) -> Frame {
        if h == 0.0 {
            return *f;
        }
        let mut p = f.p;
        for i in 0..4 {
            p = mad(p, self.turn(f, s, h * G4.0[i], false).t, h * G4.1[i]);
        }
        Frame {
            p,
            ..self.turn(f, s, h, true)
        }
    }
    fn middle(&self, s: f64, w: f64) -> Middle {
        let l = self.l;
        let i = cell(&self.cuts, s);
        let Frame { p, t, b, n } = self.step(&self.nodes[i], self.cuts[i], s - self.cuts[i]);
        let [[k, k1, _], [g, g1, _], [z, z1, _]] = [self.rates[0].at(s), self.rates[1].at(s), self.rates[2].at(s)];
        let c = self.cup.at(s / l);
        let (a, a1, a2, aw) = (
            c[0] * w / self.widest,
            c[1] * w / (self.widest * l),
            c[2] * w / (self.widest * l * l),
            c[0] / self.widest,
        );
        let (ix, iy, co, si) = arc_integrals(a);
        let (x, y, xs, ys, xss, yss) = (
            w * ix[0],
            w * iy[0],
            w * ix[1] * a1,
            w * iy[1] * a1,
            w * (ix[2] * a1 * a1 + ix[1] * a2),
            w * (iy[2] * a1 * a1 + iy[1] * a2),
        );
        let t1 = comb(k, n, g, b);
        let b1 = comb(z, n, -g, t);
        let n1 = comb(-k, t, -z, b);
        let b2 = add(comb3(z1, n, z, n1, -g1, t), mul(t1, -g));
        let n2 = add(comb3(-k1, t, -k, t1, -z1, b), mul(b1, -z));
        let ms = add(comb3(1.0, t, xs, b, x, b1), comb(ys, n, y, n1));
        let mw = comb(co, b, si, n);
        let mss = add(add(t1, comb3(xss, b, 2.0 * xs, b1, x, b2)), comb3(yss, n, 2.0 * ys, n1, y, n2));
        let msw = add(comb(-si * a1, b, co, b1), comb(co * a1, n, si, n1));
        let mww = comb(-si * aw, b, co * aw, n);
        let area = cross(ms, mw);
        let size = len(area);
        let nn = mul(area, 1.0 / size);
        let ch = |d: V| mul(reject(d, nn), 1.0 / size);
        Middle {
            p: mad(mad(p, b, x), n, y),
            s: ms,
            w: mw,
            ss: mss,
            sw: msw,
            ww: mww,
            n: nn,
            ns: ch(add(cross(mss, mw), cross(ms, msw))),
            nw: ch(add(cross(msw, mw), cross(ms, mww))),
            stretch: dot(ms, t),
            same: true,
        }
    }
    fn place(&self, u: f64, v: f64) -> [f64; 6] {
        let (x0, y0) = (1.0 - 2.0 * u, 2.0 * v - 1.0);
        let p = (1.0 - y0 * y0 / 2.0).sqrt();
        let q = (1.0 - x0 * x0 / 2.0).sqrt();
        let x = x0 * p;
        let t = (1.0 + y0 * q) / 2.0;
        let (xu, xv, tu, tv) = (-2.0 * p, -x0 * y0 / p, x0 * y0 / (2.0 * q), q);
        let [h, h1, _] = self.span.at(t);
        let l = self.l;
        [l * t, h * x, l * tu, l * tv, h1 * tu * x + h * xu, h1 * tv * x + h * xv]
    }
    fn sides(&self, u: f64, v: f64) -> [S; 2] {
        let a = self.place(u, v);
        let m = self.middle(a[0], a[1]);
        let [k1, k2] = principal(m.s, m.w, dot(m.ss, m.n), dot(m.sw, m.n), dot(m.ww, m.n));
        [1.0, -1.0].map(|g| {
            let h = g * self.half;
            let (fs, fw) = (mad(m.s, m.ns, h), mad(m.w, m.nw, h));
            let (a1, b1) = (g * k1 / (1.0 - h * k1), g * k2 / (1.0 - h * k2));
            let (l, mm, nn) = (-g * dot(fs, m.ns), -g * dot(fs, m.nw), -g * dot(fw, m.nw));
            let q = |x: f64, y: f64, z: f64, w: f64| x * z * l + (x * w + y * z) * mm + y * w * nn;
            S {
                q: [q(a[2], a[4], a[2], a[4]), q(a[2], a[4], a[3], a[5]), q(a[3], a[5], a[3], a[5])],
                p: mad(m.p, m.n, h),
                n: mul(m.n, g),
                du: comb(a[2], fs, a[4], fw),
                dv: comb(a[3], fs, a[5], fw),
                k: if a1 >= b1 { [a1, b1] } else { [b1, a1] },
            }
        })
    }
    fn edge(&self, u: f64) -> Edge {
        let (n, c) = (TAU * if u == 1.0 { 0.0 } else { u }).sin_cos();
        let t = (1.0 - c) / 2.0;
        let [h, h1, h2] = self.span.at(t);
        let l = self.l;
        let (s1, w1, s2, w2) = (
            l * n / 2.0,
            h1 * n * n / 2.0 + h * c,
            l * c / 2.0,
            h2 * n * n * n / 4.0 + 3.0 * h1 * n * c / 2.0 - h * n,
        );
        let m = self.middle(l * t, h * n);
        let d1 = comb(s1, m.s, w1, m.w);
        let d2 = add(comb3(s1 * s1, m.ss, 2.0 * s1 * w1, m.sw, w1 * w1, m.ww), comb(s2, m.s, w2, m.w));
        let sp = len(d1);
        let tt = mul(d1, 1.0 / sp);
        let bend = mul(reject(d2, tt), 1.0 / (sp * sp));
        let n1 = comb(s1, m.ns, w1, m.nw);
        Edge {
            p: m.p,
            d1,
            bend,
            n: m.n,
            n1,
            out: cross(m.n, tt),
            out1: add(cross(n1, tt), mul(cross(m.n, bend), sp)),
        }
    }
    /// The rounded rim around the outline.
    fn bead(&self, e: &Edge, v: f64) -> S {
        let h = self.half;
        let (n, c) = (PI * v).sin_cos();
        let nn = comb(c, e.n, n, e.out);
        let k = dot(e.bend, nn);
        let d1 = add(e.d1, comb(h * c, e.n1, h * n, e.out1));
        let (al, ro) = (k / (1.0 - h * k), -1.0 / h);
        let (du, dv, nu) = (
            mul(d1, TAU),
            comb(-PI * h * n, e.n, PI * h * c, e.out),
            mul(comb(c, e.n1, n, e.out1), TAU),
        );
        S {
            q: [-dot(du, nu), -dot(dv, nu), -dot(dv, dv) / h],
            p: mad(e.p, nn, h),
            n: nn,
            du,
            dv,
            k: if al >= ro { [al, ro] } else { [ro, al] },
        }
    }
}
impl Shape for Sheet {
    fn periodic(&self, c: usize) -> [bool; 2] {
        [c == 2, false]
    }
    fn eval(&self, c: usize, u: f64, v: f64) -> S {
        if c == 2 {
            self.bead(&self.edge(u), v)
        } else {
            self.sides(u, v)[c]
        }
    }
}
