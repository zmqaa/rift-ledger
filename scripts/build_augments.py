"""Run with Python + numpy. Inputs are read-only, output is standalone."""
from pathlib import Path
from collections import defaultdict
import csv
import json
import numpy as np
from augment_store import publish

ROOT = Path(__file__).resolve().parents[1]
S = ROOT / 'snapshots'
OUT = ROOT / 'output'
OUT.mkdir(exist_ok=True)

def read(p):
    return json.loads(p.read_text(encoding='utf8'))

catalog = read(ROOT/'app/src/features/history/augment-catalog.json')
games = {}
for entry in read(S/'players/index.json')['entries']:
    record = read(S/'players'/entry['file'])['record']
    if record['region']!='HN1':
        continue
    for m in record['matches']:
        if m.get('queueId')==2400 and m['outcome'] in ('win','loss'):
            games[m['id']]=m

strata = defaultdict(list)
heroes = defaultdict(list)
ids = set()
dates = []
patches = defaultdict(list)
fields = ['damage','damageTaken','healing','damageDealtToTurrets','timeCCingOthers']
for path in sorted((S/'matches').glob('HN1-*.json')):
    for gid, team in read(path)['scoreboards'].items():
        if gid not in games or gid in ids or len(team)!=10 or not all(any(x.get('augments',[])) for x in team):
            continue
        m = games[gid]
        minutes = m['gameDuration']/60
        assert minutes>0 and sum(x['won'] for x in team)==5
        ids.add(gid)
        dates.append(m['playedOn'])
        version = '.'.join(m['gameVersion'].split('.')[:2])
        for x in team:
            hero = x['champion']
            aug = [i for i in x['augments'] if i]
            y = [100*int(x['won'])]+[x[f]/minutes for f in fields]
            heroes[hero].append(y[0])
            patches[hero,version].append(y)
            for tier in {catalog[str(i)]['tier'] for i in aug}:
                choices = {i for i in aug if catalog[str(i)]['tier']==tier}
                strata[hero,version,len(aug),tier].append((choices,y,x['name']))

# Compare against other picks in each stratum. Pool by matched pick count.
data = {}
versions = {}
for (hero,version,count,tier), group in strata.items():
    picks,values,players = zip(*group)
    y = np.array(values)
    total = y.sum(0)
    by_id = defaultdict(list)
    for j,choices in enumerate(picks):
        for i in choices:
            by_id[i].append(j)
    for i,idx in by_id.items():
        n = len(idx)
        other = len(group)-n
        sy = y[idx].sum(0)
        for table,key in ((data,(hero,i)),(versions,(hero,i,version))):
            d = table.setdefault(key,[0,0,0,0,np.zeros(6),np.zeros(6),set(),np.zeros(6)])
            d[0]+=n
            d[1]+=sy[0]
            d[7]+=sy
            if other<2:
                continue
            d[2]+=n
            d[3]+=other
            d[4]+=sy
            d[5]+=(total-sy)*n/other
            d[6].update(players[j] for j in idx)

rows = []
for (hero,i),(n,w,k,c,s,t,people,_) in sorted(data.items()):
    a = catalog[str(i)]
    row = [hero,a['name'].strip(),a['tier'],i,n,round(w/n,2),k,c,len(people)]
    if k:
        # Historical differences only, without shrinkage.
        for u,v in zip(s/k,t/k):
            row.extend([round(u,2),round(v,2),round(u-v,2)])
    else:
        row.extend([None]*18)
    rows.append(row)
meta = dict(games=len(ids),all=len(games),start=min(dates),end=max(dates),
            heroes={h:[len(v),round(float(np.mean(v)),1)] for h,v in heroes.items()})
publish(OUT,meta,catalog,data,versions,patches)
with (OUT/'hero-augments.csv').open('w',encoding='utf-8-sig',newline='') as file:
    writer = csv.writer(file)
    writer.writerow(['英雄','海克斯','品质','ID','总场次','原始胜率%','可比场次','对照场次','可比选用人数']+
                    [f+'_'+label for f in ['胜率%','分伤','分承伤','分治疗','分推塔','分控制秒'] for label in ['选用','对照','差值']])
    writer.writerows(rows)
template = Path(__file__).with_name('augments.html').read_text(encoding='utf8')
payload = json.dumps([meta,rows],ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('<',r'\u003c')
(OUT/'hero-augments.html').write_text(template.replace('/*DATA*/',payload),encoding='utf8')
print(len(ids),len(rows),len(set(r[1] for r in rows)),[sum(r[6]>=k for r in rows) for k in (10,30,50,100)])
