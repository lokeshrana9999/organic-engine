import {serve,browser,open,shot} from './h.mjs';
const s=await serve('E:/Organic-3D-Research/experiments/work/duct');const b=await browser();const p=await open(b,s.url+'/index.html');
const state=async t=>console.log(t,'|',(await p.evaluate(()=>{let e=document.elementFromPoint(330,590);while(e&&e.innerText.length<120&&e.parentElement)e=e.parentElement;return e.innerText})).replace(/\s+/g,' ').slice(0,420));
await p.waitForTimeout(4000);await state('coupon');
for(const [i,n] of [[2,'Clear the beam'],[3,'Flatten at .60'],[4,'Fit the cover'],[5,'Ask for the impossible'],[6,'Self-crossing'],[7,'Three options']]){await p.locator('button',{hasText:n}).first().click();await p.waitForTimeout(3500);await state('step'+i+' '+n);await shot(p,`duct/0${i}-step`)}
await p.keyboard.press('Escape');await p.waitForTimeout(500);await p.locator('button',{hasText:'Clear the beam'}).first().click();await p.waitForTimeout(2500);
// aggressive: aspect and roundness extremes through the inspector
await p.getByText('Section',{exact:true}).first().click({force:true});await p.waitForTimeout(800);
const L=await p.evaluate(()=>[...document.querySelectorAll('input')].filter(e=>e.offsetParent).map(e=>[e.type,e.getAttribute('aria-label')||e.closest('label')?.innerText,e.min,e.max,e.value].join('|')));console.log(L.filter(x=>/spect|ound|erim|wist/i.test(x)).join('\n'));
for(const [n,v] of [['Aspect',12],['Roundness',0.25]]){const t=p.locator(`input[type=text][aria-label*="${n}" i],input[type=number][aria-label*="${n}" i]`).first();if(await t.count()){await t.fill(String(v));await t.press('Enter');await p.waitForTimeout(3000);await state(n+'='+v)}}
await shot(p,'duct/08-aspect12');console.log('errs',p.errs);await b.close();s.close();
