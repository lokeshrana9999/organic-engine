import {serve,browser,open,shot,controls} from './h.mjs';import {writeFileSync,mkdirSync} from 'node:fs';
const A={bot:'index.html',clay:'index.html',duct:'index.html',bud:'index.html',gasket:'app/index.html',leaf:'app/index.html',socket:'app/index.html',soft:'index.html'};
const only=process.argv.slice(2);const b=await browser();mkdirSync('../audit',{recursive:true});
for(const [k,f] of Object.entries(A)){if(only.length&&!only.includes(k))continue;const s=await serve(`E:/Organic-3D-Research/experiments/work/${k}`);try{const p=await open(b,s.url+'/'+f);await p.waitForTimeout(12000);await shot(p,`${k}/00-open`);const c=await controls(p);writeFileSync(`../audit/controls-${k}.txt`,c.join('\n'));console.log(k,'controls',c.length,'errs',p.errs.length,p.errs.slice(0,3),'blocked',p.blocked.length);await p.context().close()}catch(e){console.log(k,'FAIL',String(e).slice(0,300))}s.close()}
await b.close();
