mod matches;
mod merge;

use matches::{hydrate_record, store_scoreboards};
use merge::merge_record;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs::{self, File, OpenOptions},
    io::{BufWriter, ErrorKind, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

const ARCHIVE: &str = "recent.json";
const PREVIEW_SNAPSHOT: &str = "violetad-81583-offline.json";
const PLAYERS: &str = "players";
const MATCHES: &str = "matches";
const INDEX: &str = "index.json";
const INDEX_VERSION: u32 = 2;
const SNAPSHOT_VERSION: u32 = 2;

#[derive(Deserialize, Serialize)]
struct IndexEntry {
    file: String,
    summary: Value,
}

#[derive(Deserialize)]
struct ArchiveIndex {
    version: u32,
    entries: Vec<IndexEntry>,
}

#[derive(Default)]
pub struct SnapshotStore(Arc<Mutex<()>>);

pub fn app_root() -> std::io::Result<PathBuf> {
    let executable = std::env::current_exe()?;
    let beside_app = executable
        .parent()
        .ok_or_else(|| std::io::Error::new(ErrorKind::NotFound, "找不到程序所在目录。"))?;
    if !tauri::is_dev() {
        return Ok(beside_app.to_path_buf());
    }
    Ok(beside_app
        .ancestors()
        .find(|path| path.join("app/src-tauri/tauri.conf.json").is_file())
        .unwrap_or(beside_app)
        .to_path_buf())
}

pub fn directory() -> Result<PathBuf, String> {
    app_root()
        .map(|root| root.join("snapshots"))
        .map_err(|_| "找不到程序所在目录。".into())
}

fn key(record: &Value) -> (&Value, &Value, Option<(&Value, &Value, &Value)>) {
    let unknown_region = record["region"]
        .as_str()
        .filter(|region| !region.is_empty())
        .is_none();
    (
        &record["region"],
        &record["number"],
        unknown_region.then(|| (&record["name"], &record["tag"], &record["limit"])),
    )
}

fn read_legacy(directory: &Path) -> Result<Vec<Value>, String> {
    let path = directory.join(ARCHIVE);
    match fs::read(path) {
        Ok(bytes) => {
            let entries: Vec<Value> =
                serde_json::from_slice(&bytes).map_err(|_| "近期快照文件格式有误。")?;
            let mut players: Vec<Value> = Vec::new();
            for entry in entries {
                let record = &entry["record"];
                if let Some(saved) = players
                    .iter_mut()
                    .find(|saved| key(&saved["record"]) == key(record))
                {
                    merge_record(&mut saved["record"], record)?;
                } else {
                    players.push(entry);
                }
            }
            Ok(players)
        }
        Err(error) if error.kind() == ErrorKind::NotFound => match fs::read(directory.join(PREVIEW_SNAPSHOT)) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map(|seed| vec![seed])
                .map_err(|_| "默认快照文件格式有误。".into()),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(Vec::new()),
            Err(_) => Err("无法读取默认快照。".into()),
        },
        Err(_) => Err("无法读取近期快照。".into()),
    }
}

fn lock_archive(directory: &Path) -> Result<File, String> {
    fs::create_dir_all(directory).map_err(|_| "无法创建快照目录。")?;
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(directory.join(".recent.lock"))
        .map_err(|_| "无法打开近期快照锁。")?;
    file.lock().map_err(|_| "无法锁定近期快照。")?;
    Ok(file)
}

fn timestamp() -> Result<std::time::Duration, String> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "系统时间无效。".into())
}

fn summarize(snapshot: &Value) -> Result<Value, String> {
    let record = &snapshot["record"];
    let matches = record["matches"].as_array().ok_or("快照缺少对局列表。")?;
    let dates = || matches.iter().filter_map(|game| game["playedOn"].as_str());
    Ok(json!({
        "region": record["region"], "number": record["number"], "name": record["name"],
        "tag": record["tag"], "limit": record["limit"], "own": record["own"].as_bool().unwrap_or(false),
        "matchCount": matches.len(), "oldest": dates().min(), "latest": dates().max(),
        "savedAt": snapshot["savedAt"],
    }))
}

