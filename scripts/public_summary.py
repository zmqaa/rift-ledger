"""Export only the public annual report's display fields to the web build."""
import argparse
import json
from pathlib import Path

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("report", type=Path)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    source = args.report.read_text(encoding="utf-8").split("const REPORT_DATA = ", 1)[1]
    data, _ = json.JSONDecoder().raw_decode(source)
    players = []
    for player in data["players"]:
        row = {k: player[k] for k in ("name", "id", "games", "winRate", "hours", "avgKda")}
        row["champions"] = [{k: champ[k] for k in ("name", "games", "winRate")}
                            for champ in player["topChamps"][:5]]
        players.append(row)
    if not players or len({p["id"] for p in players}) != len(players):
        raise ValueError("年报玩家列表为空或标识重复")
    args.dest.write_text(json.dumps(players, ensure_ascii=False), encoding="utf-8")

if __name__ == "__main__":
    main()
