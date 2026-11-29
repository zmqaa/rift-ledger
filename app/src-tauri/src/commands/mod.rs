use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::State;

use crate::{
    application::Queries,
    domain::{statistics::Statistics, Match, Player, QueryError, Result, Target},
};

#[tauri::command]
pub async fn get_preview_snapshot() -> Result<String> {
    const FILE: &str = "violetad-81583-offline.json";
    let beside_app = std::env::current_exe().ok().map(|exe| exe.with_file_name(FILE));
    let in_project = crate::snapshots::directory().ok().map(|directory| directory.join(FILE));
    for path in [in_project, beside_app].into_iter().flatten() {
        match std::fs::read_to_string(path) {
            Ok(snapshot) => return Ok(snapshot),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return Err(QueryError::Unavailable("无法读取默认离线战绩。")),
        }
    }
    Err(QueryError::Unavailable("找不到默认离线战绩，请导入 JSON 文件。"))
}

#[derive(Default)]
pub struct LocalRequests(AtomicU64);

impl LocalRequests {
    fn stamp(id: u64) -> Result<u64> {
        id.checked_mul(2)
            .filter(|value| *value != 0)
            .ok_or(QueryError::InvalidInput("本地查询编号无效。"))
    }

    fn start(&self, id: u64) -> Result<u64> {
        let stamp = Self::stamp(id)?;
        self.0.fetch_max(stamp, Ordering::Relaxed);
        Ok(stamp)
    }

    fn cancel(&self, id: u64) -> Result<()> {
        self.0.fetch_max(Self::stamp(id)? + 1, Ordering::Relaxed);
        Ok(())
    }

    fn superseded(&self, stamp: u64) -> bool {
        self.0.load(Ordering::Relaxed) != stamp
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionStatus {
    mode: &'static str,
    region: &'static str,
    generation: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindPlayerRequest {
    riot_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchHistoryRequest {
    target: Target,
    cursor: Option<String>,
    page_size: usize,
    generation: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchPage {
    items: Vec<Match>,
    next_cursor: Option<String>,
    has_more: bool,
    source: &'static str,
    generation: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchDetailRequest {
    target: Target,
    game_id: String,
    generation: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatisticsRequest {
    target: Target,
    game_ids: Vec<String>,
    generation: u32,
}

#[tauri::command]
pub fn get_connection_status(queries: State<'_, Queries>) -> Result<ConnectionStatus> {
    connection_status(&queries)
}

fn connection_status(queries: &Queries) -> Result<ConnectionStatus> {
    Ok(ConnectionStatus {
        mode: "simulation",
        region: "HN1",
        generation: queries.generation()?,
    })
}

#[tauri::command]
pub async fn detect_local_client() -> crate::session::discovery::ClientPresence {
    use crate::session::discovery::{detect, ClientPresence};
    tauri::async_runtime::spawn_blocking(detect)
        .await
        .unwrap_or(ClientPresence::Unavailable)
}

#[tauri::command]
pub async fn get_own_local_record(
    limit: usize,
    request_id: u64,
    local_requests: State<'_, LocalRequests>,
) -> Result<crate::sources::local::LocalRecord> {
    let stamp = local_requests.start(request_id)?;
    crate::sources::local::query_record(None, limit, || local_requests.superseded(stamp)).await
}

#[tauri::command]
pub fn cancel_local_record(
    request_id: u64,
    local_requests: State<'_, LocalRequests>,
) -> Result<()> {
    local_requests.cancel(request_id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAnalysisRequest {
    riot_id: Option<String>,
    number: String,
    limit: usize,
    selection: crate::sources::local::DetailSelection,
}

#[tauri::command]
pub async fn get_local_analysis(
    request: LocalAnalysisRequest,
) -> Result<crate::sources::local::LocalRecord> {
    crate::sources::local::read_analysis(
        request.riot_id.as_deref(),
        &request.number,
        request.limit,
        request.selection,
    )
    .await
}

#[tauri::command]
pub async fn find_local_record(
    request: FindPlayerRequest,
    limit: usize,
    request_id: u64,
    local_requests: State<'_, LocalRequests>,
) -> Result<crate::sources::local::LocalRecord> {
    let stamp = local_requests.start(request_id)?;
    crate::sources::local::query_record(Some(&request.riot_id), limit, || {
        local_requests.superseded(stamp)
    })
    .await
}

#[tauri::command]
pub async fn find_player(
    request: FindPlayerRequest,
    queries: State<'_, Queries>,
) -> Result<Player> {
    queries.find(&request.riot_id)
}

#[tauri::command]
pub async fn get_match_history(
    request: MatchHistoryRequest,
    queries: State<'_, Queries>,
) -> Result<MatchPage> {
    let (items, next_cursor) = queries.page(
        request.generation,
        &request.target,
        request.cursor.as_deref(),
        request.page_size,
    )?;
    Ok(MatchPage {
        items,
        has_more: next_cursor.is_some(),
        next_cursor,
        source: "simulation",
        generation: request.generation,
    })
}

#[tauri::command]
pub async fn get_match_detail(
    request: MatchDetailRequest,
    queries: State<'_, Queries>,
) -> Result<Match> {
    queries.detail(request.generation, &request.target, &request.game_id)
}

#[tauri::command]
pub async fn get_player_statistics(
    request: StatisticsRequest,
    queries: State<'_, Queries>,
) -> Result<Statistics> {
    queries.statistics(request.generation, &request.target, &request.game_ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancel_before_start_and_late_cancel_both_preserve_request_order() {
        let requests = LocalRequests::default();
        requests.cancel(1).unwrap();
        assert!(requests.superseded(requests.start(1).unwrap()));
        let second = requests.start(2).unwrap();
        requests.cancel(1).unwrap();
        assert!(!requests.superseded(second));
        requests.cancel(2).unwrap();
        assert!(requests.superseded(second));
    }

    #[test]
    fn serializes_camel_case_and_discriminated_errors() {
        let status = serde_json::to_value(connection_status(&Queries::default()).unwrap()).unwrap();
        assert_eq!(status["mode"], "simulation");
        let request: FindPlayerRequest =
            serde_json::from_value(serde_json::json!({"riotId":"星河漫游#CN1"})).unwrap();
        assert_eq!(request.riot_id, "星河漫游#CN1");
        let error = serde_json::to_value(QueryError::AccessDenied("拒绝")).unwrap();
        assert_eq!(
            error,
            serde_json::json!({"kind":"accessDenied","message":"拒绝"})
        );
        let page = MatchPage {
            items: vec![],
            next_cursor: None,
            has_more: false,
            source: "simulation",
            generation: 1,
        };
        assert_eq!(
            serde_json::to_value(page).unwrap(),
            serde_json::json!({
                "items":[], "nextCursor": null, "hasMore": false, "source": "simulation", "generation": 1
            })
        );
    }
}
