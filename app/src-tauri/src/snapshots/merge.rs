use crate::domain::{is_hextech_queue, statistics, teammates::Teammates, Match, HEXTECH_MODE};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

pub(super) fn merge_record(record: &mut Value, older: &Value) -> Result<(), String> {
    // A summoner number alone cannot establish identity across regions.
    if record["region"].as_str().is_none_or(str::is_empty) {
        return Ok(());
    }
    if record["puuid"].as_str().is_none_or(str::is_empty) {
        if let Some(puuid) = older["puuid"].as_str().filter(|p| !p.is_empty()) {
            record["puuid"] = json!(puuid);
        }
    }
    let invalid = || "无法合并格式无效的战绩。".to_owned();
    let Value::Object(mut scoreboards) = record["scoreboards"].take() else {
        return Err(invalid());
    };
    let matches = record["matches"].as_array_mut().ok_or_else(invalid)?;
    let older_matches = older["matches"].as_array().ok_or_else(invalid)?;
    let mut seen = HashSet::with_capacity(matches.len());
    let before = matches.len();
    matches.retain(|game| seen.insert(game["id"].clone()));
    let unique = matches.len();
    let older_by_id: HashMap<_, _> = older_matches
        .iter()
        .filter_map(|game| game["id"].as_str().map(|id| (id, game)))
        .collect();
    for game in matches.iter_mut() {
        if let Some(previous) = game["id"].as_str().and_then(|id| older_by_id.get(id)) {
            for field in [
                "gameVersion",
                "queueId",
                "gameDuration",
                "gameStartTimestamp",
                "gameEndTimestamp",
                "firstTurretKilledTime",
            ] {
                if game[field].is_null() {
                    if let Some(value) = previous.get(field) {
                        game[field] = value.clone();
                    }
                }
            }
            if is_hextech_queue(game["queueId"].as_u64()) {
                game["mode"] = json!(HEXTECH_MODE);
            }
        }
    }
    matches.extend(
        older_matches
            .iter()
            .filter(|game| seen.insert(game["id"].clone()))
            .cloned(),
    );
    let mut changed = before != unique || matches.len() != unique;
    if changed {
        matches.sort_by(|a, b| b["playedOn"].as_str().cmp(&a["playedOn"].as_str()));
    }

    for game in matches.iter() {
        let id = game["id"].as_str().ok_or_else(invalid)?;
        if let Some(older_rows) = older["scoreboards"][id]
            .as_array()
            .filter(|rows| !rows.is_empty())
        {
            let rows = scoreboards.entry(id.to_owned()).or_insert(Value::Null);
            let current: &[Value] = rows.as_array().map_or(&[], Vec::as_slice);
            if current == older_rows.as_slice() {
                continue;
            }
            let merged = merge_scoreboard(current, older_rows);
            if rows.as_array() != Some(&merged) {
                *rows = Value::Array(merged);
                changed = true;
            }
        }
    }
    if changed {
        let matches: Vec<Match> = matches
            .iter()
            .cloned()
            .map(serde_json::from_value)
            .collect::<Result<_, _>>()
            .map_err(|_| invalid())?;
        let mut teammates = Teammates::default();
        let mut opponents = Teammates::default();
        for game in &matches {
            let Some(rows) = scoreboards.get(&game.id).and_then(Value::as_array) else {
                continue;
            };
            let Some(team) = rows
                .iter()
                .find(|row| row["focus"].as_bool() == Some(true))
                .and_then(|row| row["team"].as_u64())
                .filter(|team| *team != 0)
            else {
                continue;
            };
            let players = |same_team| {
                rows.iter().filter_map(move |row| {
                    let row_team = row["team"].as_u64().filter(|team| *team != 0)?;
                    let name = row["name"].as_str()?.trim();
                    let key = row["puuid"]
                        .as_str()
                        .map(str::trim)
                        .filter(|puuid| !puuid.is_empty())
                        .map(|puuid| format!("p:{puuid}"))
                        .unwrap_or_else(|| name.to_owned());
                    (row["focus"].as_bool() != Some(true)
                        && !name.is_empty()
                        && (row_team == team) == same_team)
                        .then(|| (key, name.to_owned()))
                })
            };
            teammates.record(game.outcome, players(true));
            opponents.record(game.outcome, players(false));
        }
        record["statistics"] = json!(statistics::calculate(matches));
        record["teammateSample"] = json!(teammates.covered_games);
        record["opponentSample"] = json!(opponents.covered_games);
        record["teammates"] = json!(teammates.finish());
        record["opponents"] = json!(opponents.finish());
    }
    record["scoreboards"] = Value::Object(scoreboards);
    Ok(())
}

pub(super) fn merge_scoreboard(newer: &[Value], older: &[Value]) -> Vec<Value> {
    let (primary, fallback) = if newer.len() >= older.len() {
        (newer, older)
    } else {
        (older, newer)
    };
    primary
        .iter()
        .cloned()
        .map(|mut row| {
            if let Some(other) = fallback.iter().find(|other| {
                row["slot"] == other["slot"]
                    && row["team"] == other["team"]
                    && row["champion"] == other["champion"]
            }) {
                for field in [
                    "puuid",
                    "name",
                    "damage",
                    "damageTaken",
                    "gold",
                    "minions",
                    "healing",
                    "teammateHealing",
                    "items",
                    "augments",
                    "totalTimeSpentDead",
                    "damageSelfMitigated",
                    "totalDamageShieldedOnTeammates",
                    "timeCCingOthers",
                    "damageDealtToTurrets",
                    "enemyChampionImmobilizations",
                    "snowballsHit",
                    "skillshotsHit",
                    "skillshotsDodged",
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
                    "firstBloodKill",
                    "doubleKills",
                    "goldSpent",
                    "allInPings",
                    "assistMePings",
                    "getBackPings",
                    "onMyWayPings",
                    "spell1Casts",
                    "spell2Casts",
                    "spell3Casts",
                    "spell4Casts",
                    "abilityUses",
                    "effectiveHealAndShielding",
                    "flawlessAces",
                    "hadOpenNexus",
                    "killsNearEnemyTurret",
                    "killsUnderOwnTurret",
                    "knockEnemyIntoTeamAndKill",
                    "multikillsAfterAggressiveFlash",
                    "tookLargeDamageSurvived",
                ] {
                    if row[field].is_null() {
                        if let Some(value) = other.get(field) {
                            row[field] = value.clone();
                        }
                    } else if let (Some(slots), Some(extra)) =
                        (row[field].as_array_mut(), other[field].as_array())
                    {
                        slots.resize(slots.len().max(extra.len()), Value::Null);
                        for (slot, value) in slots.iter_mut().zip(extra) {
                            if slot.is_null() {
                                *slot = value.clone();
                            }
                        }
                    }
                }
            }
            row
        })
        .collect()
}
