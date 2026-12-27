//! Networks: lines and stamps on a surface as a height and as a wish for a finer mesh, as in src/networks. Node lays the lines
//! and sends them; here only the closest one to a place is looked for.
use crate::field::Place;
use crate::jet::fade;
use crate::math::*;
use crate::read::Reader;
use std::collections::HashMap;

/// Heights of lines that meet are put together by this power.
const MEET: i32 = 6;
/// How much longer mesh edges may get for every mm further away from a line.
const WIDEN: f64 = 0.7;

struct Curve {
    at: Vec<V>,
    way: Vec<V>,
    s: Vec<f64>,
    /// Which way the surface faces at each place, for a curve on a closed shape.
    out: Vec<V>,
}
#[derive(PartialEq, Clone, Copy)]
enum Kind {
    Line,
    Dot,
    Ring,
}
struct Strand {
    /// Curves that share a number are one line.
    line: usize,
    curve: Curve,
    /// The one face of a sheet that it lies on, or any above 1.
    face: usize,
    kind: Kind,
    /// Share of a ring's half width that is raised.
    band: f64,
    /// How far along its line the curve begins.
    before: f64,
    /// Width at the start, its slope, how much wider it starts and over how many mm.
    width: [f64; 4],
    /// Height, length of the line, mm to get up from the crest it starts on and from where, mm of the soft ends.
    height: [f64; 6],
    reach: f64,
}
struct Near {
    d: f64,
    s: f64,
    off: V,
    on: V,
    piece: usize,
    t: f64,
}
pub struct Net {
    sheet: bool,
    length: f64,
    edges: f64,
    strands: Vec<Strand>,
    cell: f64,
    cells: HashMap<[i32; 3], Vec<(u32, u32)>>,
}

impl Curve {
    fn new(r: &mut Reader) -> Curve {
        Curve {
            at: r.list(Reader::some),
            way: r.list(Reader::some),
            s: r.numbers(),
            out: r.list(Reader::some),
        }
    }
    /// The closest place of one piece.
    fn near(&self, piece: usize, p: V) -> Near {
        let a = self.at[piece];
        let away = |off: V, d: f64| if d > 1e-300 { mul(off, 1.0 / d) } else { [0.0; 3] };
        if self.at.len() == 1 {
            let off = sub(p, a);
            let d = len(off);
            return Near {
                d,
                s: 0.0,
                off: away(off, d),
                on: [0.0; 3],
                piece,
                t: 0.0,
            };
        }
        let (ta, tb) = (self.way[piece], self.way[piece + 1]);
        let h = self.s[piece + 1] - self.s[piece];
        let chord = sub(self.at[piece + 1], a);
        let b = mul(ta, h);
        let c: V = std::array::from_fn(|i| 3.0 * chord[i] - h * (2.0 * ta[i] + tb[i]));
        let e: V = std::array::from_fn(|i| -2.0 * chord[i] + h * (ta[i] + tb[i]));
        let place = |t: f64| mad(a, mad(b, mad(c, e, t), t), t);
        let first = |t: f64| mad(b, mad(mul(c, 2.0), e, 3.0 * t), t);
        let second = |t: f64| mad(mul(c, 2.0), e, 6.0 * t);
        let mut t = (dot(sub(p, a), chord) / (h * h)).max(0.0).min(1.0);
        for _ in 0..4 {
            let off = sub(p, place(t));
            let v = first(t);
            let steep = dot(v, v) - dot(off, second(t));
            if !(steep > 0.0) {
                break;
            }
            let next = (t + dot(off, v) / steep).max(0.0).min(1.0);
            let settled = (next - t).abs() < 1e-13;
            t = next;
            if settled {
                break;
            }
        }
        let off = sub(p, place(t));
        let (d, v) = (len(off), first(t));
        let steep = dot(v, v) - dot(off, second(t));
        // At the very end of a curve the closest place stays where it is; at the end of a piece the next one goes on.
        let ends = (t == 0.0 && piece == 0 && dot(off, v) < 0.0) || (t == 1.0 && piece + 2 == self.at.len() && dot(off, v) > 0.0);
        Near {
            d,
            s: self.s[piece] + t * h,
            off: away(off, d),
            on: if ends || !(steep > 0.0) { [0.0; 3] } else { mul(v, h / steep) },
            piece,
            t,
        }
    }
}

