//! Changes to a finished shape that keep its addresses, as in src/carriers/reshape.ts: pushes along its normal, then movements of one end.
use crate::field::{Field, Place};
use crate::jet::fade;
use crate::math::*;
use crate::read::Reader;

/// Step of the differences, as a share of the smallest feature.
pub const STEP: f64 = 2e-4;

struct Move {
    amount: f64,
    shift: V,
    /// Radians about an axis through the middle of the moved end, as a vector along it.
    turn: V,
    widen: f64,
    held: f64,
    free: f64,
    fall: f64,
    centre: V,
}
pub struct Change {
    pub feature: f64,
    pushes: Vec<(f64, Field)>,
    moves: Vec<Move>,
}
/// A place with two directions along the surface, and the way out before it was pushed, carried along.
#[derive(Clone, Copy)]
pub struct First {
    pub p: V,
    pub a: V,
    pub b: V,
    pub out: V,
}
impl First {
    pub fn area(&self) -> f64 {
        dot(cross(self.a, self.b), self.out)
    }
}

/// Turns by a vector: about its direction, by its length in radians.
fn turner(r: V) -> impl Fn(V) -> V {
    let by = len(r);
    let k = if by == 0.0 { r } else { mul(r, 1.0 / by) };
    let (s, c) = by.sin_cos();
    move |p| {
        if by == 0.0 {
            p
        } else {
            add(comb(c, p, s, cross(k, p)), mul(k, dot(k, p) * (1.0 - c)))
        }
    }
}

impl Move {
    /// Share of the movement at a place along, with its slope.
    fn weight(&self, t: f64) -> [f64; 2] {
        let wide = self.free - self.held;
        let [f, f1, _] = fade((t - self.held) / wide);
        let (k, n) = (self.amount, self.fall);
        if f == 0.0 || f == 1.0 {
            [f * k, 0.0]
        } else if n == 1.0 {
            [f * k, f1 / wide * k]
        } else if n > 1.0 {
            [f.powf(n) * k, n * f.powf(n - 1.0) * f1 * k / wide]
        } else {
            [
                (1.0 - (1.0 - f).powf(1.0 / n)) * k,
                (1.0 / n) * (1.0 - f).powf(1.0 / n - 1.0) * f1 * k / wide,
            ]
        }
    }
}

impl Change {
    pub fn new(r: &mut Reader) -> Change {
        // Fields are read in the order they are written here.
        Change {
            feature: r.one(),
            pushes: r.list(|r| (r.one(), Field::new(r))),
            moves: r.list(|r| Move {
                amount: r.one(),
                shift: r.some(),
                turn: mul(r.some(), DEG),
                widen: r.one(),
                held: r.one(),
                free: r.one(),
                fall: r.one(),
                centre: r.some(),
            }),
        }
    }
    pub fn pushes(&self) -> bool {
        !self.pushes.is_empty()
    }
    /// Push at a place, mm, and its slope by both coordinates.
    pub fn push(&self, p: &Place) -> [f64; 3] {
        let mut out = [0.0; 3];
        for (amount, field) in &self.pushes {
            if *amount != 0.0 {
                let j = field.at(p);
                (0..3).for_each(|d| out[d] += amount * j[d]);
            }
        }
        out
    }
    /// Whether nothing moves at a place along.
    pub fn calm(&self, t: f64) -> bool {
        self.moves.iter().all(|m| m.weight(t) == [0.0; 2])
    }
    /// Carries a place along with the moved ends. `t`: how far along it is, and how that changes with both coordinates; then the
    /// middle line there and how it runs by the share of the length.
    pub fn moved(&self, t: f64, [ta, tb]: [f64; 2], first: First, mut middle: V, mut along: V) -> First {
        let mut at = first;
        for m in &self.moves {
            let [f, f1] = m.weight(t);
            if f == 0.0 && f1 == 0.0 {
                continue;
            }
            let (k, k1) = (1.0 + f * (m.widen - 1.0), f1 * (m.widen - 1.0));
            let turn = turner(mul(m.turn, f));
            let q = sub(at.p, middle);
            let wide = mad(middle, q, k);
            let side = |d: V, by: f64| add(mad(mul(along, by), mad(d, along, -by), k), mul(q, k1 * by));
            let carried = |p: V| mad(add(m.centre, turn(sub(p, m.centre))), m.shift, f);
            let slope = |p: V, d: V, by: f64| add(turn(d), comb(f1 * by, m.shift, f1 * by, cross(m.turn, turn(sub(p, m.centre)))));
            at = First {
                p: carried(wide),
                a: slope(wide, side(at.a, ta), ta),
                b: slope(wide, side(at.b, tb), tb),
                out: turn(at.out),
            };
            (middle, along) = (carried(middle), slope(middle, along, 1.0));
        }
        at
    }
}
