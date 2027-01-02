"""Check exported data against the legacy CSV and every web shard."""
from pathlib import Path
import csv
import hashlib
import json
import sqlite3
from zipfile import ZipFile

out = Path(__file__).resolve().parents[1]/'output'
web = out/'augment-web'
index = json.loads((web/'manifest.json').read_bytes())
with ZipFile(out/'augment-web.zip') as z:
    assert set(z.namelist())=={'manifest.json'}|{h['file'] for h in index['heroes']}
    for name in z.namelist():
        assert z.read(name)==(web/name).read_bytes()
db = sqlite3.connect((out/'augments.sqlite').as_uri()+'?mode=ro',uri=True)
assert db.execute('PRAGMA integrity_check').fetchall()==[('ok',)]
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('SELECT sum(games) FROM baseline').fetchone()[0]==10*index['games']
assert db.execute("SELECT count(*),sum(games) FROM performance WHERE patch='all'").fetchone()==(
    index['pairs'],index['picks'])
assert db.execute("SELECT count(*) FROM performance WHERE patch!='all'").fetchone()[0]==index['patch_pairs']
assert not db.execute("""SELECT 1 FROM performance GROUP BY hero_id,augment_id
    HAVING sum(iif(patch='all',-1,1)*games)!=0 OR sum(iif(patch='all',-1,1)*wins)!=0
    OR sum(iif(patch='all',-1,1)*matched)!=0 OR sum(iif(patch='all',-1,1)*controls)!=0""").fetchone()
with (out/'hero-augments.csv').open(encoding='utf-8-sig') as f:
    reader = csv.reader(f)
    next(reader)
    old = {(r[0],int(r[3])):r for r in reader}
for h in index['heroes']:
    blob = (web/h['file']).read_bytes()
    assert h['file']==h['id']+'-'+hashlib.sha256(blob).hexdigest()[:12]+'.json'
    data = json.loads(blob)
    assert data['id']==h['id']
    for key,table,cols,order in [('rows','performance','columns','augment_id,patch'),
                                 ('baseline','baseline','baseline_columns','patch')]:
        query = f"SELECT {','.join(index[cols])} FROM {table} WHERE hero_id=? ORDER BY {order}"
        assert sorted(data[key])==[list(r) for r in db.execute(query,(h['id'],))]
    for r in data['rows']:
        if r[1]!='all':
            continue
        orig = old.pop((h['name'],r[0]))
        assert [r[2],*r[4:7]]==[int(orig[i]) for i in (4,6,7,8)]
        for j,value in enumerate(orig[9:]):
            v = r[13+j//3+6*(j%3)]
            assert (v is None if not value else abs(v-float(value))<0.0051)
assert not old
db.close()
print('OK',len(index['heroes']),'heroes',index['pairs'],'pairs',index['patch_pairs'],'patch rows')