fn read_index(directory: &Path) -> Result<Vec<IndexEntry>, String> {
    match fs::read(directory.join(PLAYERS).join(INDEX)) {
        Ok(bytes) => {
            let index: ArchiveIndex =
                serde_json::from_slice(&bytes).map_err(|_| "快照索引格式有误。")?;
            match index.version {
                INDEX_VERSION => Ok(index.entries),
                1 => migrate_v1_to_v2(directory, index.entries),
                _ => Err("此版本无法读取当前快照索引。".into()),
            }
        }
        Err(error) if error.kind() == ErrorKind::NotFound => migrate(directory),
        Err(_) => Err("无法读取快照索引。".into()),
    }
}

fn write_index(players: &Path, entries: &[IndexEntry], stamp: u128) -> Result<(), String> {
    write_json(
        players,
        INDEX,
        &json!({ "version": INDEX_VERSION, "entries": entries }),
        stamp,
    )
}

fn strip_scoreboards_for_disk(snapshot: &Value) -> Value {
    let mut compact = snapshot.clone();
    compact["version"] = json!(SNAPSHOT_VERSION);
    if let Some(rec) = compact.get_mut("record").and_then(Value::as_object_mut) {
        rec.insert("scoreboards".into(), json!({}));
    }
    compact
}

fn migrate_v1_to_v2(directory: &Path, v1_entries: Vec<IndexEntry>) -> Result<Vec<IndexEntry>, String> {
    let players = directory.join(PLAYERS);
    let matches_dir = directory.join(MATCHES);
    let now = timestamp()?.as_nanos();
    let mut new_entries = Vec::with_capacity(v1_entries.len());
    let mut old_files = Vec::with_capacity(v1_entries.len());

    for (position, entry) in v1_entries.iter().enumerate() {
        let raw = read_player_raw(&players, entry)?;
        store_scoreboards(
            &matches_dir,
            &raw["record"],
            now.saturating_add((position as u128) * 1000),
        )?;
        let compact = strip_scoreboards_for_disk(&raw);
        let new_entry = write_player(&players, &compact, now, position)?;
        new_entries.push(new_entry);
        old_files.push(entry.file.clone());
    }

    write_index(&players, &new_entries, now)?;
    for file in old_files {
        if let Ok(path) = player_path(&players, &file) {
            let _ = fs::remove_file(path);
        }
    }
    Ok(new_entries)
}

fn migrate(directory: &Path) -> Result<Vec<IndexEntry>, String> {
    let legacy = read_legacy(directory)?;
    let players = directory.join(PLAYERS);
    let matches_dir = directory.join(MATCHES);
    let now = timestamp()?.as_nanos();
    let mut index = Vec::with_capacity(legacy.len());
    for (position, snapshot) in legacy.iter().enumerate() {
        store_scoreboards(
            &matches_dir,
            &snapshot["record"],
            now.saturating_add((position as u128) * 1000),
        )?;
        let compact = strip_scoreboards_for_disk(snapshot);
        index.push(write_player(&players, &compact, now, position)?);
    }
    // Publish the index only when every player file is complete.
    write_index(&players, &index, now)?;
    Ok(index)
}

fn player_path(players: &Path, file: &str) -> Result<PathBuf, String> {
    let stem = file
        .strip_suffix(".json")
        .filter(|stem| stem.starts_with("player-"));
    if !stem.is_some_and(|stem| {
        stem.bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    }) {
        return Err("快照索引包含无效的文件名。".into());
    }
    Ok(players.join(file))
}

fn read_player_raw(players: &Path, entry: &IndexEntry) -> Result<Value, String> {
    let bytes = fs::read(player_path(players, &entry.file)?).map_err(|_| "无法读取玩家快照。")?;
    let snapshot: Value = serde_json::from_slice(&bytes).map_err(|_| "玩家快照格式有误。")?;
    if key(&snapshot["record"]) != key(&entry.summary) {
        return Err("玩家快照与索引不一致。".into());
    }
    Ok(snapshot)
}

