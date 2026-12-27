//! The formulas of shapes and fields, and the strip that rounds off a join between two shapes, compiled for speed. The formulas
//! are those of src/carriers, src/fields, src/networks and src/join, which stay the reference: test/compiled compares the two.
//! Node calls the functions at the end of this file; src/compiled is the other side.
mod bent;
mod change;
mod field;
mod hollow;
mod jet;
mod math;
mod net;
mod read;
mod shapes;
mod strip;
mod swept;
use field::{Field, Place};
use read::Reader;
use shapes::{Middle, Shape, Sheet, SheetSpec, Tube, Whole, S};
use std::rc::Rc;
use strip::{strip_for, Mesh};

/// Things that Node refers to by number.
struct Shelf<T>(Vec<Option<T>>);
impl<T> Default for Shelf<T> {
    fn default() -> Self {
        Shelf(vec![])
    }
}
impl<T> Shelf<T> {
    fn add(&mut self, made: T) -> usize {
        match self.0.iter().position(|x| x.is_none()) {
            Some(i) => {
                self.0[i] = Some(made);
                i
            }
            None => {
                self.0.push(Some(made));
                self.0.len() - 1
            }
        }
    }
    fn at(&self, i: usize) -> &T {
        self.0[i].as_ref().expect("one that was not dropped")
    }
}

#[derive(Default)]
struct Library {
    shapes: Shelf<Rc<dyn Shape>>,
    fields: Shelf<Field>,
    /// What Node wrote for the next call, and what it reads after one.
    input: Vec<f64>,
    output: Vec<f64>,
}

impl Library {
    /// A shape from its numbers, in the order src/compiled writes them: the number of its kind, then its fields.
    fn shape_of(&self, r: &mut Reader) -> Rc<dyn Shape> {
        match r.one() as usize {
            0 => {
                let points = r.list(Reader::some);
                let up = r.some();
                let (at, radius): (Vec<f64>, Vec<f64>) = r.profile().iter().map(|x| (x[0], x[1])).unzip();
                Rc::new(Tube::new(&points, &at, &radius, up))
            }
            // Fields are read in the order they are written here.
            1 => Rc::new(Sheet::new(&SheetSpec {
                l: r.one(),
                base_r: r.one(),
                tip_r: r.one(),
                thick: r.one(),
                pos: r.some(),
                dir: r.some(),
                facing: r.some(),
                width: r.profile(),
                bend: r.profile(),
                sway: r.profile(),
                twist: r.profile(),
                cup: r.profile(),
            })),
            2 => Rc::new(swept::Swept::new(r)),
            3 => Rc::new(bent::Bent::new(r)),
            4 => {
                let [outside, core] = r.some().map(|i| self.shapes.at(i as usize).clone());
                Rc::new(hollow::Hollow::new(r, outside, core))
            }
            5 => Rc::new(hollow::Turned(self.shapes.at(r.one() as usize).clone())),
            kind => panic!("no shape is numbered {kind}"),
        }
    }
    fn write(&mut self, vectors: &[math::V], numbers: &[f64]) {
        self.output.clear();
        self.output.extend(vectors.iter().flatten().chain(numbers));
    }
    fn evaluate(&mut self, shape: usize, chart: usize, u: f64, v: f64) {
        let S { p, n, du, dv, k, .. } = self.shapes.at(shape).eval(chart, u, v);
        self.write(&[p, n, du, dv], &k);
    }
    fn whole(&mut self, shape: usize, u: f64, v: f64) {
        let w = self.shapes.at(shape).whole(u, v);
        let Whole {
            p,
            n,
            a,
            b,
            wide,
            forms,
            kept,
            same,
            ..
        } = w;
        let [na, nb] = w.turns();
        self.write(&[p, n, a, b, forms, na, nb], &[wide, kept, same as u8 as f64]);
    }
    fn middle(&mut self, shape: usize, s: f64, w: f64) {
        let m = self.shapes.at(shape).middle(s, w);
        let Middle {
            p,
            s,
            w,
            ss,
            sw,
            ww,
            n,
            ns,
            nw,
            stretch,
            same,
        } = m;
        self.write(&[p, s, w, ss, sw, ww, n, ns, nw], &[stretch, same as u8 as f64]);
    }
    fn height(&mut self, field: usize, shape: usize, chart: usize, u: f64, v: f64) {
        let on = self.shapes.at(shape);
        let surface = || on.eval(chart, u, v);
        let h = self.fields.at(field).at(&Place::new(chart, v, on.rest(chart, u, v), &surface));
        self.write(&[[h[0], h[1], h[2]]], &[]);
    }
    /// The input holds the loop, then the vertices of both meshes, each list led by its length.
    fn strip(&mut self, shapes: [usize; 2], radius: f64, reach: f64, edge: f64) -> usize {
        let mut r = Reader(self.input.iter());
        let seam = r.list(Reader::some);
        let mut mesh = || {
            let mut m = Mesh::default();
            r.list(|r| {
                m.p.push(r.some());
                m.uv.push([r.one(), r.one()]);
                m.chart.push(r.one() as u16);
            });
            m
        };
        let meshes = [mesh(), mesh()];
        let made = strip_for(
            [&**self.shapes.at(shapes[0]), &**self.shapes.at(shapes[1])],
            [&meshes[0], &meshes[1]],
            &seam,
            radius,
            reach,
            edge,
        );
        self.output = made.unwrap_or_default();
        self.output.len()
    }
}

