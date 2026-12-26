//! Vectors, profiles and quadrature, as in src/math.
pub type V = [f64; 3];
pub const PI: f64 = std::f64::consts::PI;
pub const TAU: f64 = 2.0 * PI;
pub const DEG: f64 = PI / 180.0;
#[inline(always)]
pub fn add(a: V, b: V) -> V {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
#[inline(always)]
pub fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
#[inline(always)]
pub fn mul(a: V, k: f64) -> V {
    [a[0] * k, a[1] * k, a[2] * k]
}
#[inline(always)]
pub fn mad(a: V, b: V, k: f64) -> V {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}
#[inline(always)]
pub fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
#[inline(always)]
pub fn cross(a: V, b: V) -> V {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
#[inline(always)]
pub fn len(a: V) -> f64 {
    dot(a, a).sqrt()
}
#[inline(always)]
pub fn dist(a: V, b: V) -> f64 {
    len(sub(a, b))
}
#[inline(always)]
pub fn unit(a: V) -> V {
    mul(a, 1.0 / len(a))
}
#[inline(always)]
pub fn reject(a: V, t: V) -> V {
    mad(a, t, -dot(a, t))
}
#[inline(always)]
pub fn comb(x: f64, a: V, y: f64, b: V) -> V {
    [x * a[0] + y * b[0], x * a[1] + y * b[1], x * a[2] + y * b[2]]
}
#[inline(always)]
pub fn comb3(x: f64, a: V, y: f64, b: V, z: f64, c: V) -> V {
    [
        x * a[0] + y * b[0] + z * c[0],
        x * a[1] + y * b[1] + z * c[1],
        x * a[2] + y * b[2] + z * c[2],
    ]
}
pub fn angle(a: V, b: V) -> f64 {
    len(cross(a, b)).atan2(dot(a, b))
}
pub fn principal(a: V, b: V, aa: f64, ab: f64, bb: f64) -> [f64; 2] {
    let e = dot(a, a);
    let k = dot(a, b) / e;
    let g = dot(b, b) - k * k * e;
    let p = aa / e;
    let q = (ab - k * aa) / (e * g).sqrt();
    let r = (bb - 2.0 * k * ab + k * k * aa) / g;
    let mean = (p + r) / 2.0;
    let h = (p - r) / 2.0;
    let half = (h * h + q * q).sqrt();
    [mean + half, mean - half]
}
pub type Jet = [f64; 3];
pub enum Fun {
    Const(f64),
    Herm { x: Vec<f64>, y: Vec<f64>, m: Vec<f64> },
    Quint { x: Vec<f64>, y: Vec<f64>, m: Vec<f64> },
}
impl Fun {
    #[inline]
    pub fn at(&self, at: f64) -> Jet {
        match self {
            Fun::Const(c) => [*c, 0.0, 0.0],
            Fun::Herm { x, y, m } => {
                let mut k = 0;
                while k + 2 < x.len() && at > x[k + 1] {
                    k += 1;
                }
                let h = x[k + 1] - x[k];
                let t = at - x[k];
                let d = (y[k + 1] - y[k]) / h;
                let c2 = (3.0 * d - 2.0 * m[k] - m[k + 1]) / h;
                let c3 = (m[k] + m[k + 1] - 2.0 * d) / (h * h);
                [
                    y[k] + t * (m[k] + t * (c2 + t * c3)),
                    m[k] + t * (2.0 * c2 + 3.0 * t * c3),
                    2.0 * c2 + 6.0 * t * c3,
                ]
            }
            Fun::Quint { x, y, m } => {
                let mut k = 0;
                while k + 2 < x.len() && at > x[k + 1] {
                    k += 1;
                }
                let w = x[k + 1] - x[k];
                let t = (at - x[k]) / w;
                let rise = y[k + 1] - y[k];
                let (a, b) = (m[k] * w, m[k + 1] * w);
                let c3 = 10.0 * rise - 6.0 * a - 4.0 * b;
                let c4 = -15.0 * rise + 8.0 * a + 7.0 * b;
                let c5 = 6.0 * rise - 3.0 * a - 3.0 * b;
                [
                    y[k] + t * (a + t * t * (c3 + t * (c4 + t * c5))),
                    (a + t * t * (3.0 * c3 + t * (4.0 * c4 + 5.0 * t * c5))) / w,
                    (t * (6.0 * c3 + t * (12.0 * c4 + 20.0 * t * c5))) / (w * w),
                ]
            }
        }
    }
}
fn pchip(x: &[f64], y: &[f64]) -> Vec<f64> {
    let n = x.len();
    let h: Vec<f64> = (0..n - 1).map(|k| x[k + 1] - x[k]).collect();
    let d: Vec<f64> = (0..n - 1).map(|k| (y[k + 1] - y[k]) / h[k]).collect();
    let mut m = vec![0.0; n];
    for k in 1..n - 1 {
        if d[k - 1] * d[k] > 0.0 {
            let (w1, w2) = (2.0 * h[k] + h[k - 1], h[k] + 2.0 * h[k - 1]);
            m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k]);
        }
    }
    m
}
fn end_slope(h0: f64, h1: f64, d0: f64, d1: f64) -> f64 {
    let m = ((2.0 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if m * d0 <= 0.0 {
        0.0
    } else if d0 * d1 <= 0.0 && m.abs() > 3.0 * d0.abs() {
        3.0 * d0
    } else {
        m
    }
}
fn free_ends(x: &[f64], y: &[f64]) -> Vec<f64> {
    let mut m = pchip(x, y);
    let n = x.len();
    let h = |k: usize| x[k + 1] - x[k];
    let d = |k: usize| (y[k + 1] - y[k]) / h(k);
    m[0] = if n == 2 { d(0) } else { end_slope(h(0), h(1), d(0), d(1)) };
    m[n - 1] = if n == 2 {
        d(0)
    } else {
        end_slope(h(n - 2), h(n - 3), d(n - 2), d(n - 3))
    };
    m
}
pub fn monotone_free(x: &[f64], y: &[f64]) -> Fun {
    if x.len() == 1 {
        Fun::Const(y[0])
    } else {
        Fun::Herm {
            x: x.to_vec(),
            y: y.to_vec(),
            m: free_ends(x, y),
        }
    }
}
pub fn natural(x: &[f64], y: &[f64]) -> Vec<f64> {
    let n = x.len();
    let d = |k: usize| (y[k + 1] - y[k]) / (x[k + 1] - x[k]);
    let mut c = vec![0.5];
    let mut r = vec![1.5 * d(0)];
    for k in 1..n {
        let last = k == n - 1;
        let a = if last { 1.0 } else { 1.0 / (x[k] - x[k - 1]) };
        let b = if last { 0.0 } else { 1.0 / (x[k + 1] - x[k]) };
        let rhs = 3.0 * a * d(k - 1) + if last { 0.0 } else { 3.0 * b * d(k) };
        let p = 2.0 * (a + b) - a * c[k - 1];
        c.push(b / p);
        let q = (rhs - a * r[k - 1]) / p;
        r.push(q);
    }
    for k in (0..n - 1).rev() {
        r[k] -= c[k] * r[k + 1];
    }
    r
}
pub fn smooth(x: &[f64], y: &[f64]) -> Fun {
    if x.len() == 1 {
        Fun::Const(y[0])
    } else {
        Fun::Herm {
            x: x.to_vec(),
            y: y.to_vec(),
            m: natural(x, y),
        }
    }
}
pub fn steady(x: &[f64], y: &[f64]) -> Fun {
    if x.len() == 1 || y.iter().all(|v| *v == y[0]) {
        return Fun::Const(y[0]);
    }
    let n = x.len();
    let d = |k: usize| (y[k + 1] - y[k]) / (x[k + 1] - x[k]);
    let mut m = free_ends(x, y);
    for k in 0..n {
        let a = if k > 0 { d(k - 1).abs() } else { f64::INFINITY };
        let b = if k < n - 1 { d(k).abs() } else { f64::INFINITY };
        let most = 1.25 * a.min(b);
        m[k] = m[k].max(-most).min(most);
    }
    Fun::Quint {
        x: x.to_vec(),
        y: y.to_vec(),
        m,
    }
}
pub fn sorted(mut x: Vec<f64>) -> Vec<f64> {
    x.sort_by(|a, b| a.partial_cmp(b).unwrap());
    x.dedup();
    x
}
pub fn between(st: &[f64], per: usize) -> Vec<f64> {
    let x = sorted(st.to_vec());
    let mut out = vec![x[0]];
    for k in 1..x.len() {
        for i in 1..=per {
            out.push(if i == per {
                x[k]
            } else {
                x[k - 1] + (x[k] - x[k - 1]) * i as f64 / per as f64
            });
        }
    }
    out
}
pub const G5: ([f64; 5], [f64; 5]) = (
    [
        0.046910077030668004,
        0.23076534494715845,
        0.5,
        0.7692346550528415,
        0.953089922969332,
    ],
    [
        0.11846344252809454,
        0.23931433524968324,
        0.28444444444444444,
        0.23931433524968324,
        0.11846344252809454,
    ],
);
pub const G4: ([f64; 4], [f64; 4]) = (
    [0.06943184420297371, 0.33000947820757187, 0.6699905217924281, 0.9305681557970263],
    [0.17392742256872692, 0.32607257743127307, 0.32607257743127307, 0.17392742256872692],
);
#[inline(always)]
pub fn cell(n: &[f64], t: f64) -> usize {
    let (mut lo, mut hi) = (0, n.len() - 1);
    while hi - lo > 1 {
        let m = (lo + hi) >> 1;
        if n[m] <= t {
            lo = m
        } else {
            hi = m
        }
    }
    lo
}
pub struct Arc {
    pub nodes: Vec<f64>,
    pub sums: Vec<f64>,
}
#[inline(always)]
fn integral(a: f64, b: f64, f: &impl Fn(f64) -> f64) -> f64 {
    let mut s = 0.0;
    for i in 0..5 {
        s += G5.1[i] * f(a + (b - a) * G5.0[i]);
    }
    s * (b - a)
}
impl Arc {
    pub fn new(nodes: Vec<f64>, f: impl Fn(f64) -> f64) -> Arc {
        let mut s = vec![0.0];
        for i in 1..nodes.len() {
            s.push(s[i - 1] + integral(nodes[i - 1], nodes[i], &f));
        }
        Arc { nodes, sums: s }
    }
    pub fn total(&self) -> f64 {
        *self.sums.last().unwrap()
    }
    pub fn invert(&self, arc: f64, f: impl Fn(f64) -> f64) -> f64 {
        let i = cell(&self.sums, arc);
        let (a, b) = (self.nodes[i], self.nodes[i + 1]);
        let want = arc - self.sums[i];
        let mut t = a + (b - a) * want / (self.sums[i + 1] - self.sums[i]);
        for _ in 0..8 {
            let step = (integral(a, t, &f) - want) / f(t);
            t -= step;
            if step.abs() <= 1e-15 * (b - a) {
                break;
            }
        }
        t.max(a).min(b)
    }
}
/// f(0), f(1) and so on.
pub fn each<T>(n: usize, f: impl Fn(usize) -> T) -> Vec<T> {
    (0..n).map(f).collect()
}

/// Smooth functions of one number, kept as a short Chebyshev row for each cell. Reading one costs a few multiplications.
pub const DEGREE: usize = 9;
pub fn fit<const N: usize>(a: f64, b: f64, f: impl Fn(f64) -> [f64; N]) -> [[f64; N]; DEGREE] {
    let m = DEGREE as f64;
    let ys: Vec<[f64; N]> = (0..DEGREE)
        .map(|i| f((a + b) / 2.0 + (b - a) / 2.0 * (PI * (i as f64 + 0.5) / m).cos()))
        .collect();
    std::array::from_fn(|k| {
        let mut c = [0.0; N];
        for (i, y) in ys.iter().enumerate() {
            let w = (PI * k as f64 * (i as f64 + 0.5) / m).cos() * if k == 0 { 1.0 } else { 2.0 } / m;
            for d in 0..N {
                c[d] += w * y[d];
            }
        }
        c
    })
}
#[inline(always)]
pub fn read<const N: usize>(c: &[[f64; N]; DEGREE], x: f64) -> [f64; N] {
    let (mut p, mut q) = ([0.0; N], [0.0; N]);
    for k in (1..DEGREE).rev() {
        for d in 0..N {
            let n = 2.0 * x * p[d] - q[d] + c[k][d];
            q[d] = p[d];
            p[d] = n;
        }
    }
    std::array::from_fn(|d| x * p[d] - q[d] + c[0][d])
}
