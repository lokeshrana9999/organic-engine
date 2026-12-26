import { seeded } from 'file:///E:/projects/personal/engine/test/solvers/leaf/cases.ts';
import { carrierObstacle, makeLeaf } from './dbg/index.ts';
for (const s of [58, 57, 56, 55, 54, 53, 52, 51, 11, 12, 13]) { const c = seeded(s)!; if (!c) continue; const on = carrierObstacle(c.support); const m: any = makeLeaf(c.spec, on); console.log(s, m.status, m.issues[0]?.message, m.issues[0]?.at, on.elsewhere(m.issues[0]?.at ?? [0,0,0], Infinity), on.clearance(m.issues[0]?.at ?? [0,0,0])); }
