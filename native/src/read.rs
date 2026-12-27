//! Numbers as Node sends them, and tables of functions of one number.
use crate::math::*;

/// Reads numbers off a list, one after the other.
pub struct Reader<'a>(pub std::slice::Iter<'a, f64>);
impl Reader<'_> {
    pub fn one(&mut self) -> f64 {
        *self.0.next().expect("a number")
    }
    pub fn yes(&mut self) -> bool {
        self.one() != 0.0
    }
    pub fn some<const N: usize>(&mut self) -> [f64; N] {
        std::array::from_fn(|_| self.one())
    }
    /// A list led by its length.
    pub fn list<T>(&mut self, mut item: impl FnMut(&mut Self) -> T) -> Vec<T> {
        let n = self.one() as usize;
        (0..n).map(|_| item(self)).collect()
    }
    pub fn profile(&mut self) -> Vec<[f64; 2]> {
        self.list(Self::some)
    }
    pub fn numbers(&mut self) -> Vec<f64> {
        self.list(Self::one)
    }
}

/// Several functions of one number, as src/compiled/table.ts fits them: a short Chebyshev row for each cell and function.
pub struct Table {
    /// Functions side by side.
    wide: usize,
    at: Vec<f64>,
    rows: Vec<f64>,
    /// Places where the values are kept as they are.
    exact: Vec<(f64, Vec<f64>)>,
}
impl Table {
    pub fn new(r: &mut Reader) -> Table {
        let wide = r.one() as usize;
        Table {
            wide,
            at: r.numbers(),
            rows: r.numbers(),
            exact: r.list(|r| (r.one(), (0..wide).map(|_| r.one()).collect())),
        }
    }
    /// N of the functions at x, from the one numbered `from` on. Beyond either end they stay what they are there.
    #[inline]
    pub fn read<const N: usize>(&self, x: f64, from: usize) -> [f64; N] {
        let x = x.max(self.at[0]).min(self.at[self.at.len() - 1]);
        if let Some((_, y)) = self.exact.iter().find(|e| e.0 == x) {
            return std::array::from_fn(|d| y[from + d]);
        }
        let i = cell(&self.at, x);
        let (a, b) = (self.at[i], self.at[i + 1]);
        let t = (2.0 * x - a - b) / (b - a);
        let rows = &self.rows[i * DEGREE * self.wide..(i + 1) * DEGREE * self.wide];
        let row = |k: usize| -> &[f64; N] { rows[k * self.wide + from..][..N].try_into().unwrap() };
        let (mut p, mut q) = ([0.0; N], [0.0; N]);
        for k in (1..DEGREE).rev() {
            let c = row(k);
            for d in 0..N {
                let n = 2.0 * t * p[d] - q[d] + c[d];
                q[d] = p[d];
                p[d] = n;
            }
        }
        let c = row(0);
        std::array::from_fn(|d| t * p[d] - q[d] + c[d])
    }
}
