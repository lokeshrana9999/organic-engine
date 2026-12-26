// node baseline.mjs write|check  -> sha256 manifest of projects/
import {createHash} from 'node:crypto';import {readdirSync,readFileSync,writeFileSync} from 'node:fs';import {join} from 'node:path';
const R='E:/Organic-3D-Research/projects',M='E:/Organic-3D-Research/experiments/baseline-manifest.json';const o={};
(function w(d,r){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name),q=r+e.name;if(e.isDirectory())w(p,q+'/');else if(e.isFile())o[q]=createHash('sha256').update(readFileSync(p)).digest('hex');else console.log('NON-REGULAR',q)}})(R,'');
if(process.argv[2]==='write'){writeFileSync(M,JSON.stringify(o,null,1));console.log('wrote',Object.keys(o).length)}else{const b=JSON.parse(readFileSync(M));let n=0;for(const k of new Set([...Object.keys(b),...Object.keys(o)]))if(b[k]!==o[k]){n++;console.log('DIFF',k)}console.log('files',Object.keys(o).length,'diffs',n)}
