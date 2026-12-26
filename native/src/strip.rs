//! The strip that rounds off a join: src/join/shape.ts, seam.ts and blend.ts in Rust.
use crate::math::*;
use crate::shapes::{Shape, S};
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

/// A quick hash for grid cells and for places along the seam. Only looked up, never listed, so its order does not matter.
#[derive(Default)]
pub struct Fx(u64);
impl Hasher for Fx {
    fn finish(&self) -> u64 {
        self.0 ^ (self.0 >> 29)
    }
    fn write(&mut self, b: &[u8]) {
        for x in b {
            self.write_u64(*x as u64)
        }
    }
    fn write_u32(&mut self, x: u32) {
        self.write_u64(x as u64)
    }
    fn write_i32(&mut self, x: i32) {
        self.write_u64(x as u32 as u64)
    }
    fn write_usize(&mut self, x: usize) {
        self.write_u64(x as u64)
    }
    fn write_u64(&mut self, x: u64) {
        self.0 = (self.0.rotate_left(5) ^ x).wrapping_mul(0x517cc1b727220a95)
    }
}
type Map<K, T> = HashMap<K, T, BuildHasherDefault<Fx>>;
#[derive(Clone, Copy, Debug)]
pub struct Spot {
    pub c: usize,
    pub u: f64,
    pub v: f64,
    pub s: S,
}
#[derive(Clone, Copy)]
pub struct Cross {
    pub p: V,
    pub a: Spot,
    pub b: Spot,
}
#[derive(Clone, Copy)]
struct Limit {
    from: f64,
    to: f64,
    step: f64,
}
/// The vertices of a part's mesh, where the search for the nearest place begins.
#[derive(Default)]
pub struct Mesh {
    pub p: Vec<V>,
    pub uv: Vec<[f64; 2]>,
    pub chart: Vec<u16>,
}

