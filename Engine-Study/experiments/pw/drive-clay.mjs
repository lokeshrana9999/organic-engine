import {serve,browser,open,shot} from './h.mjs';
const s=await serve('E:/Organic-3D-Research/experiments/work/clay');const b=await browser();const p=await open(b,s.url+'/index.html');p.setDefaultTimeout(60000);
const status=()=>p.evaluate(()=>{let e=document.elementFromPoint(200,886);while(e&&e.innerText.length<3&&e.parentElement)e=e.parentElement;return e.innerText.replace(/\s+/g,' ').slice(0,260)});
const idle=async(t,max=150)=>{const t0=Date.now();let q='';while(Date.now()-t0<max*1000){await p.waitForTimeout(1500);q=await status();if(!/Refining|Building|Loading|Working/i.test(q)&&q.length>2){break}}console.log(t,((Date.now()-t0)/1000).toFixed(0)+'s','|',q)};
await idle('open');await shot(p,'clay/01-ready');
await p.mouse.move(300,330);await p.mouse.down();for(let i=0;i<=16;i++)await p.mouse.move(300+i*20,330+i*9);await p.mouse.up();await idle('groove stroke');await shot(p,'clay/02-stroke');
await p.getByRole('button',{name:'Wire',exact:true}).click();await p.waitForTimeout(4000);await shot(p,'clay/03-wire');await p.getByRole('button',{name:'Clay',exact:true}).click();
// strength extreme on a stamp
await p.getByRole('button',{name:'Stamp',exact:true}).click();const st=p.getByRole('textbox',{name:'Strength value in du'});await st.fill('0.5');await st.press('Enter');await p.waitForTimeout(500);console.log('strength field now',await st.inputValue());
await p.mouse.move(560,520);await p.mouse.down();await p.mouse.move(620,540,{steps:4});await p.mouse.up();await idle('deep stamp');await shot(p,'clay/04-deep-stamp');
await p.locator('select').first().selectOption('fixture:transfer-sleeve');await idle('sleeve');await p.waitForTimeout(4000);await shot(p,'clay/05-sleeve');
console.log('errs',p.errs);await b.close();s.close();
