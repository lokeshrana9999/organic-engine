import * as g from './geo.mjs';
const box=(o,s)=>{const P=[],I=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7];for(const z of [0,1])for(const [x,y] of [[0,0],[1,0],[1,1],[0,1]])P.push(o[0]+s*x,o[1]+s*y,o[2]+s*z);return [new Float64Array(P),new Uint32Array(I)]};
const [P,I]=box([0,0,0],1),[Q,J]=box([.5,.3,.2],1),[R,K]=box([2,0,0],1);const t=g.topo(P,I);
const ok=(n,c)=>console.log(c?'ok  ':'FAIL',n);ok('box volume 1',Math.abs(t.volume-1)<1e-12);ok('box closed',t.boundary===0&&t.euler===2&&t.components===1);ok('box no self crossing',g.crossings(P,I).count===0);ok('overlapping boxes cross',g.crossings(P,I,Q,J).count>0);ok('distant boxes clear',g.crossings(P,I,R,K).count===0);ok('open box boundary',g.topo(P,I.subarray(6)).boundary===4);
const T=new Uint32Array(I);[T[0],T[1]]=[T[1],T[0]];ok('flip seen',g.topo(P,T).inconsistent===3);ok('point-tri',Math.abs(g.pointTri([.2,.2,3],[0,0,0],[1,0,0],[0,1,0])-3)<1e-12);
