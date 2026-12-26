import { readFileSync, writeFileSync } from 'node:fs';
let t = readFileSync('e11.mjs', 'utf8');
const a = t.indexOf('  // Overstretched right at the margin'), b = t.indexOf("});\n\ntest('a column count that");
if (a < 0 || b < 0) throw new Error('not found');
t = t.slice(0, a) + `  // Overstretched right at the margin, where rounding once put u at -1.1e-16.
  const request = {
    base: { position: [-3.274876056239009, 1.4011089666746557, -3.583444422110915], yaw: -10.520338558126241, pitch: 10.046215362846851, roll: -2.441344258841127, lockDirection: true },
    route: { wrap: 140.3568732831627, face: 'back', approachWindow: 9.994119387120008 },
    controls: { cup: 0.09220908861607313, tipBend: 51.79224852472544, curlLeft: 30.432907175272703, curlRight: -15.250200144946575, rootBend: 0, roll: -11.420002821832895, looseTip: 24.035102700581774 },
    sampling: { stations: 220, across: 12 },
  }, fixture = {
    blade: { length: 168.88754276325926, maxWidth: 33.10897823376581, thickness: 1.1090021564625203 },
    branch: { length: 400, radius: 12.782650168053806, center: [72.94575678068213, -10.679038356989622, 4.366948497481644], yaw: -21.994032070506364, tilt: -12.928267205134034, taper: 0, bend: 0 },
  };
  const made = makeLeaf(specOf(request, fixture), branchObstacle(study.normalize(request, fixture).fixture.branch, true));
  assert.deepEqual([made.status, made.issues[0].code], ['infeasible', 'overstretched']);
  assert.ok(made.issues[0].at!.every(Number.isFinite));
` + t.slice(b);
writeFileSync('e11.mjs', t);

// Front face, larger stem and the study's time next to the solver's, in run.ts.
const file = 'E:/projects/personal/engine/test/solvers/leaf/run.ts';
let r = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const go = (x, y) => { if (r.split(x).length !== 2) throw new Error(x.slice(0, 60)); r = r.replace(x, () => y); };
go("| Girth radius | Aspect | Long axis to root line, deg | Status |", "| Girth radius | Aspect | Long axis to root line, deg | Face | Status |");
go("mm checker depth", "mm checker depth".length ? "mm checker depth" : '');
