import glob,collections,sys
rows=[];
for f in sorted(glob.glob(sys.argv[1]+'/*.txt')):
    for l in open(f,encoding='utf8'):
        if l.startswith('#') and 'NOT SMOOTH' in l: print('skipped',l[:150].strip())
        if l.startswith('ERR'): print(f,l[:160].strip())
        if not l.startswith('R '): continue
        x=l.split(); other=set(x[18].split('+'))-{'-'}
        if x[17]!='off' and False: pass
        d=dict(kind=x[1],seed=int(x[2]),type=x[3],f=x[4],way=x[5],k=float(x[6]),v=x[7],tri=int(x[9]),edge=float(x[11]),turn=int(x[13]),mn=float(x[15]))
        other=set(x[18].split('+'))-{'-'}
        d['other']=other; geo=other-{'blend-too-wide'}
        d['s']='bad' if geo else 'CREASE' if x[7]=='CREASE' else 'open' if 'join-unresolved' in l else 'ok'
        d['raw']=l.strip(); rows.append(d)
def table(name,key):
    t=collections.defaultdict(collections.Counter)
    for d in rows: t[key(d)][d['s']]+=1
    print('==',name,'(crease / open / ok / mesh faults)')
    for k in sorted(t): c=t[k]; print(' ',k,c['CREASE'],c['open'],c['ok'],c['bad'])
table('kind way k',lambda d:(d['kind'],d['way'],-d['k']))
table('kind type f k, kept+zig+rough',lambda d:(d['kind'],d['type'],d['f'],-d['k']) if d['way'] in('kept','zig','rough') else ('other',))
table('turn, kept+zig+rough',lambda d:(d['kind'],min(90,d['turn']//5*5)) if d['way'] in('kept','zig','rough') else ('other',))
print('ordinary meshes with geometric complaints:');
for d in rows:
    if d['s']=='bad' and d['way'] in('kept','zig','rough','level','level0'): print('  ',d['raw'][:330])
