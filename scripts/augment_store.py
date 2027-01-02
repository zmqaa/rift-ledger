"""Aggregate-only SQLite and static JSON exports for queue 2400."""
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED
import numpy as np

METRICS = ['win_pct','damage','taken','healing','turret','cc_seconds']
VALUES = [prefix+'_'+m for prefix in ('raw','pick','control','delta') for m in METRICS]
COLUMNS = ['augment_id','patch','games','wins','matched','controls','players',*VALUES]

def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(',',':'), allow_nan=False).encode()

def stats(i, patch, values):
    n,w,k,c,s,t,people,raw = values
    row = [i,patch,n,int(w/100),k,c,len(people)]
    row.extend((raw/n).round(4).tolist())
    if k:
        for vec in (s,t,s-t):
            row.extend((vec/k).round(4).tolist())
    else:
        row.extend([None]*18)
    return row

def publish(out,meta,catalog,data,versions,patches):
    portraits = json.loads((Path(__file__).resolve().parents[1]/
        'app/src/components/ui/champion-portraits.json').read_text(encoding='utf8'))
    records = defaultdict(list)
    baselines = defaultdict(list)
    for (h,i),v in sorted(data.items()):
        records[h].append(stats(i,'all',v))
    for (h,i,p),v in sorted(versions.items()):
        records[h].append(stats(i,p,v))
    for (h,p),ys in sorted(patches.items()):
        baselines[h].append([p,len(ys),int(sum(y[0] for y in ys)/100),
                             *np.mean(ys,axis=0).round(4).tolist()])
    summary = dict(schema=1,queue=2400,region='HN1',start=meta['start'],end=meta['end'],
                   games=meta['games'],eligible=meta['all'],pairs=len(data),
                   patch_pairs=len(versions),picks=sum(v[0] for v in data.values()))
    manifest = dict(summary,columns=COLUMNS,baseline_columns=['patch','games','wins',*METRICS],
                    heroes=[],augments=[])
    for i in sorted({i for h,i in data}):
        a = catalog[str(i)]
        manifest['augments'].append(dict(id=i,name=a['name'].strip(),tier=a['tier']))
    target = out/'augment-web'
    target.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=out) as tmp:
        folder = Path(tmp)
        db = folder/'augments.sqlite'
        conn = sqlite3.connect(db)
        try:
            conn.executescript(f"""
                PRAGMA user_version=1;
                PRAGMA foreign_keys=ON;
                CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT);
                CREATE TABLE hero(id TEXT PRIMARY KEY,name TEXT UNIQUE);
                CREATE TABLE augment(id INTEGER PRIMARY KEY,name TEXT,tier TEXT);
                CREATE TABLE baseline(hero_id TEXT REFERENCES hero,patch TEXT,games INTEGER,
                    wins INTEGER,{','.join(m+' REAL' for m in METRICS)},
                    PRIMARY KEY(hero_id,patch)) WITHOUT ROWID;
                CREATE TABLE performance(hero_id TEXT REFERENCES hero,augment_id INTEGER REFERENCES augment,
                    patch TEXT,games INTEGER,wins INTEGER,matched INTEGER,controls INTEGER,players INTEGER,
                    {','.join(m+' REAL' for m in VALUES)},PRIMARY KEY(hero_id,augment_id,patch),
                    CHECK(wins BETWEEN 0 AND games AND players<=matched AND matched<=games))
                    WITHOUT ROWID;
                CREATE INDEX reverse_lookup ON performance(augment_id,patch);
                CREATE INDEX by_patch ON performance(patch,matched);
            """)
            conn.executemany('INSERT INTO metadata VALUES (?,?)',summary.items())
            conn.executemany('INSERT INTO augment VALUES (:id,:name,:tier)',manifest['augments'])
            for h,rows in sorted(records.items()):
                hero = Path(portraits[h]).stem
                if not hero.isalnum():
                    raise ValueError(hero)
                conn.execute('INSERT INTO hero VALUES (?,?)',(hero,h))
                for table,items in [('performance',rows),('baseline',baselines[h])]:
                    marks = ','.join('?' for _ in range(len(items[0])+1))
                    conn.executemany(f'INSERT INTO {table} VALUES ({marks})',
                                     ([hero,*row] for row in items))
                blob = encode(dict(id=hero,baseline=baselines[h],rows=rows))
                filename = hero+'-'+sha256(blob).hexdigest()[:12]+'.json'
                (folder/filename).write_bytes(blob)
                manifest['heroes'].append(dict(id=hero,name=h,file=filename,
                    games=meta['heroes'][h][0],win_pct=meta['heroes'][h][1]))
            conn.commit()
            if conn.execute('PRAGMA integrity_check').fetchone()!=('ok',):
                raise ValueError('SQLite integrity check failed')
        finally:
            conn.close()
        index = folder/'manifest.json'
        index.write_bytes(encode(manifest))
        archive = folder/'augment-web.zip'
        with ZipFile(archive,'w',compression=ZIP_DEFLATED) as z:
            for item in manifest['heroes']:
                z.write(folder/item['file'],item['file'])
            z.write(index,index.name)
        db.replace(out/db.name)
        for item in manifest['heroes']:
            (folder/item['file']).replace(target/item['file'])
        index.replace(target/index.name)
        archive.replace(out/archive.name)
    print('SQLite + JSON:',summary)