impl Strand {
    fn new(r: &mut Reader) -> Strand {
        // Fields are read in the order they are written here.
        Strand {
            line: r.one() as usize,
            curve: Curve::new(r),
            face: r.one() as usize,
            kind: [Kind::Line, Kind::Dot, Kind::Ring][r.one() as usize],
            band: r.one(),
            before: r.one(),
            width: r.some(),
            height: r.some(),
            reach: r.one(),
        }
    }
    fn width(&self, s: f64) -> [f64; 2] {
        let ([wide, slope, flare, over], s) = (self.width, s + self.before);
        let w = wide + slope * s;
        if flare == 0.0 || s >= over {
            return [w, slope];
        }
        let [f, f1, _] = fade(s / over);
        [
            w * (1.0 + flare * (1.0 - f)),
            slope * (1.0 + flare * (1.0 - f)) - (w * flare * f1) / over,
        ]
    }
    fn height(&self, s: f64) -> [f64; 2] {
        let ([top, length, root, rise, before, after], s) = (self.height, s + self.before);
        let (mut h, mut h1) = (top, 0.0);
        let mut by = |f: f64, f1: f64, k: f64| {
            h1 = h1 * f + h * f1 * k;
            h *= f;
        };
        if rise != 0.0 && s < rise {
            let [f, f1, _] = fade(s / rise);
            by(root + (1.0 - root) * f, (1.0 - root) * f1, 1.0 / rise);
        }
        if before != 0.0 && s < before {
            let [f, f1, _] = fade(s / before);
            by(f, f1, 1.0 / before);
        }
        if after != 0.0 && length - s < after {
            let [f, f1, _] = fade((length - s) / after);
            by(f, f1, -1.0 / after);
        }
        [h, h1]
    }
    /// Height where a point lies `near`, with its slope in space.
    fn rise(&self, near: &Near) -> Option<(f64, V)> {
        let ([w, w1], [top, top1]) = (self.width(near.s), self.height(near.s));
        let half = w / 2.0;
        if self.kind == Kind::Ring {
            let band = self.band * half;
            let r = (2.0 * (near.d - (half - band / 2.0))) / band;
            let k = 1.0 - r * r;
            return (k > 0.0).then(|| (top * k * k, mul(near.off, (-8.0 * top * k * r) / band)));
        }
        let r = near.d / half;
        let k = 1.0 - r * r;
        if !(k > 0.0) {
            return None;
        }
        if self.kind == Kind::Dot {
            return Some((top * k * k * k, mul(near.off, (-6.0 * top * k * k * r) / half)));
        }
        let across = (-4.0 * top * k * r) / half;
        let along = top1 * k * k + (2.0 * top * k * r * r * w1) / half;
        Some((top * k * k, comb(across, near.off, along, near.on)))
    }
    /// How much of it counts at a place, and how that changes with v: around the rim the lines of one face go over to those of the other.
    fn share(&self, p: &Place) -> [f64; 2] {
        if self.face > 1 {
            return [1.0, 0.0];
        }
        if p.chart < 2 {
            return [if p.chart == self.face { 1.0 } else { 0.0 }, 0.0];
        }
        let [f, f1, _] = fade(p.v);
        if self.face == 1 {
            [f, f1]
        } else {
            [1.0 - f, -f1]
        }
    }
    /// A line shows only on the side of a thin shape that it lies on.
    fn same_side(&self, near: &Near, p: &Place) -> f64 {
        let out = &self.curve.out;
        if out.is_empty() {
            return 1.0;
        }
        let (a, b) = (out[near.piece], out[(near.piece + 1).min(out.len() - 1)]);
        fade(2.0 * dot(mad(a, sub(b, a), near.t), p.surface().n))[0]
    }
}

impl Net {
    pub fn new(r: &mut Reader) -> Net {
        let (sheet, length, edges) = (r.yes(), r.one(), r.one());
        let strands = r.list(Strand::new);
        let cell = 1e-6f64.max(0.6 * strands.iter().fold(0.0, |m: f64, s| m.max(s.reach)));
        let mut cells: HashMap<[i32; 3], Vec<(u32, u32)>> = HashMap::new();
        for (
            c,
            Strand {
                curve: Curve { at, .. },
                reach,
                ..
            },
        ) in strands.iter().enumerate()
        {
            for i in 0..(at.len() - 1).max(1) {
                let (a, b) = (at[i], at[(i + 1).min(at.len() - 1)]);
                let wide = reach + 0.5 * dist(a, b);
                let lo: [i32; 3] = std::array::from_fn(|d| ((a[d].min(b[d]) - wide) / cell).floor() as i32);
                let mut hi: [i32; 3] = std::array::from_fn(|d| ((a[d].max(b[d]) + wide) / cell).floor() as i32);
                // A flat pattern has only one layer.
                if sheet {
                    hi[2] = lo[2];
                }
                for x in lo[0]..=hi[0] {
                    for y in lo[1]..=hi[1] {
                        for z in lo[2]..=hi[2] {
                            cells
                                .entry([x, y, if sheet { 0 } else { z }])
                                .or_default()
                                .push((c as u32, i as u32));
                        }
                    }
                }
            }
        }
        Net {
            sheet,
            length,
            edges,
            strands,
            cell,
            cells,
        }
    }

