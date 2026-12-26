import {serve,browser,open,shot} from './h.mjs';
const s=await serve('E:/Organic-3D-Research/experiments/work/soft');const b=await browser();const p=await open(b,s.url+'/index.html');
const state=async t=>console.log(t,'|',(await p.evaluate(()=>{let e=document.elementFromPoint(1200,105);while(e&&e.innerText.length<350&&e.parentElement)e=e.parentElement;return e.innerText})).replace(/\s+/g,' ').slice(0,560));
await p.waitForTimeout(6000);const opts=await p.evaluate(()=>[...document.querySelectorAll('select')].map(s=>[...s.options].map(o=>o.value+'='+o.text)));console.log(JSON.stringify(opts));
const preset=p.locator('select').first();
const n=opts[0].length;let k=1;for(const o of opts[0]){const v=o.split('=')[0];if(!v)continue;await preset.selectOption(v).catch(()=>{});await p.waitForTimeout(3500);await state(o);await shot(p,`soft/${String(k++).padStart(2,'0')}-preset`)}
console.log('errs',p.errs);await b.close();s.close();
