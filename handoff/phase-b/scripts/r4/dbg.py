p='chk/src/check/crease.ts'; t=open(p,encoding='utf8').read()
a="      const found = way();\n"; assert a in t
t=t.replace(a,"      const found = way(); (globalThis as any).DBG?.push([edge.p, edge.q, p, ways.indexOf(way) < zones.length ? 'lines' : 'patch', found && [found.angle, found.error, found.loose]]);\n")
b="  return usual ? { angle: worst.angle, error: worst.angle - mark } : worst;"; assert b in t
t=t.replace(b,"  (globalThis as any).DBG?.push(['END', plain, usualTurn(m, edge, along, blur), worst.angle, worst.error, usual]);\n"+b)
open(p,'w',encoding='utf8').write(t)
