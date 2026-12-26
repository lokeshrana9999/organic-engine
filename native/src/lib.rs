//! The formulas of round tubes and of sheets that do not curl, and the strip that rounds off a join between two of them,
//! compiled for speed. The formulas are those of src/carriers and src/join, which stay the reference: test/compiled
//! compares the two. Node calls the functions at the end of this file; src/compiled is the other side.
mod math;
mod shapes;
mod strip;
use math::V;
use shapes::{Shape, Sheet, SheetSpec, Tube, S};
use strip::{strip_for, Mesh};

/// Reads numbers off a list, one after the other.
struct Reader<'a>(std::slice::Iter<'a, f64>);
impl Reader<'_> {
    fn one(&mut self) -> f64 {
        *self.0.next().expect("a number")
    }
    fn point(&mut self) -> V {
        [self.one(), self.one(), self.one()]
    }
    /// A list led by its length.
    fn list<T>(&mut self, mut item: impl FnMut(&mut Self) -> T) -> Vec<T> {
        let n = self.one() as usize;
        (0..n).map(|_| item(self)).collect()
    }
    fn profile(&mut self) -> Vec<[f64; 2]> {
        self.list(|r| [r.one(), r.one()])
    }
}

/// A shape from its numbers, in the order src/compiled/index.ts writes them: 0 for a tube or 1 for a sheet, then its fields.
fn shape_of(numbers: &[f64]) -> Box<dyn Shape> {
    let mut r = Reader(numbers.iter());
    if r.one() == 0.0 {
        let points = r.list(Reader::point);
        let up = r.point();
        let (at, radius): (Vec<f64>, Vec<f64>) = r.profile().iter().map(|x| (x[0], x[1])).unzip();
        return Box::new(Tube::new(&points, &at, &radius, up));
    }
    // Fields are read in the order they are written here.
    Box::new(Sheet::new(&SheetSpec {
        l: r.one(),
        base_r: r.one(),
        tip_r: r.one(),
        thick: r.one(),
        pos: r.point(),
        dir: r.point(),
        facing: r.point(),
        width: r.profile(),
        bend: r.profile(),
        sway: r.profile(),
        twist: r.profile(),
        cup: r.profile(),
    }))
}

#[derive(Default)]
struct Library {
    shapes: Vec<Option<Box<dyn Shape>>>,
    /// What Node wrote for the next call, and what it reads after one.
    input: Vec<f64>,
    output: Vec<f64>,
}

impl Library {
    fn shape(&self, i: usize) -> &dyn Shape {
        &**self.shapes[i].as_ref().expect("a shape that was not dropped")
    }
    fn add(&mut self, n: usize) -> usize {
        let made = Some(shape_of(&self.input[..n]));
        match self.shapes.iter().position(|x| x.is_none()) {
            Some(i) => {
                self.shapes[i] = made;
                i
            }
            None => {
                self.shapes.push(made);
                self.shapes.len() - 1
            }
        }
    }
    fn evaluate(&mut self, shape: usize, chart: usize, u: f64, v: f64) {
        let S { p, n, du, dv, k, .. } = self.shape(shape).eval(chart, u, v);
        let out = &mut self.output;
        out.clear();
        for x in [p, n, du, dv] {
            out.extend(x);
        }
        out.extend(k);
    }
    /// The input holds the loop, then the vertices of both meshes, each list led by its length.
    fn strip(&mut self, shapes: [usize; 2], radius: f64, reach: f64, edge: f64) -> usize {
        let mut r = Reader(self.input.iter());
        let seam = r.list(Reader::point);
        let mut mesh = || {
            let mut m = Mesh::default();
            r.list(|r| {
                m.p.push(r.point());
                m.uv.push([r.one(), r.one()]);
                m.chart.push(r.one() as u16);
            });
            m
        };
        let meshes = [mesh(), mesh()];
        let made = strip_for(shapes.map(|i| self.shape(i)), [&meshes[0], &meshes[1]], &seam, radius, reach, edge);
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
    library().add(n)
}
#[no_mangle]
pub extern "C" fn drop_shape(i: usize) {
    library().shapes[i] = None
}
/// Writes point, normal, du, dv and the two curvatures.
#[no_mangle]
pub extern "C" fn evaluate(shape: usize, chart: usize, u: f64, v: f64) {
    library().evaluate(shape, chart, u, v)
}
/// Writes the strip and says how many numbers it takes, or 0 where it folds.
#[no_mangle]
pub extern "C" fn strip(a: usize, b: usize, radius: f64, reach: f64, edge: f64) -> usize {
    library().strip([a, b], radius, reach, edge)
}
