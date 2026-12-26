import {serve,browser,open,shot} from './h.mjs';
const s=await serve('E:/Organic-3D-Research/experiments/work/bot');const b=await browser();const p=await open(b,s.url+'/index.html');
const box=async(l,v)=>{const t=p.getByRole('textbox',{name:l});await t.fill(String(v));await t.press('Enter');await settle()};
const settle=async()=>{await p.waitForTimeout(5000)};
const state=async(t)=>console.log(t,'|',(await p.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>/mm/.test(b.innerText)&&/×/.test(b.innerText)).map(b=>b.innerText).join()+' || '+[...document.querySelectorAll('[role=status],[role=alert],.toast,.banner')].map(e=>e.innerText).filter(Boolean).join(' / '))).replace(/\s+/g,' ').slice(0,500));
await settle();await state('open');
await p.getByRole('button',{name:'Widen and curl'}).click();await p.waitForTimeout(12000);await state('demo');await shot(p,'bot/01-widen-curl');
await p.locator('#reset').click();await settle();
await box('Tip curl, °',180);await state('curl180');await box('Cupping, °',60);await state('curl180+cup60');await shot(p,'bot/02-curl180-cup60');
await box('Arch, °',60);await state('+arch60');await shot(p,'bot/03-curl-cup-arch-extreme');
await box('Edge waviness, mm',5);await box('Waves along the edge',8);await state('+waves');await shot(p,'bot/04-all-extremes');
await p.locator('#reset').click();await settle();await state('reset');
// paint a stroke with the mouse
await p.locator('#tab-layers-button').click();await p.waitForTimeout(500);await shot(p,'bot/05-layers-tab');
await p.locator('input[value=paint]').click({force:true});await p.waitForTimeout(1000);
await p.mouse.move(480,430);await p.mouse.down();for(let i=0;i<=20;i++)await p.mouse.move(480+i*14,430-i*4+15*Math.sin(i/3));await p.mouse.up();await p.waitForTimeout(9000);await state('painted');await shot(p,'bot/06-painted');
await p.getByRole('radio',{name:'Wire'}).click({force:true});await p.waitForTimeout(3000);await shot(p,'bot/07-wire');
console.log('errs',p.errs,'blocked',p.blocked);await b.close();s.close();
