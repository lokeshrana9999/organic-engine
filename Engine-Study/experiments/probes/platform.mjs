// Shipped snapshots were written on Linux/Node 22; are they reproduced here (Windows/Node 24), and how fast are warm builds?
import {load,sockFixture} from '../lib/cores.mjs';import {readFileSync,readdirSync} from 'node:fs';import * as g from '../lib/geo.mjs';const out={};const rd=p=>JSON.parse(readFileSync('work/'+p,'utf8'));
const dif=(a,b)=>{let m=0;if(a.length!==b.length)return 'length '+a.length+'/'+b.length;for(let i=0;i<a.length;i++)m=Math.max(m,Math.abs(a[i]-b[i]));return m};
{const m=await load('bot'),s=m.loadSnapshot(rd('bot/examples/snapshots/patch-vein.json'));const r=m.build(s.request,s.fixture,{previous:s,freeze:true});out.bot={same:m.compareResults(s,r).same,max:dif(s.mesh.positions,r.mesh.positions)}}
{const m=await load('bud');out.bud={};for(const f of readdirSync('work/bud/examples').filter(f=>f.endsWith('.snapshot.json')).slice(0,6)){const s=m.loadSnapshot(rd('bud/examples/'+f));const r=m.build(s.request,{opening:s.opening});out.bud[f]=r.mesh?dif(s.mesh.positions,r.mesh.positions):r.status}}
{const m=await load('leaf');out.leaf={};for(const f of readdirSync('work/leaf/examples',{recursive:true}).filter(f=>/snapshot.*json$|pose.*json$/i.test(f)).slice(0,4)){try{const s=m.loadSnapshot(readFileSync('work/leaf/examples/'+f,'utf8'));const r=m.build(s.request,s.fixture);out.leaf[f]=dif(s.mesh.positions,r.mesh.positions)}catch(e){out.leaf[f]=e.message.slice(0,80)}}}
{const m=await load('duct');out.duct={};for(const f of readdirSync('work/duct/examples').filter(f=>/snap/i.test(f)).slice(0,4)){try{const s=m.loadSnapshot(readFileSync('work/duct/examples/'+f,'utf8'));out.duct[f]=dif(s.mesh.positions,s.rebuild().mesh.positions)}catch(e){out.duct[f]=e.message.slice(0,80)}}}
const time=(n,f)=>{f();const a=[];for(let i=0;i<n;i++){const t=performance.now();f(i);a.push(performance.now()-t)}a.sort((x,y)=>x-y);return {p50:+a[n>>1].toFixed(1),p95:+a[Math.floor(n*.95)].toFixed(1)}};out.ms={};
{const m=await load('bot'),q=m.defaultRequest(),f=m.defaultFixture();let prev=m.build(q,f);out.ms.botFrozenEdit=time(30,i=>{q.form.tipCurl=10+(i||0);prev=m.build(q,f,{previous:prev,freeze:true})});out.ms.botCold=time(5,()=>m.build(q,f))}
{const m=await load('bud'),p=m.prepare(m.defaultRequest());out.ms.budSolve=time(30,i=>m.solve(p,{opening:(i||0)/30}))}
{const m=await load('leaf');out.ms.leaf=time(40,i=>m.build({route:{wrap:80+(i||0)}},{}))}
{const m=await load('duct'),q=m.defaultRequest(),f=m.defaultFixture();out.ms.duct=time(40,i=>{q.route.handles=[[3.4,0,-1-(i||0)/100],[6.6,0,-1.1]];m.build(q,f)})}
{const m=await load('soft'),f=m.createSample('rounded-block');out.ms.soft=time(30,i=>m.build(m.defaultRequest({compression:.1+(i||0)/100}),f))}
{const m=await load('socket'),s=m.openSession(sockFixture(m,'round'));out.ms.socketEdit=time(30,i=>s.edit({sideBias:(i||0)/10}))}
{const m=await load('clay'),f=m.createDefaultScene(),q=m.presets.groove?.request??m.defaultRequest(f);const c=m.createContext();out.ms.clayCommit40k=time(5,()=>m.build(m.defaultRequest(f),f,c))}
{const m=await load('gasket');out.ms.gasketInspect=time(15,()=>m.inspect(m.build({approach:.7},{kind:'flat',scale:1}).snapshot))}
console.log(JSON.stringify(out,null,1));await g.save('platform',out);