static mut LIBRARY: Option<Library> = None;
/// Each WebAssembly instance runs on one thread, so nothing else can hold this.
#[allow(static_mut_refs)]
fn library() -> &'static mut Library {
    unsafe { LIBRARY.get_or_insert_with(Library::default) }
}

/// Room for `n` numbers of input.
#[no_mangle]
pub extern "C" fn room(n: usize) -> *mut f64 {
    let l = library();
    l.input.clear();
    l.input.resize(n, 0.0);
    l.input.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn result() -> *const f64 {
    library().output.as_ptr()
}
#[no_mangle]
pub extern "C" fn add_shape(n: usize) -> usize {
    let l = library();
    let made = l.shape_of(&mut Reader(l.input[..n].iter()));
    l.shapes.add(made)
}
#[no_mangle]
pub extern "C" fn drop_shape(i: usize) {
    library().shapes.0[i] = None
}
/// Writes point, normal, du, dv and the two curvatures.
#[no_mangle]
pub extern "C" fn evaluate(shape: usize, chart: usize, u: f64, v: f64) {
    library().evaluate(shape, chart, u, v)
}
/// For a closed surface: writes point, normal, both directions, the three forms, how the normal turns along both, the scale
/// around, the share of its area that is left, and whether nothing moved it.
#[no_mangle]
pub extern "C" fn whole(shape: usize, u: f64, v: f64) {
    library().whole(shape, u, v)
}
/// For a sheet: writes its middle surface by mm along and across: point, five derivatives (s, w, ss, sw, ww), normal, how that
/// changes with s and w, the share that is left, and whether nothing moved it.
#[no_mangle]
pub extern "C" fn middle(shape: usize, s: f64, w: f64) {
    library().middle(shape, s, w)
}
#[no_mangle]
pub extern "C" fn add_field(n: usize) -> usize {
    let l = library();
    let made = Field::new(&mut Reader(l.input[..n].iter()));
    l.fields.add(made)
}
#[no_mangle]
pub extern "C" fn drop_field(i: usize) {
    library().fields.0[i] = None
}
/// Writes the value of a field on a shape and its slope by u and v.
#[no_mangle]
pub extern "C" fn height(field: usize, shape: usize, chart: usize, u: f64, v: f64) {
    library().height(field, shape, chart, u, v)
}
/// Writes the strip and says how many numbers it takes, or 0 where it folds.
#[no_mangle]
pub extern "C" fn strip(a: usize, b: usize, radius: f64, reach: f64, edge: f64) -> usize {
    library().strip([a, b], radius, reach, edge)
}
