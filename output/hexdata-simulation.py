"""Simulate Hexdata's published co-participation ranking on local snapshots."""

import json
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix, diags
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import eigsh
from scipy.stats import rankdata, spearmanr


ROOT = Path(__file__).resolve().parents[1]
FIELDS = ("参团率", "KDA", "输出占比", "承伤占比", "总治疗占比", "队友治疗占比", "队友护盾占比")
SUPPORT = ("damage", "damageTaken", "healing", "teammateHealing", "totalDamageShieldedOnTeammates")


def load_matches():
    snapshots = ROOT / "snapshots"
    directory = snapshots / "players"
    index = json.loads((directory / "index.json").read_bytes())
    paths = [directory / entry["file"] for entry in index["entries"]]
    paths.extend(snapshots.glob("*-offline.json"))
    matches = {}
    for path in paths:
        record = json.loads(path.read_bytes())["record"]
        for match in record["matches"]:
            if match.get("mode") != "海克斯大乱斗":
                continue
            match_id = str(match["id"])
            key = (record["region"], match_id)
            rows = record["scoreboards"].get(match_id, [])
            if len(rows) != 10 or len({row.get("name") for row in rows}) != 10:
                continue
            if not all(row.get("name") for row in rows) or sum(row["won"] for row in rows) != 5:
                continue
            if key not in matches:
                matches[key] = (match.get("gameStartTimestamp") or match["playedOn"], rows)
                continue
            by_name = {row["name"]: row for row in rows}
            for row in matches[key][1]:
                other = by_name.get(row["name"], {})
                if all(row[k] == other.get(k) for k in ("kills", "deaths", "assists", "team")):
                    for field in SUPPORT:
                        if row.get(field) is None:
                            row[field] = other.get(field)
    by_region = defaultdict(list)
    for (region, match_id), (start, rows) in matches.items():
        # The fallback date string is used by legacy snapshots without a timestamp.
        order = str(start) if isinstance(start, str) else np.datetime_as_string(
            np.datetime64(start, "ms") + np.timedelta64(8, "h"), unit="ms"
        )
        by_region[region].append((order, match_id, rows))
    return {region: [rows for _, _, rows in sorted(games)] for region, games in by_region.items()}


def solve(matches):
    names = sorted({row["name"] for rows in matches for row in rows})
    ids = {name: i for i, name in enumerate(names)}
    players = np.array([[ids[row["name"]] for row in rows] for rows in matches])
    won = np.array([[row["won"] for row in rows] for rows in matches])
    incidence = csr_matrix(
        (np.ones(players.size), (players.ravel(), np.repeat(np.arange(len(matches)), 10))),
        shape=(len(names), len(matches)),
    )
    cooccurrence = (incidence @ incidence.T) / 10
    _, components = connected_components(cooccurrence, directed=False)
    core = components == np.bincount(components).argmax()
    degrees = np.bincount(players.ravel(), minlength=len(names))
    inverse = diags(degrees[core].astype(float) ** -0.5)
    matrix = inverse @ cooccurrence[core][:, core] @ inverse
    rng = np.random.default_rng(42)
    eigenvalues, vectors = eigsh(matrix, k=3, which="LA", v0=rng.normal(size=matrix.shape[0]), tol=1e-8)
    axis = np.full(len(names), np.nan)
    axis[core] = vectors[:, -2]
    # Choose the sign with the better win-side ordering, using results only here.
    delta = np.sum(axis[players] * np.where(won, 1, -1), axis=1)
    delta = delta[np.isfinite(delta)]
    wins = np.mean((delta > 0) + 0.5 * (delta == 0))
    if wins < 0.5:
        axis = -axis
        wins = 1 - wins
    return dict(zip(np.array(names)[core], axis[core])), eigenvalues[::-1], wins


def summarize(matches):
    totals = defaultdict(lambda: np.zeros(3, dtype=np.int64))
    metrics = defaultdict(lambda: [[], [], [], [], [], []])
    counts = Counter()
    for rows in matches:
        team_kills = Counter()
        for row in rows:
            team_kills[row["team"]] += row["kills"]
        denominators = [sum(row[field] for row in rows) if all(row.get(field) is not None for row in rows)
                        else None for field in SUPPORT]
        for row in rows:
            name = row["name"]
            k, d, a = (row[key] for key in ("kills", "deaths", "assists"))
            counts[name] += 1
            totals[name] += [k, d, a]
            metrics[name][0].append((k + a) / max(1, team_kills[row["team"]]))
            for field, denominator, values in zip(SUPPORT, denominators, metrics[name][1:]):
                if denominator is not None:
                    values.append(row[field] / max(1, denominator))
    output = {}
    for name, columns in metrics.items():
        k, d, a = totals[name]
        means = [np.mean(values) if values else np.nan for values in columns]
        output[name] = [means[0], (k + a) / max(1, d), *means[1:]]
    return counts, output


def stability(left, right):
    first, _, first_wins = solve(left)
    second, _, second_wins = solve(right)
    left_counts = Counter(row["name"] for rows in left for row in rows)
    right_counts = Counter(row["name"] for rows in right for row in rows)
    overlap = sorted(first.keys() & second.keys())
    overlap = [name for name in overlap if min(left_counts[name], right_counts[name]) >= 10]
    raw = spearmanr([first[name] for name in overlap], [second[name] for name in overlap]).statistic
    print(f"  两半各至少 10 场的共同玩家 {len(overlap):,}，Spearman {raw:+.3f}，"
          f"两半定向后胜方排前率 {first_wins:.2%} / {second_wins:.2%}")


