//! Any sheet, as in src/carriers/sheet.ts: uneven halves, rows that are set back, one-sided cups, curled edges, and changes on top.
//! Its spine and its profiles come as tables.
use crate::change::{Change, First, STEP};
use crate::field::{Place, Rest};
use crate::jet::*;
use crate::math::*;
use crate::read::{Reader, Table};
use crate::shapes::{arc_integrals, Middle, Shape, S};

/// Share of the length over which a value still changes past an end.
const PAST: f64 = 0.05;
/// Columns of the profiles, three to each.
const SPANS: usize = 0;
const SLANTS: usize = 6;
const CUP: usize = 12;
const CURLS: usize = 15;
const LIFTS: usize = 21;

pub struct Bent {
    length: f64,
    half: f64,
    /// Largest half width, and the same for each side.
    widest: f64,
    widths: [f64; 2],
    slanted: bool,
    curled: bool,
    lifted: bool,
    /// Weights of a Gauss rule from 0 to 1, for lines whose turn has no formula.
    rule: Vec<[f64; 2]>,
    /// By mm along: point, T, B, N, then bend, sway and twist, each with its slope.
    spine: Table,
    /// By share of the length: half widths and set-backs of both sides, cup, curls, one-sided cups.
    profiles: Table,
    change: Option<Change>,
}
/// Turn of a crosswise line from the spine's own direction, with derivatives by s and at its end by w.
struct Turn {
    a: f64,
    s: f64,
    ss: f64,
    w: f64,
}
/// The outline as a space curve, with the frame the bead is built on.
struct Edge {
    p: V,
    d1: V,
    bend: V,
    n: V,
    n1: V,
    out: V,
    out1: V,
}

impl Bent {
    pub fn new(r: &mut Reader) -> Bent {
        // Fields are read in the order they are written here.
        Bent {
            length: r.one(),
            half: r.one(),
            widest: r.one(),
            widths: r.some(),
            slanted: r.yes(),
            curled: r.yes(),
            lifted: r.yes(),
            rule: r.profile(),
            spine: Table::new(r),
            profiles: Table::new(r),
            change: if r.yes() { Some(Change::new(r)) } else { None },
        }
    }

    fn profile(&self, t: f64, from: usize) -> Jet {
        self.profiles.read(t, from)
    }
    /// Runs on past both ends of the sheet and soon stays what it is.
    fn beyond(&self, t: f64, from: usize) -> Jet {
        if (0.0..=1.0).contains(&t) {
            return self.profile(t, from);
        }
        let end = if t < 0.0 { 0.0 } else { 1.0 };
        let [y, y1, _] = self.profile(end, from);
        let g = ((t - end) / PAST).tanh();
        let d = 1.0 - g * g;
        [y + y1 * PAST * g, y1 * d, -2.0 * y1 * g * d / PAST]
    }

    // ---- the flat pattern