fn read_player(directory: &Path, entry: &IndexEntry) -> Result<Value, String> {
    let players = directory.join(PLAYERS);
    let mut snapshot = read_player_raw(&players, entry)?;
    if snapshot["version"].as_u64() == Some(SNAPSHOT_VERSION as u64) {
        hydrate_record(&directory.join(MATCHES), &mut snapshot["record"])?;
    }
    Ok(snapshot)
}

fn read_one(directory: &Path, identity: &Value) -> Result<Value, String> {
    let _lock = lock_archive(directory)?;
    let entries = read_index(directory)?;
    let entry = entries
        .iter()
        .find(|entry| key(&entry.summary) == key(identity))
        .ok_or("这份快照已不存在，请重新打开应用。")?;
    read_player(directory, entry)
}

fn write_player(
    players: &Path,
    snapshot: &Value,
    stamp: u128,
    position: usize,
) -> Result<IndexEntry, String> {
    let summary = summarize(snapshot)?;
    let safe_part = |field: &str| {
        summary[field]
            .as_str()
            .filter(|value| {
                !value.is_empty()
                    && value.len() <= 32
                    && value.bytes().all(|byte| byte.is_ascii_alphanumeric())
            })
            .unwrap_or("unknown")
    };
    let file = format!(
        "player-{}-{}-{}-{stamp}-{position}.json",
        safe_part("region"),
        safe_part("number"),
        std::process::id()
    );
    write_json(players, &file, snapshot, stamp)?;
    Ok(IndexEntry { file, summary })
}

fn save(directory: &Path, mut record: Value) -> Result<Value, String> {
    if !record["number"].is_string() || !record["limit"].is_u64() || !record["matches"].is_array() {
        return Err("无法保存格式无效的战绩。".into());
    }
    let _lock = lock_archive(directory)?;
    let players = directory.join(PLAYERS);
    let matches_dir = directory.join(MATCHES);
    let mut entries = read_index(directory)?;
    let previous = entries
        .iter()
        .position(|entry| key(&entry.summary) == key(&record))
        .map(|position| entries.remove(position));
    if let Some(previous) = &previous {
        merge_record(&mut record, &read_player(directory, previous)?["record"])?;
    }
    let now = timestamp()?;
    store_scoreboards(&matches_dir, &record, now.as_nanos())?;
    let mut snapshot = json!({ "version": SNAPSHOT_VERSION, "record": record, "savedAt": now.as_millis() as u64 });
    let compact = strip_scoreboards_for_disk(&snapshot);
    let entry = write_player(&players, &compact, now.as_nanos(), 0)?;
    snapshot["summary"] = entry.summary.clone();
    entries.insert(0, entry);
    if let Err(error) = write_index(&players, &entries, now.as_nanos()) {
        let _ = fs::remove_file(players.join(&entries[0].file));
        return Err(error);
    }
    if let Some(previous) = previous {
        let _ = fs::remove_file(player_path(&players, &previous.file)?);
    }
    Ok(snapshot)
}

fn write_json(
    directory: &Path,
    name: &str,
    value: &impl Serialize,
    stamp: u128,
) -> Result<(), String> {
    fs::create_dir_all(directory).map_err(|_| "无法创建快照目录。")?;
    let temp = directory.join(format!(".recent-{}-{}.tmp", std::process::id(), stamp));
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|_| "无法创建近期快照文件。")?;
    let mut writer = BufWriter::new(file);
    let written = serde_json::to_writer(&mut writer, value).is_ok()
        && writer
            .flush()
            .and_then(|()| writer.get_ref().sync_all())
            .is_ok();
    drop(writer);
    if !written || fs::rename(&temp, directory.join(name)).is_err() {
        let _ = fs::remove_file(temp);
        return Err("无法写入近期快照。".into());
    }
    Ok(())
}

