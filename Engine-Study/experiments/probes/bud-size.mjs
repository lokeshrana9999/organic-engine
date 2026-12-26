// Triangle count of the closed default bud, all solids and petals only (the set inspected in E6a).
import {load} from '../lib/cores.mjs';
const b=await load('bud'),r=b.build(b.defaultRequest(),{opening:0});
console.log(JSON.stringify({all:r.mesh.indices.length/3,petalsOnly:r.base.indexStart/3}));