// ---------------------------------------------------------------- places on a shape
pub struct Side<'a> {
    pub shape: &'a dyn Shape,
    mesh: &'a Mesh,
    cells: Map<(i32, i32, i32), Vec<u32>>,
    cell: f64,
}
impl<'a> Side<'a> {
    /// Only vertices within `far` of the join are ever asked for.
    pub fn new(shape: &'a dyn Shape, mesh: &'a Mesh, edge: f64, at: V, far: f64) -> Self {
        let cell = 2.0 * edge;
        let mut cells: Map<_, Vec<u32>> = Map::default();
        for (i, p) in mesh.p.iter().enumerate() {
            if dist(*p, at) < far {
                cells
                    .entry((
                        (p[0] / cell).floor() as i32,
                        (p[1] / cell).floor() as i32,
                        (p[2] / cell).floor() as i32,
                    ))
                    .or_default()
                    .push(i as u32);
            }
        }
        Side { shape, mesh, cells, cell }
    }
    fn starts(&self, p: V) -> Vec<u32> {
        let k = p.map(|x| (x / self.cell).floor() as i32);
        for r in [1, 2, 4] {
            let mut f: Vec<(f64, u32)> = vec![];
            for x in -r..=r {
                for y in -r..=r {
                    for z in -r..=r {
                        if let Some(l) = self.cells.get(&(k[0] + x, k[1] + y, k[2] + z)) {
                            f.extend(l.iter().map(|i| (dist(p, self.mesh.p[*i as usize]), *i)));
                        }
                    }
                }
            }
            if f.is_empty() {
                continue;
            }
            f.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let mut used = [0; 8];
            let least = f[0].0;
            let mut out = vec![];
            for (d, i) in f {
                let c = self.mesh.chart[i as usize] as usize;
                if used[c] == 1 || d > least + self.cell {
                    continue;
                }
                used[c] += 1;
                out.push(i);
            }
            return out;
        }
        vec![]
    }
    fn border_at(&self, s: &Spot) -> bool {
        let p = self.shape.periodic(s.c);
        (!p[0] && (s.u <= 0.0 || s.u >= 1.0)) || (!p[1] && (s.v <= 0.0 || s.v >= 1.0))
    }
    pub fn foot(&self, p: V, near: Option<&Spot>) -> Option<Spot> {
        if let Some(n) = near {
            let f = self.search(p, *n);
            if len(reject(sub(p, f.s.p), f.s.n)) < 1e-7 && !self.border_at(&f) {
                return Some(f);
            }
        }
        let mut best = None;
        let mut least = f64::INFINITY;
        for i in self.starts(p) {
            let i = i as usize;
            let (c, [u, v]) = (self.mesh.chart[i] as usize, self.mesh.uv[i]);
            let f = self.search(
                p,
                Spot {
                    c,
                    u,
                    v,
                    s: self.shape.eval(c, u, v),
                },
            );
            let d = dist(p, f.s.p);
            if d < least - 1e-12 {
                least = d;
                best = Some(f);
            }
        }
        best
    }
    /// Newton steps from a place whose shape is already known, so nothing is worked out twice.
    fn search(&self, p: V, from: Spot) -> Spot {
        let Spot { c, mut u, mut v, mut s } = from;
        let per = self.shape.periodic(c);
        let bring = |x: f64, w: bool| if w { x - x.floor() } else { x.max(0.0).min(1.0) };
        let mut d = dist(p, s.p);
        for i in 0..30 {
            let g = sub(p, s.p);
            let (a, b, cc, x, y) = (dot(s.du, s.du), dot(s.du, s.dv), dot(s.dv, s.dv), dot(s.du, g), dot(s.dv, g));
            let hgt = dot(s.n, g);
            let bent = [a - hgt * s.q[0], b - hgt * s.q[1], cc - hgt * s.q[2]];
            let (ea, eb, ec) = (a, b, cc);
            let (a, b, cc) = if bent[0] > 0.2 * a && bent[2] > 0.2 * cc && bent[0] * bent[2] - bent[1] * bent[1] > 0.1 * (a * cc - b * b) {
                (bent[0], bent[1], bent[2])
            } else {
                (a, b, cc)
            };
            let soft = 1e-12 * (a + cc);
            let det = (a + soft) * (cc + soft) - b * b;
            let mut su = ((cc + soft) * x - b * y) / det;
            let mut sv = ((a + soft) * y - b * x) / det;
            let ku = !per[0] && ((u <= 0.0 && su < 0.0) || (u >= 1.0 && su > 0.0));
            let kv = !per[1] && ((v <= 0.0 && sv < 0.0) || (v >= 1.0 && sv > 0.0));
            if ku {
                su = 0.0;
                sv = if kv { 0.0 } else { y / (cc + soft) };
            } else if kv {
                su = x / (a + soft);
                sv = 0.0;
            }
            // A step over a border goes to the border, and along it as far as is best there.
            if !per[0] && !ku {
                let w = (u + su).max(0.0).min(1.0);
                if w != u + su {
                    su = w - u;
                    if !kv {
                        sv = (y - b * su) / (cc + soft);
                    }
                }
            }
            if !per[1] && !kv {
                let w = (v + sv).max(0.0).min(1.0);
                if w != v + sv {
                    sv = w - v;
                    if !ku {
                        su = (x - b * sv) / (a + soft);
                        if !per[0] {
                            su = (u + su).max(0.0).min(1.0) - u;
                        }
                    }
                }
            }
            let size = (su * su * ea + 2.0 * su * sv * eb + sv * sv * ec).sqrt();
            if size < 1e-9 {
                break;
            }
            let mut k = 1.0;
            let mut better = false;
            while k > 1e-3 && !better && (k == 1.0 || size > 1e-7) {
                let (nu, nv) = (bring(u + k * su, per[0]), bring(v + k * sv, per[1]));
                let n = self.shape.eval(c, nu, nv);
                let nd = dist(p, n.p);
                if nd < d || (k == 1.0 && i < 4 && nd <= d + 1e-13) {
                    better = true;
                    u = nu;
                    v = nv;
                    s = n;
                    d = nd;
                }
                k /= 2.0;
            }
            if !better {
                break;
            }
        }
        Spot { c, u, v, s }
    }
    pub fn same(&self, a: (usize, f64, f64), b: (usize, f64, f64)) -> bool {
        if a.0 != b.0 {
            return false;
        }
        let p = self.shape.periodic(a.0);
        !(p[0] && (a.1 - b.1).abs() > 0.5) && !(p[1] && (a.2 - b.2).abs() > 0.5)
    }
    fn same_s(&self, a: &Spot, b: &Spot) -> bool {
        self.same((a.c, a.u, a.v), (b.c, b.u, b.v))
    }
    fn leaving(&self, a: Spot, b: Spot, mut at: impl FnMut(f64) -> Option<Spot>, tries: usize) -> Option<(f64, Spot, Spot)> {
        let (mut lo, mut hi, mut x, mut y) = (0.0, 1.0, a, b);
        for _ in 0..tries {
            if !(dist(x.s.p, y.s.p) > 1e-10) {
                break;
            }
            let m = (lo + hi) / 2.0;
            let s = at(m)?;
            if self.same_s(&x, &s) {
                lo = m;
                x = s
            } else {
                hi = m;
                y = s
            }
        }
        Some(((lo + hi) / 2.0, x, y))
    }
    /// Halving with the last place known on either side as the start, so that most steps need one short search.
    fn border(&self, a: Spot, b: Spot) -> Option<[Spot; 2]> {
        let (mut lo, mut hi, mut x, mut y) = (0.0, 1.0, a, b);
        for _ in 0..60 {
            if !(dist(x.s.p, y.s.p) > 1e-10) {
                break;
            }
            let m = (lo + hi) / 2.0;
            let p = mad(a.s.p, sub(b.s.p, a.s.p), m);
            let own = |n: &Spot| {
                let f = self.search(p, *n);
                if len(reject(sub(p, f.s.p), f.s.n)) < 2e-9 && !self.border_at(&f) && dist(p, f.s.p) < 0.1 * self.cell {
                    Some(f)
                } else {
                    None
                }
            };
            let s = own(&x).or_else(|| own(&y)).or_else(|| self.foot(p, None))?;
            if self.same_s(&x, &s) {
                lo = m;
                x = s
            } else {
                hi = m;
                y = s
            }
        }
        if dist(x.s.p, y.s.p) < 1e-7 {
            Some([x, y])
        } else {
            None
        }
    }
    fn walk(&self, from: Spot, way: V, far: f64, step: f64) -> Option<(Spot, V)> {
        let n = (far / step - 1e-9).ceil().max(1.0);
        let l = far / n;
        let (mut s, mut w) = (from, unit(reject(way, from.s.n)));
        for _ in 0..n as usize {
            let x = self.foot(mad(s.s.p, w, l), Some(&s))?;
            w = unit(reject(w, x.s.n));
            s = x;
        }
        Some((s, w))
    }
}
/// Steps to the nearest place on both tangent planes until it lies on both surfaces.
fn crossing(start: V, sd: &[Side; 2], near: Option<(&Spot, &Spot)>) -> Option<Cross> {
    let mut p = start;
    let (mut a, mut b) = (near.map(|n| *n.0), near.map(|n| *n.1));
    for _ in 0..20 {
        let (x, y) = (sd[0].foot(p, a.as_ref())?, sd[1].foot(p, b.as_ref())?);
        a = Some(x);
        b = Some(y);
        let (m, n) = (x.s.n, y.s.n);
        let c = dot(m, n);
        let w = 1.0 - c * c;
        let (da, db) = (dot(sub(x.s.p, p), m), dot(sub(y.s.p, p), n));
        if da.abs().max(db.abs()) < 1e-11 {
            return Some(Cross { p, a: x, b: y });
        }
        if w < 0.01 {
            return None;
        }
        p = add(p, comb((da - c * db) / w, m, (db - c * da) / w, n));
    }
    let (x, y) = (a?, b?);
    if dist(x.s.p, p).max(dist(y.s.p, p)) < 1e-8 {
        Some(Cross { p, a: x, b: y })
    } else {
        None
    }
}
fn dir(c: &Cross) -> V {
    unit(cross(c.b.s.n, c.a.s.n))
}
fn turned(x: &Cross, y: &Cross) -> f64 {
    angle(dir(x), dir(y)).max(angle(x.a.s.n, y.a.s.n)).max(angle(x.b.s.n, y.b.s.n))
}
fn wrapped(x: f64, l: f64) -> f64 {
    x - l * (x / l).round()
}