fn delete(directory: &Path, identity: Value) -> Result<(), String> {
    let _lock = lock_archive(directory)?;
    let players = directory.join(PLAYERS);
    let mut entries = read_index(directory)?;
    let Some(position) = entries
        .iter()
        .position(|entry| key(&entry.summary) == key(&identity))
    else {
        return Ok(());
    };
    let file = player_path(&players, &entries.remove(position).file)?;
    write_index(&players, &entries, timestamp()?.as_nanos())?;
    let _ = fs::remove_file(file);
    Ok(())
}

#[tauri::command]
pub async fn list_recent_snapshots(
    store: tauri::State<'_, SnapshotStore>,
) -> Result<Vec<Value>, String> {
    let lock = Arc::clone(&store.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| "近期快照暂不可用。")?;
        let directory = directory()?;
        let _archive = lock_archive(&directory)?;
        Ok(read_index(&directory)?
            .into_iter()
            .map(|entry| entry.summary)
            .collect())
    })
    .await
    .map_err(|_| "无法读取近期快照。")?
}

#[tauri::command]
pub async fn get_recent_snapshot(
    identity: Value,
    store: tauri::State<'_, SnapshotStore>,
) -> Result<Value, String> {
    let lock = Arc::clone(&store.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| "近期快照暂不可用。")?;
        read_one(&directory()?, &identity)
    })
    .await
    .map_err(|_| "无法读取玩家快照。")?
}

#[tauri::command]
pub async fn save_recent_snapshot(
    record: Value,
    store: tauri::State<'_, SnapshotStore>,
) -> Result<Value, String> {
    let lock = Arc::clone(&store.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| "近期快照暂不可用。")?;
        save(&directory()?, record)
    })
    .await
    .map_err(|_| "无法保存近期快照。")?
}

#[tauri::command]
pub async fn export_snapshot(record: Value) -> Result<String, String> {
    let directory = directory()?.join("exports");
    tauri::async_runtime::spawn_blocking(move || export(&directory, record))
        .await
        .map_err(|_| "快照导出失败。")?
}

