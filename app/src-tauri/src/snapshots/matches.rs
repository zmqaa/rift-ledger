use std::{
    collections::HashMap,
    fs,
    io::ErrorKind,
    path::Path,
};

use serde_json::{json, Map, Value};

use super::{merge::merge_scoreboard, write_json};

const SHARD_VERSION: u32 = 1;

fn safe_region(region: Option<&str>) -> &str {
    region
        .map(str::trim)
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 32
                && value.bytes().all(|byte| byte.is_ascii_alphanumeric())
        })
        .unwrap_or("unknown")
}

fn safe_month(played_on: Option<&str>) -> &str {
    played_on
        .map(str::trim)
        .filter(|value| {
            let bytes = value.as_bytes();
            bytes.len() >= 7
                && bytes[0..4].iter().all(u8::is_ascii_digit)
                && bytes[4] == b'-'
                && bytes[5..7].iter().all(u8::is_ascii_digit)
        })
        .map(|value| &value[..7])
        .unwrap_or("unknown")
}

pub(super) fn shard_name(region: Option<&str>, played_on: Option<&str>) -> String {
    format!("{}-{}.json", safe_region(region), safe_month(played_on))
}

fn strip_focus(rows: &[Value]) -> Vec<Value> {
    rows.iter()
        .map(|row| {
            let mut copy = row.clone();
            if let Some(obj) = copy.as_object_mut() {
                obj.remove("focus");
            }
            copy
        })
        .collect()
}

