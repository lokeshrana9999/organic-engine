//! Fields and regions: how strong something is at each place of a surface, as in src/fields. Node sends a field as a list, each
//! item led by the number of its kind, and what it is made of follows inside it. So a new combination is only a new list.
use crate::jet::*;
use crate::math::*;
use crate::net::Net;
use crate::read::Reader;
use crate::shapes::S;
use std::cell::OnceCell;

/// What lies along, across and from the edge at a place, by its two coordinates.
#[derive(Clone, Copy)]
pub struct Rest {
    pub along: J2,
    pub across: J2,
    pub edge: J2,
}
pub struct Place<'a> {
    pub chart: usize,
    pub v: f64,
    pub rest: Rest,
    known: OnceCell<S>,
    make: &'a dyn Fn() -> S,
}
impl<'a> Place<'a> {
    /// `make` gives the surface there, if a field asks for it.
    pub fn new(chart: usize, v: f64, rest: Rest, make: &'a dyn Fn() -> S) -> Self {
        Place {
            chart,
            v,
            rest,
            known: OnceCell::new(),
            make,
        }
    }
    pub fn surface(&self) -> &S {
        self.known.get_or_init(self.make)
    }
}

/// Millimetres along and across, for patterns that are laid out in them.
pub struct Mm {
    sheet: bool,
    length: f64,
    wide: f64,
}
impl Mm {
    fn at(&self, r: &Rest) -> (J2, J2) {
        (
            scaled(r.along, self.length),
            if self.sheet { r.across } else { scaled(r.across, self.wide) },
        )
    }
}

pub enum Field {
    Const(f64),
    /// Values at places along (in shares) or across (in units of `unit`).
    Profile {
        across: bool,
        unit: f64,
        from: Jet,
        to: Jet,
        fun: Fun,
    },
    Wave {
        mm: Mm,
        x: f64,
        y: f64,
        start: f64,
    },
    Ridges {
        mm: Mm,
        x: f64,
        y: f64,
        start: f64,
        half: f64,
    },
    Noise {
        mm: Mm,
        a: [f64; 2],
        b: [f64; 2],
        seed: u32,
        turn: Option<[f64; 2]>,
    },
    Sum(Vec<Field>),
    Product(Vec<Field>),
    Scaled(f64, Box<Field>),
    Larger(Box<[Field; 2]>),
    /// Below, above, where.
    Replace(Box<[Field; 3]>),
    /// Between two places along (0), across (1) or around (2), with the unit it is measured in and where a turn starts.
    Between {
        way: usize,
        unit: f64,
        start: f64,
        from: f64,
        to: f64,
        soft: f64,
        ends: [f64; 2],
    },
    /// One face of a sheet, 0 or 1, or both, 2.
    Face {
        which: usize,
        wide: f64,
    },
    Skin {
        chart: usize,
        k: f64,
        open: [bool; 2],
    },
    NearEdge {
        far: f64,
        wide: f64,
    },
    OffEnds(f64),
    Away {
        at: V,
        clear: f64,
        soft: f64,
    },
    Net(Box<Net>),
    /// Not a height: the mesh edge that lines of a network want there, where a region holds and nothing keeps it off.
    Wish {
        nets: Vec<(Box<Net>, Field)>,
        off: Vec<Field>,
    },
}
use Field::*;

fn between(x: J2, from: f64, to: f64, soft: f64, ends: [f64; 2]) -> J2 {
    let up = if from <= ends[0] {
        still(1.0)
    } else {
        through(fade((x[0] - from) / soft), scaled(plus(x, still(-from)), 1.0 / soft))
    };
    let down = if to >= ends[1] {
        still(1.0)
    } else {
        through(fade((to - x[0]) / soft), scaled(plus(x, still(-to)), -1.0 / soft))
    };
    times(up, down)
}

