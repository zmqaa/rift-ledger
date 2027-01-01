"""Additional annual stories, calculated from the report's merged player histories."""

from collections import Counter, defaultdict
from datetime import timedelta
from itertools import combinations, product
from statistics import median


def ratio(value, total, scale=1, digits=1):
    return round(value * scale / total, digits) if total else None


def result(games):
    wins = sum(g["win"] for g in games)
    return dict(n=len(games), wins=wins, rate=ratio(wins, len(games), 100))


def profile(games):
    timed = [g for g in games if g["sec"] and g["row"].get("damage") is not None]
    seconds = sum(g["sec"] for g in timed)
    values = result(games)
    for key, field in [("damage", "damage"), ("deaths", "deaths"), ("heal", "teammateHealing")]:
        nums = [g["row"][field] for g in games if g["row"].get(field) is not None]
        values[key] = ratio(sum(nums), len(nums))
    for key in ("kp", "share"):
        nums = [g[key] for g in games if g.get(key) is not None]
        values[key] = ratio(sum(nums), len(nums), 100)
    values["dpm"] = ratio(sum(g["row"]["damage"] for g in timed), seconds, 60)
    values["kda"] = ratio(sum((g["row"].get("kills") or 0) + (g["row"].get("assists") or 0)
                              for g in games), max(1, sum(g["row"].get("deaths") or 0 for g in games)), digits=2) if games else None
    values["front"] = ratio(sum("Tank" in g["roles"] for g in games), len(games), 100)
    return values


def split(games, key, labels):
    groups = defaultdict(list)
    for g in games:
        groups[key(g)].append(g)
    return [dict(label=label, **result(groups[i])) for i, label in enumerate(labels)]


def build_stories(histories, member, get_roles, augment, item, duration, date):
    people = {}
    wars = {}
    starts, ends, hours = defaultdict(list), defaultdict(list), defaultdict(set)
    recipes = defaultdict(set)
    for name, history in histories.items():
        games = []
        for entry in history:
            m, row = entry["match"], entry["my_row"]
            if not row:
                continue
            ts = m.get("gameStartTimestamp")
            when, sec = date(m), duration(m)
            champ = row.get("champion") or "未知英雄"
            allies = [r for r in entry["rows"] if r.get("team") == row.get("team")]
            enemies = [r for r in entry["rows"] if r.get("team") != row.get("team")]
            buddies = {member(r.get("name"), r.get("puuid")) for r in allies} - {None, name}
            foes = {member(r.get("name"), r.get("puuid")) for r in enemies} - {None}
            augs = [a for aid in row.get("augments") or [] if (a := augment(aid))]
            g = dict(row=row, win=int(m.get("outcome") == "win" or bool(row.get("won"))),
                     champ=champ, roles=get_roles(champ), sec=sec, ts=ts, when=when,
                     buddies=buddies, foes=foes, augs=augs,
                     items=sorted({i for iid in row.get("items") or [] if (i := item(iid))}))
            games.append(g)
            for pair in combinations(sorted({a[0] for a in augs}), 2):
                recipes[champ, pair].add(name)
            if ts and when:
                starts[when.date()].append((when, name))
                hours[when.replace(minute=0, second=0, microsecond=0)].add(name)
                if sec:
                    end = when + timedelta(seconds=sec)
                    ends[end.date()].append((end, name))
            if len(allies) != 5 or len(enemies) != 5:
                continue
            g["ally"] = Counter(role for r in allies for role in get_roles(r.get("champion")))
            g["enemy"] = Counter(role for r in enemies for role in get_roles(r.get("champion")))
            if all(r.get("kills") is not None for r in allies + enemies):
                a, b = (sum(r["kills"] for r in team) for team in (allies, enemies))
                g.update(diff=a-b, score=[a, b])
                if row.get("assists") is not None:
                    g["kp"] = ratio(row["kills"] + row["assists"], a, digits=6)
                if foes and str(m["id"]) not in wars:
                    damages = [r.get("damage") for r in allies + enemies]
                    wars[str(m["id"])] = dict(date=str(when.date()) if when else "—",
                        a=sorted(buddies | {name}), b=sorted(foes), score=[a, b], win=g["win"],
                        damage=sum(damages) if None not in damages else None)
            for key, field in [("tower", "damageDealtToTurrets"), ("hit", "damage")]:
                vals = [r.get(field) for r in allies]
                if None not in vals:
                    g[key] = row[field] == max(vals) > 0
                    if key == "hit":
                        g["share"] = ratio(row[field], sum(vals), digits=6)
                    else:
                        g["teamTower"] = sum(vals)
        people[name] = games

    stories = {}
    for name, games in people.items():
        stories[name] = dict(battle=battle(games), habit=habit(games), team=lineups(games),
                             lab=lab(games, recipes), skill=skill(games), growth=growth(games),
                             partners=partners(games, set(people) - {name}))
    # A player-game is one observation even if several snapshots cover the same match.
    group_runes = Counter()
    group_wins = Counter()
    for games in people.values():
        for g in games:
            names = {a[0] for a in g["augs"]}
            group_runes.update(names)
            if g["win"]:
                group_wins.update(names)
    group = community(starts, ends, hours, list(wars.values()))
    group["runes"] = {name: [n, group_wins[name]] for name, n in sorted(group_runes.items())}
    return stories, group


