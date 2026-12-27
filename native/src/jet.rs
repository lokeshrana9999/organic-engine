//! Values that depend on two coordinates, with first and second derivatives, as in src/math/jet.ts.
use crate::math::*;
pub type J2 = [f64; 6];
pub fn still(x: f64) -> J2 {
    [x, 0.0, 0.0, 0.0, 0.0, 0.0]
}
pub fn plus(a: J2, b: J2) -> J2 {
    std::array::from_fn(|i| a[i] + b[i])
}
pub fn scaled(a: J2, k: f64) -> J2 {
    a.map(|x| x * k)
}
pub fn times(a: J2, b: J2) -> J2 {
    [
        a[0] * b[0],
        a[1] * b[0] + a[0] * b[1],
        a[2] * b[0] + a[0] * b[2],
        a[3] * b[0] + 2.0 * a[1] * b[1] + a[0] * b[3],
        a[4] * b[0] + a[1] * b[2] + a[2] * b[1] + a[0] * b[4],
        a[5] * b[0] + 2.0 * a[2] * b[2] + a[0] * b[5],
    ]
}
/// A function of one number, given by its value and two derivatives at x.
pub fn through([f, f1, f2]: Jet, x: J2) -> J2 {
    [
        f,
        f1 * x[1],
        f1 * x[2],
        f2 * x[1] * x[1] + f1 * x[3],
        f2 * x[1] * x[2] + f1 * x[4],
        f2 * x[2] * x[2] + f1 * x[5],
    ]
}
/// A function of two numbers, given with its derivatives by them.
pub fn through2([f, fx, fy, fxx, fxy, fyy]: J2, x: J2, y: J2) -> J2 {
    let mixed =
        |i: usize, j: usize, ij: usize| fxx * x[i] * x[j] + fxy * (x[i] * y[j] + x[j] * y[i]) + fyy * y[i] * y[j] + fx * x[ij] + fy * y[ij];
    [
        f,
        fx * x[1] + fy * y[1],
        fx * x[2] + fy * y[2],
        mixed(1, 1, 3),
        mixed(1, 2, 4),
        mixed(2, 2, 5),
    ]
}
pub fn root(x: f64) -> Jet {
    let r = x.sqrt();
    [r, 1.0 / (2.0 * r), -1.0 / (4.0 * r * x)]
}
pub fn inverse(x: f64) -> Jet {
    [1.0 / x, -1.0 / (x * x), 2.0 / (x * x * x)]
}
/// From 0 at t = 0 to 1 at t = 1 with level ends and no jump in the second derivative.
pub fn fade(t: f64) -> Jet {
    let rise = |t: f64| t * t * t * (t * (6.0 * t - 15.0) + 10.0);
    if t <= 0.0 {
        [0.0; 3]
    } else if t >= 1.0 {
        [1.0, 0.0, 0.0]
    } else {
        [
            if t < 0.5 { rise(t) } else { 1.0 - rise(1.0 - t) },
            30.0 * t * t * (1.0 - t) * (1.0 - t),
            60.0 * t * (1.0 - t) * (1.0 - 2.0 * t),
        ]
    }
}
