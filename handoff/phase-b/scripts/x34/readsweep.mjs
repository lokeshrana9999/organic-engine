import { readFileSync } from 'node:fs';
const j = JSON.parse(readFileSync('E:/projects/personal/engine/Engine-Study/projects/clay-workbench/clay-workbench/results/sweep.json','utf8'));
console.log(Object.keys(j), JSON.stringify(j.data.count), JSON.stringify(j.data.ranges), JSON.stringify(j.data.nominal)); console.log(JSON.stringify(j.data.rows,null,0)); console.log(JSON.stringify(j.data.notOk.slice(0,3)), j.data.faults.length);
