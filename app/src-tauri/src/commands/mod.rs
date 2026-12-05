use serde::Deserialize;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::State;

use crate::domain::{QueryError, Result};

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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindPlayerRequest {
    riot_id: String,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_the_query_ipc_contract() {
        let request: FindPlayerRequest =
            serde_json::from_value(serde_json::json!({"riotId":"星河漫游#CN1"})).unwrap();
        assert_eq!(request.riot_id, "星河漫游#CN1");
        assert_eq!(serde_json::to_value(QueryError::AccessDenied("拒绝")).unwrap(),
            serde_json::json!({"kind":"accessDenied","message":"拒绝"}));
    }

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
}
