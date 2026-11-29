import { invoke } from "@tauri-apps/api/core";
import type {
  ClientPresence, ConnectionStatus, FindPlayerRequest, LocalAnalysisRequest, LocalRecord, MatchDetail, MatchDetailRequest,
  MatchHistoryRequest, MatchPage, PlayerProfile, PlayerStatistics, StatisticsRequest,
} from "./types";

export const desktop = {
  previewSnapshot: () => invoke<string>("get_preview_snapshot"),
  recentSnapshots: () => invoke<unknown[]>("list_recent_snapshots"),
  saveRecentSnapshot: (record: LocalRecord) => invoke<void>("save_recent_snapshot", { record }),
  exportSnapshot: (record: LocalRecord) => invoke<string>("export_snapshot", { record }),
  deleteRecentSnapshot: (region: LocalRecord["region"], number: string, limit: number) =>
    invoke<void>("delete_recent_snapshot", { region, number, limit }),
  status: () => invoke<ConnectionStatus>("get_connection_status"),
  detectClient: () => invoke<ClientPresence>("detect_local_client"),
  ownRecord: (limit: number, requestId: number) => invoke<LocalRecord>("get_own_local_record", { limit, requestId }),
  cancelLocalRecord: (requestId: number) => invoke<void>("cancel_local_record", { requestId }),
  localAnalysis: (request: LocalAnalysisRequest) => invoke<LocalRecord>("get_local_analysis", { request }),
  findLocalRecord: (request: FindPlayerRequest, limit: number, requestId: number) =>
    invoke<LocalRecord>("find_local_record", { request, limit, requestId }),
  find: (request: FindPlayerRequest) => invoke<PlayerProfile>("find_player", { request }),
  history: (request: MatchHistoryRequest) => invoke<MatchPage>("get_match_history", { request }),
  detail: (request: MatchDetailRequest) => invoke<MatchDetail>("get_match_detail", { request }),
  statistics: (request: StatisticsRequest) => invoke<PlayerStatistics>("get_player_statistics", { request }),
};
