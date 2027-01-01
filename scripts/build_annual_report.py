#!/usr/bin/env python3
"""Build the 2026 Hextech ARAM annual report HTML from local player snapshots.

Usage:
    python scripts/build_annual_report.py

Reads:
    - snapshots/players/index.json & player-*.json
    - app/src/components/ui/champion-portraits.json
    - app/src/components/ui/champion-roles.json
    - app/src/features/history/augment-catalog.json
    - app/src/features/history/item-catalog.json
    - scripts/annual_report_template.html
    - scripts/annual_stories.js

Writes:
    - output/2026-hextech-annual-report.html
    - output/2026-hextech-collection.html
"""

from __future__ import annotations

import base64
import datetime as dt
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

if __package__:
    from .annual_stories import build_stories
else:
    from annual_stories import build_stories

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOTS_DIR = ROOT / "snapshots" / "players"
APP_SRC = ROOT / "app" / "src"
AUGMENT_ICONS_DIR = ROOT / "app" / "public" / "augment-icons"
TEMPLATE_PATH = ROOT / "scripts" / "annual_report_template.html"
OUTPUT_PATH = ROOT / "output" / "2026-hextech-annual-report.html"
COLLECTION_PATH = OUTPUT_PATH.with_name("2026-hextech-collection.html")

TZ_CN = dt.timezone(dt.timedelta(hours=8))

ROLE_LABELS = {
    "Fighter": "战士",
    "Mage": "法师",
    "Marksman": "射手",
    "Assassin": "刺客",
    "Tank": "坦克",
    "Support": "辅助",
}
ROLE_ORDER = ["Fighter", "Mage", "Marksman", "Assassin", "Tank", "Support"]

GAMBLE_KEYWORDS = ("质变", "随机", "骰子", "掷骰", "混沌", "彩蛋", "抽奖", "命运", "狂野")

# Filter out boots, consumables, starter items, and low-tier components when computing signature items
NON_CORE_ITEM_KEYWORDS = (
    "之靴", "草鞋", "鞋子", "药水", "合剂", "饼干", "守卫", "饰品", "魄罗佳肴",
    "长剑", "短剑", "增幅典籍", "红水晶", "蓝水晶", "布甲", "抗魔斗篷", "暴风之剑",
    "无用大棒", "十字镐", "反曲之弓", "爆裂魔杖", "巨人腰带", "锁子甲", "负极斗篷",
    "吸血鬼节杖", "灵巧披风", "仙女护符", "治疗宝珠", "多兰", "萃取", "黑暗封印",
    "守护者", "号角", "战锤", "宝珠", "锯齿短匕", "耀光", "净蚀", "遗失的章节",
    "催化神石", "斑比的熔渣", "幽魂斗篷", "冰川圆盾", "探索者的护臂", "翠绿屏障",
    "考尔菲德", "海克斯科技发电机", "恶魔法典", "缚炉之斧", "狂热", "正午箭袋",
    "最后的轻语", "死刑宣告", "湮灭宝珠", "棘刺背心", "提亚马特", "残暴之力",
    "燃烧宝石", "禁忌雕像", "以太精魂", "斑驳", "任务", "幼崽", "幼体", "幼苗",
)

# Curated personalized titles & flavor copy for the 15 core group members
PLAYER_PROFILES: dict[str, dict[str, Any]] = {
    "violetad": {
        "title": "海克斯永动机",
        "flavor": "这一年你在嚎哭深渊投入近五百小时、点亮 160 位英雄图鉴，爱玩「吵闹鬼」也爱铁血狼母，是大家最信赖的开黑车头与节奏发动机。",
        "badge": "峡谷核心引擎",
    },
    "Enjak": {
        "title": "续航永动战士",
        "flavor": "表面是吸血鬼、男枪、盖伦硬汉战士，骨子里却独爱「当心小蛋糕！」与「红包」，只要团战还没结束，你就永远有再打一套的底气。",
        "badge": "反差萌战士",
    },
    "SWIMMlNG": {
        "title": "暗影潜行赌徒",
        "flavor": "派克、小丑、剑圣的暗影信徒，对「夜狩」与「质变」情有独钟，作息全群最健康，总在清醒时刻打出最秀操作。",
        "badge": "质变艺术家",
    },
    "history0409": {
        "title": "午后法术机关枪",
        "flavor": "全群独树一帜的午后活跃选手，沉迷「唯快不破」与「双刀流」，总能用极高的生存率在安全距离倾泻成吨火力。",
        "badge": "稳健输出大师",
    },
    "偶弟喂得": {
        "title": "午夜暴击之王",
        "flavor": "凌晨零点的深渊常客，钟爱「珠光护手」与「哎哟，我的硬币！」，既有高胜率沙皇绝活，也留下了单场 57 杀螳螂的传奇之夜。",
        "badge": "深夜传奇",
    },
    "呆猫今天不登龙": {
        "title": "绝境反击狂战士",
        "flavor": "偏爱「濒死悟道」的血性打法，赵信冲锋、赛娜狙击样样精通，永远是团战里最敢于先手破局的热血先锋。",
        "badge": "热血先锋",
    },
    "在桂花岗一年后": {
        "title": "重装格斗家",
        "flavor": "永恩与腕豪是你的拿手好戏，偏爱「嗡嗡怪兽」与「豪猪」的硬核博弈，无论是独自历练还是并肩冲锋都气场拉满。",
        "badge": "孤勇战士",
    },
    "妖精白龙奏希喵": {
        "title": "圣光守护者",
        "flavor": "「迷人蝴蝶」与「喂呜喂呜」的忠实信徒，用场均 30 次助攻与源源不断的治疗护航队友，把每一次团战都变成了优雅的魔法秀。",
        "badge": "全群唯一真·奶妈",
    },
    "我是压力压力怪": {
        "title": "超视距狙击手",
        "flavor": "佐伊、豹女、飞机三连击，搭配「尤里卡」与「藏身草丛」，最擅长在八百里外用精准技能给对手送上惊喜。",
        "badge": "百步穿杨",
    },
    "正E人l": {
        "title": "暖心全能王",
        "flavor": "点亮 156 位英雄的超级英雄海，对「我们的治疗」有着 6.2 倍的独家偏爱——既能冲锋陷阵，也总记得拉队友一把。",
        "badge": "深海英雄池",
    },
    "艳若流霞": {
        "title": "优雅收割刺客",
        "flavor": "卡特、劫、剑圣信手拈来，钟爱「罪恶快感！」带来的凌厉节奏，总能在团战最关键的瞬间完成华丽收割。",
        "badge": "暗夜刀锋",
    },
    "莫伊wd": {
        "title": "远古炮台大师",
        "flavor": "手握 74% 胜率的远古巫灵，偏爱「下雪天」与「巨像的勇气」；无论是单排输出还是组队打掩护，都是车队里最让人安心的万金油。",
        "badge": "百搭福星",
    },
    "重生之桂花岗坐牢": {
        "title": "全英雄体验官",
        "flavor": "五百多场就玩遍 152 位英雄，对「闪光弹」与「基石法师」有着惊人的独家偏爱——不求专精一角，只求把海克斯的快乐体验到极致！",
        "badge": "闪光弹艺术家",
    },
    "白金之星": {
        "title": "疾风爆发法师",
        "flavor": "暗黑元首、凯隐与火男的常驻玩家，偏爱「超坚定风采」与「速度恶魔」，晚间黄金档一登场就是高爆发团战发动机。",
        "badge": "爆发核心",
    },
    "友善的山海": {
        "title": "深渊收割猎手",
        "flavor": "名字里写着友善，掏出的却是 63% 胜率螳螂、莎弥拉与佛耶戈，偏爱「巫妖大脑」与「史上最大雪球」，一年狂揽 20 次五杀，连老鼠单局双五杀都信手拈来。",
        "badge": "五杀收割机",
    },
}

NEW_LCU_FIELDS = (
    "pentaKills",
    "quadraKills",
    "tripleKills",
    "largestKillingSpree",
    "largestCriticalStrike",
    "longestTimeSpentLiving",
    "enemyMissingPings",
    "survivedSingleDigitHpCount",
    "saveAllyFromDeath",
    "dodgeSkillShotsSmallWindow",
    "survivedThreeImmobilizesInFight",
    "outnumberedKills",
    "soloKills",
)


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def is_hextech_match(match: dict[str, Any], rows: list[dict[str, Any]]) -> bool:
    if match.get("outcome") == "remake":
        return False
    if match.get("queueId") == 2400 or match.get("mode") == "海克斯大乱斗":
        return True
    for r in rows:
        if any((a or 0) > 0 for a in (r.get("augments") or [])):
            return True
    return False


def is_core_item(item_name: str) -> bool:
    if not item_name:
        return False
    return not any(kw in item_name for kw in NON_CORE_ITEM_KEYWORDS)


def match_datetime(match: dict[str, Any]) -> dt.datetime | None:
    ts = match.get("gameStartTimestamp")
    if ts:
        return dt.datetime.fromtimestamp(ts / 1000.0, tz=TZ_CN)
    played = match.get("playedOn")
    if played:
        try:
            return dt.datetime.strptime(played, "%Y-%m-%d").replace(tzinfo=TZ_CN)
        except ValueError:
            return None
    return None


def match_duration_sec(match: dict[str, Any]) -> int:
    dur = match.get("gameDuration")
    if isinstance(dur, (int, float)) and dur > 0:
        return int(dur)
    mins = match.get("minutes") or 0
    return int(mins) * 60


CARRY1_GAP_THRESHOLD = 3.8
CARRY2_GAP_THRESHOLD = 3.0
MIN_SCORE_DURATION_SEC = 300