    /// The closest place of every curve near a place, by the curve's number.
    fn near(&self, p: &Place) -> Vec<(usize, Near)> {
        let p = if self.sheet {
            [p.rest.along[0] * self.length, p.rest.across[0], 0.0]
        } else {
            p.surface().p
        };
        let Some(list) = self.cells.get(&p.map(|x| (x / self.cell).floor() as i32)) else {
            return vec![];
        };
        let mut out: Vec<(usize, Near)> = vec![];
        let mut i = 0;
        // The pieces of one curve lie next to each other in the list.
        while i < list.len() {
            let c = list[i].0;
            let end = i + list[i..].iter().take_while(|x| x.0 == c).count();
            let Strand { curve, reach, .. } = &self.strands[c as usize];
            // Straight distances first: only pieces that could hold the closest place are worked out. A piece bulges far less than its length.
            let ends = |i: u32| {
                let (i, j) = (i as usize, (i as usize + 1).min(curve.at.len() - 1));
                (dist(curve.at[i], p).min(dist(curve.at[j], p)), 0.55 * (curve.s[j] - curve.s[i]))
            };
            let best = list[i..end].iter().fold(f64::INFINITY, |m, x| m.min(ends(x.1).0));
            let mut least: Option<Near> = None;
            for x in &list[i..end] {
                let (d, bulge) = ends(x.1);
                if d - bulge > best || d - bulge > *reach {
                    continue;
                }
                let got = curve.near(x.1 as usize, p);
                if least.as_ref().map_or(true, |k| got.d < k.d) {
                    least = Some(got);
                }
            }
            if let Some(near) = least {
                out.push((c as usize, near));
            }
            i = end;
        }
        out
    }

    /// Height at a place and its slope by both coordinates.
    pub fn height(&self, p: &Place) -> [f64; 3] {
        // The two faces of one line that goes over the rim are one height; different lines meet by the power.
        let mut all: Vec<(usize, [f64; 3])> = vec![];
        for (i, near) in self.near(p) {
            let s = &self.strands[i];
            let Some((h, slope)) = s.rise(&near) else { continue };
            let [k, kv] = s.share(p);
            let same = s.same_side(&near, p);
            if k * same == 0.0 {
                continue;
            }
            let by = if self.sheet {
                [1, 2].map(|d| slope[0] * p.rest.along[d] * self.length + slope[1] * p.rest.across[d])
            } else {
                [dot(slope, p.surface().du), dot(slope, p.surface().dv)]
            };
            let got = [k * same * h, k * same * by[0], k * same * by[1] + kv * h];
            match all.iter_mut().find(|x| x.0 == s.line) {
                Some(x) => (0..3).for_each(|d| x.1[d] += got[d]),
                None => all.push((s.line, got)),
            }
        }
        all.retain(|x| x.1[0] > 0.0);
        match all.len() {
            0 => [0.0; 3],
            1 => all[0].1,
            _ => {
                let top = all.iter().fold(0.0, |m: f64, x| m.max(x.1[0]));
                let sum: f64 = all.iter().map(|x| (x.1[0] / top).powi(MEET)).sum();
                let h = top * sum.powf(1.0 / MEET as f64);
                let by = |d: usize| all.iter().map(|x| (x.1[0] / h).powi(MEET - 1) * x.1[d]).sum();
                [h, by(1), by(2)]
            }
        }
    }

    /// Edge length wanted at a place, or infinity.
    pub fn wish(&self, p: &Place) -> f64 {
        let mut least = f64::INFINITY;
        if self.edges == 0.0 {
            return least;
        }
        for (i, near) in self.near(p) {
            let s = &self.strands[i];
            let w = s.width(near.s)[0];
            if !(s.share(p)[0] > 0.0) || near.d > s.reach {
                continue;
            }
            let narrow = if s.kind == Kind::Ring { w * s.band / 2.0 } else { w };
            least = least.min(narrow / self.edges + WIDEN * (near.d - w / 2.0).max(0.0));
        }
        least
    }
}
