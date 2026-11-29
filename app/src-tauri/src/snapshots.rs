use serde_json::Value;
use std::{
    fs::{self, OpenOptions},
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

const LIMIT: usize = 10;
const ARCHIVE: &str = "recent.json";
const SEED: &str = "violetad-81583-offline.json";

#[derive(Default)]
pub struct SnapshotStore(Mutex<()>);

pub fn app_root() -> std::io::Result<PathBuf> {
    let executable = std::env::current_exe()?;
    let beside_app = executable.parent().ok_or_else(|| {
        std::io::Error::new(ErrorKind::NotFound, "找不到程序所在目录。")
    })?;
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

fn key(snapshot: &Value) -> (&Value, &Value, &Value) {
    let record = &snapshot["record"];
    (&record["region"], &record["number"], &record["limit"])
}

fn read(directory: &Path) -> Result<Vec<Value>, String> {
    let path = directory.join(ARCHIVE);
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "近期快照文件格式有误。".into()),
        Err(error) if error.kind() == ErrorKind::NotFound => match fs::read(directory.join(SEED)) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map(|seed| vec![seed])
                .map_err(|_| "默认快照文件格式有误。".into()),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(Vec::new()),
            Err(_) => Err("无法读取默认快照。".into()),
        },
        Err(_) => Err("无法读取近期快照。".into()),
    }
}

fn save(directory: &Path, record: Value) -> Result<(), String> {
    if !record["number"].is_string() || !record["limit"].is_u64() || !record["matches"].is_array() {
        return Err("无法保存格式无效的战绩。".into());
    }
    let mut entries = read(directory)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "系统时间无效。")?;
    let snapshot =
        serde_json::json!({ "version": 1, "record": record, "savedAt": now.as_millis() as u64 });
    entries.retain(|entry| key(entry) != key(&snapshot));
    entries.insert(0, snapshot);
    entries.truncate(LIMIT);
    write(directory, &entries, now.as_nanos())
}

fn write(directory: &Path, entries: &[Value], stamp: u128) -> Result<(), String> {
    fs::create_dir_all(directory).map_err(|_| "无法创建快照目录。")?;
    let temp = directory.join(format!(
        ".recent-{}-{}.tmp",
        std::process::id(),
        stamp
    ));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|_| "无法创建近期快照文件。")?;
    let written = serde_json::to_writer(&mut file, entries).is_ok()
        && file.flush().and_then(|()| file.sync_all()).is_ok();
    drop(file);
    if !written || fs::rename(&temp, directory.join(ARCHIVE)).is_err() {
        let _ = fs::remove_file(temp);
        return Err("无法写入近期快照。".into());
    }
    Ok(())
}

fn delete(directory: &Path, region: Option<String>, number: String, limit: u64) -> Result<(), String> {
    let mut entries = read(directory)?;
    let identity = serde_json::json!({ "record": { "region": region, "number": number, "limit": limit } });
    let before = entries.len();
    entries.retain(|entry| key(entry) != key(&identity));
    if entries.len() == before {
        return Ok(());
    }
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_| "系统时间无效。")?;
    write(directory, &entries, stamp.as_nanos())
}

#[tauri::command]
pub fn list_recent_snapshots(store: tauri::State<'_, SnapshotStore>) -> Result<Vec<Value>, String> {
    let _lock = store.0.lock().map_err(|_| "近期快照暂不可用。")?;
    read(&directory()?)
}

#[tauri::command]
pub fn save_recent_snapshot(
    record: Value,
    store: tauri::State<'_, SnapshotStore>,
) -> Result<(), String> {
    let _lock = store.0.lock().map_err(|_| "近期快照暂不可用。")?;
    save(&directory()?, record)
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
pub fn delete_recent_snapshot(
    region: Option<String>,
    number: String,
    limit: u64,
    store: tauri::State<'_, SnapshotStore>,
) -> Result<(), String> {
    let _lock = store.0.lock().map_err(|_| "近期快照暂不可用。")?;
    delete(&directory()?, region, number, limit)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn exports_an_importable_snapshot_to_a_new_file_each_time() {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let directory = std::env::temp_dir().join(format!("rift-export-{}-{stamp}", std::process::id()));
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
    fn keeps_latest_ten_and_replaces_matching_query() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory =
            std::env::temp_dir().join(format!("rift-snapshots-{}-{stamp}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        let record = |number: usize, limit: usize| json!({ "region": "HN1", "number": number.to_string(), "limit": limit, "matches": [] });
        fs::write(
            directory.join(SEED),
            json!({ "version": 1, "record": record(0, 1000) }).to_string(),
        )
        .unwrap();
        assert_eq!(read(&directory).unwrap().len(), 1);
        delete(&directory, Some("HN1".into()), "0".into(), 1000).unwrap();
        assert!(read(&directory).unwrap().is_empty());
        for index in 1..=10 {
            save(&directory, record(index, 20)).unwrap();
        }
        save(&directory, record(3, 20)).unwrap();
        save(&directory, record(3, 40)).unwrap();
        let entries = read(&directory).unwrap();
        assert_eq!(entries.len(), 10);
        assert_eq!(entries[0]["record"], record(3, 40));
        assert_eq!(entries[1]["record"], record(3, 20));
        assert!(!entries.iter().any(|entry| entry["record"] == record(1, 20)));
        delete(&directory, Some("HN1".into()), "3".into(), 20).unwrap();
        let entries = read(&directory).unwrap();
        assert_eq!(entries.len(), 9);
        assert_eq!(entries[0]["record"], record(3, 40));
        assert!(!entries.iter().any(|entry| entry["record"] == record(3, 20)));
        for entry in fs::read_dir(&directory).unwrap() {
            fs::remove_file(entry.unwrap().path()).unwrap();
        }
        fs::remove_dir(directory).unwrap();
    }
}