// ---------------------------------------------------------------- the seam
/// The curve where two shapes cross, as in seam.ts: exact places with both addresses, closer together where it bends.
pub struct Seam {
    pub table: Vec<Cross>,
    along: Vec<f64>,
    mid: V,
}
impl Seam {
    fn new(sd: &[Side; 2], l: &[V], radius: f64, slack: f64) -> Option<Seam> {
        let raw = each(l.len(), |i| crossing(l[i], sd, None));
        let mut raw: Vec<Cross> = raw.into_iter().collect::<Option<_>>()?;
        for (c, p) in raw.iter().zip(l) {
            if dist(c.p, *p) > slack {
                return None;
            }
        }
        let n = raw.len();
        let f: f64 = (0..n).map(|i| dot(sub(raw[(i + 1) % n].p, raw[i].p), dir(&raw[i]))).sum();
        if f < 0.0 {
            raw.reverse();
        }
        let first = (0..n).min_by(|a, b| raw[*a].p.partial_cmp(&raw[*b].p).unwrap()).unwrap();
        raw.rotate_left(first);
        let mut table: Vec<Cross> = vec![];
        for c in raw {
            if table
                .last()
                .map_or(true, |x| dist(x.p, c.p) > 0.02 * radius && dot(sub(c.p, x.p), dir(x)) > 0.0)
            {
                table.push(c);
            }
        }
        while table.len() > 1 && dist(table[table.len() - 1].p, table[0].p) <= 0.02 * radius {
            table.pop();
        }
        if table.len() < 3 {
            return None;
        }
        // Halved level by level.
        for _ in 0..12 {
            let n = table.len();
            let need: Vec<usize> = (0..n)
                .filter(|i| {
                    let (x, y) = (&table[*i], &table[(i + 1) % n]);
                    let d = dist(x.p, y.p);
                    (d > 0.1 * radius || turned(x, y) > 0.08) && d > 1e-4 * radius
                })
                .collect();
            if need.is_empty() {
                break;
            }
            let mids = each(need.len(), |k| {
                let (x, y) = (&table[need[k]], &table[(need[k] + 1) % n]);
                crossing(mul(add(x.p, y.p), 0.5), sd, Some((&x.a, &x.b)))
            });
            let mut next = Vec::with_capacity(n + need.len());
            let mut k = 0;
            for i in 0..n {
                next.push(table[i]);
                if k < need.len() && need[k] == i {
                    next.push(mids[k]?);
                    k += 1;
                }
            }
            table = next;
        }
        let n = table.len();
        let mut along = vec![0.0];
        for i in 0..n {
            along.push(along[i] + dist(table[i].p, table[(i + 1) % n].p));
        }
        let mid = mul(table.iter().fold([0.0; 3], |s, c| add(s, c.p)), 1.0 / n as f64);
        Some(Seam { table, along, mid })
    }
    fn length(&self) -> f64 {
        *self.along.last().unwrap()
    }
    fn radius(&self) -> f64 {
        self.table
            .iter()
            .enumerate()
            .map(|(i, c)| dist(c.p, self.mid) * (self.along[i + 1] - self.along[i]))
            .sum::<f64>()
            / self.length()
    }
    fn at(&self, sd: &[Side; 2], t: f64) -> Option<Cross> {
        let l = self.length();
        let t = t - l * (t / l).floor();
        let lo = cell(&self.along, t);
        let (x, y) = (&self.table[lo], &self.table[(lo + 1) % self.table.len()]);
        let g = self.along[lo + 1] - self.along[lo];
        crossing(
            mad(x.p, sub(y.p, x.p), if g > 0.0 { (t - self.along[lo]) / g } else { 0.0 }),
            sd,
            Some((&x.a, &x.b)),
        )
    }
    fn columns(&self, step: f64, turn: f64, limits: &[Limit]) -> Vec<f64> {
        let (n, a, l) = (self.table.len(), &self.along, self.length());
        let mut h: Vec<f64> = (0..n)
            .map(|i| step.min((a[i + 1] - a[i]) * turn / turned(&self.table[i], &self.table[(i + 1) % n]).max(1e-9)))
            .collect();
        for m in limits {
            for i in 0..n {
                for past in [0.0, l] {
                    if a[i + 1] + past > m.from && a[i] + past < m.to {
                        h[i] = h[i].min(m.step);
                    }
                }
            }
        }
        for _ in 0..2 {
            for i in 0..n {
                let k = (i + 1) % n;
                h[k] = h[k].min(h[i] + 0.35 * (a[i + 1] - a[i]));
            }
            for i in (0..n).rev() {
                h[i] = h[i].min(h[(i + 1) % n] + 0.35 * (a[i + 1] - a[i]));
            }
        }
        let mut sum = vec![0.0];
        for i in 0..n {
            sum.push(sum[i] + (a[i + 1] - a[i]) * (1.0 / h[i] + 1.0 / h[(i + 1) % n]) / 2.0);
        }
        let c = 8.max(sum[n].ceil() as usize);
        let mut out = vec![];
        let mut i = 0;
        for k in 0..c {
            let w = sum[n] * k as f64 / c as f64;
            while sum[i + 1] <= w {
                i += 1;
            }
            out.push(l.min(a[i] + (w - sum[i]) / (sum[i + 1] - sum[i]) * (a[i + 1] - a[i])));
        }
        out
    }
}