def _sigmoid(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    ez = math.exp(z)
    return ez / (1.0 + ez)


def score_match_rows(all_rows: list[dict[str, Any]]) -> dict[int, list[tuple[dict[str, Any], float, float, float]]]:
    """Compute 3.0-18.0 bounded ZhangMeng-calibrated ARAM score with support/CC balance.

    Uses 10-player match shares (from match-rating-research.md bounded logistic model)
    plus teammate shielding and CC balance so frontliners and enchanters are scored fairly.
    Returns {team_id: [(row, score, team_dmg_share, kp), ...]} sorted descending by score.
    """
    match_dmg = sum(r.get("damage") or 0 for r in all_rows)
    match_deaths = sum(r.get("deaths") or 0 for r in all_rows)
    match_taken = sum(r.get("damageTaken") or 0 for r in all_rows)
    match_heal_shield = sum(
        (r.get("healing") or 0) + (r.get("totalDamageShieldedOnTeammates") or 0)
        for r in all_rows
    )
    match_cc = sum(r.get("timeCCingOthers") or 0 for r in all_rows)

    by_team: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for r in all_rows:
        by_team[r.get("team", 100)].append(r)

    result: dict[int, list[tuple[dict[str, Any], float, float, float]]] = {}
    for tid, trows in by_team.items():
        if len(trows) != 5:
            continue
        team_kills = sum(r.get("kills") or 0 for r in trows)
        team_dmg = sum(r.get("damage") or 0 for r in trows)
        scored = []
        for r in trows:
            k = r.get("kills") or 0
            d = r.get("deaths") or 0
            a = r.get("assists") or 0
            dmg = r.get("damage") or 0
            taken = r.get("damageTaken") or 0
            heal = r.get("healing") or 0
            theal = r.get("teammateHealing") or 0
            shield = r.get("totalDamageShieldedOnTeammates") or 0
            cc = r.get("timeCCingOthers") or 0

            kp = (k + a) / max(team_kills, 1)
            team_dmg_share = dmg / max(team_dmg, 1)
            match_dmg_share = dmg / max(match_dmg, 1)
            death_share = d / max(match_deaths, 1)
            taken_share = taken / max(match_taken, 1)
            heal_shield_share = (heal + shield) / max(match_heal_shield, 1)
            ally_protect = min((theal + shield) / max(team_dmg, 1), 0.35)
            cc_share = cc / max(match_cc, 1)

            z = (
                -4.2184650373
                + 4.1983662148 * kp
                + 12.4990508845 * match_dmg_share
                - 7.5796462337 * death_share
                + 3.7424896775 * taken_share
                + 2.4330521416 * heal_shield_share
                + 1.8 * ally_protect
                + 0.6 * (cc_share - 0.10)
            )
            score = round(3.0 + 15.0 * _sigmoid(z), 1)
            scored.append((r, score, team_dmg_share, kp))
        scored.sort(key=lambda x: (-x[1], -(x[0].get("damage") or 0)))
        result[tid] = scored
    return result


def time_style_from_peak(peak_hour: int) -> str:
    if 0 <= peak_hour <= 5:
        return "深夜修仙党"
    if 6 <= peak_hour <= 11:
        return "晨间早起派"
    if 12 <= peak_hour <= 17:
        return "午后休闲党"
    return "晚间黄金档"


def calc_consec_days(date_strs: set[str]) -> dict[str, Any]:
    if not date_strs:
        return {"count": 0, "start": "", "end": ""}
    days = sorted(dt.date.fromisoformat(s) for s in date_strs)
    best_len = cur_len = 1
    best_start = best_end = cur_start = days[0]
    for i in range(1, len(days)):
        if (days[i] - days[i - 1]).days == 1:
            cur_len += 1
        else:
            if cur_len > best_len:
                best_len, best_start, best_end = cur_len, cur_start, days[i - 1]
            cur_len = 1
            cur_start = days[i]
    if cur_len > best_len:
        best_len, best_start, best_end = cur_len, cur_start, days[-1]
    return {"count": best_len, "start": best_start.isoformat(), "end": best_end.isoformat()}


def calc_heatmap_2026(day_counts: Counter[str]) -> list[int]:
    start = dt.date(2026, 1, 1)
    return [day_counts.get((start + dt.timedelta(days=i)).isoformat(), 0) for i in range(365)]


MATCHES_DIR = ROOT / "snapshots" / "matches"


def load_shared_scoreboards() -> dict[str, list[dict[str, Any]]]:
    shared: dict[str, list[dict[str, Any]]] = {}
    if not MATCHES_DIR.is_dir():
        return shared
    for shard in sorted(MATCHES_DIR.glob("*.json")):
        doc = load_json(shard)
        for mid, rows in (doc.get("scoreboards") or {}).items():
            if isinstance(rows, list) and rows:
                shared[str(mid)] = rows
    return shared


def load_snapshots() -> list[dict[str, Any]]:
    index = load_json(SNAPSHOTS_DIR / "index.json")
    shared_scoreboards = load_shared_scoreboards()
    by_player: dict[str, tuple[int, dict[str, Any]]] = {}
    for entry in index.get("entries", []):
        path = SNAPSHOTS_DIR / entry["file"]
        if not path.exists():
            continue
        blob = load_json(path)
        rec = blob.get("record", {})
        name = rec.get("name") or entry.get("summary", {}).get("name")
        if not name:
            continue
        if shared_scoreboards:
            sbs = rec.setdefault("scoreboards", {})
            for m in rec.get("matches") or []:
                mid = str(m.get("id") or "")
                if mid and not sbs.get(mid) and mid in shared_scoreboards:
                    sbs[mid] = shared_scoreboards[mid]
        saved_at = blob.get("savedAt") or entry.get("summary", {}).get("savedAt") or 0
        if name not in by_player or saved_at > by_player[name][0]:
            by_player[name] = (saved_at, rec)
    # Keep deterministic order: violetad first (host), then alphabetical
    records = [v[1] for _, v in by_player.items()]
    records.sort(key=lambda r: (0 if r["name"] == "violetad" else 1, r["name"]))
    return records


def build_report_data() -> dict[str, Any]:
    portraits: dict[str, str] = load_json(APP_SRC / "components" / "ui" / "champion-portraits.json")
    champ_roles: dict[str, list[str]] = load_json(APP_SRC / "components" / "ui" / "champion-roles.json")
    aug_catalog: dict[str, dict[str, Any]] = load_json(APP_SRC / "features" / "history" / "augment-catalog.json")
    item_catalog: dict[str, Any] = load_json(APP_SRC / "features" / "history" / "item-catalog.json")["items"]

    records = load_snapshots()
    roster_names = [r["name"] for r in records]
    roster_set = set(roster_names)
    puuid_to_name = {
        r["puuid"].strip(): r["name"]
        for r in records
        if isinstance(r.get("puuid"), str) and r["puuid"].strip()
    }
    riot_to_name = {f"{r['name']}#{r['tag']}": r["name"] for r in records}
    # Also allow matching by prefix before #
    for r in records:
        riot_to_name[r["name"]] = r["name"]

    def resolve_member(row_name: str | None, row_puuid: str | None = None) -> str | None:
        if row_puuid:
            hit = puuid_to_name.get(row_puuid.strip())
            if hit:
                return hit
        if not row_name:
            return None
        if row_name in riot_to_name:
            return riot_to_name[row_name]
        base = row_name.split("#")[0]
        return base if base in roster_set else None

    def get_portrait(champ: str) -> str:
        return portraits.get(champ, "")

    SYSTEM_AUGMENT_IDS = {3170, 3171, 3172, 3173, 3176}
    aug_name_to_icon: dict[str, str] = {}
    for entry in aug_catalog.values():
        an = (entry.get("name") or "").strip()
        ic = entry.get("icon") or ""
        if an and ic and an not in aug_name_to_icon:
            aug_name_to_icon[an] = ic

    def get_aug_info(aug_id: int) -> tuple[str, str] | None:
        if not aug_id or aug_id in SYSTEM_AUGMENT_IDS:
            return None
        info = aug_catalog.get(str(aug_id))
        if not info:
            return None
        name = (info.get("name") or "").strip()
        if not name:
            return None
        if info.get("icon"):
            aug_name_to_icon[name] = info["icon"]
        return name, info.get("tier", "银色")

    def get_item_name(item_id: int) -> str | None:
        if not item_id:
            return None
        entry = item_catalog.get(str(item_id))
        return entry[0] if entry else None

    # Deduplicated group-wide match store: match_id -> {match_meta, rows_by_member, all_rows}
    unique_matches: dict[str, dict[str, Any]] = {}
    player_matches: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for rec in records:
        pname = rec["name"]
        scoreboards = rec.get("scoreboards", {})
        seen_ids: set[str] = set()
        for m in rec.get("matches", []):
            mid = str(m["id"])
            if mid in seen_ids:
                continue
            rows = scoreboards.get(mid, [])
            if not is_hextech_match(m, rows):
                continue
            seen_ids.add(mid)

            # Find this player's row in scoreboard
            my_row = None
            for r in rows:
                if resolve_member(r.get("name"), r.get("puuid")) == pname or r.get("focus"):
                    my_row = r
                    break

            player_matches[pname].append({"match": m, "rows": rows, "my_row": my_row})

            if mid not in unique_matches:
                unique_matches[mid] = {"match": m, "rows": rows}
            elif len(rows) == 10 and len(unique_matches[mid]["rows"]) < 10:
                unique_matches[mid]["rows"] = rows
            elif len(rows) == 10 and len(unique_matches[mid]["rows"]) == 10:
                # Merge any newly fetched fields into existing rows
                existing_by_slot = {r.get("slot"): r for r in unique_matches[mid]["rows"]}
                for r in rows:
                    ex = existing_by_slot.get(r.get("slot"))
                    if ex and ex.get("team") == r.get("team") and ex.get("champion") == r.get("champion"):
                        for k_f, v_f in r.items():
                            if k_f != "focus" and ex.get(k_f) is None and v_f is not None:
                                ex[k_f] = v_f

    # Cross-snapshot recovery: backfill any Hextech match from unique_matches
    # where a roster member participated (matched by puuid or Name#Tag) but their
    # own snapshot missed it due to SGP history limits.
    player_seen_ids: dict[str, set[str]] = {
        pname: {str(item["match"]["id"]) for item in mlist}
        for pname, mlist in player_matches.items()
    }
    for mid, bundle in unique_matches.items():
        m = bundle["match"]
        rows = bundle["rows"]
        for r in rows:
            mem = resolve_member(r.get("name"), r.get("puuid"))
            if not mem or mid in player_seen_ids[mem]:
                continue
            player_seen_ids[mem].add(mid)
            synth_match = {
                **m,
                "champion": r.get("champion") or m.get("champion"),
                "kills": r.get("kills") or 0,
                "deaths": r.get("deaths") or 0,
                "assists": r.get("assists") or 0,
                "outcome": "win" if r.get("won") else "loss",
            }
            player_matches[mem].append({"match": synth_match, "rows": rows, "my_row": r})

    # Refresh each player's rows reference to the most complete merged rows from unique_matches
    for pname, mlist in player_matches.items():
        for item in mlist:
            mid = str(item["match"]["id"])
            merged_rows = unique_matches.get(mid, {}).get("rows")
            if merged_rows:
                item["rows"] = merged_rows
                for r in merged_rows:
                    if resolve_member(r.get("name"), r.get("puuid")) == pname:
                        item["my_row"] = r
                        break
        mlist.sort(key=lambda x: (x["match"].get("gameStartTimestamp") or 0, x["match"].get("playedOn") or "", str(x["match"]["id"])))

    # Global augment & item frequencies for signature ratio computation
    global_aug_counts: Counter[str] = Counter()
    global_aug_total = 0
    global_item_counts: Counter[str] = Counter()
    global_item_total = 0

    for pname, mlist in player_matches.items():
        for item in mlist:
            row = item["my_row"]
            if not row:
                continue
            for aid in row.get("augments") or []:
                info = get_aug_info(aid)
                if info:
                    global_aug_counts[info[0]] += 1
                    global_aug_total += 1
            seen_items_game: set[str] = set()
            for iid in row.get("items") or []:
                iname = get_item_name(iid)
                if iname and is_core_item(iname) and iname not in seen_items_game:
                    seen_items_game.add(iname)
                    global_item_counts[iname] += 1
                    global_item_total += 1

    # Group-level aggregations over unique matches
    group_hourly = [0] * 24
    hours_by_day = defaultdict(lambda: [0] * 24)
    day_players: dict[str, set[str]] = defaultdict(set)
    day_games: Counter[str] = Counter()
    squad_stats: dict[tuple[str, ...], dict[str, Any]] = defaultdict(
        lambda: {"games": 0, "wins": 0, "sec": 0}
    )
    pair_stats: dict[tuple[str, str], dict[str, Any]] = {}

    def get_pair(a: str, b: str) -> tuple[dict[str, Any], bool]:
        if a < b:
            key, flipped = (a, b), False
        else:
            key, flipped = (b, a), True
        if key not in pair_stats:
            pair_stats[key] = {
                "a": key[0],
                "b": key[1],
                "sameGames": 0,
                "sameWins": 0,
                "sameSec": 0,
                "oppGames": 0,
                "aWinsVsB": 0,
                "bWinsVsA": 0,
                "carry2Games": 0,
                "carry2Wins": 0,
                "latestNight": None,
                "duoChamps": defaultdict(lambda: [0, 0]),  # (champA, champB) -> [games, wins]
            }
        return pair_stats[key], flipped

    group_party_games = 0
    five_stack_games = 0
    group_total_augments = 0
    group_prismatic_augments = 0
    group_tier_counts = {"彩色": 0, "金色": 0, "银色": 0}
    group_aug_counter: Counter[tuple[str, str]] = Counter()
    group_aug_wins: Counter[tuple[str, str]] = Counter()
    group_aug_combos: Counter[tuple[str, str]] = Counter()
    group_aug_combo_wins: Counter[tuple[str, str]] = Counter()
    group_aug_tier_map: dict[str, str] = {}
    group_dow_games = [0] * 7
    group_fastest_turret: dict[str, Any] | None = None
    group_total_sec = 0
    group_champs_seen: set[str] = set()
    new_fields_ready = False

    civil_games = 0
    civil_records = defaultdict(lambda: {"games": 0, "wins": 0})

    # Pre-score every unique match once so carry1/carry2/SVP are consistent
    match_scores: dict[str, dict[int, list[tuple[dict[str, Any], float, float, float]]]] = {}

    for mid, bundle in unique_matches.items():
        m = bundle["match"]
        rows = bundle["rows"]
        dur_sec = match_duration_sec(m)
        dtime = match_datetime(m)
        played_on = dtime.strftime("%Y-%m-%d") if dtime else (m.get("playedOn") or "")

        if dtime:
            group_hourly[dtime.hour] += 1
            hours_by_day[played_on][dtime.hour] += 1
            group_dow_games[dtime.weekday()] += 1
        if played_on:
            day_games[played_on] += 1

        # Group members present by team
        team_members: dict[int, list[tuple[str, dict[str, Any]]]] = defaultdict(list)
        for r in rows:
            if not new_fields_ready and any(r.get(f) is not None for f in NEW_LCU_FIELDS):
                new_fields_ready = True
            mem = resolve_member(r.get("name"), r.get("puuid"))
            if mem:
                team_members[r.get("team", 100)].append((mem, r))
                if played_on:
                    day_players[played_on].add(mem)
                group_total_sec += dur_sec
                if r.get("champion"):
                    group_champs_seen.add(r["champion"])
                row_augs_clean: list[str] = []
                r_won = int(bool(r.get("won")))
                for aid in r.get("augments") or []:
                    info = get_aug_info(aid)
                    if info:
                        group_total_augments += 1
                        if info[1] == "彩色":
                            group_prismatic_augments += 1
                        if info[1] in group_tier_counts:
                            group_tier_counts[info[1]] += 1
                        group_aug_counter[info] += 1
                        group_aug_wins[info] += r_won
                        group_aug_tier_map[info[0]] = info[1]
                        if info[0] not in row_augs_clean:
                            row_augs_clean.append(info[0])
                row_augs_clean.sort()
                for ai in range(len(row_augs_clean)):
                    for aj in range(ai + 1, len(row_augs_clean)):
                        ck = (row_augs_clean[ai], row_augs_clean[aj])
                        group_aug_combos[ck] += 1
                        group_aug_combo_wins[ck] += r_won

        ft_sec = m.get("firstTurretKilledTime")
        if isinstance(ft_sec, (int, float)) and ft_sec >= 30:
            ft_i = int(round(ft_sec))
            if group_fastest_turret is None or ft_i < group_fastest_turret["sec"]:
                all_mems = sorted({mem for members in team_members.values() for mem, _ in members})
                group_fastest_turret = {
                    "sec": ft_i,
                    "text": f"{ft_i // 60}分{ft_i % 60:02d}秒",
                    "date": played_on,
                    "players": all_mems,
                }

        # Score both teams if full 10-player scoreboard (skip <5m remakes)
        team_scored_map: dict[int, list[tuple[dict[str, Any], float, float, float]]] = {}
        if len(rows) == 10 and dur_sec >= MIN_SCORE_DURATION_SEC:
            team_scored_map = score_match_rows(rows)
        match_scores[mid] = team_scored_map

        # Party / squad stats
        any_party = False
        any_five = False
        for tid, members in team_members.items():
            if len(members) >= 2:
                any_party = True
                if len(members) == 5:
                    any_five = True
                if len(members) >= 3:
                    key = tuple(sorted(mem for mem, _ in members))
                    won = bool(members[0][1].get("won"))
                    squad_stats[key]["games"] += 1
                    squad_stats[key]["wins"] += int(won)
                    squad_stats[key]["sec"] += dur_sec

                # Check carry2 pair
                carry2_pair: set[str] | None = None
                ts = team_scored_map.get(tid)
                if ts and len(ts) == 5:
                    gap12 = ts[0][1] - ts[1][1]
                    gap23 = ts[1][1] - ts[2][1]
                    if gap12 < CARRY1_GAP_THRESHOLD and gap23 >= CARRY2_GAP_THRESHOLD:
                        m1 = resolve_member(ts[0][0].get("name"))
                        m2 = resolve_member(ts[1][0].get("name"))
                        if m1 and m2:
                            carry2_pair = {m1, m2}

                # Pairwise same-team stats
                for i in range(len(members)):
                    for j in range(i + 1, len(members)):
                        m1, r1 = members[i]
                        m2, r2 = members[j]
                        ps, flipped = get_pair(m1, m2)
                        ra, rb = (r2, r1) if flipped else (r1, r2)
                        won = bool(ra.get("won"))
                        ps["sameGames"] += 1
                        ps["sameWins"] += int(won)
                        ps["sameSec"] += dur_sec
                        if carry2_pair and {m1, m2} == carry2_pair:
                            ps["carry2Games"] += 1
                            ps["carry2Wins"] += int(won)
                        ca, cb = ra.get("champion") or "", rb.get("champion") or ""
                        if ca and cb:
                            ps["duoChamps"][(ca, cb)][0] += 1
                            ps["duoChamps"][(ca, cb)][1] += int(won)
                        if dtime and 0 <= dtime.hour < 6:
                            score_min = dtime.hour * 60 + dtime.minute
                            prev = ps["latestNight"]
                            if prev is None or score_min > prev["score"]:
                                ps["latestNight"] = {
                                    "score": score_min,
                                    "time": dtime.strftime("%H:%M"),
                                    "date": played_on,
                                    "champA": ca,
                                    "portraitA": get_portrait(ca),
                                    "kdaA": f"{ra.get('kills',0)}/{ra.get('deaths',0)}/{ra.get('assists',0)}",
                                    "champB": cb,
                                    "portraitB": get_portrait(cb),
                                    "kdaB": f"{rb.get('kills',0)}/{rb.get('deaths',0)}/{rb.get('assists',0)}",
                                }

        if any_party:
            group_party_games += 1
        if any_five:
            five_stack_games += 1

        # Pairwise opposite-team (civil war!) stats
        tids = list(team_members.keys())
        if len(tids) == 2:
            civil_games += 1
            for members in team_members.values():
                for member, row in members:
                    civil_records[member]["games"] += 1
                    civil_records[member]["wins"] += int(bool(row.get("won")))
            for m1, r1 in team_members[tids[0]]:
                for m2, r2 in team_members[tids[1]]:
                    ps, flipped = get_pair(m1, m2)
                    ra = r2 if flipped else r1
                    ps["oppGames"] += 1
                    if ra.get("won"):
                        ps["aWinsVsB"] += 1
                    else:
                        ps["bWinsVsA"] += 1

    # Busiest day
    busiest_date = max(
        day_players.keys(),
        key=lambda d: (len(day_players[d]), day_games[d], d),
    ) if day_players else ""
    busiest_day = {
        "date": busiest_date,
        "playerCount": len(day_players[busiest_date]) if busiest_date else 0,
        "players": sorted(day_players[busiest_date]) if busiest_date else [],
        "games": day_games[busiest_date] if busiest_date else 0,
        "hourly": hours_by_day[busiest_date],
    }

    # Build per-player stats
    players_out = []
    group_total_damage = 0
    group_total_heal = 0
    group_total_shield = 0
    group_dmg100k = 0
    group_k20 = 0
    group_a30 = 0
    group_pris3 = 0
    group_svp_total = 0
    group_carry1_total = 0
    group_carry2_total = 0
    group_snowballs = 0
    group_dodged = 0
    group_cc_sec = 0
    all_group_svps: list[dict[str, Any]] = []
    all_group_pentas: list[dict[str, Any]] = []
    all_group_deaths: list[dict[str, Any]] = []
    all_group_fast_losses: list[dict[str, Any]] = []
    all_group_dmg_throws: list[dict[str, Any]] = []
    all_group_blackholes: list[dict[str, Any]] = []

    for rec in records:
        pname = rec["name"]
        ptag = rec.get("tag", "")
        mlist = player_matches[pname]
        # Sort chronologically for streak calculations
        mlist.sort(key=lambda x: (x["match"].get("gameStartTimestamp") or 0, str(x["match"]["id"])))

        games = len(mlist)
        wins = 0
        losses = 0
        total_sec = 0
        season = {key: Counter() for key in ("all", "wins", "losses")}
        total_k = total_d = total_a = 0
        total_dmg = total_taken = total_heal = total_shield = total_mitigated = total_gold = 0
        champs_counter: Counter[str] = Counter()
        champ_wins: Counter[str] = Counter()
        champ_kda: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0])
        nemesis_games: Counter[str] = Counter()
        nemesis_wins: Counter[str] = Counter()
        role_weights: Counter[str] = Counter()

        hourly = [0] * 24
        monthly_counts: Counter[str] = Counter()
        day_counts: Counter[str] = Counter()
        day_wins: Counter[str] = Counter()

        aug_counts: Counter[str] = Counter()
        aug_wins: Counter[str] = Counter()
        aug_tier: dict[str, str] = {}
        tier_counts = {"彩色": 0, "金色": 0, "银色": 0}
        gamble_picks = 0

        item_counts: Counter[str] = Counter()
        item_wins: Counter[str] = Counter()

        best_peak_game = None
        dmg_throw_game = None
        twenty_kill_games = twenty_kill_losses = 0
        latest_night = None
        longest_game = None
        fastest_win = None
        fastest_loss = None
        most_deaths_game = None
        zero_kill_win = None

        cur_streak = 0
        cur_streak_start = ""
        max_streak = {"count": 0, "start": "", "end": ""}
        cur_lose = 0
        cur_lose_start = ""
        max_lose_streak = {"count": 0, "start": "", "end": ""}

        dmg100k = k20 = a30 = pris3 = 0

        # Hidden LCU details
        hd_valid = 0
        hd_snowballs = hd_ss_hit = hd_ss_dodged = hd_cc_sec = hd_turret_dmg = hd_dead_sec = 0
        best_snowball = None
        best_dodge = None
        stealth_wins = 0
        best_stealth_win = None

        # 13+20 new LCU fields
        epic_valid = 0
        pentas = quadras = triples = 0
        max_spree = 0
        max_crit = 0
        longest_living = 0
        missing_pings = 0
        single_digit_hp = 0
        save_ally = 0
        small_window_dodge = 0
        survived_3cc = 0
        outnumbered_kills = 0
        solo_kills = 0
        total_ability_uses = 0
        max_ability_uses = 0
        flash_multikills = 0
        knock_into_team = 0
        turret_kills = 0
        flawless_aces = 0
        first_bloods = 0
        took_large_dmg_survived = 0
        best_crit_game = None
        best_living_game = None

        # New micro / ping / keycap / behavior accumulators
        ping_valid = 0
        pings_all_in = pings_assist = pings_back = pings_omw = 0
        spell_valid = 0
        spell_casts = [0, 0, 0, 0]  # Q, W, E, R
        open_nexus_comebacks = 0
        own_turret_kills = 0
        total_minions = 0
        total_gold_spent = 0
        gold_spent_games = 0
        best_fast_turret = None
        dow_counts = [0] * 7
        dow_wins = [0] * 7
        patch_games: Counter[str] = Counter()
        patch_wins: Counter[str] = Counter()
        player_aug_combos: Counter[tuple[str, str]] = Counter()
        player_aug_combo_wins: Counter[tuple[str, str]] = Counter()
        chron_entries: list[tuple[int, int, bool, str, int, int]] = []  # (ts_ms, dur_sec, won, date, hour, party_size)

        # SVP & Carry stats
        svp_count = carry1_win = carry1_loss = carry2_win = carry2_loss = 0
        best_svp = None
        player_svp_list: list[dict[str, Any]] = []
        best_carry1_win = None
        best_carry1_loss = None
        player_carry1_list: list[dict[str, Any]] = []
        player_penta_games: list[dict[str, Any]] = []
        player_deaths_list: list[dict[str, Any]] = []
        carry2_partners: dict[str, list[int]] = defaultdict(lambda: [0, 0])  # [w, l]

        # Highlights
        best_kills_g = None
        best_dmg_g = None
        best_taken_g = None
        best_assists_g = None

        # Buddies & party distribution
        buddy_stats: dict[str, list[Any]] = defaultdict(lambda: [0, 0, 0])  # [games, wins, sec]
        party_dist = {"solo": 0, "small": 0, "big": 0}

        dates_seen: list[str] = []

        for item in mlist:
            m = item["match"]
            mid = str(m["id"])
            rows = item["rows"]
            row = item["my_row"]
            won = (m.get("outcome") == "win") or (bool(row.get("won")) if row else False)
            wins += int(won)
            losses += int(not won)

            dur_sec = match_duration_sec(m)
            total_sec += dur_sec
            dtime = match_datetime(m)
            played_on = dtime.strftime("%Y-%m-%d") if dtime else (m.get("playedOn") or "")
            if played_on:
                dates_seen.append(played_on)
                day_counts[played_on] += 1
                day_wins[played_on] += int(won)
                monthly_counts[played_on[:7]] += 1
            if dtime:
                hourly[dtime.hour] += 1
                dow_counts[dtime.weekday()] += 1
                dow_wins[dtime.weekday()] += int(won)
            gv = (m.get("gameVersion") or "").split(".")
            if len(gv) >= 2 and gv[0].isdigit() and gv[1].isdigit():
                pkey = f"{gv[0]}.{gv[1]}"
                patch_games[pkey] += 1
                patch_wins[pkey] += int(won)

            # Win & Lose streaks
            if won:
                if cur_streak == 0:
                    cur_streak_start = played_on
                cur_streak += 1
                if cur_streak > max_streak["count"]:
                    max_streak = {"count": cur_streak, "start": cur_streak_start, "end": played_on}
                cur_lose = 0
            else:
                cur_streak = 0
                if cur_lose == 0:
                    cur_lose_start = played_on
                cur_lose += 1
                if cur_lose > max_lose_streak["count"]:
                    max_lose_streak = {"count": cur_lose, "start": cur_lose_start, "end": played_on}

            champ = (row.get("champion") if row else None) or m.get("champion") or ""
            k = (row.get("kills") if row else m.get("kills")) or 0
            d = (row.get("deaths") if row else m.get("deaths")) or 0
            a = (row.get("assists") if row else m.get("assists")) or 0
            kda_str = f"{k}/{d}/{a}"
            total_k += k
            total_d += d
            total_a += a
            splits = (season["all"], season["wins" if won else "losses"])
            for stats in splits:
                stats.update(games=1, kills=k, deaths=d, assists=a)
                if dur_sec > 0:
                    stats.update(seconds=dur_sec, timed=1)
                if row:
                    for field in ("damage", "damageTaken", "gold"):
                        if row.get(field) is not None:
                            stats[field] += row[field]
                            stats[field + "Games"] += 1

            if champ:
                champs_counter[champ] += 1
                champ_wins[champ] += int(won)
                champ_kda[champ][0] += k
                champ_kda[champ][1] += d
                champ_kda[champ][2] += a
                port = get_portrait(champ)
                roles = champ_roles.get(port, [])
                for rl in roles:
                    role_weights[rl] += 1.0 / len(roles)

            if k >= 20:
                k20 += 1
            if a >= 30:
                a30 += 1

            # Teammates & opponents from scoreboard
            my_team = row.get("team", 100) if row else 100
            teammate_names = []
            if rows:
                for r in rows:
                    if r is row:
                        continue
                    if r.get("team") == my_team:
                        mem = resolve_member(r.get("name"))
                        if mem and mem != pname:
                            teammate_names.append(mem)
                            buddy_stats[mem][0] += 1
                            buddy_stats[mem][1] += int(won)
                            buddy_stats[mem][2] += dur_sec
                    else:
                        ochamp = r.get("champion")
                        if ochamp:
                            nemesis_games[ochamp] += 1
                            nemesis_wins[ochamp] += int(won)

            party_size = 1 + len(teammate_names)
            if party_size == 1:
                party_dist["solo"] += 1
            elif party_size <= 3:
                party_dist["small"] += 1
            else:
                party_dist["big"] += 1

            ts_ms = int(m.get("gameStartTimestamp") or 0)
            chron_entries.append((ts_ms, dur_sec, won, played_on, dtime.hour if dtime else -1, party_size))

            ft_sec = m.get("firstTurretKilledTime")
            if won and isinstance(ft_sec, (int, float)) and ft_sec >= 30:
                ft_i = int(round(ft_sec))
                if best_fast_turret is None or ft_i < best_fast_turret["sec"]:
                    best_fast_turret = {
                        "sec": ft_i,
                        "text": f"{ft_i // 60}分{ft_i % 60:02d}秒",
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "date": played_on,
                    }

            # Longest & fastest
            if longest_game is None or dur_sec > longest_game["sec"]:
                longest_game = {
                    "sec": dur_sec,
                    "minutes": dur_sec // 60,
                    "seconds": dur_sec % 60,
                    "champion": champ,
                    "portrait": get_portrait(champ),
                    "date": played_on,
                    "kda": kda_str,
                }
            if won and dur_sec >= 360:
                if fastest_win is None or dur_sec < fastest_win["sec"]:
                    fastest_win = {
                        "sec": dur_sec,
                        "text": f"{dur_sec // 60}分{dur_sec % 60:02d}秒",
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "kda": kda_str,
                        "date": played_on,
                    }
            if (not won) and dur_sec >= 360:
                if fastest_loss is None or dur_sec < fastest_loss["sec"]:
                    fastest_loss = {
                        "sec": dur_sec,
                        "text": f"{dur_sec // 60}分{dur_sec % 60:02d}秒",
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "kda": kda_str,
                        "date": played_on,
                        "teammates": sorted(teammate_names),
                    }
            if most_deaths_game is None or d > most_deaths_game["deaths"]:
                most_deaths_game = {
                    "deaths": d,
                    "champion": champ,
                    "portrait": get_portrait(champ),
                    "kda": kda_str,
                    "date": played_on,
                    "won": won,
                    "minutes": dur_sec // 60,
                    "teammates": sorted(teammate_names),
                }
            if d >= 16:
                player_deaths_list.append({
                    "deaths": d,
                    "champion": champ,
                    "portrait": get_portrait(champ),
                    "kda": kda_str,
                    "date": played_on,
                    "won": won,
                    "minutes": dur_sec // 60,
                    "teammates": sorted(teammate_names),
                })

            if dtime and 0 <= dtime.hour < 6:
                score_min = dtime.hour * 60 + dtime.minute
                if latest_night is None or score_min > latest_night["score"]:
                    latest_night = {
                        "score": score_min,
                        "time": dtime.strftime("%H:%M"),
                        "date": played_on,
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "kda": kda_str,
                        "teammates": sorted(teammate_names),
                    }

            if not row:
                continue

            dmg = row.get("damage") or 0
            taken = row.get("damageTaken") or 0
            t_heal = row.get("teammateHealing") or 0
            t_shield = row.get("totalDamageShieldedOnTeammates") or 0
            mitigated = row.get("damageSelfMitigated") or 0
            gold = row.get("gold") or 0

            total_dmg += dmg
            total_taken += taken
            total_heal += t_heal
            total_shield += t_shield
            total_mitigated += mitigated
            total_gold += gold
            total_minions += int(row.get("minions") or 0)
            gs_val = row.get("goldSpent")
            if gs_val is not None:
                total_gold_spent += int(gs_val)
                gold_spent_games += 1

            if dmg >= 100_000:
                dmg100k += 1

            # Highlights
            hl_base = {
                "champion": champ,
                "portrait": get_portrait(champ),
                "kda": kda_str,
                "date": played_on,
                "won": won,
                "minutes": dur_sec // 60,
                "teammates": sorted(teammate_names),
            }
            if best_kills_g is None or k > best_kills_g["value"]:
                best_kills_g = {**hl_base, "tag": "最高单场击杀", "icon": "sword", "metric": f"{k} 杀", "value": k}
            if best_dmg_g is None or dmg > best_dmg_g["value"]:
                best_dmg_g = {**hl_base, "tag": "最高单场输出", "icon": "flame", "metric": f"{dmg:,}", "value": dmg}
            if best_taken_g is None or taken > best_taken_g["value"]:
                best_taken_g = {**hl_base, "tag": "最高单场承伤", "icon": "shield", "metric": f"{taken:,}", "value": taken,
                                "mitigated": row.get("damageSelfMitigated")}
            if best_assists_g is None or a > best_assists_g["value"]:
                best_assists_g = {**hl_base, "tag": "最高单场助攻", "icon": "spark", "metric": f"{a} 助", "value": a}

            # Augments
            game_augs = []
            pris_in_game = 0
            for aid in row.get("augments") or []:
                info = get_aug_info(aid)
                if info:
                    aname, atier = info
                    aug_counts[aname] += 1
                    aug_wins[aname] += int(won)
                    aug_tier[aname] = atier
                    if atier in tier_counts:
                        tier_counts[atier] += 1
                    if atier == "彩色":
                        pris_in_game += 1
                    if any(kw in aname for kw in GAMBLE_KEYWORDS):
                        gamble_picks += 1
                    game_augs.append({"name": aname, "tier": atier})

            if pris_in_game >= 3:
                pris3 += 1
            uniq_g_augs = sorted({g["name"] for g in game_augs})
            for ai in range(len(uniq_g_augs)):
                for aj in range(ai + 1, len(uniq_g_augs)):
                    ck = (uniq_g_augs[ai], uniq_g_augs[aj])
                    player_aug_combos[ck] += 1
                    player_aug_combo_wins[ck] += int(won)
            if k >= 20:
                twenty_kill_games += 1
                twenty_kill_losses += int(not won)
            if (not won) and (dmg >= 60_000 or k >= 18):
                tcand = (dmg, k)
                if dmg_throw_game is None or tcand > dmg_throw_game["_rank"]:
                    dmg_throw_game = {
                        "_rank": tcand,
                        "kills": k,
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "kda": kda_str,
                        "damage": dmg,
                        "date": played_on,
                        "augments": game_augs,
                        "teammates": sorted(teammate_names),
                    }
            if won and k == 0 and dur_sec >= 360:
                zcand = (a, dmg)
                if zero_kill_win is None or zcand < zero_kill_win["_rank"]:
                    zero_kill_win = {
                        "_rank": zcand,
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "kda": kda_str,
                        "damage": dmg,
                        "date": played_on,
                    }

            # Core Items
            seen_items_this: set[str] = set()
            for iid in row.get("items") or []:
                iname = get_item_name(iid)
                if iname and is_core_item(iname) and iname not in seen_items_this:
                    seen_items_this.add(iname)
                    item_counts[iname] += 1
                    item_wins[iname] += int(won)

            # Hidden LCU fields
            sb_hit = row.get("snowballsHit")
            ss_hit = row.get("skillshotsHit")
            ss_dodged = row.get("skillshotsDodged")
            cc_sec = row.get("timeCCingOthers")
            turret_dmg = row.get("damageDealtToTurrets")
            dead_sec = row.get("totalTimeSpentDead")
            if any(v is not None for v in (sb_hit, ss_hit, ss_dodged, cc_sec, turret_dmg, dead_sec)):
                hd_valid += 1
                sb_v = int(sb_hit or 0)
                sh_v = int(ss_hit or 0)
                sd_v = int(ss_dodged or 0)
                hd_snowballs += sb_v
                hd_ss_hit += sh_v
                hd_ss_dodged += sd_v
                hd_cc_sec += int(cc_sec or 0)
                hd_turret_dmg += int(turret_dmg or 0)
                hd_dead_sec += int(dead_sec or 0)
                if sb_v > 0 and (best_snowball is None or sb_v > best_snowball["val"]):
                    best_snowball = {"val": sb_v, "champion": champ, "date": played_on}
                if sd_v > 0 and (best_dodge is None or sd_v > best_dodge["val"]):
                    best_dodge = {"val": sd_v, "champion": champ, "date": played_on}

            # 13 new LCU fields (auto-detected)
            if any(row.get(f) is not None for f in NEW_LCU_FIELDS):
                epic_valid += 1
                pk = int(row.get("pentaKills") or 0)
                qk = int(row.get("quadraKills") or 0)
                tk = int(row.get("tripleKills") or 0)
                pentas += pk
                quadras += qk
                triples += tk
                if pk > 0:
                    penta_obj = {
                        "player": pname,
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "kda": kda_str,
                        "kills": k,
                        "damage": dmg,
                        "date": played_on,
                        "count": pk,
                        "won": won,
                        "teammates": sorted(teammate_names),
                    }
                    all_group_pentas.append(penta_obj)
                    player_penta_games.append(penta_obj)
                sp = int(row.get("largestKillingSpree") or 0)
                if sp > max_spree:
                    max_spree = sp
                cr = int(row.get("largestCriticalStrike") or 0)
                if cr > max_crit:
                    max_crit = cr
                    best_crit_game = {"val": cr, "champion": champ, "portrait": get_portrait(champ), "date": played_on}
                lv = int(row.get("longestTimeSpentLiving") or 0)
                if lv > longest_living:
                    longest_living = lv
                    best_living_game = {"val": lv, "champion": champ, "portrait": get_portrait(champ), "date": played_on}
                missing_pings += int(row.get("enemyMissingPings") or 0)
                single_digit_hp += int(row.get("survivedSingleDigitHpCount") or 0)
                save_ally += int(row.get("saveAllyFromDeath") or 0)
                small_window_dodge += int(row.get("dodgeSkillShotsSmallWindow") or 0)
                survived_3cc += int(row.get("survivedThreeImmobilizesInFight") or 0)
                outnumbered_kills += int(row.get("outnumberedKills") or 0)
                solo_kills += int(row.get("soloKills") or 0)
                ab_u = int(row.get("abilityUses") or 0)
                total_ability_uses += ab_u
                if ab_u > max_ability_uses:
                    max_ability_uses = ab_u
                flash_multikills += int(row.get("multikillsAfterAggressiveFlash") or 0)
                knock_into_team += int(row.get("knockEnemyIntoTeamAndKill") or 0)
                turret_kills += int(row.get("killsNearEnemyTurret") or 0)
                own_turret_kills += int(row.get("killsUnderOwnTurret") or 0)
                flawless_aces += int(row.get("flawlessAces") or 0)
                first_bloods += 1 if row.get("firstBloodKill") else 0
                took_large_dmg_survived += int(row.get("tookLargeDamageSurvived") or 0)
                if row.get("hadOpenNexus"):
                    open_nexus_comebacks += 1
                if any(row.get(pf) is not None for pf in ("enemyMissingPings", "onMyWayPings", "assistMePings", "getBackPings", "allInPings")):
                    ping_valid += 1
                    pings_all_in += int(row.get("allInPings") or 0)
                    pings_assist += int(row.get("assistMePings") or 0)
                    pings_back += int(row.get("getBackPings") or 0)
                    pings_omw += int(row.get("onMyWayPings") or 0)
                if any(row.get(sf) is not None for sf in ("spell1Casts", "spell2Casts", "spell3Casts", "spell4Casts")):
                    spell_valid += 1
                    spell_casts[0] += int(row.get("spell1Casts") or 0)
                    spell_casts[1] += int(row.get("spell2Casts") or 0)
                    spell_casts[2] += int(row.get("spell3Casts") or 0)
                    spell_casts[3] += int(row.get("spell4Casts") or 0)

            # SVP / Carry1 / Carry2 / Stealth win
            t_scored = match_scores.get(mid, {}).get(my_team)
            if t_scored and len(t_scored) == 5:
                my_idx = None
                for idx, (sr, sc, dsh, kp_v) in enumerate(t_scored):
                    sr_name = sr.get("name")
                    if (
                        (sr_name and sr_name == row.get("name"))
                        or resolve_member(sr_name) == pname
                        or (
                            not sr_name
                            and sr.get("champion") == champ
                            and sr.get("kills") == k
                            and sr.get("deaths") == d
                            and sr.get("assists") == a
                        )
                    ):
                        my_idx = idx
                        my_score, my_dsh, my_kp = sc, dsh, kp_v
                        break
                if my_idx is not None:
                    for stats in splits:
                        stats.update(scored=1, participation=my_kp, damageShare=my_dsh)
                    # Stealth win: won with <= 45% KP and <= 14% team damage
                    if won and my_kp <= 0.45 and my_dsh <= 0.14:
                        stealth_wins += 1
                        stealth_rank = (my_kp, my_dsh)
                        if best_stealth_win is None or stealth_rank < best_stealth_win["_rank"]:
                            best_stealth_win = {
                                "_rank": stealth_rank,
                                "champion": champ,
                                "portrait": get_portrait(champ),
                                "kda": kda_str,
                                "kp": round(my_kp * 100),
                                "dmgShare": round(my_dsh * 100, 1),
                                "date": played_on,
                            }

                    gap12 = round(t_scored[0][1] - t_scored[1][1], 1)
                    gap23 = round(t_scored[1][1] - t_scored[2][1], 1)
                    is_1v9 = my_idx == 0 and gap12 >= CARRY1_GAP_THRESHOLD
                    is_2v8 = my_idx in (0, 1) and gap12 < CARRY1_GAP_THRESHOLD and gap23 >= CARRY2_GAP_THRESHOLD

                    entry_obj = {
                        "score": my_score,
                        "dmgShare": round(my_dsh * 100, 1),
                        "kp": round(my_kp * 100),
                        "damage": dmg,
                        "champion": champ,
                        "portrait": get_portrait(champ),
                        "kda": kda_str,
                        "date": played_on,
                        "won": won,
                        "augments": [g["name"] for g in game_augs],
                        "leadGap": gap12 if my_idx == 0 else gap23,
                    }

                    if won and my_idx == 0:
                        pcand = (my_score, dmg, k + a)
                        if best_peak_game is None or pcand > best_peak_game["_rank"]:
                            best_peak_game = {
                                "_rank": pcand,
                                "score": my_score,
                                "dmgShare": round(my_dsh * 100, 1),
                                "kp": round(my_kp * 100),
                                "champion": champ,
                                "portrait": get_portrait(champ),
                                "kda": kda_str,
                                "damage": dmg,
                                "date": played_on,
                                "augments": game_augs,
                                "teammates": sorted(teammate_names),
                            }

                    if not won and my_idx == 0:
                        svp_count += 1
                        player_svp_list.append(entry_obj)
                        if best_svp is None or my_score > best_svp["score"]:
                            best_svp = entry_obj
                        all_group_svps.append({
                            "player": pname,
                            "score": my_score,
                            "kills": k,
                            "dmg": dmg,
                            "dmgShare": round(my_dsh * 100, 1),
                            "kp": round(my_kp * 100),
                            "champion": champ,
                            "portrait": get_portrait(champ),
                            "kda": kda_str,
                            "date": played_on,
                            "is1v9": is_1v9,
                        })

                    if is_1v9:
                        player_carry1_list.append(entry_obj)
                        if won:
                            carry1_win += 1
                            if best_carry1_win is None or my_score > best_carry1_win["score"]:
                                best_carry1_win = entry_obj
                        else:
                            carry1_loss += 1
                            if best_carry1_loss is None or my_score > best_carry1_loss["score"]:
                                best_carry1_loss = entry_obj

                    if is_2v8:
                        if won:
                            carry2_win += 1
                        else:
                            carry2_loss += 1
                        partner_row = t_scored[1 - my_idx][0]
                        partner_mem = resolve_member(partner_row.get("name"))
                        if partner_mem and partner_mem != pname:
                            carry2_partners[partner_mem][0 if won else 1] += 1

        # Strip internal _rank keys
        if best_peak_game:
            best_peak_game.pop("_rank", None)
        if dmg_throw_game:
            dmg_throw_game.pop("_rank", None)
        if zero_kill_win:
            zero_kill_win.pop("_rank", None)
        if best_stealth_win:
            best_stealth_win.pop("_rank", None)

        # Accumulate group totals
        group_total_damage += total_dmg
        group_total_heal += total_heal
        group_total_shield += total_shield
        group_dmg100k += dmg100k
        group_k20 += k20
        group_a30 += a30
        group_pris3 += pris3
        group_svp_total += svp_count
        group_carry1_total += carry1_win + carry1_loss
        group_carry2_total += carry2_win + carry2_loss
        group_snowballs += hd_snowballs
        group_dodged += hd_ss_dodged
        group_cc_sec += hd_cc_sec

        # Derived player summaries
        hours = round(total_sec / 3600.0, 1)
        peak_hour = max(range(24), key=lambda h: hourly[h])
        time_style = time_style_from_peak(peak_hour)
        date_range = f"{min(dates_seen)} ~ {max(dates_seen)}" if dates_seen else ""
        top_day_date = max(day_counts.keys(), key=lambda d: (day_counts[d], day_wins[d])) if day_counts else ""
        top_day = {"date": top_day_date, "games": day_counts[top_day_date], "wins": day_wins[top_day_date]}

        top_champs = [
            {
                "name": c,
                "portrait": get_portrait(c),
                "games": cnt,
                "winRate": round(champ_wins[c] / cnt * 100, 1),
                "kda": f"{champ_kda[c][0]/cnt:.1f}/{champ_kda[c][1]/cnt:.1f}/{champ_kda[c][2]/cnt:.1f}",
            }
            for c, cnt in champs_counter.most_common(5)
        ]

        ace_candidates = [
            (c, cnt, champ_wins[c], champ_wins[c] / cnt * 100)
            for c, cnt in champs_counter.items()
            if cnt >= 10
        ]
        ace_candidates.sort(key=lambda x: (-x[3], -x[1]))
        ace_champs = [
            {"name": c, "portrait": get_portrait(c), "games": cnt, "wins": w, "winRate": round(wr, 1)}
            for c, cnt, w, wr in ace_candidates[:3]
        ]

        bh_candidates = sorted(ace_candidates, key=lambda x: (x[3], -x[1]))
        black_hole_champs = [
            {
                "name": c,
                "portrait": get_portrait(c),
                "games": cnt,
                "wins": w,
                "winRate": round(wr, 1),
                "kda": f"{champ_kda[c][0]/cnt:.1f}/{champ_kda[c][1]/cnt:.1f}/{champ_kda[c][2]/cnt:.1f}",
            }
            for c, cnt, w, wr in bh_candidates[:3]
        ]
        for bh in black_hole_champs:
            if bh["games"] >= 15 and bh["winRate"] < 46:
                all_group_blackholes.append({"player": pname, **bh})

        if most_deaths_game:
            all_group_deaths.append({"player": pname, **most_deaths_game})
        if fastest_loss:
            all_group_fast_losses.append({"player": pname, **fastest_loss})
        if dmg_throw_game:
            all_group_dmg_throws.append({"player": pname, **dmg_throw_game})

        unbeaten_candidates = [
            (c, cnt) for c, cnt in champs_counter.items() if cnt >= 2 and champ_wins[c] == cnt
        ]
        unbeaten_candidates.sort(key=lambda x: (-x[1], -champ_kda[x[0]][0]))
        unbeaten_champs = [
            {
                "name": c,
                "portrait": get_portrait(c),
                "games": cnt,
                "kda": f"{champ_kda[c][0]/cnt:.1f}/{champ_kda[c][1]/cnt:.1f}/{champ_kda[c][2]/cnt:.1f}",
            }
            for c, cnt in unbeaten_candidates[:4]
        ]

        nemesis_champs = [
            {
                "name": c,
                "portrait": get_portrait(c),
                "games": cnt,
                "winRate": round(nemesis_wins[c] / cnt * 100, 1),
            }
            for c, cnt in nemesis_games.most_common(5)
        ]

        role_total = sum(role_weights.values()) or 1.0
        role_radar = [
            {"role": ROLE_LABELS[rk], "pct": round(role_weights.get(rk, 0.0) / role_total * 100, 1)}
            for rk in ROLE_ORDER
        ]

        # Augments
        p_aug_total = sum(aug_counts.values()) or 1
        top_augs = [
            {"name": n, "count": c, "winRate": round(aug_wins[n] / c * 100, 1), "tier": aug_tier.get(n, "银色")}
            for n, c in aug_counts.most_common(4)
        ]
        top_pris = [
            {"name": n, "count": c, "winRate": round(aug_wins[n] / c * 100, 1), "tier": "彩色"}
            for n, c in aug_counts.most_common()
            if aug_tier.get(n) == "彩色"
        ][:4]

        sig_aug_list = []
        for n, c in aug_counts.items():
            if c < 8:
                continue
            p_rate = c / p_aug_total
            g_rate = global_aug_counts[n] / max(global_aug_total, 1)
            ratio = round(p_rate / max(g_rate, 1e-9), 1)
            sig_aug_list.append((ratio, c, n))
        sig_aug_list.sort(key=lambda x: (-x[0], -x[1]))
        sig_augs = [
            {"name": n, "count": c, "winRate": round(aug_wins[n] / c * 100, 1), "ratio": r, "tier": aug_tier.get(n, "银色")}
            for r, c, n in sig_aug_list[:2]
        ]

        lucky_list = [(aug_wins[n] / c * 100, c, n) for n, c in aug_counts.items() if c >= 10]
        lucky_list.sort(key=lambda x: (-x[0], -x[1]))
        lucky_augs = [
            {"name": n, "count": c, "winRate": round(wr, 1), "tier": aug_tier.get(n, "银色")}
            for wr, c, n in lucky_list[:2]
        ]

        # Signature & Top Core Items
        p_item_total = sum(item_counts.values()) or 1
        top_items = [
            {"name": n, "count": c, "winRate": round(item_wins[n] / c * 100, 1)}
            for n, c in item_counts.most_common(4)
        ]
        sig_item_list = []
        for n, c in item_counts.items():
            if c < 15:
                continue
            ratio = round((c / p_item_total) / max(global_item_counts[n] / max(global_item_total, 1), 1e-9), 1)
            sig_item_list.append((ratio, c, n))
        sig_item_list.sort(key=lambda x: (-x[0], -x[1]))
        sig_items = [
            {"name": n, "count": c, "winRate": round(item_wins[n] / c * 100, 1), "ratio": r}
            for r, c, n in sig_item_list[:3]
        ]

        # Buddies (derived from deduplicated group pair_stats so A<->B is always symmetric)
        buddy_rows = []
        for ps in pair_stats.values():
            if ps["sameGames"] <= 0:
                continue
            if ps["a"] == pname:
                bname = ps["b"]
            elif ps["b"] == pname:
                bname = ps["a"]
            else:
                continue
            buddy_rows.append(
                {
                    "name": bname,
                    "games": ps["sameGames"],
                    "wins": ps["sameWins"],
                    "hours": round(ps["sameSec"] / 3600.0, 1),
                    "winRate": round(ps["sameWins"] / ps["sameGames"] * 100, 1),
                }
            )
        top_buddies = sorted(buddy_rows, key=lambda x: (-x["games"], -x["winRate"]))[:5]
        best_wr_buddies = sorted(
            [b for b in buddy_rows if b["games"] >= 20],
            key=lambda x: (-x["winRate"], -x["games"]),
        )[:3]
        worst_wr_candidates = sorted(
            [b for b in buddy_rows if b["games"] >= 20],
            key=lambda x: (x["winRate"], -x["games"]),
        )
        worst_wr_buddy = worst_wr_candidates[0] if worst_wr_candidates else None

        c2_list = [
            {"name": n, "wins": wl[0], "losses": wl[1], "total": wl[0] + wl[1]}
            for n, wl in carry2_partners.items()
        ]
        c2_list.sort(key=lambda x: (-x["total"], -x["wins"]))

        profile = PLAYER_PROFILES.get(pname, {})
        title = profile.get("title") or f"深渊{ROLE_LABELS[max(ROLE_ORDER, key=lambda r: role_weights.get(r, 0))]}王"
        flavor = profile.get("flavor") or f"这一年你在嚎哭深渊征战 {games} 场、点亮 {len(champs_counter)} 位英雄，留下了属于你的海克斯传奇。"
        badge = profile.get("badge") or "海克斯常客"
        sig_tag = f"独爱·{sig_augs[0]['name']}" if sig_augs else "全能海克斯"
        tags = [badge, time_style, f"图鉴 {len(champs_counter)}/173", sig_tag]

        hidden_details = {
            "validGames": hd_valid,
            "snowballs": hd_snowballs,
            "avgSnowballs": round(hd_snowballs / max(hd_valid, 1), 1),
            "ssHit": hd_ss_hit,
            "avgSsHit": round(hd_ss_hit / max(hd_valid, 1), 1),
            "ssDodged": hd_ss_dodged,
            "avgSsDodged": round(hd_ss_dodged / max(hd_valid, 1), 1),
            "ccHours": round(hd_cc_sec / 3600.0, 1),
            "turretDmg": hd_turret_dmg,
            "turretsBroken": round(hd_turret_dmg / 5000.0),
            "deadHours": round(hd_dead_sec / 3600.0, 1),
            "deadPct": round(hd_dead_sec / max(total_sec, 1) * 100, 1),
            "bestSnowball": best_snowball,
            "bestDodge": best_dodge,
            "stealthWins": stealth_wins,
            "bestStealthWin": best_stealth_win,
        }

        epic_stats = {
            "validGames": epic_valid,
            "pentas": pentas,
            "quadras": quadras,
            "triples": triples,
            "maxSpree": max_spree,
            "maxCrit": max_crit,
            "bestCritGame": best_crit_game,
            "longestLivingSec": longest_living,
            "bestLivingGame": best_living_game,
            "missingPings": missing_pings,
            "singleDigitHp": single_digit_hp,
            "saveAlly": save_ally,
            "smallWindowDodge": small_window_dodge,
            "survived3CC": survived_3cc,
            "outnumberedKills": outnumbered_kills,
            "soloKills": solo_kills,
            "abilityUses": total_ability_uses,
            "maxAbilityUses": max_ability_uses,
            "flashMultikills": flash_multikills,
            "knockIntoTeam": knock_into_team,
            "turretKills": turret_kills,
            "flawlessAces": flawless_aces,
            "firstBloods": first_bloods,
            "tookLargeDmgSurvived": took_large_dmg_survived,
            "pentaGames": sorted(player_penta_games, key=lambda x: (-x["count"], -x["kills"], x["date"])),
        }

        # Day-of-week distribution
        dow_labels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
        day_of_week = [
            {
                "day": dow_labels[i],
                "games": dow_counts[i],
                "winRate": round(dow_wins[i] / dow_counts[i] * 100, 1) if dow_counts[i] else 0.0,
            }
            for i in range(7)
        ]

        # Patch adaptation curve (chronological by version tuple)
        def _patch_sort_key(pv: str) -> tuple[int, int]:
            parts = pv.split(".")
            return (int(parts[0]), int(parts[1]))

        patches_out = [
            {
                "patch": pv,
                "games": patch_games[pv],
                "winRate": round(patch_wins[pv] / patch_games[pv] * 100, 1) if patch_games[pv] else 0.0,
            }
            for pv in sorted(patch_games.keys(), key=_patch_sort_key)
            if patch_games[pv] >= 8
        ]

        # Behavioral psychology & session analysis
        chron_valid = [e for e in chron_entries if e[0] > 0]
        chron_valid.sort(key=lambda x: x[0])
        sessions_list: list[list[tuple[int, int, bool, str, int, int]]] = []
        for ent in chron_valid:
            if not sessions_list:
                sessions_list.append([ent])
            else:
                prev_end = sessions_list[-1][-1][0] + sessions_list[-1][-1][1] * 1000
                gap_min = (ent[0] - prev_end) / 60000.0
                if gap_min > 60:
                    sessions_list.append([ent])
                else:
                    sessions_list[-1].append(ent)
        max_sess = max(sessions_list, key=len) if sessions_list else []
        max_sess_hours = round(sum(x[1] for x in max_sess) / 3600.0, 1) if max_sess else 0.0
        multi_sess = [s for s in sessions_list if len(s) >= 2]
        end_win_cnt = sum(1 for s in multi_sess if s[-1][2])
        win_and_sleep_rate = round(end_win_cnt / max(len(multi_sess), 1) * 100, 1)

        solo_e = [e for e in chron_entries if e[5] == 1]
        party_e = [e for e in chron_entries if e[5] >= 2]
        solo_wr = round(sum(1 for e in solo_e if e[2]) / max(len(solo_e), 1) * 100, 1) if solo_e else 0.0
        party_wr = round(sum(1 for e in party_e if e[2]) / max(len(party_e), 1) * 100, 1) if party_e else 0.0
        party_delta = round(party_wr - solo_wr, 1) if (solo_e and party_e) else 0.0

        night_e = [e for e in chron_entries if 0 <= e[4] <= 5]
        day_e = [e for e in chron_entries if e[4] >= 6]
        night_wr = round(sum(1 for e in night_e if e[2]) / max(len(night_e), 1) * 100, 1) if night_e else 0.0
        day_wr = round(sum(1 for e in day_e if e[2]) / max(len(day_e), 1) * 100, 1) if day_e else 0.0
        night_delta = round(night_wr - day_wr, 1) if (len(night_e) >= 15 and day_e) else 0.0

        a2l_g = a2l_w = 0
        for idx_c in range(2, len(chron_entries)):
            if (not chron_entries[idx_c - 1][2]) and (not chron_entries[idx_c - 2][2]):
                a2l_g += 1
                a2l_w += int(chron_entries[idx_c][2])
        after_2l_wr = round(a2l_w / max(a2l_g, 1) * 100, 1) if a2l_g else 0.0

        if party_delta >= 4.0 and len(solo_e) >= 40:
            psych_tag = "黑店光环车头"
        elif party_delta <= -3.0 and len(solo_e) >= 40:
            psych_tag = "一开黑就整活"
        elif len(night_e) >= 50 and night_delta >= 3.0:
            psych_tag = "越熬夜越清醒"
        elif len(night_e) >= 50 and night_delta <= -4.0:
            psych_tag = "深夜掉电预警"
        elif after_2l_wr >= 55.0:
            psych_tag = "连败止损冷静派"
        else:
            psych_tag = "赢一把就睡党"

        sessions_out = {
            "count": len(sessions_list),
            "multiSessions": len(multi_sess),
            "maxStreakGames": len(max_sess),
            "maxStreakDate": max_sess[0][3] if max_sess else "",
            "maxStreakHours": max_sess_hours,
            "winAndSleepRate": win_and_sleep_rate,
            "soloGames": len(solo_e),
            "soloWinRate": solo_wr,
            "partyGames": len(party_e),
            "partyWinRate": party_wr,
            "partyDelta": party_delta,
            "nightGames": len(night_e),
            "nightWinRate": night_wr,
            "dayWinRate": day_wr,
            "nightDelta": night_delta,
            "after2LossGames": a2l_g,
            "after2LossWinRate": after_2l_wr,
            "psychologyTag": psych_tag,
        }

        # Per-player 2-augment combos
        p_combo_top = [
            {
                "a": a_n,
                "tierA": aug_tier.get(a_n, "银色"),
                "b": b_n,
                "tierB": aug_tier.get(b_n, "银色"),
                "games": cnt,
                "winRate": round(player_aug_combo_wins[(a_n, b_n)] / cnt * 100, 1),
            }
            for (a_n, b_n), cnt in player_aug_combos.most_common(4)
            if cnt >= 2
        ]
        p_combo_best_cands = [
            (player_aug_combo_wins[k] / cnt * 100, cnt, k)
            for k, cnt in player_aug_combos.items()
            if cnt >= 5
        ]
        if len(p_combo_best_cands) < 2:
            p_combo_best_cands = [
                (player_aug_combo_wins[k] / cnt * 100, cnt, k)
                for k, cnt in player_aug_combos.items()
                if cnt >= 3
            ]
        p_combo_best_cands.sort(key=lambda x: (-x[0], -x[1]))
        p_combo_best = [
            {
                "a": k[0],
                "tierA": aug_tier.get(k[0], "银色"),
                "b": k[1],
                "tierB": aug_tier.get(k[1], "银色"),
                "games": cnt,
                "winRate": round(wr, 1),
            }
            for wr, cnt, k in p_combo_best_cands[:2]
        ]

        # 5-Ping personality
        ping_total = missing_pings + pings_omw + pings_assist + pings_back + pings_all_in
        if ping_total > 0:
            miss_r = missing_pings / ping_total
            omw_r = pings_omw / ping_total
            back_r = pings_back / ping_total
            assist_r = pings_assist / ping_total
            if miss_r >= 0.72:
                ping_persona = "纯血问号战神"
            elif omw_r >= 0.42:
                ping_persona = "靠谱带队指挥"
            elif back_r >= 0.14:
                ping_persona = "理性撤退警报器"
            elif assist_r >= 0.18:
                ping_persona = "摇人开团呼叫官"
            else:
                ping_persona = "深渊信号气氛组"
        else:
            ping_persona = "沉默寡言孤狼"
        ping_profile = {
            "validGames": ping_valid,
            "total": ping_total,
            "perGame": round(ping_total / max(ping_valid, 1), 1),
            "missing": missing_pings,
            "onMyWay": pings_omw,
            "assist": pings_assist,
            "getBack": pings_back,
            "allIn": pings_all_in,
            "persona": ping_persona,
        }

        # Q / W / E / R keycap wear
        spell_tot = sum(spell_casts)
        keycaps = {
            "validGames": spell_valid,
            "total": spell_tot,
            "perGame": round(spell_tot / max(spell_valid, 1)),
            "keys": [
                {
                    "key": lbl,
                    "count": spell_casts[i],
                    "pct": round(spell_casts[i] / max(spell_tot, 1) * 100, 1),
                }
                for i, lbl in enumerate(("Q", "W", "E", "R"))
            ],
        }

        # Turret aggression, open-nexus comebacks, CS & unspent gold
        dive_ratio = round(turret_kills / max(own_turret_kills, 1), 2) if epic_valid else 0.0
        if dive_ratio >= 0.92:
            turret_persona = "血性越塔狂魔"
        elif dive_ratio >= 0.80:
            turret_persona = "积极压塔先锋"
        elif dive_ratio >= 0.60:
            turret_persona = "稳健拉扯大师"
        else:
            turret_persona = "塔下防卫保安"
        unspent_gold = max(0, total_gold - total_gold_spent) if gold_spent_games else 0
        micro_extras = {
            "openNexusComebacks": open_nexus_comebacks,
            "enemyTurretKills": turret_kills,
            "ownTurretKills": own_turret_kills,
            "diveRatio": dive_ratio,
            "turretPersona": turret_persona,
            "totalCs": total_minions,
            "avgCs": round(total_minions / max(games, 1), 1),
            "avgUnspentGold": round(unspent_gold / max(gold_spent_games, 1)) if gold_spent_games else 0,
            "unspentGoldPct": round(unspent_gold / max(total_gold, 1) * 100, 1) if gold_spent_games else 0.0,
            "bestFastTurret": best_fast_turret,
        }

        players_out.append({
            "id": pname,
            "name": pname,
            "tag": ptag,
            "title": title,
            "flavor": flavor,
            "tags": tags,
            "dateRange": date_range,
            "games": games,
            "hours": hours,
            "season": season,
            "uniqueChamps": len(champs_counter),
            "totalTakedowns": total_k + total_a,
            "deaths": total_d,
            "totalDamage": total_dmg,
            "totalTaken": total_taken,
            "totalTeammateHeal": total_heal,
            "totalTeammateShield": total_shield,
            "totalSelfMitigated": total_mitigated,
            "dmgPer1kGold": round(total_dmg / max(total_gold / 1000.0, 1.0)),
            "avgKda": f"{total_k/max(games,1):.1f} / {total_d/max(games,1):.1f} / {total_a/max(games,1):.1f}",
            "winRate": round(wins / max(games, 1) * 100, 1),
            "activeDays": len(day_counts),
            "maxConsecDays": calc_consec_days(set(day_counts.keys())),
            "heatmap": calc_heatmap_2026(day_counts),
            "topDay": top_day,
            "peakHour": peak_hour,
            "timeStyle": time_style,
            "latestNight": latest_night,
            "longestGame": longest_game,
            "fastestWin": fastest_win,
            "maxWinStreak": max_streak,
            "monthly": [{"month": mo, "games": monthly_counts[mo]} for mo in sorted(monthly_counts.keys())],
            "hourly": hourly,
            "dayOfWeek": day_of_week,
            "patches": patches_out,
            "sessions": sessions_out,
            "augCombos": {"top": p_combo_top, "best": p_combo_best},
            "pingProfile": ping_profile,
            "keycaps": keycaps,
            "microExtras": micro_extras,
            "topChamps": top_champs,
            "aceChamps": ace_champs,
            "unbeatenChamps": unbeaten_champs,
            "nemesisChamps": nemesis_champs,
            "roleRadar": role_radar,
            "topAugs": top_augs,
            "topPris": top_pris,
            "sigAugs": sig_augs,
            "luckyAugs": lucky_augs,
            "topItems": top_items,
            "sigItems": sig_items,
            "bestPeakGame": best_peak_game,
            "milestones": {"dmg100k": dmg100k, "k20": k20, "a30": a30, "pris3": pris3},
            "hiddenDetails": hidden_details,
            "epicStats": epic_stats,
            "carryStats": {
                "losses": losses,
                "svpCount": svp_count,
                "svpRate": round(svp_count / max(losses, 1) * 100, 1),
                "carry1Win": carry1_win,
                "carry1Loss": carry1_loss,
                "carry2Win": carry2_win,
                "carry2Loss": carry2_loss,
                "bestSvp": best_svp,
                "topSvps": sorted(player_svp_list, key=lambda x: (-x["score"], -x["damage"]))[:3],
                "bestCarry1Win": best_carry1_win,
                "bestCarry1Loss": best_carry1_loss,
                "topCarry1": sorted(player_carry1_list, key=lambda x: (-int(x["won"]), -x["score"], -x["damage"]))[:2],
                "carry2Partners": c2_list[:3],
            },
            "tierCounts": tier_counts,
            "gamblePicks": gamble_picks,
            "highlights": [h for h in (best_kills_g, best_dmg_g, best_taken_g, best_assists_g) if h],
            "topBuddies": top_buddies,
            "bestWrBuddies": best_wr_buddies,
            "worstWrBuddy": worst_wr_buddy,
            "partyDist": party_dist,
            "combatRaw": {
                "dmgPer1kGold": round(total_dmg / max(total_gold / 1000.0, 1.0)),
                "tankPerGame": round((total_taken + total_mitigated) / max(games, 1)),
                "supportPerGame": round((total_heal + total_shield) / max(games, 1)),
                "ccPerGame": round(hd_cc_sec / max(hd_valid, 1), 1),
            },
            "bloopers": {
                "twentyKillGames": twenty_kill_games,
                "twentyKillLosses": twenty_kill_losses,
                "twentyDeathGames": sum(g["deaths"] >= 20 for g in player_deaths_list),
                "twentyDeathWins": sum(g["deaths"] >= 20 and g["won"] for g in player_deaths_list),
                "maxLoseStreak": max_lose_streak,
                "blackHoleChamps": black_hole_champs,
                "mostDeathsGame": most_deaths_game,
                "topDeathsGames": sorted(player_deaths_list, key=lambda x: (-x["deaths"], x["date"]))[:3] or ([most_deaths_game] if most_deaths_game else []),
                "fastestLoss": fastest_loss,
                "dmgThrowGame": dmg_throw_game,
                "zeroKillWin": zero_kill_win,
            },
        })

    # Classic squads (pick top 2 of 5-stack, 4-stack, 3-stack)
    classic_squads = []
    for sz in (5, 4, 3):
        cands = [
            {
                "size": sz,
                "members": list(k),
                "games": v["games"],
                "wins": v["wins"],
                "winRate": round(v["wins"] / v["games"] * 100, 1),
                "hours": round(v["sec"] / 3600.0, 1),
            }
            for k, v in squad_stats.items()
            if len(k) == sz and v["games"] >= 10
        ]
        cands.sort(key=lambda x: (-x["games"], -x["winRate"]))
        classic_squads.extend(cands[:2])

    # Top group SVP (dedupe by player, include ALL 14 players' best SVP!)
    all_group_svps.sort(key=lambda x: (-x["score"], -x["dmg"]))
    top_group_svp = []
    seen_svp_players: set[str] = set()
    for item in all_group_svps:
        if item["player"] not in seen_svp_players:
            seen_svp_players.add(item["player"])
            top_group_svp.append(item)

    # Format pairs for Duo Bond Detector & Constellation Graph
    pairs_out = []
    for (_, _), ps in sorted(pair_stats.items(), key=lambda kv: -kv[1]["sameGames"]):
        if ps["sameGames"] == 0 and ps["oppGames"] == 0:
            continue
        duo_top = sorted(ps["duoChamps"].items(), key=lambda kv: (-kv[1][0], -kv[1][1]))[:3]
        pairs_out.append({
            "a": ps["a"],
            "b": ps["b"],
            "sameGames": ps["sameGames"],
            "sameWins": ps["sameWins"],
            "sameWinRate": round(ps["sameWins"] / ps["sameGames"] * 100, 1) if ps["sameGames"] else 0.0,
            "sameHours": round(ps["sameSec"] / 3600.0, 1),
            "oppGames": ps["oppGames"],
            "aWinsVsB": ps["aWinsVsB"],
            "bWinsVsA": ps["bWinsVsA"],
            "carry2Games": ps["carry2Games"],
            "carry2Wins": ps["carry2Wins"],
            "latestNight": ps["latestNight"],
            "topDuoChamps": [
                {
                    "champA": ca,
                    "portraitA": get_portrait(ca),
                    "champB": cb,
                    "portraitB": get_portrait(cb),
                    "games": gw[0],
                    "winRate": round(gw[1] / gw[0] * 100, 1),
                }
                for (ca, cb), gw in duo_top
            ],
        })

    # Compute group combat averages & per-player relative combat profile
    n_pl = max(len(players_out), 1)
    group_combat_avg = {
        "dmgPer1kGold": round(sum(p["combatRaw"]["dmgPer1kGold"] for p in players_out) / n_pl),
        "tankPerGame": round(sum(p["combatRaw"]["tankPerGame"] for p in players_out) / n_pl),
        "supportPerGame": round(sum(p["combatRaw"]["supportPerGame"] for p in players_out) / n_pl),
        "ccPerGame": round(sum(p["combatRaw"]["ccPerGame"] for p in players_out) / n_pl, 1),
    }
    for p in players_out:
        raw = p.pop("combatRaw")
        ratios = {
            "econ": round(raw["dmgPer1kGold"] / max(group_combat_avg["dmgPer1kGold"], 1) * 100),
            "tank": round(raw["tankPerGame"] / max(group_combat_avg["tankPerGame"], 1) * 100),
            "support": round(raw["supportPerGame"] / max(group_combat_avg["supportPerGame"], 1) * 100),
            "cc": round(raw["ccPerGame"] / max(group_combat_avg["ccPerGame"], 0.1) * 100),
        }
        best_dim = max(ratios.items(), key=lambda kv: kv[1])
        if best_dim[1] < 108:
            style_label = "全能六边形战士"
        elif best_dim[0] == "econ":
            style_label = "极致伤转炮台"
        elif best_dim[0] == "tank":
            style_label = "钢铁前排堡垒"
        elif best_dim[0] == "support":
            style_label = "圣光奶盾核心"
        else:
            style_label = "铁血控场大师"
        p["combatProfile"] = {
            "styleLabel": style_label,
            "metrics": [
                {"key": "econ", "label": "经济伤转", "value": f"{raw['dmgPer1kGold']:,}", "unit": "伤/千金", "avg": f"{group_combat_avg['dmgPer1kGold']:,}", "pct": ratios["econ"]},
                {"key": "tank", "label": "前排坦度", "value": f"{raw['tankPerGame']:,}", "unit": "承伤+免伤/场", "avg": f"{group_combat_avg['tankPerGame']:,}", "pct": ratios["tank"]},
                {"key": "support", "label": "奶盾守护", "value": f"{raw['supportPerGame']:,}", "unit": "奶+盾队友/场", "avg": f"{group_combat_avg['supportPerGame']:,}", "pct": ratios["support"]},
                {"key": "cc", "label": "团战控场", "value": f"{raw['ccPerGame']}s", "unit": "控场时长/场", "avg": f"{group_combat_avg['ccPerGame']}s", "pct": ratios["cc"]},
            ],
        }

    # Group bloopers / comedy highlights (expanded with deduped multi-match lists)
    all_group_deaths.sort(key=lambda x: (-x["deaths"], x["date"]))
    all_group_fast_losses.sort(key=lambda x: (x["sec"], x["date"]))
    all_group_dmg_throws.sort(key=lambda x: (-x["damage"], -x["kills"]))
    all_group_blackholes.sort(key=lambda x: (x["winRate"], -x["games"]))

    def _dedupe_by_player(items: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
        out, seen = [], set()
        for it in items:
            if it["player"] not in seen:
                seen.add(it["player"])
                out.append(it)
                if len(out) >= limit:
                    break
        return out

    lose_ranked = sorted(players_out, key=lambda p: (-p["bloopers"]["maxLoseStreak"]["count"], p["name"]))
    hoarder_ranked = sorted(players_out, key=lambda p: (-p["microExtras"]["avgUnspentGold"], p["name"]))
    group_bloopers = {
        "topDeaths": all_group_deaths[:6],
        "fastestLoss": all_group_fast_losses[0] if all_group_fast_losses else None,
        "topFastLosses": _dedupe_by_player(all_group_fast_losses, 3),
        "topDmgThrow": all_group_dmg_throws[0] if all_group_dmg_throws else None,
        "topDmgThrows": _dedupe_by_player(all_group_dmg_throws, 3),
        "topBlackHole": all_group_blackholes[0] if all_group_blackholes else None,
        "topBlackHoles": _dedupe_by_player(all_group_blackholes, 4),
        "longestLoseStreak": {
            "player": lose_ranked[0]["name"],
            **lose_ranked[0]["bloopers"]["maxLoseStreak"],
        },
        "topLoseStreaks": [
            {"player": p["name"], **p["bloopers"]["maxLoseStreak"]}
            for p in lose_ranked[:3]
        ],
        "topHoarders": [
            {"player": p["name"], "value": p["microExtras"]["avgUnspentGold"], "pct": p["microExtras"]["unspentGoldPct"]}
            for p in hoarder_ranked[:3]
        ],
    }

    # Group warm guardians
    top_healer = max(players_out, key=lambda p: p["totalTeammateHeal"])
    top_shielder = max(players_out, key=lambda p: p["totalTeammateShield"])
    top_tank = max(players_out, key=lambda p: p["totalTaken"])
    top_econ = max(players_out, key=lambda p: p["dmgPer1kGold"])
    guardians = {
        "healer": {"player": top_healer["name"], "value": top_healer["totalTeammateHeal"]},
        "shielder": {"player": top_shielder["name"], "value": top_shielder["totalTeammateShield"]},
        "tank": {"player": top_tank["name"], "value": top_tank["totalTaken"]},
        "econ": {"player": top_econ["name"], "value": top_econ["dmgPer1kGold"]},
    }

    # Group epic moments (auto-populated when 13 new LCU fields exist)
    epic_moments = None
    if new_fields_ready:
        ping_king = max(players_out, key=lambda p: p["epicStats"]["missingPings"])
        clutch_king = max(players_out, key=lambda p: p["epicStats"]["singleDigitHp"])
        lifesaver = max(players_out, key=lambda p: p["epicStats"]["saveAlly"])
        crit_king = max(players_out, key=lambda p: p["epicStats"]["maxCrit"])
        living_king = max(players_out, key=lambda p: p["epicStats"]["longestLivingSec"])
        outnum_king = max(players_out, key=lambda p: p["epicStats"]["outnumberedKills"])
        ability_king = max(players_out, key=lambda p: p["epicStats"]["maxAbilityUses"])
        flash_king = max(players_out, key=lambda p: p["epicStats"]["flashMultikills"])
        epic_moments = {
            "totalPentas": sum(p["epicStats"]["pentas"] for p in players_out),
            "totalQuadras": sum(p["epicStats"]["quadras"] for p in players_out),
            "totalFlawlessAces": sum(p["epicStats"]["flawlessAces"] for p in players_out),
            "totalOpenNexusComebacks": sum(p["microExtras"]["openNexusComebacks"] for p in players_out),
            "pentas": sorted(all_group_pentas, key=lambda x: (-x["count"], -x["kills"], x["date"]))[:6],
            "pingKing": {"player": ping_king["name"], "value": ping_king["epicStats"]["missingPings"]},
            "clutchKing": {"player": clutch_king["name"], "value": clutch_king["epicStats"]["singleDigitHp"]},
            "lifesaver": {"player": lifesaver["name"], "value": lifesaver["epicStats"]["saveAlly"]},
            "critKing": {"player": crit_king["name"], "value": crit_king["epicStats"]["maxCrit"], "game": crit_king["epicStats"]["bestCritGame"]},
            "livingKing": {"player": living_king["name"], "value": living_king["epicStats"]["longestLivingSec"], "game": living_king["epicStats"]["bestLivingGame"]},
            "outnumKing": {"player": outnum_king["name"], "value": outnum_king["epicStats"]["outnumberedKills"]},
            "abilityKing": {"player": ability_king["name"], "value": ability_king["epicStats"]["maxAbilityUses"]},
            "flashKing": {"player": flash_king["name"], "value": flash_king["epicStats"]["flashMultikills"]},
        }

    group_top_augs = [
        {
            "name": name,
            "count": cnt,
            "tier": tier,
            "winRate": round(group_aug_wins[(name, tier)] / cnt * 100, 1),
            "share": round(cnt / max(group_total_augments, 1) * 100, 2),
        }
        for (name, tier), cnt in group_aug_counter.most_common(6)
    ]

    # Group 2-augment synergy combos (Top 6 each for 2x3 desktop grid!)
    combo_best_cands = [
        (group_aug_combo_wins[k] / cnt * 100, cnt, k)
        for k, cnt in group_aug_combos.items()
        if cnt >= 30
    ]
    combo_best_cands.sort(key=lambda x: (-x[0], -x[1]))
    group_best_combos = [
        {
            "a": k[0],
            "tierA": group_aug_tier_map.get(k[0], "银色"),
            "b": k[1],
            "tierB": group_aug_tier_map.get(k[1], "银色"),
            "games": cnt,
            "winRate": round(wr, 1),
        }
        for wr, cnt, k in combo_best_cands[:6]
    ]
    group_most_combos = [
        {
            "a": k[0],
            "tierA": group_aug_tier_map.get(k[0], "银色"),
            "b": k[1],
            "tierB": group_aug_tier_map.get(k[1], "银色"),
            "games": cnt,
            "winRate": round(group_aug_combo_wins[k] / cnt * 100, 1),
        }
        for k, cnt in group_aug_combos.most_common(6)
    ]
    trap_cands = [
        (cnt, group_aug_combo_wins[k] / cnt * 100, k)
        for k, cnt in group_aug_combos.items()
        if cnt >= 40 and (group_aug_combo_wins[k] / cnt) < 0.49
    ]
    trap_cands.sort(key=lambda x: (-x[0], x[1]))
    group_gamble_trap = (
        {
            "a": trap_cands[0][2][0],
            "tierA": group_aug_tier_map.get(trap_cands[0][2][0], "银色"),
            "b": trap_cands[0][2][1],
            "tierB": group_aug_tier_map.get(trap_cands[0][2][1], "银色"),
            "games": trap_cands[0][0],
            "winRate": round(trap_cands[0][1], 1),
        }
        if trap_cands
        else None
    )

    # Group fun & behavioral leaderboards
    comeback_king = max(players_out, key=lambda p: p["microExtras"]["openNexusComebacks"])
    dive_king = max(players_out, key=lambda p: p["microExtras"]["diveRatio"])
    cs_king = max(players_out, key=lambda p: p["microExtras"]["avgCs"])
    hoarder_king = max(players_out, key=lambda p: p["microExtras"]["avgUnspentGold"])
    marathon_king = max(players_out, key=lambda p: p["sessions"]["maxStreakGames"])
    flawless_king = max(players_out, key=lambda p: p["epicStats"]["flawlessAces"])
    fb_king = max(players_out, key=lambda p: p["epicStats"]["firstBloods"])
    omw_king = max(players_out, key=lambda p: p["pingProfile"]["onMyWay"])
    back_king = max(players_out, key=lambda p: p["pingProfile"]["getBack"])
    party_cands = [p for p in players_out if p["sessions"]["soloGames"] >= 40]
    party_buff_king = max(party_cands, key=lambda p: p["sessions"]["partyDelta"]) if party_cands else players_out[0]
    solo_rebel_king = min(party_cands, key=lambda p: p["sessions"]["partyDelta"]) if party_cands else players_out[0]
    win_sleep_avg = round(sum(p["sessions"]["winAndSleepRate"] for p in players_out) / max(len(players_out), 1), 1)
    marathon_ranked = sorted(players_out, key=lambda p: (-p["sessions"]["maxStreakGames"], p["name"]))
    fun_records = {
        "comebackKing": {"player": comeback_king["name"], "value": comeback_king["microExtras"]["openNexusComebacks"]},
        "diveKing": {"player": dive_king["name"], "value": dive_king["microExtras"]["diveRatio"]},
        "csKing": {"player": cs_king["name"], "value": cs_king["microExtras"]["avgCs"]},
        "hoarderKing": {"player": hoarder_king["name"], "value": hoarder_king["microExtras"]["avgUnspentGold"], "pct": hoarder_king["microExtras"]["unspentGoldPct"]},
        "marathonKing": {"player": marathon_king["name"], "value": marathon_king["sessions"]["maxStreakGames"], "date": marathon_king["sessions"]["maxStreakDate"]},
        "topMarathons": [{"player": p["name"], "value": p["sessions"]["maxStreakGames"], "date": p["sessions"]["maxStreakDate"], "hours": p["sessions"]["maxStreakHours"]} for p in marathon_ranked[:3]],
        "flawlessKing": {"player": flawless_king["name"], "value": flawless_king["epicStats"]["flawlessAces"]},
        "firstBloodKing": {"player": fb_king["name"], "value": fb_king["epicStats"]["firstBloods"]},
        "omwKing": {"player": omw_king["name"], "value": omw_king["pingProfile"]["onMyWay"]},
        "backKing": {"player": back_king["name"], "value": back_king["pingProfile"]["getBack"]},
        "partyBuffKing": {"player": party_buff_king["name"], "delta": party_buff_king["sessions"]["partyDelta"], "soloWr": party_buff_king["sessions"]["soloWinRate"], "partyWr": party_buff_king["sessions"]["partyWinRate"]},
        "soloRebelKing": {"player": solo_rebel_king["name"], "delta": solo_rebel_king["sessions"]["partyDelta"], "soloWr": solo_rebel_king["sessions"]["soloWinRate"], "partyWr": solo_rebel_king["sessions"]["partyWinRate"]},
        "winSleepAvg": win_sleep_avg,
    }
    group_dow = [
        {"day": lbl, "games": group_dow_games[i]}
        for i, lbl in enumerate(["周一", "周二", "周三", "周四", "周五", "周六", "周日"])
    ]

    # Collect and base64-encode only the augment icons actually rendered in the report
    used_aug_names: set[str] = set()
    for a in group_top_augs:
        used_aug_names.add(a["name"])
    for c in group_best_combos + group_most_combos:
        used_aug_names.add(c["a"])
        used_aug_names.add(c["b"])
    if group_gamble_trap:
        used_aug_names.add(group_gamble_trap["a"])
        used_aug_names.add(group_gamble_trap["b"])
    for p in players_out:
        for k in ("topAugs", "sigAugs", "luckyAugs", "topPris"):
            for a in p.get(k) or []:
                used_aug_names.add(a["name"])
        for k in ("top", "best"):
            for c in (p.get("augCombos") or {}).get(k) or []:
                used_aug_names.add(c["a"])
                used_aug_names.add(c["b"])
        bpg = p.get("bestPeakGame")
        if bpg:
            for a in bpg.get("augments") or []:
                used_aug_names.add(a["name"])

    aug_icon_files: dict[str, str] = {}
    aug_icon_ref: dict[str, str] = {}
    for aname in sorted(used_aug_names):
        fname = aug_name_to_icon.get(aname)
        if not fname:
            continue
        fpath = AUGMENT_ICONS_DIR / fname
        if not fpath.exists():
            continue
        aug_icon_ref[aname] = fname
        if fname not in aug_icon_files:
            aug_icon_files[fname] = base64.b64encode(fpath.read_bytes()).decode("ascii")

    def core_item(iid):
        name = get_item_name(iid)
        return name if is_core_item(name) else None

    stories, community = build_stories(
        player_matches, resolve_member, lambda c: champ_roles.get(get_portrait(c), []),
        get_aug_info, core_item, match_duration_sec, match_datetime,
    )
    for player in players_out:
        player["stories"] = stories[player["id"]]

    return {
        "generatedAt": dt.datetime.now(tz=TZ_CN).strftime("%Y-%m-%d"),
        "augIconFiles": aug_icon_files,
        "augIconRef": aug_icon_ref,
        "storyPortraits": portraits,
        "group": {
            "community": community,
            "playerCount": len(players_out),
            "uniqueGames": len(unique_matches),
            "totalHours": round(group_total_sec / 3600.0),
            "groupPartyGames": group_party_games,
            "fiveStackGames": five_stack_games,
            "uniqueChamps": len(group_champs_seen),
            "totalAugments": group_total_augments,
            "prismaticAugments": group_prismatic_augments,
            "tierCounts": group_tier_counts,
            "busiestDay": busiest_day,
            "hourly": group_hourly,
            "dayOfWeek": group_dow,
            "topAugs": group_top_augs,
            "topAugCombos": {
                "best": group_best_combos,
                "most": group_most_combos,
                "gambleTrap": group_gamble_trap,
            },
            "fastestFirstTurret": group_fastest_turret,
            "funRecords": fun_records,
            "totalDamage": group_total_damage,
            "totalTeammateHeal": group_total_heal,
            "totalTeammateShield": group_total_shield,
            "dmg100k": group_dmg100k,
            "k20": group_k20,
            "a30": group_a30,
            "pris3": group_pris3,
            "svpTotal": group_svp_total,
            "carry1Total": group_carry1_total,
            "carry2Total": group_carry2_total,
            "totalSnowballs": group_snowballs,
            "totalDodged": group_dodged,
            "totalCcHours": round(group_cc_sec / 3600.0, 1),
            "classicSquads": classic_squads,
            "topGroupSvp": top_group_svp,
            "guardians": guardians,
            "combatAvg": group_combat_avg,
            "bloopers": group_bloopers,
            "newFieldsReady": new_fields_ready,
            "epicMoments": epic_moments,
            "civilWar": {"games": civil_games, "records": civil_records},
            "pairs": pairs_out,
        },
        "players": players_out,
    }


def render_report(payload: str, *, collection: bool = False) -> str:
    def asset(filename: str) -> str:
        return TEMPLATE_PATH.with_name(filename).read_text(encoding="utf-8")

    template = asset(TEMPLATE_PATH.name)
    if "__REPORT_DATA_JSON__" not in template:
        raise ValueError("Missing annual report data placeholder")
    template = template.replace("/* ANNUAL_STORIES */", asset("annual_stories.js"), 1)
    if collection:
        template = template.replace("/* COLLECTION_CSS */", asset("collector_pages.css") + asset("collection.css"))
        portraits = {
            path.name: "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")
            for path in sorted((ROOT / "app/public/champions").glob("*.png"))
            if f'"{path.name}"' in payload
        }
        script = "const bookPortraits=" + json.dumps(portraits) + ";\n"
        template = template.replace("/* COLLECTION_JS */", script + asset("collector_pages.js") + asset("collection.js"))
        template = template.replace("<title>", "<title>海克斯典藏册 · ", 1)
    return template.replace("__REPORT_DATA_JSON__", payload, 1)


def main() -> None:
    print("Aggregating Hextech ARAM snapshots...")
    data = build_report_data()
    g = data["group"]
    print(
        f"Loaded {g['playerCount']} players, {g['uniqueGames']} unique Hextech games, "
        f"{len(g['pairs'])} player pairs, newFieldsReady={g['newFieldsReady']}"
    )

    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    for path in (OUTPUT_PATH, COLLECTION_PATH):
        html = render_report(payload, collection=path == COLLECTION_PATH)
        path.write_text(html, encoding="utf-8")
        print(f"Generated {path} ({len(html):,} chars)")


if __name__ == "__main__":
    main()
