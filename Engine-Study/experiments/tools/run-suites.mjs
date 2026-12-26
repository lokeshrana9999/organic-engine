// Runs every shipped suite in the working copies; writes logs + a JSON summary. node run-suites.mjs [filter]
import {spawn} from 'node:child_process';import {writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs';
const R='E:/Organic-3D-Research/experiments',L=R+'/logs/suites';mkdirSync(L,{recursive:true});
const S=[
['bot','unit',['--test']],['bot','selftest',['verify/selftest.mjs']],['bot','transfer',['verify/transfer.mjs']],['bot','verify',['verify/verify.mjs']],
['clay','unit',['--test','test/core/*.test.mjs','test/metrics/*.test.mjs','test/app/*.test.mjs']],['clay','verify',['scripts/verify.mjs']],['clay','reach',['scripts/verify/reach.mjs']],['clay','budget',['scripts/budget.mjs']],['clay','transfer',['scripts/transfer.mjs']],['clay','sweep',['scripts/sweep.mjs']],
['duct','verify',['verify/verify.mjs']],['duct','transfer',['verify/transfer.mjs']],
['bud','unit',['--test','tests/*']],['bud','review',['scripts/review-cases.mjs']],['bud','transfer',['scripts/transfer-check.mjs']],['bud','sweeps',['scripts/sweeps.mjs']],
['gasket','unit',['--test','test/unit/*.test.js']],['gasket','verify',['scripts/verify.mjs']],['gasket','transfer',['transfer/run-transfer.mjs']],
['leaf','verify',['verify/verify.mjs']],['leaf','transfer',['verify/transfer.mjs']],
['socket','unit',['--test','tests/*.test.js']],['socket','verify',['verify/verify.js']],['socket','transfer',['verify/transfer.js']],
['soft','unit',['--test','test/*.test.mjs']],['soft','verify',['scripts/verify.mjs']],['soft','transfer',['scripts/transfer.mjs']]];
const f=process.argv[2];const q=S.filter(s=>!f||(s[0]+':'+s[1]).match(new RegExp(f)));const SF=R+'/logs/suites/summary.json';
const out=existsSync(SF)?JSON.parse(readFileSync(SF)):{};
async function one([p,n,a]){const t=Date.now();const r=await new Promise(res=>{const c=spawn(process.execPath,a,{cwd:`${R}/work/${p}`,env:{...process.env,CI:'1'}});let o='';c.stdout.on('data',d=>o+=d);c.stderr.on('data',d=>o+=d);const k=setTimeout(()=>c.kill(),40*60e3);c.on('close',code=>{clearTimeout(k);res({code,o})})});
writeFileSync(`${L}/${p}-${n}.log`,r.o);out[p+':'+n]={exit:r.code,seconds:+((Date.now()-t)/1000).toFixed(1),cmd:'node '+a.join(' ')};writeFileSync(SF,JSON.stringify(out,null,1));console.log(p,n,r.code,out[p+':'+n].seconds+'s')}
const W=4;await Promise.all(Array.from({length:W},async()=>{while(q.length)await one(q.shift())}));