// ---------------------------------------------------------------- the strip
/// Steps of a leg.
const ST: usize = 12;
/// Most the surface may turn from one column to the next.
const CT: f64 = 12.0 * DEG;
/// A walk out over one surface in even steps from the seam: places, and the direction of travel there.
#[derive(Clone)]
struct Leg {
    end: Spot,
    p: [V; ST + 1],
    way: [V; ST + 1],
    at: Vec<Spot>,
}
#[derive(Clone)]
pub struct Node {
    p: V,
    n: V,
    spots: Vec<Spot>,
    bend: f64,
    side: usize,
}
pub struct Strip {
    rows: Vec<Vec<Node>>,
    middle: usize,
    blend: [usize; 2],
}
struct Even<const N: usize> {
    known: Vec<[f64; N]>,
    gap: f64,
    far: f64,
}
impl<const N: usize> Even<N> {
    fn at(&self, t: f64) -> [f64; N] {
        let mut s = [0.0; N];
        let mut all = 0.0;
        let c = self.known.len() as i64;
        let mut i = ((t - self.far) / self.gap).ceil() as i64;
        while (i as f64) * self.gap < t + self.far {
            let q = (PI * (i as f64 * self.gap - t) / (2.0 * self.far)).cos();
            let w = q * q;
            let k = &self.known[i.rem_euclid(c) as usize];
            for d in 0..N {
                s[d] += w * k[d];
            }
            all += w;
            i += 1;
        }
        s.map(|x| x / all)
    }
}
struct Plan<'a> {
    seam: &'a Seam,
    sd: &'a [Side<'a>; 2],
    ways: [Even<3>; 2],
    handle: Even<1>,
    reach: f64,
}
fn square_to(ns: &[V], near: V) -> V {
    let k = 1.0 / ns.len() as f64;
    let row = |d: usize| {
        let mut s = ns.iter().fold([0.0; 3], |s, n| mad(s, *n, n[d] * k));
        s[d] += 1e-6;
        s
    };
    let (a, b, c) = (row(0), row(1), row(2));
    let (x, y, z) = (cross(b, c), cross(c, a), cross(a, b));
    let mut w = unit(near);
    for _ in 0..50 {
        w = unit(comb3(w[0], x, w[1], y, w[2], z));
    }
    if dot(w, near) < 0.0 {
        mul(w, -1.0)
    } else {
        w
    }
}
fn leg(sd: &Side, from: Spot, way: V, reach: f64, hint: Option<&Leg>) -> Option<Leg> {
    let l = reach / ST as f64;
    let mut w = unit(reject(way, from.s.n));
    let mut s = from;
    let (mut p, mut ws) = ([from.s.p; ST + 1], [w; ST + 1]);
    let mut at = Vec::with_capacity(ST);
    for i in 0..ST {
        let q = mad(s.s.p, w, l);
        let x = match hint {
            Some(h) if dist(h.at[i].s.p, q) < l => sd.foot(q, Some(&h.at[i]))?,
            _ => sd.foot(q, Some(&s))?,
        };
        w = unit(reject(w, x.s.n));
        s = x;
        p[i + 1] = x.s.p;
        ws[i + 1] = w;
        at.push(x);
    }
    Some(Leg { end: s, p, way: ws, at })
}
impl<'a> Plan<'a> {
    fn new(seam: &'a Seam, sd: &'a [Side<'a>; 2], reach: f64) -> Option<Plan<'a>> {
        let wide = 0.4 * reach;
        let l = seam.length();
        let count = 8.max((6.0 * l / wide).ceil() as usize);
        let gap = l / count as f64;
        let far = wide.max(1.5 * gap);
        // Every place on an even grid is found once and used for the ways out and for the handles.
        let grid: Vec<Cross> = each(count, |i| seam.at(sd, i as f64 * gap)).into_iter().collect::<Option<_>>()?;
        let ways: [Even<3>; 2] = std::array::from_fn(|side| {
            let own: Vec<V> = grid
                .iter()
                .map(|c| {
                    unit(if side == 1 {
                        reject(c.a.s.n, c.b.s.n)
                    } else {
                        reject(c.b.s.n, c.a.s.n)
                    })
                })
                .collect();
            let mean = mul(own.iter().fold([0.0; 3], |s, x| add(s, *x)), 1.0 / count as f64);
            let ns: Vec<V> = grid.iter().map(|c| if side == 1 { c.b.s.n } else { c.a.s.n }).collect();
            let x = ((len(mean) - 0.3) / 0.3).max(0.0).min(1.0);
            let share = x * x * (3.0 - 2.0 * x);
            let common = if share > 0.0 { square_to(&ns, mean) } else { mean };
            Even {
                known: own
                    .iter()
                    .map(|o| {
                        let w = comb(1.0 - share, *o, share, common);
                        let out = dot(w, *o);
                        unit(if out >= 0.4 { w } else { mad(w, *o, 0.4 - out) })
                    })
                    .collect(),
                gap,
                far,
            }
        });
        let hs = each(count, |i| {
            let t = i as f64 * gap;
            let c = &grid[i];
            let (a, b) = (
                leg(&sd[0], c.a, ways[0].at(t), reach, None)?,
                leg(&sd[1], c.b, ways[1].at(t), reach, None)?,
            );
            Some([0.36 * (angle(a.way[ST], b.way[ST]) / 2.0).sin().max(1e-4).sqrt()])
        });
        Some(Plan {
            seam,
            sd,
            ways,
            handle: Even {
                known: hs.into_iter().collect::<Option<_>>()?,
                gap,
                far,
            },
            reach,
        })
    }
    fn leg(&self, side: usize, t: f64, hint: Option<&Leg>) -> Option<Leg> {
        let c = self.seam.at(self.sd, t)?;
        leg(
            &self.sd[side],
            if side == 1 { c.b } else { c.a },
            self.ways[side].at(t),
            self.reach,
            hint,
        )
    }
}
struct Curve<'a> {
    a: &'a Leg,
    b: &'a Leg,
    reach: f64,
    k: f64,
    arc: Option<[V; 7]>,
}
const KN: [f64; 7] = [0.0, 0.06698729810778065, 0.25, 0.5, 0.75, 0.9330127018922193, 1.0];
fn leg_place(l: &Leg, reach: f64, share: f64) -> (V, V) {
    let x = share.max(0.0).min(1.0) * ST as f64;
    let i = (x.floor() as usize).min(ST - 1);
    let t = x - i as f64;
    let u = 1.0 - t;
    let h = reach / ST as f64;
    let (a, b, m, n) = (l.p[i], l.p[i + 1], mul(l.way[i], h), mul(l.way[i + 1], h));
    (
        add(
            comb(u * u * (1.0 + 2.0 * t), a, t * t * (3.0 - 2.0 * t), b),
            comb(u * u * t, m, -t * t * u, n),
        ),
        mul(
            add(
                comb(-6.0 * t * u, a, 6.0 * t * u, b),
                comb(u * (1.0 - 3.0 * t), m, t * (3.0 * t - 2.0), n),
            ),
            ST as f64,
        ),
    )
}
impl Curve<'_> {
    fn foot(&self, q: f64) -> V {
        match &self.arc {
            None => self.a.p[0],
            Some(ps) => {
                let s = q * q * q * (10.0 - 15.0 * q + 6.0 * q * q);
                const W: [f64; 7] = [0.5, -1.0, 1.0, -1.0, 1.0, -1.0, 0.5];
                let mut sum = [0.0; 3];
                let mut all = 0.0;
                for i in 0..7 {
                    let d = s - KN[i];
                    if d.abs() < 1e-15 {
                        return ps[i];
                    }
                    let w = W[i] / d;
                    sum = mad(sum, ps[i], w);
                    all += w;
                }
                mul(sum, 1.0 / all)
            }
        }
    }
    fn at(&self, q: f64) -> (V, V) {
        let k = self.k;
        let f = |t: f64| {
            let u = 1.0 - t;
            (
                u * u * u * (u * u + 5.0 * (1.0 - k) * t * u + 10.0 * (1.0 - 2.0 * k) * t * t),
                -5.0 * u * u * (k * u * u + 4.0 * k * t * u + 6.0 * (1.0 - 2.0 * k) * t * t),
            )
        };
        let ((fa, da), (fb, db)) = (f(q), f(1.0 - q));
        let (x, y) = (leg_place(self.a, self.reach, fa), leg_place(self.b, self.reach, fb));
        let drift = if self.arc.is_some() {
            let (lo, hi) = ((q - 1e-4).max(0.0), (q + 1e-4).min(1.0));
            mul(sub(self.foot(hi), self.foot(lo)), 1.0 / (hi - lo))
        } else {
            [0.0; 3]
        };
        (sub(add(x.0, y.0), self.foot(q)), comb3(da, x.1, -db, y.1, -1.0, drift))
    }
}
/// Where one row of a side runs: a distance along the seam per column.
struct Line {
    t: Vec<f64>,
    pins: Vec<Option<[Spot; 2]>>,
}
type Walked = [Map<u64, (Spot, V, f64)>; 2];
/// Lays the strip, and again with closer columns where it still turns too much from one to the next.
fn lay(seam: &Seam, sd: &[Side; 2], reach: f64, edge: f64) -> Option<Strip> {
    let plan = Plan::new(seam, sd, reach)?;
    let mut limits = vec![];
    for round in 1.. {
        let base = seam.columns(0.6 * edge, CT, &limits);
        let s = columns(&base, &plan, edge)?;
        if round == 4 {
            return Some(s);
        }
        let n = base.len();
        let turns: Vec<f64> = (0..n)
            .map(|i| s.rows.iter().fold(0.0, |m: f64, r| m.max(angle(r[i].n, r[(i + 1) % n].n))))
            .collect();
        if turns.iter().fold(0.0, |a: f64, b| a.max(*b)) <= 1.1 * CT {
            return Some(s);
        }
        for i in 0..n {
            let wd = wrapped(base[(i + 1) % n] - base[i], seam.length());
            limits.push(Limit {
                from: base[i],
                to: base[i] + wd,
                step: wd * CT / turns[i].max(1e-9),
            });
        }
    }
    None
}
fn place_at(plan: &Plan, walked: &mut Walked, side: usize, t: f64, far: f64) -> Option<Spot> {
    let k = t.to_bits();
    let from = match walked[side].get(&k) {
        Some(x) => *x,
        None => {
            let l = plan.leg(side, t, None)?;
            (l.end, l.way[ST], plan.reach)
        }
    };
    let to = go(plan, side, from, far)?;
    walked[side].insert(k, to);
    Some(to.0)
}
fn go(plan: &Plan, side: usize, from: (Spot, V, f64), far: f64) -> Option<(Spot, V, f64)> {
    if far > from.2 {
        let (s, w) = plan.sd[side].walk(from.0, from.1, far - from.2, plan.reach / ST as f64)?;
        Some((s, w, far))
    } else {
        Some((from.0, from.1, far))
    }
}
fn line_up(
    plan: &Plan,
    base: &[f64],
    hints: &[[Leg; 2]],
    walked: &mut Walked,
    side: usize,
    far: f64,
    like: Option<&Line>,
) -> Option<(Line, Vec<Spot>)> {
    let n = base.len();
    let sh = &plan.sd[side];
    let l = plan.seam.length();
    let next = |i: usize| (i + 1) % n;
    let now: Vec<(Spot, V, f64)> = {
        let w = &walked[side];
        each(n, |i| match w.get(&base[i].to_bits()) {
            Some(x) => go(plan, side, *x, far),
            None => {
                let l = plan.leg(side, base[i], None)?;
                go(plan, side, (l.end, l.way[ST], plan.reach), far)
            }
        })
        .into_iter()
        .collect::<Option<_>>()?
    };
    for i in 0..n {
        walked[side].insert(base[i].to_bits(), now[i]);
    }
    let spots: Vec<Spot> = now.iter().map(|x| x.0).collect();
    let mut pins: Vec<Option<(f64, [Spot; 2])>> = vec![None; n];
    let legs: &Walked = walked;
    let crossed: Vec<usize> = (0..n).filter(|i| !sh.same_s(&spots[*i], &spots[next(*i)])).collect();
    let found = each(crossed.len(), |q| {
        let i = crossed[q];
        let j = next(i);
        let span = wrapped(base[j] - base[i], l);
        let hint = &hints[i][side];
        let _ = legs;
        let r = sh.leaving(
            spots[i],
            spots[j],
            |k| {
                let g = plan.leg(side, base[i] + k * span, Some(hint))?;
                Some(go(plan, side, (g.end, g.way[ST], plan.reach), far)?.0)
            },
            4,
        )?;
        let b = sh.border(r.1, r.2)?;
        let (x, y) = (dist(r.1.s.p, b[0].s.p), dist(r.2.s.p, b[0].s.p));
        Some((r.0 + (x / (x + y) - 0.5) / 16.0, b))
    });
    for (q, f) in found.into_iter().enumerate() {
        let i = crossed[q];
        let j = next(i);
        let span = wrapped(base[j] - base[i], l);
        let r = f?;
        let at = r.1;
        let mut k = if r.0 < 0.5 { i } else { j };
        if let Some(q) = like {
            for c in 0..n {
                if q.pins[c].is_some() && ((c + n - k) % n).min((k + n - c) % n) <= 2 {
                    k = c;
                }
            }
        }
        if pins[k].is_some() {
            k = if k == i { j } else { i };
        }
        if pins[k].is_none() {
            pins[k] = Some((wrapped(base[i] + r.0 * span - base[k], l), at));
        }
    }
    let keys: Vec<usize> = (0..n).filter(|i| pins[*i].is_some()).collect();
    let sh_of = |k: usize| pins[k].as_ref().unwrap().0;
    let t: Vec<f64> = (0..n)
        .map(|i| {
            if keys.is_empty() {
                return base[i];
            }
            if pins[i].is_some() {
                return base[i] + sh_of(i);
            }
            let after = *keys.iter().find(|k| **k > i).unwrap_or(&keys[0]);
            let before = *keys.iter().rev().find(|k| **k < i).unwrap_or(keys.last().unwrap());
            let d = (after + n - before) % n;
            let wd = 5.min(if d == 0 { n } else { d });
            let share = |d: usize| {
                if d >= wd {
                    0.0
                } else {
                    let c = (PI * d as f64 / (2.0 * wd as f64)).cos();
                    c * c
                }
            };
            base[i] + share((i + n - before) % n) * sh_of(before) + share((after + n - i) % n) * sh_of(after)
        })
        .collect();
    let even = (0..n).all(|i| wrapped(t[next(i)] - t[i], l) > 0.3 * wrapped(base[next(i)] - base[i], l));
    let line = if even {
        Line {
            t,
            pins: pins.into_iter().map(|p| p.map(|x| x.1)).collect(),
        }
    } else {
        Line {
            t: base.to_vec(),
            pins: vec![None; n],
        }
    };
    let mut placed = vec![];
    for i in 0..n {
        placed.push(match &line.pins[i] {
            Some(p) => p[0],
            None if line.t[i] == base[i] => spots[i],
            _ => place_at(plan, walked, side, line.t[i], far)?,
        });
    }
    Some((line, placed))
}
fn nodes(line: &Line, spots: &[Spot], side: usize) -> Vec<Node> {
    spots
        .iter()
        .zip(&line.pins)
        .map(|(s, p)| Node {
            p: s.s.p,
            n: s.s.n,
            spots: match p {
                Some(x) => x.to_vec(),
                None => vec![*s],
            },
            bend: s.s.k[0].max(0.0),
            side,
        })
        .collect()
}
fn columns(base: &[f64], plan: &Plan, edge: f64) -> Option<Strip> {
    let n = base.len();
    let l = plan.seam.length();
    let (reach, sd) = (plan.reach, plan.sd);
    let legs: Vec<[Leg; 2]> = each(n, |i| {
        let c = plan.seam.at(sd, base[i])?;
        Some([
            leg(&sd[0], c.a, plan.ways[0].at(base[i]), reach, None)?,
            leg(&sd[1], c.b, plan.ways[1].at(base[i]), reach, None)?,
        ])
    })
    .into_iter()
    .collect::<Option<_>>()?;
    let mut walked: Walked = [Map::default(), Map::default()];
    for i in 0..n {
        for s in 0..2 {
            let g = &legs[i][s];
            walked[s].insert(base[i].to_bits(), (g.end, g.way[ST], reach));
        }
    }
    let ea = line_up(plan, base, &legs, &mut walked, 0, reach, None)?;
    let eb = line_up(plan, base, &legs, &mut walked, 1, reach, None)?;
    let lines = [&ea.0, &eb.0];
    let aside = 2e-3 * l;
    // Three curves a column: its own and one a little to either side. The two beside it start from its own places.
    struct Col {
        legs: [[Leg; 2]; 3],
        arc: [Option<[V; 7]>; 3],
        k: [f64; 3],
        sum: [f64; 49],
    }
    fn curve(c: &Col, i: usize, reach: f64) -> Curve<'_> {
        let [a, b] = &c.legs[i];
        Curve {
            a,
            b,
            reach,
            k: c.k[i],
            arc: c.arc[i],
        }
    }
    let cols: Vec<Col> = each(n, |i| {
        let (nx, pv) = ((i + 1) % n, (i + n - 1) % n);
        let pace: [f64; 2] = std::array::from_fn(|s| wrapped(lines[s].t[nx] - lines[s].t[pv], l));
        let mean = (pace[0] + pace[1]) / 2.0;
        let at = |k: f64| -> [f64; 2] { std::array::from_fn(|s| lines[s].t[i] + k * aside * pace[s] / mean) };
        let mk = |k: f64, h: Option<&[Leg; 2]>| -> Option<([Leg; 2], Option<[V; 7]>, f64)> {
            let [ta, tb] = at(k);
            let ap = wrapped(ta - tb, l);
            let two = if k == 0.0 && ta == base[i] && tb == base[i] {
                legs[i].clone()
            } else if ta == tb {
                let c = plan.seam.at(sd, ta)?;
                [
                    leg(&sd[0], c.a, plan.ways[0].at(ta), reach, h.map(|x| &x[0]))?,
                    leg(&sd[1], c.b, plan.ways[1].at(tb), reach, h.map(|x| &x[1]))?,
                ]
            } else {
                [plan.leg(0, ta, h.map(|x| &x[0]))?, plan.leg(1, tb, h.map(|x| &x[1]))?]
            };
            let arc = if ap.abs() < 1e-12 {
                None
            } else {
                let mut p = [[0.0; 3]; 7];
                for j in 0..7 {
                    p[j] = plan.seam.at(sd, tb + KN[j] * ap)?.p;
                }
                Some(p)
            };
            Some((two, arc, plan.handle.at(tb + ap / 2.0)[0]))
        };
        let o = mk(0.0, None)?;
        let (b, a) = (mk(-1.0, Some(&o.0))?, mk(1.0, Some(&o.0))?);
        let mut c = Col {
            legs: [o.0, b.0, a.0],
            arc: [o.1, b.1, a.1],
            k: [o.2, b.2, a.2],
            sum: [0.0; 49],
        };
        let sum = {
            let (own, back, ahead) = (curve(&c, 0, reach), curve(&c, 1, reach), curve(&c, 2, reach));
            let see = |q: f64| {
                let (p, d) = own.at(q);
                (p, d, unit(cross(d, sub(ahead.at(q).0, back.at(q).0))))
            };
            let mut s = [0.0; 49];
            let mut last = see(0.0);
            for k in 1..=48 {
                let h = see(k as f64 / 48.0);
                let tn = angle(last.1, h.1).max(angle(last.2, h.2)) / (7.0 * DEG);
                let ds = dist(last.0, h.0) / (0.25 * reach);
                s[k] = s[k - 1] + (tn * tn + ds * ds).sqrt();
                last = h;
            }
            s
        };
        c.sum = sum;
        Some(c)
    })
    .into_iter()
    .collect::<Option<_>>()?;
    let count = 6.max(cols.iter().fold(0.0, |m: f64, c| m.max(c.sum[48])).ceil() as usize);
    let inner: Vec<(Vec<Node>, f64)> = each(n, |i| {
        let c = &cols[i];
        let (own, back, ahead) = (curve(c, 0, reach), curve(c, 1, reach), curve(c, 2, reach));
        let up = add(c.legs[0][0].end.s.n, c.legs[0][1].end.s.n);
        let mut out = Vec::with_capacity(count - 1);
        let mut k = 0;
        let mut first = 0.0;
        for r in 1..count {
            let want = c.sum[48] * r as f64 / count as f64;
            while c.sum[k + 1] <= want {
                k += 1;
            }
            let at = (k as f64 + (want - c.sum[k]) / (c.sum[k + 1] - c.sum[k])) / 48.0;
            let (p, d) = own.at(at);
            let (x, y) = (back.at(at), ahead.at(at));
            let along = mul(sub(y.0, x.0), 1.0 / (2.0 * aside));
            let nn = unit(cross(d, along));
            if !(dot(nn, up) > 0.0) {
                return None;
            }
            let mixed = mul(sub(y.1, x.1), 1.0 / (2.0 * aside));
            let round = mul(add(comb(1.0, x.0, -2.0, p), y.0), 1.0 / (aside * aside));
            let (lo, hi) = ((at - 1e-3).max(0.0), (at + 1e-3).min(1.0));
            let ac = mul(sub(own.at(hi).1, own.at(lo).1), 1.0 / (hi - lo));
            if r == 1 {
                first = dist(p, c.legs[0][0].end.s.p) / n as f64;
            }
            out.push(Node {
                p,
                n: nn,
                spots: vec![],
                bend: principal(d, along, dot(ac, nn), dot(mixed, nn), dot(round, nn))[0].max(0.0),
                side: 0,
            });
        }
        Some((out, first))
    })
    .into_iter()
    .collect::<Option<_>>()?;
    let first: f64 = inner.iter().map(|x| x.1).sum();
    let mut beyond = vec![];
    let (mut far, mut wide) = (reach, first);
    while beyond.len() < 12 && (far < reach + 0.6 * plan.seam.radius() || wide < 0.6 * edge) {
        far += wide;
        beyond.push(far);
        wide = (wide * 1.6).min(first.max(0.6 * edge));
    }
    let nb = beyond.len();
    let mut rows: Vec<Vec<Node>> = vec![];
    let mut outer = |side: usize, start: &(Line, Vec<Spot>)| -> Option<Vec<Vec<Node>>> {
        let mut out = vec![];
        let mut like: Option<Line> = None;
        for far in &beyond {
            let (ln, sp) = line_up(plan, base, &legs, &mut walked, side, *far, Some(like.as_ref().unwrap_or(&start.0)))?;
            out.push(nodes(&ln, &sp, side));
            like = Some(ln);
        }
        Some(out)
    };
    let mut oa = outer(0, &ea)?;
    let ob = outer(1, &eb)?;
    oa.reverse();
    rows.extend(oa);
    rows.push(nodes(&ea.0, &ea.1, 0));
    for r in 0..count - 1 {
        rows.push((0..n).map(|i| inner[i].0[r].clone()).collect());
    }
    rows.push(nodes(&eb.0, &eb.1, 1));
    rows.extend(ob);
    let middle = nb + (count as f64 / 2.0).round() as usize;
    for (r, row) in rows.iter_mut().enumerate() {
        for x in row {
            x.side = if r <= middle { 0 } else { 1 };
        }
    }
    Some(Strip {
        rows,
        middle,
        blend: [nb, nb + count],
    })
}

