// What edge lengths do 30,000 triangles allow? Fixture parts and an ordinary plant at several edges.
const R = 'file:///E:/projects/personal/engine/';
const { JOINTS } = await import(R + 'test/joint/fixtures.ts');
const { makeTube, makeSheet } = await import(R + 'src/carriers/index.ts');
for (const j of JOINTS) for (const e of j.edges) console.log(j.name, e, [j.a(), j.b()].map((c: any) => c.tessellate(e).indices.length / 3));
const stem = makeTube({ part: 'stem', points: [[0, 0, 0], [3, 1, 70], [-2, 3, 140], [0, 0, 200]], radius: [[0, 3.5], [1, 1.5]] }).carrier;
const leaf = makeSheet({ part: 'l', length: 45, width: [[.35, 16], [.7, 10]], thickness: .4, base: { position: [0, 0, 0], direction: [1, 0, .5], facing: [-.5, 0, 1] }, bend: -50, cup: 25 }).carrier;
for (const e of [3, 2.2, 1.6, 1.2, .9, .6]) { const [s, l] = [stem, leaf].map((c: any) => c.tessellate(e).indices.length / 3); console.log('stem 200 mm + 10 leaves 45 mm, edge', e, 'triangles', s, '+ 10 x', l, '=', s + 10 * l); }
