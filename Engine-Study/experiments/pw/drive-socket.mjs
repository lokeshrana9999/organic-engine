import {browser,open,shot,controls} from './h.mjs';
const {start}=await import('file:///E:/Organic-3D-Research/experiments/work/socket/server.js');const s=await start(0);
const b=await browser();const p=await open(b,s.url);await p.waitForTimeout(5000);await shot(p,'socket/00-open');
console.log((await controls(p)).join(';').slice(0,3500));
const txt=async t=>console.log(t,'|',(await p.evaluate(()=>[...document.querySelectorAll('[role=status],[role=alert],.status,.banner,.verdict')].filter(e=>e.offsetParent).map(e=>e.innerText).join(' / '))).replace(/\s+/g,' ').slice(0,420));
await txt('open');globalThis.p=p;
const set=async(re,v)=>{const t=p.locator('input[type=text]:visible,input[type=number]:visible');const n=await t.count();for(let i=0;i<n;i++){const l=await t.nth(i).evaluate(e=>e.getAttribute('aria-label')||(e.id&&document.querySelector(`label[for="${e.id}"]`)?.innerText)||e.closest('label')?.innerText||'');if(re.test(l)){await t.nth(i).fill(String(v));await t.nth(i).press('Enter');await p.waitForTimeout(3000);return l}}return 'none'};
for(const [n,re,v] of [['bias 12',/bias/i,12],['length 14',/^length/i,14],['length 45',/^length/i,45],['tilt 30',/tilt/i,30],['flex 6',/amplitude|flex/i,6]]){console.log(n,await set(re,v));await txt(n);await shot(p,'socket/0'+({ 'bias 12':1,'length 14':2,'length 45':3,'tilt 30':4,'flex 6':5}[n])+'-'+n.replace(' ','-'))}
console.log('errs',p.errs);await b.close();s.server.close();