# Top-percent anchors and display scores are local calibration choices.
ANCHORS = ((100, 0), (90, 400), (75, 800), (55, 1200), (35, 1600),
           (18, 2000), (6, 2400), (1.01, 2800))


def display_score(percentile):
    x, y = np.array(ANCHORS[::-1]).T
    score = np.interp(percentile, x, y)
    tail = y[0] + x[0] * (y[0] - y[1]) / (x[1] - x[0]) * np.log(x[0] / percentile)
    return np.rint(np.where(percentile < x[0], tail, score)).astype(int)


def score_rows(region, ranking, counts):
    names = sorted(ranking, key=lambda name: (-ranking[name], name))
    ranks = rankdata([-ranking[name] for name in names], method="average")
    percentiles = 100 * (ranks - 0.5) / len(names)
    scores = display_score(percentiles)
    return [[region, name, counts[name], rank, str(round(float(percentile), 4)), int(score)]
            for name, rank, percentile, score in zip(names, ranks.tolist(), percentiles, scores)]


def write_score_table(rows):
    payload = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    destination = ROOT / "output" / "hexdata-simulated-scores.html"
    destination.write_text("""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>海斗位次模拟分</title>
<style>
body{font:16px system-ui;background:#edf2f8;color:#1b2e45;margin:2rem auto;padding:0 1rem;max-width:960px}
h1{margin-bottom:.4rem}p{line-height:1.65}input,select,button{font:inherit;padding:.4em;margin:.25em;color:inherit}
table{width:100%;border-collapse:collapse;background:white;font-variant-numeric:tabular-nums}
th,td{padding:.5rem .75rem;text-align:left}th{background:#223c5a;color:white}tbody tr:nth-child(even){background:#f3f7fb}
</style>
<h1>海斗位次模拟分</h1>
<p>使用本地快照的同场谱排序换算。同区服全体纳入百分位，场次过少的玩家也有模拟分，筛选场次只影响显示。名次采用并列平均名次。</p>
<p>本地换算锚点（前百分比 → 分数）：100% → 0，90% → 400，75% → 800，55% → 1200，35% → 1600，18% → 2000，6% → 2400，1.01% → 2800。锚点之间线性插值，前 1.01% 用接缝斜率连续的对数曲线。分数四舍五入到整数。</p>
<label>玩家名 <input id="query" type="search"></label>
<label>最少场次 <select id="minimum"><option value="1">1 场</option><option value="5">5 场</option><option value="10">10 场</option><option value="20">20 场</option></select></label>
<p id="status" aria-live="polite"></p>
<table><thead><tr><th>区服</th><th>玩家</th><th>场次</th><th>区服内快照名次</th><th>前百分比</th><th>模拟分</th></tr></thead><tbody></tbody></table>
<p><button id="previous">上一页</button><button id="next">下一页</button></p>
<script id="data" type="application/json">""" + payload + """</script>
<script>
const rows=JSON.parse(document.querySelector('#data').textContent);
const query=document.querySelector('#query'), minimum=document.querySelector('#minimum');
const body=document.querySelector('tbody'), status=document.querySelector('#status');
const previous=document.querySelector('#previous'), next=document.querySelector('#next');
let page=0;
const size=50;
function render(){
  const q=query.value.trim().toLowerCase();
  const filtered=rows.filter(row=>row[2]>=Number(minimum.value)&&row[1].toLowerCase().includes(q));
  const pages=Math.max(1,Math.ceil(filtered.length/size));
  status.textContent=`共 ${filtered.length.toLocaleString()} 人 · 第 ${page+1} / ${pages} 页`;
  body.replaceChildren();
  for(const row of filtered.slice(page*size,(page+1)*size)){
    const tr=body.insertRow();
    row.forEach((value,i)=>{tr.insertCell().textContent=i===4?value+'%':value});
  }
  previous.disabled=page===0;next.disabled=page+1>=pages;
}
query.oninput=minimum.onchange=()=>{page=0;render()};
previous.onclick=()=>{page--;render()};
next.onclick=()=>{page++;render()};
render();
</script></html>""", encoding="utf-8")
    return destination


def main():
    rows = []
    for region, matches in sorted(load_matches().items()):
        if len(matches) < 20:
            print(f"{region}: {len(matches)} 场，跳过谱排序。")
            continue
        ranking, eigenvalues, wins = solve(matches)
        counts, metrics = summarize(matches)
        rows.extend(score_rows(region, ranking, counts))
        print(f"{region}: {len(matches):,} 场，{len(counts):,} 个显示名，最大连通分量 {len(ranking):,} 人")
        print(f"前三特征值 {eigenvalues.round(6)}，定向后胜方排前率 {wins:.2%}")
        eligible = [name for name in ranking if counts[name] >= 20]
        print(f"表现对照：{len(eligible):,} 名至少 20 场的玩家（Spearman）")
        for i, field in enumerate(FIELDS):
            pairs = np.array([(ranking[name], metrics[name][i]) for name in eligible])
            pairs = pairs[np.isfinite(pairs).all(axis=1)]
            print(f"  {field} {spearmanr(*pairs.T).statistic:+.3f}，n={len(pairs)}")
        print("  前十（至少 20 场，括号内为场次）")
        for name in sorted(eligible, key=ranking.get, reverse=True)[:10]:
            print(f"  {name} ({counts[name]})")
        middle = len(matches) // 2
        print("按时间前后切半：")
        stability(matches[:middle], matches[middle:])
        print("按时间排序后奇偶切半：")
        stability(matches[::2], matches[1::2])
    destination = write_score_table(rows)
    print(f"模拟分：{len(rows):,} 人，{destination}")


if __name__ == "__main__":
    main()
