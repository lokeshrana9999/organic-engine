import glob,re,collections
R=[]
for d in('ev','sw','ez','out'):
    for f in glob.glob(d+'/*'):
        for l in open(f,encoding='utf8',errors='replace'):
            if l.startswith('R '):
                x=l.split(); m=re.search(r'said ([\d.]+) facets ([\d.]+) exact ([\d.]+) length ([\d.]+)',l)
                R.append((d,x[1],int(x[2]),x[3],float(x[4]),x[5],float(x[6]),x[7],int(x[9]),float(x[11]),int(x[13]),m and tuple(map(float,m.groups())),l.strip()))
print('convictions on even meshes (kept, zig) with the smallest turns anywhere in the mesh')
for r in sorted((r for r in R if r[0]=='ev' and r[7]=='CREASE'),key=lambda r:r[10])[:12]: print('  ',r[12][:230])
print('ev: least/median/most triangles by kind,k')
g=collections.defaultdict(list)
for r in R:
    if r[0]=='ev': g[r[1],r[6]].append(r[8])
for k in sorted(g): v=sorted(g[k]); print('  ',k,v[0],v[len(v)//2],v[-1])
print('ev: per shape, coarsest edge from which no crease is claimed at it or anything finer; coarsest edge from which all valid')
for key in sorted({r[1:5] for r in R if r[0]=='ev'}):
    rs=[r for r in R if r[0]=='ev' and r[1:5]==key]; ks=sorted({r[6] for r in rs})
    def upto(ok):
        b=None
        for k in ks:
            if all(ok(r) for r in rs if r[6]==k): b=(k,next(r[9] for r in rs if r[6]==k))
            else: break
        return b
    print('  ',key,'no false crease:',upto(lambda r:r[7]!='CREASE'),'valid:',upto(lambda r:r[7]=='valid'))
c=[r for r in R if r[5]=='cut' and r[7]=='CREASE']
print('cut: convictions',len(c),'of which edge between facets under 5 degrees apart',sum(r[11][1]<5 for r in c),'and exact turn under 5:',sum(r[11][1]<5 and r[11][2]<5 for r in c))
for r in sorted((r for r in c if r[11][1]<5),key=lambda r:-r[11][0])[:4]: print('  ',r[12][:230])
print('D12 edges: finest edge at join up to 0.9 (fork) / 0.6 (leaf), all ways but strips, from sw+ev')
for kind,lo,hi in(('fork',.4,.95),('fork',.2,.4),('leaf',.28,.62),('leaf',.14,.28)):
    s=[r for r in R if r[0] in('sw','ev') and r[1]==kind and r[5] in('kept','zig','rough') and lo<=r[9]<hi]; print('  ',kind,lo,hi,'n',len(s),'false crease',sum(r[7]=='CREASE' for r in s),'valid',sum(r[7]=='valid' for r in s))
