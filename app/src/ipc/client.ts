import { invoke } from "@tauri-apps/api/core";
import type {
  ClientPresence, FindPlayerRequest, LocalAnalysisRequest, LocalRecord, SnapshotIdentity, SnapshotSummary,
} from "./types";

function snapshotIdentity({ region, number, name, tag, limit }: SnapshotIdentity): SnapshotIdentity {
  return { region, number, name, tag, limit };
}

export const desktop = {
  recentSnapshots: () => invoke<SnapshotSummary[]>("list_recent_snapshots"),
  recentSnapshot: (identity: SnapshotIdentity) =>
    invoke<unknown>("get_recent_snapshot", { identity: snapshotIdentity(identity) }),
  saveRecentSnapshot: (record: LocalRecord) =>
    invoke<{ record: LocalRecord; summary: SnapshotSummary }>("save_recent_snapshot", { record }),
  exportSnapshot: (record: LocalRecord) => invoke<string>("export_snapshot", { record }),
  deleteRecentSnapshot: (identity: SnapshotIdentity) =>
    invoke<void>("delete_recent_snapshot", { identity: snapshotIdentity(identity) }),
  detectClient: () => invoke<ClientPresence>("detect_local_client"),
  ownRecord: (limit: number, requestId: number) => invoke<LocalRecord>("get_own_local_record", { limit, requestId }),
  cancelLocalRecord: (requestId: number) => invoke<void>("cancel_local_record", { requestId }),
  localAnalysis: (request: LocalAnalysisRequest) => invoke<LocalRecord>("get_local_analysis", { request }),
  findLocalRecord: (request: FindPlayerRequest, limit: number, requestId: number) =>
    invoke<LocalRecord>("find_local_record", { request, limit, requestId }),
};
