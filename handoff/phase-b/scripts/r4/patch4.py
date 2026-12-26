t=open('run2.ts',encoding='utf8').read()
a="Math.max(e, .35 * d)"; assert a in t
# even edges over the whole fillet and a little past its ends; run.ts let them grow from its middle on
t=t.replace(a,"Math.max(e, e + .35 * (d - 1.3 * s.fillet))").replace("endsWith('run2.ts')","endsWith('run3.ts')")
open('run3.ts','w',encoding='utf8').write(t)