    /// mm along and across, and how both change with u and v: su, sv, wu, wv.
    fn place(&self, u: f64, v: f64) -> [f64; 6] {
        let (l, x0, y0) = (self.length, 1.0 - 2.0 * u, 2.0 * v - 1.0);
        let side = 3 * (x0 < 0.0) as usize;
        let (p, q) = ((1.0 - y0 * y0 / 2.0).sqrt(), (1.0 - x0 * x0 / 2.0).sqrt());
        let (x, t) = (x0 * p, (1.0 + y0 * q) / 2.0);
        let (xu, xv, tu, tv) = (-2.0 * p, -x0 * y0 / p, x0 * y0 / (2.0 * q), q);
        let [h, h1, _] = self.profile(t, SPANS + side);
        let mut out = [l * t, h * x, l * tu, l * tv, h1 * tu * x + h * xu, h1 * tv * x + h * xv];
        if self.slanted {
            let [b, b1, _] = self.profile(t, SLANTS + side);
            out[0] -= b * x * x;
            out[2] -= b1 * tu * x * x + 2.0 * b * x * xu;
            out[3] -= b1 * tv * x * x + 2.0 * b * x * xv;
        }
        out
    }
    /// The outline by angle, with two derivatives: s, w, then both once and twice.
    fn outline(&self, g: f64) -> [f64; 6] {
        let l = self.length;
        let (n, c) = g.sin_cos();
        let t = (1.0 - c) / 2.0;
        let side = 3 * (n < 0.0) as usize;
        let [h, h1, h2] = self.profile(t, SPANS + side);
        let mut out = [
            l * t,
            h * n,
            l * n / 2.0,
            h1 * n * n / 2.0 + h * c,
            l * c / 2.0,
            h2 * n * n * n / 4.0 + 3.0 * h1 * n * c / 2.0 - h * n,
        ];
        if self.slanted {
            let [b, b1, b2] = self.profile(t, SLANTS + side);
            let (e1, e2) = (b1 * n / 2.0, b2 * n * n / 4.0 + b1 * c / 2.0);
            out[0] -= b * n * n;
            out[2] -= e1 * n * n + 2.0 * b * n * c;
            out[4] -= e2 * n * n + 4.0 * e1 * n * c + 2.0 * b * (c * c - n * n);
        }
        out
    }
    /// Distance from the outline: what is inside it over its slope, given the half width there.
    fn edge_by(&self, inside: J2, x: J2, y: J2, half: J2) -> J2 {
        let narrow = through(inverse(half[0]), half);
        let steep = plus(
            times(times(narrow, narrow), plus(scaled(times(x, x), 4.0), inside)),
            scaled(times(y, y), 16.0 / (self.length * self.length)),
        );
        times(inside, through(inverse(steep[0].sqrt()), through(root(steep[0]), steep)))
    }
    fn on_pattern(&self, u: f64, v: f64) -> Rest {
        let side = 3 * (u > 0.5) as usize;
        let less = |a: J2, k: f64| plus(still(1.0), scaled(times(a, a), -k));
        let (x0, y0) = ([1.0 - 2.0 * u, -2.0, 0.0, 0.0, 0.0, 0.0], [2.0 * v - 1.0, 0.0, 2.0, 0.0, 0.0, 0.0]);
        let short = |a: J2| {
            let x = less(a, 0.5);
            through(root(x[0]), x)
        };
        let (x, y) = (times(x0, short(y0)), times(y0, short(x0)));
        let t = scaled(plus(still(1.0), y), 0.5);
        let half = through(self.profile(t[0], SPANS + side), t);
        let along = if self.slanted {
            plus(
                t,
                scaled(
                    times(through(self.profile(t[0], SLANTS + side), t), times(x, x)),
                    -1.0 / self.length,
                ),
            )
        } else {
            t
        };
        Rest {
            along,
            across: times(half, x),
            edge: self.edge_by(times(less(x0, 1.0), less(y0, 1.0)), x, y, half),
        }
    }
    fn on_outline(&self, u: f64) -> Rest {
        let [s, w, s1, w1, s2, w2] = self.outline(TAU * if u == 1.0 { 0.0 } else { u });
        let by = |a: f64, a1: f64, a2: f64| [a, a1 * TAU, 0.0, a2 * TAU * TAU, 0.0, 0.0];
        Rest {
            along: scaled(by(s, s1, s2), 1.0 / self.length),
            across: by(w, w1, w2),
            edge: still(0.0),
        }
    }
    /// A place on the flat pattern as a field asks for it, by mm along and across. Its second derivatives are not known everywhere.
    fn spot(&self, s: f64, w: f64) -> Rest {
        let l = self.length;
        let side = (w < 0.0) as usize;
        let (sj, wj) = ([s, 1.0, 0.0, 0.0, 0.0, 0.0], [w, 0.0, 1.0, 0.0, 0.0, 0.0]);
        let span = |k: usize, t: f64| {
            if self.slanted {
                self.beyond(t, SPANS + 3 * k)
            } else {
                self.profile(t, SPANS + 3 * k)
            }
        };
        let (x, t): (J2, J2) = if self.slanted {
            // Rows that are set back have to be looked for: s = L t - b(t) x^2, w = h(t) x.
            let mut at = s / l;
            let mut a = w / span(side, at)[0];
            let mut inverted = [0.0; 4];
            for _ in 0..30 {
                let ([h0, h1, _], [b0, b1, _]) = (span(side, at), self.beyond(at, SLANTS + 3 * side));
                let (st, sx, wt, wx) = (l - b1 * a * a, -2.0 * b0 * a, h1 * a, h0);
                let det = st * wx - sx * wt;
                let (ds, dw) = (s - (l * at - b0 * a * a), w - h0 * a);
                inverted = [wx / det, -sx / det, -wt / det, st / det];
                let (dt, dx) = (inverted[0] * ds + inverted[1] * dw, inverted[2] * ds + inverted[3] * dw);
                at += dt;
                a += dx;
                if dt.abs() + dx.abs() < 1e-15 {
                    break;
                }
            }
            let no = f64::NAN;
            (
                [a, inverted[2], inverted[3], no, no, no],
                [at, inverted[0], inverted[1], no, no, no],
            )
        } else {
            let t = scaled(sj, 1.0 / l);
            let h = through(span(side, t[0]), t);
            (times(wj, through(inverse(h[0]), h)), t)
        };
        // Halves of different widths would each have their own distance to the edge on the middle line, so the width runs over from
        // one half to the other between the edges.
        let [own, other] = [side, 1 - side].map(|k| through(span(k, t[0]), t));
        let far = if side == 1 { scaled(x, -1.0) } else { x };
        let half = plus(
            own,
            times(
                scaled(plus(other, scaled(own, -1.0)), 0.5),
                plus(still(1.0), scaled(through(fade(far[0]), far), -1.0)),
            ),
        );
        let y = plus(scaled(t, 2.0), still(-1.0));
        let inside = plus(plus(still(1.0), scaled(times(x, x), -1.0)), scaled(times(y, y), -1.0));
        Rest {
            along: scaled(sj, 1.0 / l),
            across: wj,
            edge: self.edge_by(inside, x, y, half),
        }
    }