// ---------------------------------------------------------------- the ring between the strip and the old mesh
/// One strip for an outside caller: rows of nodes, or nothing when it folds. The loop's places come with a vertex of each mesh close by.
pub fn strip_for(shapes: [&dyn Shape; 2], m: [&Mesh; 2], lp: &[V], radius: f64, reach: f64, edge: f64) -> Option<Vec<f64>> {
    let mid = mul(lp.iter().fold([0.0; 3], |a, b| add(a, *b)), 1.0 / lp.len() as f64);
    let far = lp.iter().fold(0.0, |a: f64, b| a.max(dist(*b, mid))) + 4.0 * radius + 10.0 * edge;
    let sd = [
        Side::new(shapes[0], m[0], edge, mid, far),
        Side::new(shapes[1], m[1], edge, mid, far),
    ];
    let seam = Seam::new(&sd, lp, radius, edge)?;
    let s = lay(&seam, &sd, reach, edge)?;
    let mut out = vec![
        s.rows.len() as f64,
        s.rows[0].len() as f64,
        s.middle as f64,
        s.blend[0] as f64,
        s.blend[1] as f64,
    ];
    for r in &s.rows {
        for x in r {
            out.extend(x.p);
            out.extend(x.n);
            out.push(x.bend);
            out.push(x.spots.len() as f64);
            for k in 0..2 {
                match x.spots.get(k) {
                    Some(q) => {
                        out.extend([q.c as f64, q.u, q.v]);
                        out.extend(q.s.p);
                        out.extend(q.s.n);
                        out.extend(q.s.du);
                        out.extend(q.s.dv);
                        out.extend(q.s.k);
                    }
                    None => out.extend([0.0; 17]),
                }
            }
        }
    }
    Some(out)
}