impl Field {
    pub fn new(r: &mut Reader) -> Field {
        let mm = |r: &mut Reader| Mm {
            sheet: r.yes(),
            length: r.one(),
            wide: r.one(),
        };
        let boxed = |r: &mut Reader| Box::new(Field::new(r));
        // Fields are read in the order they are written here.
        match r.one() as usize {
            0 => Const(r.one()),
            1 => {
                let (across, unit, rows) = (r.yes(), r.one(), r.profile());
                let (first, last) = (rows[0], rows[rows.len() - 1]);
                // A level stretch at both ends makes the curve arrive there level.
                let mut all = vec![[first[0] - 1.0, first[1]]];
                all.extend(&rows);
                all.push([last[0] + 1.0, last[1]]);
                let (x, y): (Vec<f64>, Vec<f64>) = all.iter().map(|p| (p[0], p[1])).unzip();
                Profile {
                    across,
                    unit,
                    from: [first[0], first[1], 0.0],
                    to: [last[0], last[1], 0.0],
                    fun: if rows.len() == 1 { Fun::Const(first[1]) } else { steady(&x, &y) },
                }
            }
            2 => Wave {
                mm: mm(r),
                x: r.one(),
                y: r.one(),
                start: r.one(),
            },
            3 => Ridges {
                mm: mm(r),
                x: r.one(),
                y: r.one(),
                start: r.one(),
                half: r.one(),
            },
            4 => Noise {
                mm: mm(r),
                a: r.some(),
                b: r.some(),
                seed: r.one() as u32,
                turn: if r.yes() { Some(r.some()) } else { None },
            },
            5 => Sum(r.list(Field::new)),
            6 => Product(r.list(Field::new)),
            7 => Scaled(r.one(), boxed(r)),
            8 => Larger(Box::new([Field::new(r), Field::new(r)])),
            9 => Replace(Box::new([Field::new(r), Field::new(r), Field::new(r)])),
            10 => Between {
                way: r.one() as usize,
                unit: r.one(),
                start: r.one(),
                from: r.one(),
                to: r.one(),
                soft: r.one(),
                ends: r.some(),
            },
            11 => Face {
                which: r.one() as usize,
                wide: r.one(),
            },
            12 => Skin {
                chart: r.one() as usize,
                k: r.one(),
                open: [r.yes(), r.yes()],
            },
            13 => NearEdge {
                far: r.one(),
                wide: r.one(),
            },
            14 => OffEnds(r.one()),
            15 => Away {
                at: r.some(),
                clear: r.one(),
                soft: r.one(),
            },
            16 => Net(Box::new(crate::net::Net::new(r))),
            17 => Wish {
                nets: r.list(|r| (Box::new(crate::net::Net::new(r)), Field::new(r))),
                off: r.list(Field::new),
            },
            kind => panic!("no field is numbered {kind}"),
        }
    }

    pub fn at(&self, p: &Place) -> J2 {
        let r = &p.rest;
        match self {
            Const(x) => still(*x),
            Profile {
                across,
                unit,
                from,
                to,
                fun,
            } => {
                let x = if *across { scaled(r.across, 1.0 / unit) } else { r.along };
                let y = if x[0] <= from[0] {
                    [from[1], 0.0, 0.0]
                } else if x[0] >= to[0] {
                    [to[1], 0.0, 0.0]
                } else {
                    fun.at(x[0])
                };
                through(y, x)
            }
            Wave { mm, x, y, start } => {
                let (a, b) = mm.at(r);
                let (n, c) = (TAU * (x * a[0] + y * b[0]) + start).sin_cos();
                let (f1, f2) = (-TAU * n, -TAU * TAU * c);
                through2([c, f1 * x, f1 * y, f2 * x * x, f2 * x * y, f2 * y * y], a, b)
            }
            Ridges { mm, x, y, start, half } => {
                let (a, b) = mm.at(r);
                let t = x * a[0] + y * b[0] + start;
                // As in Node, a half goes up.
                let off = t - (t + 0.5).floor();
                let [f, f1, f2] = fade(1.0 - off.abs() / half);
                let d = if off == 0.0 { 0.0 } else { -off.signum() / half };
                through2(
                    [
                        f,
                        f1 * d * x,
                        f1 * d * y,
                        f2 * d * d * x * x,
                        f2 * d * d * x * y,
                        f2 * d * d * y * y,
                    ],
                    a,
                    b,
                )
            }
            Noise { mm, a, b, seed, turn } => {
                let (x, y) = mm.at(r);
                let [f, fa, fb, faa, fab, fbb] = noise(a[0] * x[0] + a[1] * y[0], b[0] * x[0] + b[1] * y[0], *seed, turn);
                through2(
                    [
                        f,
                        fa * a[0] + fb * b[0],
                        fa * a[1] + fb * b[1],
                        faa * a[0] * a[0] + 2.0 * fab * a[0] * b[0] + fbb * b[0] * b[0],
                        faa * a[0] * a[1] + fab * (a[0] * b[1] + a[1] * b[0]) + fbb * b[0] * b[1],
                        faa * a[1] * a[1] + 2.0 * fab * a[1] * b[1] + fbb * b[1] * b[1],
                    ],
                    x,
                    y,
                )
            }
            Sum(all) => all.iter().map(|f| f.at(p)).reduce(plus).unwrap(),
            Product(all) => {
                // From the last on, as a region comes after its pattern and says at once where nothing is left.
                let mut y = all[all.len() - 1].at(p);
                for f in all[..all.len() - 1].iter().rev() {
                    if y[..3] == [0.0; 3] {
                        return still(0.0);
                    }
                    y = times(y, f.at(p));
                }
                y
            }
            Scaled(k, f) => scaled(f.at(p), *k),
            Larger(f) => {
                let (x, y) = (f[0].at(p), f[1].at(p));
                if y[0] > x[0] {
                    y
                } else {
                    x
                }
            }
            Replace(f) => {
                let x = f[0].at(p);
                plus(x, times(f[2].at(p), plus(f[1].at(p), scaled(x, -1.0))))
            }
            Between {
                way,
                unit,
                start,
                from,
                to,
                soft,
                ends,
            } => {
                let mut x = if *way == 0 { r.along } else { r.across };
                if *way == 1 {
                    x = scaled(x, 1.0 / unit);
                }
                if *way == 2 {
                    x[0] -= start;
                    x[0] -= x[0].floor();
                }
                between(x, *from, *to, *soft, *ends)
            }
            Face { which, wide } => {
                if p.chart < 2 && (*which == 2 || p.chart == *which) {
                    through(fade(r.edge[0] / wide), scaled(r.edge, 1.0 / wide))
                } else {
                    still(0.0)
                }
            }
            Skin { chart, k, open } => {
                if p.chart != *chart {
                    return still(0.0);
                }
                let up = if open[0] {
                    through(fade(r.along[0] * k), scaled(r.along, *k))
                } else {
                    still(1.0)
                };
                let down = if open[1] {
                    through(fade((1.0 - r.along[0]) * k), scaled(plus(still(1.0), scaled(r.along, -1.0)), *k))
                } else {
                    still(1.0)
                };
                times(up, down)
            }
            NearEdge { far, wide } => through(fade((far - r.edge[0]) / wide), scaled(plus(r.edge, still(-far)), -1.0 / wide)),
            OffEnds(mm) => through(fade(r.edge[0] / mm), scaled(r.edge, 1.0 / mm)),
            Away { at, clear, soft } => {
                let s = p.surface();
                let d = dist(s.p, *at);
                let [f, f1, _] = fade(d / soft - clear / soft);
                if f1 == 0.0 {
                    return still(f);
                }
                let (way, k) = (sub(s.p, *at), f1 / (soft * d));
                [f, k * dot(way, s.du), k * dot(way, s.dv), f64::NAN, f64::NAN, f64::NAN]
            }
            Net(net) => {
                let [h, hu, hv] = net.height(p);
                [h, hu, hv, f64::NAN, f64::NAN, f64::NAN]
            }
            Wish { nets, off } => {
                let mut least = f64::INFINITY;
                for (net, place) in nets {
                    let edge = net.wish(p);
                    if edge < least && place.at(p)[0] > 0.0 && off.iter().all(|f| f.at(p)[0] > 0.0) {
                        least = edge;
                    }
                }
                still(least)
            }
        }
    }
}