    // ---- the rolled-up middle surface

    /// Turn of the crosswise line at (s, w), at the share q of the way to w.
    fn turning(&self, w: f64, t: f64) -> impl Fn(f64) -> Turn + '_ {
        let (l, which) = (self.length, 3 * (w < 0.0) as usize);
        let read = |yes: bool, from: usize| if yes { self.beyond(t, from + which) } else { [0.0; 3] };
        let ([side, side1, side2], [one, one1, one2]) = (read(self.curled, CURLS), read(self.lifted, LIFTS));
        let reach = self.widths[which / 3];
        // Rows that slant have no width at a distance along the middle line, so there the curl goes by the widest place of the side.
        let [h, h1, h2] = if self.slanted || !self.curled {
            [reach, 0.0, 0.0]
        } else {
            self.profile(t, SPANS + which)
        };
        let [c, c1, c2] = self.beyond(t, CUP);
        let (k, curl) = (h1 / h, side * 5.0);
        move |q| {
            let ww = w * q;
            let mut out = Turn {
                a: c * ww / self.widest,
                s: c1 * ww / (self.widest * l),
                ss: c2 * ww / (self.widest * l * l),
                w: c / self.widest,
            };
            if self.curled {
                let x = ww / h;
                let (x1, x2) = (-x * k / l, x * (2.0 * k * k - h2 / h) / (l * l));
                let x3 = x * x * x;
                let x4 = x3 * x;
                out.a += side * x4 * x;
                out.s += curl * x4 * x1 + side1 * x4 * x / l;
                out.ss += curl * (4.0 * x3 * x1 * x1 + x4 * x2) + side2 * x4 * x / (l * l) + 10.0 * side1 * x4 * x1 / l;
                out.w += curl * x4 / h;
            }
            if self.lifted {
                let z = ww / reach;
                let zz = z * z;
                let g = z * zz * (10.0 - 3.0 * zz) / 7.0;
                out.a += one * g;
                out.s += one1 * g / l;
                out.ss += one2 * g / (l * l);
                out.w += one * 15.0 * zz * (2.0 - zz) / (7.0 * reach);
            }
            out
        }
    }

    fn plain(&self, s: f64, w: f64) -> Middle {
        let f = self.spine.read::<18>(s, 0);
        let v = |i: usize| [f[i], f[i + 1], f[i + 2]];
        let (p, t, b, n) = (v(0), v(3), v(6), v(9));
        let [k, k1, g, g1, z, z1] = std::array::from_fn(|i| f[12 + i]);
        let turn = self.turning(w, s / self.length);
        let e = turn(1.0);
        let (sn, cs) = e.a.sin_cos();
        // Section, x across and y towards the front, by integrating its direction: length is kept.
        let mut y = [0.0; 6];
        if self.curled || self.lifted {
            for [q, weight] in &self.rule {
                let a = turn(*q);
                let (n, c) = a.a.sin_cos();
                let (n, c) = (n * weight, c * weight);
                y[0] += c;
                y[1] += n;
                y[2] -= n * a.s;
                y[3] += c * a.s;
                y[4] -= c * a.s * a.s + n * a.ss;
                y[5] += c * a.ss - n * a.s * a.s;
            }
        } else {
            let (x, z, ..) = arc_integrals(e.a);
            y = [
                x[0],
                z[0],
                x[1] * e.s,
                z[1] * e.s,
                x[2] * e.s * e.s + x[1] * e.ss,
                z[2] * e.s * e.s + z[1] * e.ss,
            ];
        }
        let [x, y, xs, ys, xss, yss] = y.map(|a| a * w);

        let (t1, b1, n1) = (comb(k, n, g, b), comb(z, n, -g, t), comb(-k, t, -z, b));
        let b2 = add(comb3(z1, n, z, n1, -g1, t), mul(t1, -g));
        let n2 = add(comb3(-k1, t, -k, t1, -z1, b), mul(b1, -z));
        let ms = add(comb3(1.0, t, xs, b, x, b1), comb(ys, n, y, n1));
        let mw = comb(cs, b, sn, n);
        let mss = add(add(t1, comb3(xss, b, 2.0 * xs, b1, x, b2)), comb3(yss, n, 2.0 * ys, n1, y, n2));
        let msw = add(comb(-sn * e.s, b, cs, b1), comb(cs * e.s, n, sn, n1));
        let mww = comb(-sn * e.w, b, cs * e.w, n);
        let mut m = Middle {
            p: mad(mad(p, b, x), n, y),
            s: ms,
            w: mw,
            ss: mss,
            sw: msw,
            ww: mww,
            n: [0.0; 3],
            ns: [0.0; 3],
            nw: [0.0; 3],
            stretch: dot(ms, t),
            same: true,
        };
        face(&mut m);
        m
    }

    /// The changed middle surface at (s, w) and its first derivatives, and the share of its area that is left.
    fn first(&self, change: &Change, s: f64, w: f64) -> (Middle, First, f64) {
        let mut m = self.plain(s, w);
        let l = self.length;
        let nowhere = || panic!("a sheet is changed by its flat pattern");
        let push = if change.pushes() {
            change.push(&Place::new(0, f64::NAN, self.spot(s, w), &nowhere))
        } else {
            [0.0; 3]
        };
        let calm = change.calm(s / l);
        let mut first = First {
            p: m.p,
            a: m.s,
            b: m.w,
            out: m.n,
        };
        if calm && push == [0.0; 3] {
            return (m, first, 1.0);
        }
        m.same = false;
        let [h, hs, hw] = push;
        let before = len(cross(m.s, m.w));
        first.p = mad(m.p, m.n, h);
        first.a = mad(mad(m.s, m.n, hs), m.ns, h);
        first.b = mad(mad(m.w, m.n, hw), m.nw, h);
        let mut kept = first.area() / before;
        if !calm {
            let (middle, was) = (self.plain(s, 0.0), first.area());
            first = change.moved(s / l, [1.0 / l, 0.0], first, middle.p, mul(middle.s, l));
            kept = kept.min(first.area() / was);
        }
        (m, first, kept)
    }
    fn changed(&self, change: &Change, s: f64, w: f64) -> Middle {
        let (m, first, kept) = self.first(change, s, w);
        if m.same {
            return m;
        }
        let l = self.length;
        let h = STEP * change.feature.min(self.widest).min(l / 10.0);
        let at = |ds: f64, dw: f64| self.first(change, s + ds, w + dw).1;
        // Straight rows end where the sheet does, so there the step goes inwards only.
        let (lower, upper) = (!self.slanted && s - h < 0.0, !self.slanted && s + h > l);
        let ss = if lower || upper {
            let e = if lower { h } else { -h };
            let (p, q) = (at(e, 0.0), at(2.0 * e, 0.0));
            std::array::from_fn(|d| (-3.0 * first.a[d] + 4.0 * p.a[d] - q.a[d]) / (2.0 * e))
        } else {
            mul(sub(at(h, 0.0).a, at(-h, 0.0).a), 1.0 / (2.0 * h))
        };
        let (up, down) = (at(0.0, h), at(0.0, -h));
        let mut out = Middle {
            p: first.p,
            s: first.a,
            w: first.b,
            ss,
            sw: mul(sub(up.a, down.a), 1.0 / (2.0 * h)),
            ww: mul(sub(up.b, down.b), 1.0 / (2.0 * h)),
            stretch: kept,
            ..m
        };
        face(&mut out);
        out
    }

    // ---- the three charts

    fn side(&self, sign: f64, u: f64, v: f64) -> S {
        let [s, w, su, sv, wu, wv] = self.place(u, v);
        let m = self.middle(s, w);
        let h = sign * self.half;
        let (fs, fw) = (mad(m.s, m.ns, h), mad(m.w, m.nw, h));
        let [k1, k2] = principal(m.s, m.w, dot(m.ss, m.n), dot(m.sw, m.n), dot(m.ww, m.n));
        // Moving along the normal by h brings a centre of curvature closer: k becomes k / (1 - h k).
        let (a, b) = (sign * k1 / (1.0 - h * k1), sign * k2 / (1.0 - h * k2));
        let (du, dv) = (comb(su, fs, wu, fw), comb(sv, fs, wv, fw));
        let (nu, nv) = (comb(su, m.ns, wu, m.nw), comb(sv, m.ns, wv, m.nw));
        S {
            p: mad(m.p, m.n, h),
            n: mul(m.n, sign),
            du,
            dv,
            k: if a >= b { [a, b] } else { [b, a] },
            q: [-sign * dot(du, nu), -sign * dot(du, nv), -sign * dot(dv, nv)],
        }
    }
    fn edge(&self, u: f64) -> Edge {
        let [s, w, s1, w1, s2, w2] = self.outline(TAU * if u == 1.0 { 0.0 } else { u });
        let m = self.middle(s, w);
        let d1 = comb(s1, m.s, w1, m.w);
        let d2 = add(comb3(s1 * s1, m.ss, 2.0 * s1 * w1, m.sw, w1 * w1, m.ww), comb(s2, m.s, w2, m.w));
        let speed = len(d1);
        let t = mul(d1, 1.0 / speed);
        let bend = mul(reject(d2, t), 1.0 / (speed * speed));
        let n1 = comb(s1, m.ns, w1, m.nw);
        Edge {
            p: m.p,
            d1,
            bend,
            n: m.n,
            n1,
            out: cross(m.n, t),
            out1: add(cross(n1, t), mul(cross(m.n, bend), speed)),
        }
    }
    fn rim(&self, u: f64, v: f64) -> S {
        let (e, h) = (self.edge(u), self.half);
        let (n, c) = (PI * v).sin_cos();
        let normal = comb(c, e.n, n, e.out);
        let k = dot(e.bend, normal);
        // A bead of constant radius: its lines of curvature run around the bead and along the outline.
        let (along, round) = (k / (1.0 - h * k), -1.0 / h);
        let du = mul(add(e.d1, comb(h * c, e.n1, h * n, e.out1)), TAU);
        let dv = comb(-PI * h * n, e.n, PI * h * c, e.out);
        let nu = mul(comb(c, e.n1, n, e.out1), TAU);
        S {
            p: mad(e.p, normal, h),
            n: normal,
            du,
            dv,
            k: if along >= round { [along, round] } else { [round, along] },
            q: [-dot(du, nu), -dot(dv, nu), -dot(dv, dv) / h],
        }
    }
}

/// Normal of a middle surface and how it changes, from its other derivatives.
fn face(m: &mut Middle) {
    let area = cross(m.s, m.w);
    let size = len(area);
    m.n = mul(area, 1.0 / size);
    let turned = |d: V| mul(reject(d, m.n), 1.0 / size);
    (m.ns, m.nw) = (
        turned(add(cross(m.ss, m.w), cross(m.s, m.sw))),
        turned(add(cross(m.sw, m.w), cross(m.s, m.ww))),
    );
}

impl Shape for Bent {
    fn eval(&self, chart: usize, u: f64, v: f64) -> S {
        match chart {
            0 => self.side(1.0, u, v),
            1 => self.side(-1.0, u, v),
            _ => self.rim(u, v),
        }
    }
    fn periodic(&self, chart: usize) -> [bool; 2] {
        [chart == 2, false]
    }
    fn rest(&self, chart: usize, u: f64, v: f64) -> Rest {
        if chart == 2 {
            self.on_outline(u)
        } else {
            self.on_pattern(u, v)
        }
    }
    fn middle(&self, s: f64, w: f64) -> Middle {
        match &self.change {
            Some(change) => self.changed(change, s, w),
            None => self.plain(s, w),
        }
    }
}
