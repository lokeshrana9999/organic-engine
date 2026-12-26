t=open('run.ts',encoding='utf8').read()
# easy: branch nearly square to a stem; control: the shape of irregular.test.ts, which the checker is known to pass
t=t.replace("  if (kind === 'fork') {","""  if (kind === 'control') {
    const c = (o: V, e: V, r: number) => roundCone(o, e, r, r), a = c([0, 0, -9], [0, 0, 9], 4), b = c([3, 0, 0], [13, 0, 0], 3);
    return { a, b, field: cubicUnion(a, b, 3), lo: [-5, -5, -14], hi: [17, 5, 14], fillet: 3, radius: 3, at: [4, 0, 0], type: 'cubic', share: 1, coarse: [1.4, 1.1, .9, .6][seed % 4], say: 'fork of irregular.test.ts' };
  }
  if (kind === 'fork' || kind === 'easy') {""")
t=t.replace("lean = p(35, 90) * Math.PI / 180, f = share * r, back","lean = (kind === 'easy' ? p(78, 90) : p(35, 90)) * Math.PI / 180, f = share * r, back")
t=t.replace("kind === 'fork' ? ['tube', 'tube'] : ['tube', 'sheet']","kind !== 'leaf' ? ['tube', 'tube'] : ['tube', 'sheet']")
t=t.replace("Math.min(9, Math.ceil(1.6 / k) + 3)","Math.min(14, Math.ceil(1.2 / k) + 2)")
open('run2.ts','w',encoding='utf8').write(t.replace("endsWith('run.ts')","endsWith('run2.ts')"))