const DIRECTIONS: usize = 64;
/// Ends of the directions that noise leans in at the corners of its lattice.
fn lean(i: usize) -> [f64; 2] {
    thread_local!(static LEAN: [[f64; 2]; DIRECTIONS] = std::array::from_fn(|i| {
        let (n, c) = (TAU * (i as f64 + 0.5) / DIRECTIONS as f64).sin_cos();
        [std::f64::consts::SQRT_2 * c, std::f64::consts::SQRT_2 * n]
    }));
    LEAN.with(|l| l[i])
}
/// The scrambling of vendor/study/botanical/core/hash.js.
fn mix(mut h: u32) -> u32 {
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}
/// Noise between -1 and 1 at a point of the lattice, with its derivatives, as in src/fields/noise.ts.
fn noise(x: f64, y: f64, seed: u32, turn: &Option<[f64; 2]>) -> J2 {
    let (i, j) = (x.floor(), y.floor());
    let (p, q) = (x - i, y - j);
    let at = |a: f64, b: f64| {
        let k = turn.map_or(0.0, |[m, n]| if n.abs() >= m.abs() { (b / n).floor() } else { (a / m).floor() });
        let [m, n] = turn.unwrap_or([0.0; 2]);
        let (a, b) = ((a - k * m) as i64 as u32, (b - k * n) as i64 as u32);
        lean(mix(a.wrapping_mul(0x27d4_eb2d) ^ b.wrapping_mul(0x1656_67b1) ^ seed) as usize & (DIRECTIONS - 1))
    };
    let (a, b, c, d) = (at(i, j), at(i + 1.0, j), at(i, j + 1.0), at(i + 1.0, j + 1.0));
    let na = a[0] * p + a[1] * q;
    let nb = b[0] * (p - 1.0) + b[1] * q - na;
    let nc = c[0] * p + c[1] * (q - 1.0) - na;
    let k = d[0] * (p - 1.0) + d[1] * (q - 1.0) - nb - nc - na;
    let (bx, by, cx, cy) = (b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1]);
    let (kx, ky) = (d[0] - a[0] - bx - cx, d[1] - a[1] - by - cy);
    let step = |p: f64| {
        [
            p * p * p * (p * (6.0 * p - 15.0) + 10.0),
            30.0 * p * p * (1.0 - p) * (1.0 - p),
            60.0 * p * (1.0 - p) * (1.0 - 2.0 * p),
        ]
    };
    let ([s, s1, s2], [t, t1, t2]) = (step(p), step(q));
    [
        na + s * nb + t * nc + s * t * k,
        a[0] + s * bx + t * cx + s * t * kx + s1 * (nb + t * k),
        a[1] + s * by + t * cy + s * t * ky + t1 * (nc + s * k),
        2.0 * s1 * (bx + t * kx) + s2 * (nb + t * k),
        t1 * (cx + s * kx) + s1 * (by + t * ky + t1 * k),
        2.0 * t1 * (cy + s * ky) + t2 * (nc + s * k),
    ]
}