fn read_shard(matches_dir: &Path, shard: &str) -> Result<Map<String, Value>, String> {
    match fs::read(matches_dir.join(shard)) {
        Ok(bytes) => {
            let doc: Value =
                serde_json::from_slice(&bytes).map_err(|_| "对局分片文件格式有误。")?;
            match doc.get("scoreboards").and_then(Value::as_object) {
                Some(map) => Ok(map.clone()),
                None => Err("对局分片缺少计分板数据。".into()),
            }
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(Map::new()),
        Err(_) => Err("无法读取对局分片文件。".into()),
    }
}

/// Extract all scoreboards from `record`, strip per-viewer `focus`, and merge them
/// into the shared `snapshots/matches/{region}-{YYYY-MM}.json` shards.
pub(super) fn store_scoreboards(
    matches_dir: &Path,
    record: &Value,
    stamp: u128,
) -> Result<(), String> {
    let Some(scoreboards) = record.get("scoreboards").and_then(Value::as_object) else {
        return Ok(());
    };
    if scoreboards.is_empty() {
        return Ok(());
    }

    let region = record.get("region").and_then(Value::as_str);
    let mut played_on_by_id: HashMap<&str, &str> = HashMap::new();
    if let Some(matches) = record.get("matches").and_then(Value::as_array) {
        for game in matches {
            if let (Some(id), Some(played_on)) = (
                game.get("id").and_then(Value::as_str),
                game.get("playedOn").and_then(Value::as_str),
            ) {
                played_on_by_id.insert(id, played_on);
            }
        }
    }

    let mut grouped: HashMap<String, Vec<(&str, &[Value])>> = HashMap::new();
    for (id, rows_val) in scoreboards {
        let Some(rows) = rows_val.as_array().filter(|r| !r.is_empty()) else {
            continue;
        };
        let shard = shard_name(region, played_on_by_id.get(id.as_str()).copied());
        grouped.entry(shard).or_default().push((id.as_str(), rows.as_slice()));
    }

    for (idx, (shard, items)) in grouped.into_iter().enumerate() {
        let mut existing = read_shard(matches_dir, &shard)?;
        let mut dirty = false;
        for (id, incoming_rows) in items {
            let clean_incoming = strip_focus(incoming_rows);
            let merged = match existing.get(id).and_then(Value::as_array) {
                Some(current) => strip_focus(&merge_scoreboard(&clean_incoming, current)),
                None => clean_incoming,
            };
            if existing.get(id).and_then(Value::as_array) != Some(&merged) {
                existing.insert(id.to_owned(), Value::Array(merged));
                dirty = true;
            }
        }
        if dirty {
            write_json(
                matches_dir,
                &shard,
                &json!({ "version": SHARD_VERSION, "scoreboards": existing }),
                stamp.saturating_add(idx as u128),
            )?;
        }
    }
    Ok(())
}

fn find_focus_index(rows: &[Value], record: &Value, game: &Value) -> Option<usize> {
    let rec_puuid = record
        .get("puuid")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(puuid) = rec_puuid {
        if let Some(idx) = rows.iter().position(|row| {
            row.get("puuid")
                .and_then(Value::as_str)
                .map(str::trim)
                == Some(puuid)
        }) {
            return Some(idx);
        }
    }

    let name = record
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let tag = record
        .get("tag")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if !name.is_empty() {
        let riot_id = if !tag.is_empty() {
            Some(format!("{name}#{tag}"))
        } else {
            None
        };
        if let Some(ref full) = riot_id {
            if let Some(idx) = rows.iter().position(|row| {
                row.get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    == Some(full.as_str())
            }) {
                return Some(idx);
            }
        }
        if let Some(idx) = rows.iter().position(|row| {
            row.get("name")
                .and_then(Value::as_str)
                .map(str::trim)
                .is_some_and(|rname| {
                    rname == name || rname.split('#').next() == Some(name)
                })
        }) {
            return Some(idx);
        }
    }

    // Fallback 1: unique champion + K/D/A match (for renamed players before puuid is backfilled)
    let champ = game.get("champion").and_then(Value::as_str);
    let kills = game.get("kills").and_then(Value::as_u64);
    let deaths = game.get("deaths").and_then(Value::as_u64);
    let assists = game.get("assists").and_then(Value::as_u64);
    if let (Some(c), Some(k), Some(d), Some(a)) = (champ, kills, deaths, assists) {
        let mut matched = rows.iter().enumerate().filter(|(_, row)| {
            row.get("champion").and_then(Value::as_str) == Some(c)
                && row.get("kills").and_then(Value::as_u64) == Some(k)
                && row.get("deaths").and_then(Value::as_u64) == Some(d)
                && row.get("assists").and_then(Value::as_u64) == Some(a)
        });
        if let (Some((idx, _)), None) = (matched.next(), matched.next()) {
            return Some(idx);
        }
    }
    // Fallback 2: unique champion match (for minimal/partial scoreboard rows)
    if let Some(c) = champ {
        let mut matched = rows
            .iter()
            .enumerate()
            .filter(|(_, row)| row.get("champion").and_then(Value::as_str) == Some(c));
        if let (Some((idx, _)), None) = (matched.next(), matched.next()) {
            return Some(idx);
        }
    }
    None
}

fn attach_focus(rows: &[Value], record: &Value, game: &Value) -> Vec<Value> {
    let focus_idx = find_focus_index(rows, record, game);
    rows.iter()
        .enumerate()
        .map(|(idx, row)| {
            let mut copy = row.clone();
            if let Some(obj) = copy.as_object_mut() {
                obj.insert("focus".into(), Value::Bool(focus_idx == Some(idx)));
            }
            copy
        })
        .collect()
}

/// Hydrate `record["scoreboards"]` from shared `snapshots/matches/` shards,
/// dynamically computing `focus: true/false` for `record`'s player identity.
pub(super) fn hydrate_record(matches_dir: &Path, record: &mut Value) -> Result<(), String> {
    let region = record.get("region").and_then(Value::as_str).map(str::to_owned);
    let Some(matches_vec) = record.get("matches").and_then(Value::as_array).cloned() else {
        return Ok(());
    };

    let mut shard_cache: HashMap<String, Map<String, Value>> = HashMap::new();
    for game in &matches_vec {
        let shard = shard_name(region.as_deref(), game.get("playedOn").and_then(Value::as_str));
        if !shard_cache.contains_key(&shard) {
            shard_cache.insert(shard.clone(), read_shard(matches_dir, &shard)?);
        }
    }

    let existing_inline = record
        .get("scoreboards")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    let mut hydrated = Map::with_capacity(matches_vec.len());

    for game in &matches_vec {
        let Some(id) = game.get("id").and_then(Value::as_str) else {
            continue;
        };
        let shard = shard_name(region.as_deref(), game.get("playedOn").and_then(Value::as_str));
        let shared_rows = shard_cache
            .get(&shard)
            .and_then(|map| map.get(id))
            .and_then(Value::as_array);
        let inline_rows = existing_inline.get(id).and_then(Value::as_array);

        let merged_rows = match (shared_rows, inline_rows) {
            (Some(shared), Some(inline)) if !inline.is_empty() => {
                Some(merge_scoreboard(shared, inline))
            }
            (Some(shared), _) if !shared.is_empty() => Some(shared.clone()),
            (_, Some(inline)) if !inline.is_empty() => Some(inline.clone()),
            _ => None,
        };
        if let Some(rows) = merged_rows {
            hydrated.insert(id.to_owned(), Value::Array(attach_focus(&rows, record, game)));
        }
    }

    if let Some(obj) = record.as_object_mut() {
        obj.insert("scoreboards".into(), Value::Object(hydrated));
    }
    Ok(())
}