fn export(directory: &Path, record: Value) -> Result<String, String> {
    fs::create_dir_all(directory).map_err(|_| "无法创建快照导出目录。")?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "系统时间无效。")?;
    let path = directory.join(format!("rift-ledger-{}.json", stamp.as_nanos()));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| "无法创建导出的快照文件。")?;
    let snapshot = serde_json::json!({ "version": 1, "record": record });
    let written = serde_json::to_writer(&mut file, &snapshot).is_ok() && file.flush().is_ok();
    drop(file);
    if !written {
        let _ = fs::remove_file(&path);
        return Err("无法写入导出的快照。".into());
    }
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn delete_recent_snapshot(
    identity: Value,
    store: tauri::State<'_, SnapshotStore>,
) -> Result<(), String> {
    let lock = Arc::clone(&store.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = lock.lock().map_err(|_| "近期快照暂不可用。")?;
        delete(&directory()?, identity)
    })
    .await
    .map_err(|_| "无法删除近期快照。")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::statistics;

    fn record(region: &str, number: usize, limit: usize, start: usize, end: usize) -> Value {
        let matches: Vec<_> = (start..end).rev().map(|id| json!({
            "id": id.to_string(), "playedOn": if id < 1000 { "2026-12-01" } else { "2026-12-02" },
            "champion": "盖伦", "mode": "单双排", "outcome": "win",
            "kills": 3, "deaths": 1, "assists": 2, "minutes": 25,
        })).collect();
        let statistics = statistics::calculate(
            matches
                .iter()
                .cloned()
                .map(|game| serde_json::from_value(game).unwrap()),
        );
        json!({
            "region": region, "number": number.to_string(), "limit": limit,
            "matches": matches, "scoreboards": {}, "statistics": statistics,
        })
    }

    #[test]
    fn exports_an_importable_snapshot_to_a_new_file_each_time() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory =
            std::env::temp_dir().join(format!("rift-export-{}-{stamp}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        let record = json!({ "number": "42", "matches": [], "limit": 20 });
        let first = export(&directory, record.clone()).unwrap();
        let second = export(&directory, record.clone()).unwrap();
        assert_ne!(first, second);
        for path in [first, second] {
            let contents = fs::read(&path).unwrap();
            fs::remove_file(path).unwrap();
            let snapshot: Value = serde_json::from_slice(&contents).unwrap();
            assert_eq!(snapshot, json!({ "version": 1, "record": record }));
        }
        fs::remove_dir(directory).unwrap();
    }

    #[test]
    fn accumulates_legacy_and_new_snapshots_without_evicting_players() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory =
            std::env::temp_dir().join(format!("rift-snapshots-{}-{stamp}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        let old = record("HN1", 0, 1000, 0, 1000);
        let mut overlapping = record("HN1", 0, 1500, 100, 1100);
        let mut recent = record("HN1", 0, 20, 1090, 1110);
        overlapping["matches"][0]["mode"] = json!("海克斯大乱斗");
        overlapping["matches"][0]["queueId"] = json!(3270);
        overlapping["matches"][0]["gameDuration"] = json!(1508);
        overlapping["scoreboards"]["1099"] = json!([
            { "slot": 1, "team": 100, "champion": "盖伦", "focus": true, "items": [1001, 1002], "damage": 4500,
              "totalTimeSpentDead": 31, "totalDamageShieldedOnTeammates": 0 },
            { "slot": 2, "team": 100, "champion": "拉克丝", "focus": false, "name": "队友#CN1" },
        ]);
        recent["scoreboards"]["1099"] = json!([
            { "slot": 1, "team": 100, "champion": "盖伦", "focus": true, "items": [null, 1003] },
            { "slot": 2, "team": 100, "champion": "拉克丝", "focus": false, "name": null },
        ]);
        fs::write(
            directory.join(PREVIEW_SNAPSHOT),
            json!({ "version": 1, "record": old }).to_string(),
        )
        .unwrap();
        assert_eq!(read_legacy(&directory).unwrap().len(), 1);
        let backup = json!([
            { "version": 1, "savedAt": 2, "record": overlapping },
            { "version": 1, "savedAt": 1, "record": old },
        ])
        .to_string();
        fs::write(directory.join(ARCHIVE), &backup).unwrap();
        let legacy = read_index(&directory).unwrap();
        let players = directory.join(PLAYERS);
        assert_eq!(legacy.len(), 1);
        assert_eq!(legacy[0].summary["matchCount"], 1100);
        assert_eq!(legacy[0].summary["savedAt"], 2);
        assert!(!legacy[0]
            .summary
            .as_object()
            .unwrap()
            .contains_key("matches"));
        assert_eq!(
            read_one(&directory, &recent).unwrap()["record"]["matches"]
                .as_array()
                .unwrap()
                .len(),
            1100
        );

        save(&directory, recent.clone()).unwrap();
        let saved = save(&directory, recent.clone()).unwrap();
        let merged = &saved["record"];
        assert_eq!(merged["limit"], 20);
        assert_eq!(merged["matches"].as_array().unwrap().len(), 1110);
        assert_eq!(merged["matches"][0]["id"], "1109");
        assert_eq!(merged["matches"][1109]["id"], "0");
        assert_eq!(merged["matches"][10]["id"], "1099");
        assert_eq!(merged["matches"][10]["mode"], "海克斯大乱斗");
        assert_eq!(merged["matches"][10]["queueId"], 3270);
        assert_eq!(merged["matches"][10]["gameDuration"], 1508);
        assert_eq!(merged["statistics"]["games"], 1110);
        assert_eq!(merged["teammateSample"], 1);
        assert_eq!(merged["teammates"][0]["name"], "队友#CN1");
        assert_eq!(
            merged["scoreboards"]["1099"][0]["items"],
            json!([1001, 1003])
        );
        assert_eq!(merged["scoreboards"]["1099"][0]["damage"], 4500);
        assert_eq!(merged["scoreboards"]["1099"][0]["totalTimeSpentDead"], 31);
        assert_eq!(merged["scoreboards"]["1099"][0]["totalDamageShieldedOnTeammates"], 0);
        let persisted = read_one(&directory, &recent).unwrap();
        assert_eq!(persisted["record"], saved["record"]);
        assert_eq!(persisted["savedAt"], saved["savedAt"]);

        for index in 1..=21 {
            save(&directory, record("HN1", index, 20, 0, 0)).unwrap();
        }
        let other_region = record("HN2", 0, 20, 0, 1);
        save(&directory, other_region.clone()).unwrap();
        let entries = read_index(&directory).unwrap();
        assert_eq!(entries.len(), 23);
        assert_eq!(entries[22].summary, saved["summary"]);
        let other_file = entries[0].file.clone();
        let other_bytes = fs::read(players.join(&other_file)).unwrap();

        delete(&directory, recent).unwrap();
        let entries = read_index(&directory).unwrap();
        assert_eq!(entries.len(), 22);
        assert_eq!(entries[0].file, other_file);
        assert_eq!(fs::read(players.join(&other_file)).unwrap(), other_bytes);
        assert_eq!(
            read_player(&directory, &entries[0]).unwrap()["record"],
            other_region
        );
        assert!(!players.join(&legacy[0].file).exists());
        assert_eq!(fs::read_to_string(directory.join(ARCHIVE)).unwrap(), backup);
        fs::remove_dir_all(&directory).unwrap();
    }

    #[test]
    fn shares_match_scoreboards_across_players_and_hydrates_focus_by_identity() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory =
            std::env::temp_dir().join(format!("rift-v2-shared-{}-{stamp}", std::process::id()));
        fs::create_dir(&directory).unwrap();

        let mut player_a = record("HN1", 101, 20, 900, 901);
        player_a["name"] = json!("Alpha");
        player_a["tag"] = json!("1001");
        player_a["puuid"] = json!("puuid-a");
        player_a["scoreboards"] = json!({
            "900": [
                { "slot": 1, "team": 100, "puuid": "puuid-a", "name": "Alpha#1001", "champion": "盖伦", "focus": true, "won": true, "kills": 3, "deaths": 1, "assists": 2, "damage": 12000, "damageTaken": null },
                { "slot": 2, "team": 100, "puuid": "puuid-b", "name": "Beta#2002", "champion": "拉克丝", "focus": false, "won": true, "kills": 5, "deaths": 2, "assists": 9, "damage": 18000, "damageTaken": null }
            ]
        });

        let mut player_b = record("HN1", 202, 20, 900, 901);
        player_b["name"] = json!("Beta");
        player_b["tag"] = json!("2002");
        player_b["puuid"] = json!("puuid-b");
        player_b["matches"][0]["champion"] = json!("拉克丝");
        player_b["matches"][0]["kills"] = json!(5);
        player_b["matches"][0]["deaths"] = json!(2);
        player_b["matches"][0]["assists"] = json!(9);
        player_b["scoreboards"] = json!({
            "900": [
                { "slot": 1, "team": 100, "puuid": "puuid-a", "name": "Alpha#1001", "champion": "盖伦", "focus": false, "won": true, "kills": 3, "deaths": 1, "assists": 2, "damage": 12000, "damageTaken": 25000 },
                { "slot": 2, "team": 100, "puuid": "puuid-b", "name": "Beta#2002", "champion": "拉克丝", "focus": true, "won": true, "kills": 5, "deaths": 2, "assists": 9, "damage": 18000, "damageTaken": 9000 }
            ]
        });

        save(&directory, player_a.clone()).unwrap();
        save(&directory, player_b.clone()).unwrap();

        // Shared shard must exist and contain no `focus` key
        let shard_raw: Value = serde_json::from_slice(
            &fs::read(directory.join(MATCHES).join("HN1-2026-12.json")).unwrap(),
        )
        .unwrap();
        assert!(shard_raw["scoreboards"]["900"][0].get("focus").is_none());
        assert_eq!(shard_raw["scoreboards"]["900"][0]["damageTaken"], 25000);

        // Reading player A dynamically hydrates focus=true ONLY on Alpha, AND inherits Beta's damageTaken!
        let loaded_a = read_one(&directory, &player_a).unwrap()["record"].clone();
        assert_eq!(loaded_a["scoreboards"]["900"][0]["focus"], true);
        assert_eq!(loaded_a["scoreboards"]["900"][1]["focus"], false);
        assert_eq!(loaded_a["scoreboards"]["900"][0]["damageTaken"], 25000);

        // Reading player B dynamically hydrates focus=true ONLY on Beta!
        let loaded_b = read_one(&directory, &player_b).unwrap()["record"].clone();
        assert_eq!(loaded_b["scoreboards"]["900"][0]["focus"], false);
        assert_eq!(loaded_b["scoreboards"]["900"][1]["focus"], true);

        fs::remove_dir_all(&directory).unwrap();
    }

    #[test]
    #[ignore = "requires an explicitly authorized, logged-in local League client"]
    fn live_batch_refresh_all_snapshots() {
        let dir = directory().expect("snapshots dir not found");
        println!("Snapshots directory: {}", dir.display());
        let entries = {
            let _lock = lock_archive(&dir).expect("failed to lock archive");
            read_index(&dir).expect("failed to read/migrate index")
        };
        println!("Index ready (v2 migrated if needed): {} entries.", entries.len());

        let limit: usize = std::env::var("RIFT_LEDGER_BATCH_LIMIT")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(1000);

        let mut seen = std::collections::HashSet::new();
        let mut targets = Vec::new();
        if let Ok(custom) = std::env::var("RIFT_LEDGER_BATCH_TARGETS") {
            for item in custom.split(',') {
                let riot_id = item.trim();
                if !riot_id.is_empty() && seen.insert(riot_id.to_owned()) {
                    targets.push(riot_id.to_owned());
                }
            }
        } else {
            for entry in &entries {
                let name = entry.summary["name"].as_str().unwrap_or("").trim();
                let tag = entry.summary["tag"].as_str().unwrap_or("").trim();
                if !name.is_empty() && !tag.is_empty() {
                    let riot_id = format!("{name}#{tag}");
                    if seen.insert(riot_id.clone()) {
                        targets.push(riot_id);
                    }
                }
            }
        }
        println!("Refreshing {} players with limit={} each...", targets.len(), limit);

        let mut ok_count = 0usize;
        let mut fail_count = 0usize;
        for (idx, riot_id) in targets.iter().enumerate() {
            let t0 = std::time::Instant::now();
            print!("[{}/{}] Querying {} ... ", idx + 1, targets.len(), riot_id);
            let _ = std::io::stdout().flush();
            let fetched = tauri::async_runtime::block_on(
                crate::sources::local::query_record(Some(riot_id), limit, || false),
            );
            match fetched {
                Ok(rec) => {
                    let val = serde_json::to_value(&rec).expect("serialize record");
                    let fetched_len = val["matches"].as_array().map_or(0, Vec::len);
                    let partial = val["partial"].as_bool().unwrap_or(false);
                    let has_puuid = val["puuid"].as_str().is_some_and(|s| !s.is_empty());
                    match save(&dir, val) {
                        Ok(saved) => {
                            let total_len = saved["summary"]["matchCount"].as_u64().unwrap_or(0);
                            println!(
                                "OK in {:.1}s | fetched={} (partial={}) | total={} | puuid={}",
                                t0.elapsed().as_secs_f64(),
                                fetched_len,
                                partial,
                                total_len,
                                has_puuid
                            );
                            ok_count += 1;
                        }
                        Err(e) => {
                            println!("SAVE FAILED: {e}");
                            fail_count += 1;
                        }
                    }
                }
                Err(e) => {
                    println!("QUERY FAILED in {:.1}s: {:?}", t0.elapsed().as_secs_f64(), e);
                    fail_count += 1;
                }
            }
            if idx + 1 < targets.len() {
                std::thread::sleep(std::time::Duration::from_millis(1200));
            }
        }
        println!("Batch refresh complete: {} succeeded, {} failed.", ok_count, fail_count);
        assert_eq!(fail_count, 0, "Some players failed during batch refresh");
    }
}