def battle(games):
    scored = [g for g in games if "diff" in g]
    margins = split(scored, lambda g: sum(g["diff"] >= x for x in [-9, 0, 1, 10]),
                    ["少 10 杀以上", "少 1–9 杀", "击杀持平", "多 1–9 杀", "多 10 杀以上"])
    extremes = []
    for win in (1, 0):
        pool = [g for g in scored if g["win"] == win and (g["diff"] < 0 if win else g["diff"] > 0)]
        if not pool:
            extremes.append(None)
            continue
        g = max(pool, key=lambda x: abs(x["diff"]))
        tied = [dict(score=x["score"], champ=x["champ"], sec=x["sec"],
                     date=str(x["when"].date()) if x["when"] else "—",
                     kda=" / ".join(str(x["row"].get(k, "—")) for k in ("kills", "deaths", "assists")))
                for x in pool if x["diff"] == g["diff"]]
        extremes.append(dict(n=len(pool), **tied[0], ties=tied[1:]))
    lengths = split([g for g in games if g["sec"]], lambda g: min(5, g["sec"]//300),
                    ["不足 5 分", "5–10 分", "10–15 分", "15–20 分", "20–25 分", "25 分以上"])
    towers = [g for g in games if "tower" in g]
    field = "damageDealtToTurrets"
    total = sum(g["row"][field] for g in towers)
    peak = max(towers, key=lambda g: g["row"][field], default=None)
    rankings = [dict(label=label, **result([g for g in games if test(g)])) for label, test in [
        ("英雄伤害第一", lambda g: g.get("hit")),
        ("推塔伤害第一", lambda g: g.get("tower")),
        ("两项都第一", lambda g: g.get("tower") and g.get("hit")),
        ("推塔伤害为零", lambda g: g["row"].get(field) == 0 and "tower" in g),
        ("输出第一但没点塔", lambda g: g.get("hit") and "tower" in g and g["row"][field] == 0)]]
    champions = defaultdict(list)
    for g in games:
        if g["sec"]:
            champions[g["champ"]].append(g)
    duration_rows = []
    for champ, pool in sorted(champions.items(), key=lambda kv: -len(kv[1]))[:6]:
        duration_rows.append(dict(label=champ, avg=round(sum(g["sec"] for g in pool)/len(pool)),
                                  short=result([g for g in pool if g["sec"] < 900]),
                                  long=result([g for g in pool if g["sec"] >= 900])))
    return dict(margins=margins, extremes=extremes, lengths=lengths, rankings=rankings, champions=duration_rows,
                tower=dict(n=len(towers), total=total, avg=ratio(total, len(towers)),
                           share=ratio(total, sum(g["teamTower"] for g in towers), 100),
                           peak=[peak["champ"], peak["row"][field]] if peak else None))


def habit(games):
    timed = sorted((g for g in games if g["ts"] and g["sec"]), key=lambda g: g["ts"])
    sessions = []
    for g in timed:
        if sessions:
            prev = sessions[-1][-1]
            gap = (g["ts"] - prev["ts"])/60000 - prev["sec"]/60
        if not sessions or gap > 60:
            sessions.append([])
        else:
            prev["gap"] = max(0, gap)
        sessions[-1].append(g)
    rounds = [profile([s[i] for s in sessions if len(s) >= 5]) for i in range(5)]
    after = []
    for win in (1, 0):
        pool = [g for g in timed if g["win"] == win]
        gaps = [g["gap"] for g in pool if "gap" in g]
        after.append(dict(n=len(pool), again=len(gaps), rate=ratio(len(gaps), len(pool), 100),
                          wait=round(median(gaps), 1) if gaps else None,
                          fast=sum(t <= 10 for t in gaps)))
    triples, late, longest = [], [], 0
    for s in sessions:
        losses = 0
        for i, g in enumerate(s):
            losses = 0 if g["win"] else losses + 1
            longest = max(longest, losses)
            if losses == 3:
                triples.append(int(i+1 < len(s)))
        for i, g in enumerate(s):
            if 2 <= g["when"].hour < 6:
                late.append(len(s)-i-1)
                break
    return dict(rounds=rounds, after=after, triples=[sum(triples), len(triples)], longest=longest,
                late=[ratio(sum(late), len(late)), len(late)])


def lineups(games):
    valid = [g for g in games if "ally" in g]
    data = {}
    for role in ["Tank", "Marksman", "Mage", "Assassin", "Support", "Fighter"]:
        data[role] = [split(valid, lambda g: min(2, g[side][role]), ["0 名", "1 名", "2 名以上"])
                      for side in ("ally", "enemy")]
        data[role].append(result([g for g in valid if role in g["roles"] and g["ally"][role] == 1]))
    return data


def lab(games, recipes):
    counts = Counter()
    wins = Counter()
    colors, runs = [], [0, 0]
    streak = [0, 0]
    by_champ = defaultdict(list)
    for g in games:
        champ = g["champ"]
        augs = sorted({a[0] for a in g["augs"]})
        if augs:
            by_champ[champ].append(g)
            count = sum(a[1] == "彩色" for a in g["augs"])
            g["colors"] = count
            colors.append(g)
        if "colors" in g and g["ts"]:
            idx = int(count > 0)
            streak[1-idx] = 0
            streak[idx] += 1
            runs[idx] = max(runs[idx], streak[idx])
        else:
            streak = [0, 0]
        keys = [("rune", a) for a in augs]
        keys.extend(("hero", champ, a) for a in augs)
        keys.extend(("build", champ, i) for i in g["items"])
        keys.extend(("mix", a, i) for a, i in product(augs, g["items"]))
        keys.extend(("pair", champ, a, b) for a, b in combinations(augs, 2))
        counts.update(keys)
        if g["win"]:
            wins.update(keys)
    def summary(key):
        return dict(label=" × ".join(key[1:]), n=counts[key], wins=wins[key],
                    rate=ratio(wins[key], counts[key], 100))
    pool = [summary(k) for k in counts if k[0] == "rune" and counts[k] >= 5]
    pool.sort(key=lambda r: (-r["n"], r["label"]))
    threshold = median([v["n"] for v in pool]) if pool else 0
    base = result(colors)["rate"]
    quadrants = []
    for frequent, high in product((True, False), repeat=2):
        candidates = [v for v in pool if (v["n"] >= threshold) == frequent and (v["rate"] >= base) == high]
        quadrants.append(max(candidates, key=lambda v: (v["n"], abs(v["rate"]-base)), default=None))
    combos = {}
    for kind in ("hero", "build", "mix", "pair"):
        keys = [k for k in counts if k[0] == kind and counts[k] >= (2 if kind == "pair" else 5)]
        top = sorted(keys, key=lambda k: (-counts[k], -wins[k], k))[:5]
        if kind == "pair":
            unique = [k for k in keys if len(recipes[k[1], k[2:]]) == 1]
            combos["unique"] = [summary(k) for k in sorted(unique, key=lambda k: (-counts[k], -wins[k], k))[:5]]
        combos[kind] = []
        for k in top:
            v = summary(k)
            if kind == "hero":
                other = [g for g in by_champ[k[1]] if all(a[0] != k[2] for a in g["augs"])]
                v["other"] = result(other)
            if kind == "pair":
                v["users"] = len(recipes[k[1], k[2:]])
            combos[kind].append(v)
    combos["pace"] = []
    for v in pool[:5]:
        selected = [g for g in colors if g["sec"] and v["label"] in {a[0] for a in g["augs"]}]
        combos["pace"].append(dict(label=v["label"], short=result([g for g in selected if g["sec"] < 900]),
                                  long=result([g for g in selected if g["sec"] >= 900])))
    quality = split(colors, lambda g: min(3, g["colors"]), ["无彩色", "1 枚彩色", "2 枚彩色", "3 枚及以上"])
    return dict(quality=quality, runs=runs, combos=combos, quadrants=quadrants,
                threshold=threshold, base=base, pool=pool)


def skill(games):
    data = {}
    for field in ("survivedSingleDigitHpCount", "survivedThreeImmobilizesInFight", "tookLargeDamageSurvived",
                  "longestTimeSpentLiving", "totalTimeSpentDead", "saveAllyFromDeath",
                  "multikillsAfterAggressiveFlash", "killsNearEnemyTurret", "killsUnderOwnTurret",
                  "soloKills", "outnumberedKills", "knockEnemyIntoTeamAndKill", "firstBloodKill",
                  "abilityUses", "skillshotsHit", "skillshotsDodged", "snowballsHit",
                  "dodgeSkillShotsSmallWindow", "spell1Casts", "spell2Casts", "spell3Casts", "spell4Casts"):
        valid = [g for g in games if g["row"].get(field) is not None and g["sec"]]
        if not valid:
            continue
        peak = max(valid, key=lambda g: g["row"][field])
        total = sum(int(g["row"][field]) for g in valid)
        seconds = sum(g["sec"] for g in valid)
        data[field] = dict(n=len(valid), total=total, perMin=ratio(total, seconds, 60, 2),
                           peak=int(peak["row"][field]), champ=peak["champ"])
        if field == "totalTimeSpentDead":
            data[field]["pct"] = ratio(total, seconds, 100)
            data[field]["equiv"] = ratio(total, seconds, len(valid))
        if field == "firstBloodKill":
            data[field]["first"] = result([g for g in valid if g["row"][field]])
    return data


def growth(games):
    quarters = []
    for i in range(4):
        group = [g for g in games if g["when"] and (g["when"].month-1)//3 == i]
        def favorite(values):
            return next(iter(Counter(values).most_common(1)), None)
        quarters.append(dict(**profile(group), heroes=len({g["champ"] for g in group}),
                             champion=favorite(g["champ"] for g in group),
                             buddy=favorite(n for g in group for n in sorted(g["buddies"])),
                             rune=favorite(a[0] for g in group for a in g["augs"]),
                             hour=favorite(g["when"].hour for g in group if g["ts"])))
    return quarters


def partners(games, names):
    data = {}
    valid = [g for g in games if "ally" in g]
    for name in sorted(names):
        together = [g for g in valid if name in g["buddies"]]
        against = [g for g in valid if name in g["foes"]]
        if together or against:
            apart = [g for g in valid if name not in g["buddies"] and name not in g["foes"]]
            data[name] = [profile(group) for group in (together, apart, against)]
    return data


def community(starts, ends, hours, wars):
    def leaders(days, pick):
        counts = Counter()
        for events in days.values():
            t = pick(x[0] for x in events)
            counts.update(sorted({name for stamp, name in events if stamp == t}))
        return counts.most_common(3)
    overlaps, totals = Counter(), Counter()
    crowd = [0]*24
    for t, names in hours.items():
        totals.update(names)
        overlaps.update(combinations(sorted(names), 2))
        crowd[t.hour] += int(len(names) >= 5)
    pairs = [[a, b, overlaps[a, b], ratio(overlaps[a, b], totals[a]+totals[b]-overlaps[a,b], 100)]
             for a, b in combinations(sorted(totals), 2)]
    pairs.sort(key=lambda x: -x[3])
    close = min(wars, key=lambda w: (abs(w["score"][0]-w["score"][1]), -sum(w["score"])), default=None)
    blood = max((w for w in wars if w["damage"] is not None), key=lambda w: w["damage"], default=None)
    return dict(early=leaders(starts, min), late=leaders(ends, max), crowd=crowd,
                together=pairs[:2], apart=pairs[-2:][::-1], wars=[close, blood])
