import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  CircleUserRound,
  Compass,
  Crosshair,
  Download,
  History as HistoryIcon,
  LayoutDashboard,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  Swords,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from "lucide-react";
import { Workbench, SearchField, EmptyState, ConfirmDialog } from "../../components/ui/Workbench";
import { Button } from "../../components/ui/button";
import { SelectMenu } from "../../components/ui/SelectMenu";
import { History } from "../history/History";
import { ClientPresence } from "../search/ClientPresence";
import { MatchDetails } from "../history/MatchDetails";
import { hextechMode, isMatchDay, matchDay, resolveMatchMode } from "../../domain/matches";
import { mergeScoreboards, mostCompleteScoreboard } from "../../domain/scoreboards";
import { ChampionAnalysis, RoleAnalysis } from "../statistics/Statistics";
import { Overview } from "../statistics/Overview";
import { ItemAnalysis } from "../statistics/ItemAnalysis";
import { GroupAnalysis } from "../group/GroupAnalysis";
import { AiAnalysis } from "../ai/AiAnalysis";
import { projectAiData } from "../ai/analysis";
import { TeammatePanel } from "../statistics/TeammatePanel";
import { calculateStatistics, matchesInRange, playersInRange } from "../../domain/matchStatistics";
import { calculateItemUsage } from "../statistics/itemUsage";
import { DateCalendar } from "../statistics/DateCalendar";
import { DateRangeFilter } from "../../components/calendar/DateRangeFilter";
import { LatestRequest } from "../../ipc/latestRequest";
import { isTauri } from "@tauri-apps/api/core";
import { desktop } from "../../ipc/client";
import {
  downloadOfflineRecord, mergePreviewRecord, parseOfflineRecord, snapshotKey, snapshotUpdateCoverage,
  validateOfflineRecord,
} from "./offlineRecord";
import { queryError, type LocalRecord, type Match, type QueryError,
  type SnapshotSummary } from "../../ipc/types";

let requestSequence = Date.now() * 1000;
const sidebarKey = "rift-ledger-sidebar-collapsed";
const pages = [
  { id: "home", label: "首页", icon: Search },
  { id: "overview", label: "战绩概览", icon: LayoutDashboard },
  { id: "history", label: "历史战绩", icon: HistoryIcon },
  { id: "champions", label: "常用英雄", icon: Swords },
  { id: "roles", label: "职业分析", icon: Compass },
  { id: "items", label: "常出装备", icon: Package },
  { id: "players", label: "交集", icon: Users },
  { id: "calendar", label: "日期分析", icon: CalendarDays },
  { id: "ai", label: "AI 问答", icon: MessageSquare },
] as const;
const analysisPages = pages.filter(({ id }) => id !== "home" && id !== "ai");
type Page = typeof pages[number]["id"] | "group";

const SNAPSHOT_UPDATE_LIMIT = 100;
const BATCH_UPDATE_LIMIT = 300;
type UpdateFeedback = { message: string; error: boolean };

function canUpdateSnapshot(saved: SnapshotSummary) {
  return Boolean(saved.region && (saved.tag || saved.own));
}

function summarizePreview(record: LocalRecord, savedAt: number | null): SnapshotSummary {
  const { region, number, name, tag, limit, own, matches } = record;
  const dates = matches.map(({ playedOn }) => playedOn).sort();
  return { region, number, name, tag, limit, own, matchCount: matches.length,
    oldest: dates[0] ?? null, latest: dates.at(-1) ?? null, savedAt };
}

async function readDesktopSnapshot(summary: SnapshotSummary) {
  return validateOfflineRecord(await desktop.recentSnapshot(summary));
}

async function readBuiltSnapshot() {
  const response = await fetch(new URL("__rift_preview_snapshot.json", document.baseURI));
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("找不到默认离线战绩，请导入 JSON 文件。");
  }
  return response.text();
}

function cancelRead(requestId: number | null) {
  if (requestId !== null) void desktop.cancelLocalRecord(requestId).catch(() => {});
}

export function OwnRecord({ theme, toggleTheme }: { theme: "light" | "dark"; toggleTheme: () => void }) {
  const [archiveSearch, setArchiveSearch] = useState("");
  const [pendingDelete, setPendingDelete] = useState<SnapshotSummary | null>(null);
  const [page, setPage] = useState<Page>("home");
  const [openedAi, setOpenedAi] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(sidebarKey) === "true";
    } catch {
      return false;
    }
  });
  const [record, setRecord] = useState<LocalRecord | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const previewRecords = useRef(new Map<string, LocalRecord>());
  const [groupRecords, setGroupRecords] = useState<{ record: LocalRecord }[]>([]);
  const [groupLoading, setGroupLoading] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [exportingSnapshot, setExportingSnapshot] = useState<string | null>(null);
  const [snapshotFeedback, setSnapshotFeedback] = useState<UpdateFeedback | null>(null);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [updatingSnapshot, setUpdatingSnapshot] = useState<string | null>(null);
  const [deletingSnapshot, setDeletingSnapshot] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [recordVersion, setRecordVersion] = useState(0);
  const [riotId, setRiotId] = useState("");
  const [countInput, setCountInput] = useState("20");
  const count = Number(countInput);
  const validCount = /^\d+$/.test(countInput) && Number.isSafeInteger(count) && count >= 1;
  const [error, setError] = useState<QueryError | null>(null);
  const [busy, setBusy] = useState(true);
  const [querying, setQuerying] = useState(false);
  const desktopAvailable = isTauri();
  const onlineAvailable = desktopAvailable && import.meta.env.VITE_RIFT_SNAPSHOT_ONLY !== "1";
  const [selected, setSelected] = useState<Match | null>(null);
  const [detailActive, setDetailActive] = useState(false);
  const showingDetail = detailActive && selected !== null && record !== null;
  const heading = useRef<HTMLHeadingElement>(null);
  const groupHeading = useRef<HTMLHeadingElement>(null);
  const aiHeading = useRef<HTMLHeadingElement>(null);
  const previousView = useRef({ page, showingDetail });
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<QueryError | null>(null);
  const [analysis, setAnalysis] = useState<LocalRecord | null>(null);
  const [analysisError, setAnalysisError] = useState<QueryError | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const targetId = useRef<string | null>(null);
  const latestQuery = useRef<LocalRecord | null>(null);
  const requests = useRef(new LatestRequest());
  const currentRead = useRef<number | null>(null);
  const detailRequests = useRef(new LatestRequest());
  const analysisRequests = useRef(new LatestRequest());
  const autoAnalyzedVersion = useRef(-1);
  const snapshotWrites = useRef(Promise.resolve());

  useLayoutEffect(() => {
    const previous = previousView.current;
    previousView.current = { page, showingDetail };
    if (showingDetail || (previous.page === page && !previous.showingDetail)) return;
    const activeHeading = page === "group" ? groupHeading : page === "ai" ? aiHeading : heading;
    activeHeading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page, showingDetail]);

  useEffect(() => {
    const current = requests.current;
    const details = detailRequests.current;
    const analyses = analysisRequests.current;
    return () => { current.cancel(); details.cancel(); analyses.cancel(); cancelRead(currentRead.current); };
  }, []);

  useEffect(() => {
    const active = requests.current.start();
    async function load() {
      try {
        if (isTauri()) {
          try {
            const entries = await desktop.recentSnapshots();
            if (!active()) return;
            setSnapshots(entries);
            const latest = entries[0];
            if (latest) {
              const firstRecord = await readDesktopSnapshot(latest);
              if (active()) showOfflineRecord(firstRecord);
            }
            return;
          } catch (issue) {
            if (active()) setSnapshotError(typeof issue === "string" ? issue : "无法读取近期快照。");
            return;
          }
        }
        const text = await readBuiltSnapshot();
        const next = parseOfflineRecord(text);
        if (active()) {
          previewRecords.current.set(snapshotKey(next), next);
          setSnapshots([summarizePreview(next, null)]);
          showOfflineRecord(next);
        }
      } catch (issue) {
        if (active()) setError(issue instanceof Error
          ? { kind: "unavailable", message: issue.message }
          : queryError(issue));
      } finally {
        if (active()) setBusy(false);
      }
    }
    void load();
  }, []);

  const needsSnapshots = page === "group" || page === "ai";
  useEffect(() => {
    if (!needsSnapshots) {
      setGroupRecords([]);
      return;
    }
    let active = true;
    setGroupLoading(true);
    setGroupError(null);
    void Promise.allSettled(snapshots.map(readSnapshot)).then((results) => {
      if (!active) return;
      setGroupRecords(results.flatMap((result) => result.status === "fulfilled" ? [{ record: result.value }] : []));
      const failed = results.filter(({ status }) => status === "rejected").length;
      if (failed) setGroupError(`有 ${failed} 份本地快照未能读取，当前范围只包含已加载的数据。`);
    }).finally(() => {
      if (active) setGroupLoading(false);
    });
    return () => { active = false; };
  }, [needsSnapshots, snapshots, desktopAvailable]);

  async function readSnapshot(summary: SnapshotSummary) {
    if (desktopAvailable) return readDesktopSnapshot(summary);
    const saved = previewRecords.current.get(snapshotKey(summary));
    if (!saved) throw new Error("这份快照已不存在。");
    return saved;
  }

  function remember(next: LocalRecord): Promise<LocalRecord | null> {
    const key = snapshotKey(next);
    const write = snapshotWrites.current.then(async () => {
      try {
        const saved = await saveSnapshot(next, key);
        setSnapshots((entries) => [saved.summary, ...entries.filter((entry) => snapshotKey(entry) !== key)]);
        setSnapshotError(null);
        return saved.record;
      } catch (issue) {
        setSnapshotError(typeof issue === "string" ? issue : "近期快照保存失败。");
        return null;
      }
    });
    snapshotWrites.current = write.then(() => {});
    return write;
  }

  async function saveSnapshot(next: LocalRecord, key: string) {
    if (desktopAvailable) return desktop.saveRecentSnapshot(next);
    const merged = mergePreviewRecord(next, previewRecords.current.get(key));
    previewRecords.current.set(key, merged);
    return { record: merged, summary: summarizePreview(merged, Date.now()) };
  }

  async function openSnapshot(saved: SnapshotSummary) {
    if (busy) return;
    if (record && snapshotKey(record) === snapshotKey(saved)) {
      setPage("overview");
      return;
    }
    const active = requests.current.start();
    setBusy(true);
    try {
      const next = await readSnapshot(saved);
      if (active()) {
        showOfflineRecord(next);
        setSnapshotError(null);
        setPage("overview");
      }
    } catch (issue) {
      if (active()) setSnapshotError(typeof issue === "string" ? issue : "无法读取玩家快照。");
    } finally {
      if (active()) setBusy(false);
    }
  }

  async function exportSnapshot(saved: SnapshotSummary) {
    setSnapshotFeedback(null);
    setExportingSnapshot(snapshotKey(saved));
    try {
      const snapshot = await readSnapshot(saved);
      const message = desktopAvailable
        ? `已导出到 ${await desktop.exportSnapshot(snapshot)}`
        : `已请求浏览器下载 ${downloadOfflineRecord(snapshot)}`;
      setSnapshotFeedback({ message, error: false });
    } catch (issue) {
      setSnapshotFeedback({ message: typeof issue === "string" ? issue : "无法导出快照。", error: true });
    } finally {
      setExportingSnapshot(null);
    }
  }

  function removeSnapshot(saved: SnapshotSummary) {
    const key = snapshotKey(saved);
    const isCurrent = record !== null && snapshotKey(record) === key;
    if (isCurrent) {
      analysisRequests.current.cancel();
      setAnalyzing(false);
    }
    setDeletingSnapshot(key);
    setBusy(true);
    snapshotWrites.current = snapshotWrites.current.then(async () => {
      try {
        if (desktopAvailable) await desktop.deleteRecentSnapshot(saved);
        else previewRecords.current.delete(key);
        setSnapshots((entries) => entries.filter((entry) => snapshotKey(entry) !== key));
        if (isCurrent) {
          detailRequests.current.cancel();
          targetId.current = null;
          latestQuery.current = null;
          setRecord(null);
          setAnalysis(null);
          setAnalysisError(null);
          setSelected(null);
          setDetailActive(false);
          setDetailLoading(false);
          setDetailError(null);
          setStartDate("");
          setEndDate("");
          setPage("home");
        }
        setSnapshotError(null);
      } catch (issue) {
        setSnapshotError(typeof issue === "string" ? issue : "无法删除近期快照。");
      } finally {
        setDeletingSnapshot(null);
        setBusy(false);
      }
    });
  }

  async function query(input?: string | SnapshotSummary | SnapshotSummary[]) {
    const batch = Array.isArray(input);
    const updating = typeof input === "object";
    if (!onlineAvailable || busy || (!updating && !validCount)) return;
    const active = requests.current.start();
    setBusy(true);
    setError(null);
    setSnapshotFeedback(null);
    try {
      if (!updating) {
        await queryOne(active, count, input);
        return;
      }
      // Saving a snapshot moves it to the front. Keep the initial order for this run.
      const queue = batch ? input.filter(canUpdateSnapshot) : [input];
      const skipped = batch ? input.length - queue.length : 0;
      let failed = 0;
      const notes: string[] = [];
      for (const [index, saved] of queue.entries()) {
        if (!active()) return;
        const target = saved.tag ? `${saved.name}#${saved.tag}` : undefined;
        if (batch) setBatchProgress(`${index + 1} / ${queue.length} · ${target ?? saved.name}`);
        const result = await queryOne(active, batch ? BATCH_UPDATE_LIMIT : SNAPSHOT_UPDATE_LIMIT, target, saved);
        if (!active() || !result) return;
        if (!batch) {
          setSnapshotFeedback(result);
          return;
        }
        if (result.error) failed++;
        if (result.error || result.warning) notes.push(result.message);
        setSnapshotFeedback({
          error: failed > 0,
          message: [`成功 ${index + 1 - failed} 人，失败 ${failed} 人，跳过 ${skipped} 人。`, ...notes].join("\n"),
        });
      }
    } finally {
      if (active()) {
        setBusy(false);
        setQuerying(false);
        setUpdatingSnapshot(null);
        setBatchProgress(null);
      }
    }
  }

  async function queryOne(active: () => boolean, limit: number, target?: string, snapshot?: SnapshotSummary):
    Promise<(UpdateFeedback & { warning?: boolean }) | undefined> {
    const requestId = ++requestSequence;
    const updatesCurrent = !snapshot || (record !== null && snapshotKey(record) === snapshotKey(snapshot));
    currentRead.current = requestId;
    setQuerying(true);
    if (snapshot) setUpdatingSnapshot(snapshotKey(snapshot));
    if (updatesCurrent) {
      setSelected(null);
      detailRequests.current.cancel();
      analysisRequests.current.cancel();
      setAnalysisError(null);
      setAnalyzing(false);
    }
    try {
      const previous = snapshot ? await readSnapshot(snapshot) : null;
      if (!active()) return;
      const next = await (target === undefined
        ? desktop.ownRecord(limit, requestId)
        : desktop.findLocalRecord({ riotId: target }, limit, requestId));
      if (!active()) return;
      if (snapshot && (snapshot.region !== next.region || snapshot.number !== next.number)) {
        return { error: true, message: `当前客户端返回的玩家或区服与 ${snapshot.name} 的快照不一致，请确认已登录 ${snapshot.region}。` };
      }
      if (snapshot && !next.matches.length) {
        return { error: true, message: `${snapshot.name} 本次没有返回可合并的对局。` };
      }
      setQuerying(false);
      const saved = await remember(next);
      if (!active()) return;
      let feedback;
      if (snapshot && !saved) return { error: true, message: `${snapshot.name} 的快照保存失败。` };
      if (previous && saved) {
        const { added, mayHaveGap } = snapshotUpdateCoverage(previous.matches, next.matches);
        const notes = [
          `${previous.name} 新增 ${added} 场，累计 ${saved.matches.length} 场。`,
          mayHaveGap && "本次与旧快照没有重叠对局，中间可能有缺口。可在首页查询更多场次补查。",
          (next.partial || next.omitted > 0) && "本次查询有部分对局未能读取。",
        ];
        feedback = { error: false, warning: mayHaveGap || next.partial || next.omitted > 0, message: notes.filter(Boolean).join(" ") };
      }
      if (updatesCurrent && (!snapshot || saved)) {
        const updated = saved ?? next;
        detailRequests.current.cancel();
        setSelected(null);
        targetId.current = target ?? null;
        latestQuery.current = next;
        setRecord(updated);
        setOffline(false);
        setRecordVersion((version) => version + 1);
        setAnalysis(next.source === "sgp" ? updated : null);
        if (!snapshot) {
          setStartDate("");
          setEndDate("");
          setRiotId(next.tag ? `${next.name}#${next.tag}` : "");
          setPage("overview");
        }
      }
      return feedback;
    } catch (failure) {
      if (active()) {
        const issue = queryError(failure);
        if (snapshot) return { error: true, message: `${snapshot.name} 更新失败。${issue.message}` };
        setError(issue);
      }
    } finally {
      if (currentRead.current === requestId) currentRead.current = null;
    }
  }

  function showOfflineRecord(next: LocalRecord) {
    targetId.current = null;
    latestQuery.current = null;
    detailRequests.current.cancel();
    analysisRequests.current.cancel();
    setSelected(null);
    setAnalysisError(null);
    setAnalyzing(false);
    setStartDate("");
    setEndDate("");
    setRecord(next);
    setAnalysis(next);
    setOffline(true);
    setRecordVersion((version) => version + 1);
  }

  async function importRecord(file: File) {
    const active = requests.current.start();
    detailRequests.current.cancel();
    analysisRequests.current.cancel();
    setSelected(null);
    setAnalyzing(false);
    setAnalysisError(null);
    setBusy(true);
    setError(null);
    try {
      const next = parseOfflineRecord(await file.text());
      if (!active()) return;
      const saved = await remember(next);
      if (active()) {
        detailRequests.current.cancel();
        setSelected(null);
        showOfflineRecord(saved ?? next);
        setPage("overview");
      }
    } catch (issue) {
      if (active()) setError({
        kind: "invalidInput",
        message: issue instanceof SyntaxError ? "文件内容不是有效的 JSON。"
          : issue instanceof Error ? issue.message : "无法读取离线战绩。",
      });
    } finally {
      if (active()) setBusy(false);
    }
  }

  async function openDetail(match: Match) {
    if (!record) return;
    const active = detailRequests.current.start();
    setSelected(match);
    setDetailActive(true);
    setDetailError(null);
    const cached = mostCompleteScoreboard(record, match.id, analysis);
    const mightHaveAugments = ["海克斯大乱斗", "斗魂竞技场", "其他模式"].includes(match.mode);
    const missingAugments = mightHaveAugments &&
      (!cached.length || cached.some(({ augments }) =>
        !Array.isArray(augments) || !augments.some((id) => typeof id === "number" && id > 0)));
    const refreshDetail = onlineAvailable && !offline && (record.source === "lcu"
      ? latestQuery.current?.matches.some(({ id }) => id === match.id) === true
      : missingAugments);
    setDetailLoading(refreshDetail);
    if (!refreshDetail) return;
    try {
      const result = await desktop.localAnalysis({
        riotId: targetId.current, number: record.number, limit: record.limit, selection: { kind: "match", gameId: match.id },
      });
      if (active()) {
        if (record.region !== null && result.region !== record.region) {
          setDetailError({ kind: "sessionChanged", message: "当前客户端区服已变化，请重新查询战绩。" });
          return;
        }
        const detailRows = result.scoreboards[match.id] ?? [];
        if (detailRows.length) setRecord((current) => current && ({
          ...current,
          scoreboards: { ...current.scoreboards,
            [match.id]: mergeScoreboards(detailRows, current.scoreboards[match.id] ?? []),
          },
        }));
      }
    } catch (issue) {
      if (active()) setDetailError(queryError(issue));
    } finally {
      if (active()) setDetailLoading(false);
    }
  }

  async function analyze() {
    const recent = latestQuery.current;
    if (!record || !recent || analyzing) return;
    const active = analysisRequests.current.start();
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await desktop.localAnalysis({
        riotId: targetId.current, number: recent.number, limit: recent.limit, selection: { kind: "recent" },
      });
      if (active()) {
        if (record.region !== null && result.region !== record.region) {
          setAnalysisError({ kind: "sessionChanged", message: "当前客户端区服已变化，请重新查询战绩。" });
          return;
        }
        const saved = await remember({
          ...recent,
          scoreboards: Object.fromEntries(recent.matches.map(({ id }) => [
            id, mergeScoreboards(result.scoreboards[id] ?? [], mostCompleteScoreboard(record, id, analysis)),
          ])),
          teammates: result.teammates, teammateSample: result.teammateSample,
          opponents: result.opponents, opponentSample: result.opponentSample,
          detailFailures: result.detailFailures,
        });
        if (active()) setAnalysis(saved ?? result);
      }
    } catch (issue) {
      if (active()) setAnalysisError(queryError(issue));
    } finally {
      if (active()) setAnalyzing(false);
    }
  }

  const hasRange = Boolean(startDate || endDate);
  const [selectedMode, setAnalysisMode] = useState<string | null>(null);
  const resolvedRecord = useMemo(() => {
    if (!record) return null;
    const scoreboards = analysis && analysis !== record
      ? Object.fromEntries(record.matches.map(({ id }) => [id, mostCompleteScoreboard(record, id, analysis)]))
      : record.scoreboards;
    const matches = record.matches.map((match) => {
      const mode = resolveMatchMode(match, scoreboards[match.id]);
      return mode === match.mode ? match : { ...match, mode };
    });
    return { ...record, matches, scoreboards };
  }, [record, analysis]);
  const detailRows = (selected && resolvedRecord?.scoreboards[selected.id]) || [];
  const analysisModes = useMemo(() => [...new Set(resolvedRecord?.matches.map(({ mode }) => mode) ?? [])],
    [resolvedRecord]);
  const preferredMode = selectedMode ?? hextechMode;
  const analysisMode = analysisModes.includes(preferredMode) ? preferredMode : "";
  const modeMatches = useMemo(() => analysisMode
    ? resolvedRecord?.matches.filter(({ mode }) => mode === analysisMode) ?? []
    : resolvedRecord?.matches ?? [], [resolvedRecord, analysisMode]);
  const matchDates = useMemo(() => [...new Set(modeMatches.map(matchDay))]
    .filter(isMatchDay).sort(), [modeMatches]);
  const visibleRecord = useMemo(() => {
    if (!resolvedRecord) return null;
    const matches = matchesInRange(modeMatches, startDate, endDate);
    return { ...resolvedRecord, matches, statistics: calculateStatistics(matches) };
  }, [resolvedRecord, modeMatches, startDate, endDate]);
  const aiData = useMemo(() => page === "ai" ? projectAiData([
    ...(resolvedRecord ? [resolvedRecord] : []), ...groupRecords.map(({ record }) => record),
  ]) : null, [page, resolvedRecord, groupRecords]);
  const itemUsage = useMemo(() => page === "items" && visibleRecord
    ? calculateItemUsage(visibleRecord.matches, (id) => visibleRecord.scoreboards[id] ?? [])
    : null, [page, visibleRecord]);
  const rankedPlayers = useMemo(() => page === "players" && visibleRecord
    ? playersInRange(visibleRecord.matches, visibleRecord.scoreboards) : null, [page, visibleRecord]);
  const savedRanking = hasRange || analysisMode || !record ? null : analysis ?? record;
  const useSavedAllies = savedRanking && savedRanking.teammateSample > 0 &&
    savedRanking.teammateSample >= (rankedPlayers?.teammateSample ?? 0);
  const useSavedRivals = savedRanking && savedRanking.opponentSample > 0 &&
    savedRanking.opponentSample >= (rankedPlayers?.opponentSample ?? 0);
  const canAnalyze = onlineAvailable && record?.source === "lcu" && !offline && !busy;
  const recentMatchIds = page === "overview" && canAnalyze && latestQuery.current
    ? new Set(latestQuery.current.matches.map(({ id }) => id)) : undefined;
  const missingPlayerLists = rankedPlayers?.missing ?? 0;
  useEffect(() => {
    if (page !== "players" || showingDetail || !canAnalyze || analyzing ||
        !missingPlayerLists || autoAnalyzedVersion.current === recordVersion) return;
    autoAnalyzedVersion.current = recordVersion;
    void analyze();
  }, [page, showingDetail, canAnalyze, analyzing, missingPlayerLists, recordVersion]);

  const viewKey = `${recordVersion}:${analysisMode}:${startDate}:${endDate}`;
  const currentTitle = pages.find((item) => item.id === page)?.label ?? "战绩查询";
  const selectedMatch = selected
    ? (resolvedRecord?.matches.find(({ id }) => id === selected.id) ?? selected)
    : null;
  const queryLabel = onlineAvailable ? "战绩查询" : "离线快照";
  const presenceNode = onlineAvailable
    ? <ClientPresence />
    : <span className="region-label" title="离线模式"><span className="presence-dot" aria-hidden="true" /><span>离线模式</span></span>;
  const importButton = <Button variant={onlineAvailable ? "outline" : "default"} disabled={busy}
    onClick={() => fileInput.current?.click()}>
    <Upload size={18} aria-hidden="true" />
    <span>导入快照</span>
  </Button>;

  const feedback = <>
    {busy && deletingSnapshot === null && <div className="record-progress">
      <span role="status">{batchProgress ? `${querying ? "正在更新" : "正在保存"} ${batchProgress}` : querying
        ? updatingSnapshot ? `正在读取该玩家最近 ${SNAPSHOT_UPDATE_LIMIT} 场对局…` : "正在查询战绩…"
        : "正在处理快照…"}</span>
      {querying && <Button variant="ghost" size="sm" onClick={() => {
        requests.current.cancel();
        cancelRead(currentRead.current);
        currentRead.current = null;
        setBusy(false);
        setQuerying(false);
        setUpdatingSnapshot(null);
        setBatchProgress(null);
      }}>{batchProgress ? "取消全部更新" : "取消查询"}</Button>}
    </div>}
    {error && <div role="alert" className="notice error">{error.message}</div>}
    {snapshotError && <div role="alert" className="notice error">{snapshotError}</div>}
  </>;

  function navigateTo(nextPage: Page) {
    if (nextPage === "ai") setOpenedAi(true);
    setDetailActive(false);
    setPage(nextPage);
  }

  function toggleSidebar() {
    const collapsed = !sidebarCollapsed;
    setSidebarCollapsed(collapsed);
    try {
      localStorage.setItem(sidebarKey, String(collapsed));
    } catch {
      // The chosen width still applies to this session.
    }
  }

  const personal = showingDetail || analysisPages.some(({ id }) => id === page);
  const searchTerm = archiveSearch.trim().toLowerCase();
  const visibleSnapshots = searchTerm ? snapshots.filter(saved =>
    [saved.name + "#" + (saved.tag ?? ""), saved.region].some(part => part?.toLowerCase().includes(searchTerm))
  ) : snapshots;

  return <Workbench
    theme={theme} toggleTheme={toggleTheme} collapsed={sidebarCollapsed} toggleSidebar={toggleSidebar}
    workspace={personal ? "personal" : page} presence={presenceNode}
    status={personal && record ? <>
      <span className="status-player">{record.name}{record.tag && "#" + record.tag}</span>
      <span>{record.region ?? "区服未知"}</span>
      <span>{offline ? "离线快照" : record.source === "sgp" ? "SGP" : "LCU"} · 累计 {record.matches.length} 场</span>
      {!offline && latestQuery.current && <span>本次读取 {latestQuery.current.matches.length} 场</span>}
    </> : <span>本地快照 {snapshots.length} 份</span>}
    tabs={[
      { id: "home", label: queryLabel, icon: onlineAvailable ? Search : Archive, open: () => navigateTo("home") },
      ...(record ? [{ id: "personal", label: "个人战绩", icon: CircleUserRound, open: () => navigateTo("overview") }] : []),
      { id: "group", label: "开黑分析", icon: UserCheck, open: () => navigateTo("group") },
      { id: "ai", label: "AI 问答", icon: MessageSquare, open: () => navigateTo("ai") },
    ]}
    player={personal && record ? record.name + (record.tag ? "#" + record.tag : "") : undefined}
    current={showingDetail ? "detail" : page}
    views={[...analysisPages.map(view => ({ ...view, open: () => navigateTo(view.id) })),
      ...(selected ? [{ id: "detail", label: "对局详情", icon: Crosshair, open: () => setDetailActive(true) }] : [])]}>
    <div className="app-content-column" data-page={showingDetail ? "detail" : page}>
      {!showingDetail && page !== "home" && page !== "group" && page !== "ai" && <header className="context-topbar">
        <div className="context-inner">
          <div className="topbar-title-area">
            <h1 id="own-record-heading" ref={heading} tabIndex={-1}>{currentTitle}</h1>
          </div>
          {record && <div className="topbar-controls">
            <SelectMenu label="游戏模式" value={analysisMode} onChange={setAnalysisMode} active={Boolean(analysisMode)}
              options={[{ value: "", label: "全部模式" }, ...analysisModes.map((mode) => ({ value: mode, label: mode }))]} />
            <DateRangeFilter key={`${recordVersion}:${page}:${showingDetail}`} range={{ start: startDate, end: endDate }}
              matchDates={matchDates} onChange={({ start, end }) => { setStartDate(start); setEndDate(end); }} />
          </div>}
        </div>
      </header>}

      {showingDetail && selectedMatch && <header className="context-topbar detail-topbar">
        <div className="context-inner">
          <div className="context-meta">
            <Button variant="outline" size="sm" onClick={() => setDetailActive(false)}>
              <ArrowLeft size={16} aria-hidden="true" />
              <span>返回{currentTitle}</span>
            </Button>
            <span><strong>{selectedMatch.champion}</strong> · {selectedMatch.mode}</span>
            <span className="mono">{selectedMatch.playedOn} · {selectedMatch.minutes} 分钟</span>
          </div>
          {record && <span className="context-chip muted-chip">{record.name}{record.tag && `#${record.tag}`}</span>}
        </div>
      </header>}

      <main className={showingDetail ? "analysis-main analysis-main-detail" : "analysis-main"}
        aria-labelledby={showingDetail ? "match-detail-heading" : page === "group" ? "group-analysis-heading" :
          page === "ai" ? "ai-heading" : "own-record-heading"}>

        <div hidden={page !== "group"}>
          <GroupAnalysis snapshots={groupRecords} loading={groupLoading || (busy && !querying)}
            error={groupError ?? snapshotError} headingRef={groupHeading} />
        </div>

        {openedAi && <div hidden={showingDetail || page !== "ai"}>
          <AiAnalysis data={aiData} loading={groupLoading || (busy && !querying)}
            dataError={groupError ?? snapshotError} headingRef={aiHeading} />
        </div>}

        <div hidden={showingDetail || page === "group" || page === "ai"}>
          {page === "home" && <section className="query-home">
            {!onlineAvailable && <header className="home-lead">
              <div>
                <h1 id="own-record-heading" ref={heading} tabIndex={-1}>离线战绩</h1>
                <p>导入 JSON 战绩快照，查看对局详情与表现统计。</p>
              </div>
              {importButton}
            </header>}
            {onlineAvailable && <section className="query-bar" aria-label="召唤师检索">
              <div className="query-title">
                <div>
                  <h1 id="own-record-heading" ref={heading} tabIndex={-1}>战绩查询</h1>
                  <p>输入完整 Riot ID（名称#标签），或直接读取当前登录客户端的近期对局。</p>
                </div>
              </div>
              <form className="query-fields" aria-label="战绩查询" aria-describedby={!validCount ? "count-error" : undefined} onSubmit={(event) => {
                event.preventDefault();
                if (riotId.trim()) void query(riotId.trim());
              }}>
                <label className="form-field">
                  <span className="field-label">Riot ID</span>
                  <span className="field-control field-shell">
                    <Search size={19} aria-hidden="true" />
                    <input placeholder="玩家名#标签" required maxLength={160} value={riotId}
                      disabled={!desktopAvailable || busy} onChange={(event) => setRiotId(event.target.value)} />
                  </span>
                </label>
                <label className="form-field">
                  <span className="field-label">查询场次</span>
                  <input className="field-control count-field" type="text" inputMode="numeric" value={countInput}
                    disabled={!desktopAvailable || busy} aria-invalid={!validCount}
                    aria-describedby={!validCount ? "count-error" : undefined}
                    onChange={(event) => setCountInput(event.target.value)} />
                </label>
                <div className="query-actions">
                  <Button type="submit" disabled={!desktopAvailable || busy || !validCount || !riotId.trim()}>
                    查询玩家
                  </Button>
                  {desktopAvailable && <Button type="button" variant="outline" onClick={() => void query()}
                    disabled={busy || !validCount}>读取我的战绩</Button>}
                </div>
                {!validCount && <p id="count-error" className="query-error error text-sm">查询场次请输入正整数。</p>}
              </form>
            </section>}
            {feedback}

            <section className="panel recent-snapshots" aria-labelledby="recent-snapshots-heading" aria-busy={busy && !querying}>
              <div className="snapshot-heading">
                <h2 id="recent-snapshots-heading"><Archive aria-hidden="true" />近期快照
                  <span className="muted">{visibleSnapshots.length}</span>
                </h2>
                <SearchField label="搜索玩家、标签或区服" value={archiveSearch} onChange={setArchiveSearch} />
                {onlineAvailable && <Button variant="outline" disabled={busy || !snapshots.some(canUpdateSnapshot)}
                  title={`按列表顺序更新所有可更新的玩家（含搜索隐藏项），每人读取最近 ${BATCH_UPDATE_LIMIT} 场`}
                  onClick={() => void query(snapshots)}>
                  <RefreshCw aria-hidden="true" className={batchProgress ? "animate-spin" : undefined} />
                  全部更新
                </Button>}
                {onlineAvailable && importButton}
              </div>
              {desktopAvailable && <p className="archive-note muted">同一区服、同一玩家的对局会去重并累积保存。</p>}
              <input ref={fileInput} type="file" accept=".json,application/json" hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void importRecord(file);
                }} />
              {snapshotFeedback && <p className={`snapshot-feedback ${snapshotFeedback.error ? "error" : "muted"}`}
                role={snapshotFeedback.error ? "alert" : "status"}>{snapshotFeedback.message}</p>}
              {visibleSnapshots.length > 0 ? <ul>{visibleSnapshots.map((saved) => {
                const key = snapshotKey(saved);
                const isCurrent = record !== null && snapshotKey(record) === key;
                const canUpdate = canUpdateSnapshot(saved);
                return <li className="saved-record-row" key={key} data-current={isCurrent}>
                  <button className="saved-record" type="button" disabled={busy} onClick={() => void openSnapshot(saved)}>
                    <span className="saved-record-main">
                      <span className="saved-record-title">
                        <strong>{saved.name}</strong>
                        {saved.tag && <span className="saved-record-tag">#{saved.tag}</span>}
                        {isCurrent && <span className="context-chip">当前</span>}
                      </span>
                      <span>{saved.region ?? "区服未知"}</span>
                      <span>{saved.matchCount.toLocaleString()} 场</span>
                      <span>{typeof saved.savedAt === "number" ? new Date(saved.savedAt).toLocaleDateString("zh-CN") : "—"}</span>
                    </span>
                    <span className="saved-record-link">
                      <span>查看概览</span>
                      <ChevronRight size={17} aria-hidden="true" />
                    </span>
                  </button>
                  {onlineAvailable && <Button className="saved-record-action" variant="ghost" size="sm"
                    disabled={busy || !canUpdate}
                    title={canUpdate ? `读取最近 ${SNAPSHOT_UPDATE_LIMIT} 场并合并` : "快照缺少在线更新所需的区服或玩家信息"}
                    aria-label={`更新 ${saved.name}${saved.tag ? `#${saved.tag}` : ""} 的快照`}
                    onClick={() => void query(saved)}>
                    <RefreshCw size={16} aria-hidden="true" />
                    {updatingSnapshot === key ? "更新中" : "更新"}
                  </Button>}
                  <Button className="saved-record-action saved-record-export" variant="ghost" size="icon"
                    disabled={busy || exportingSnapshot !== null}
                    title="导出快照"
                    aria-label={`导出 ${saved.name}${saved.tag ? `#${saved.tag}` : ""} · ${saved.matchCount} 场快照`}
                    onClick={() => void exportSnapshot(saved)}>
                    <Download size={17} aria-hidden="true" />
                  </Button>
                  <Button className="saved-record-action saved-record-delete" variant="ghost" size="icon"
                    type="button" disabled={busy || deletingSnapshot !== null}
                    title="删除快照"
                    aria-label={`删除 ${saved.name}${saved.tag ? `#${saved.tag}` : ""} · ${saved.region ?? "未知区服"} · ${saved.matchCount} 场快照`}
                    onClick={() => setPendingDelete(saved)}>
                    <Trash2 size={17} aria-hidden="true" />
                  </Button>
                </li>;
              })}</ul> : <EmptyState busy={busy} label={busy ? "正在读取快照…" : searchTerm ? "未找到匹配的快照" : "还没有可打开的快照"}>
                {!busy && (searchTerm ? <Button variant="outline" onClick={() => setArchiveSearch("")}>清除搜索</Button>
                  : <p>导入 JSON 快照{onlineAvailable && "或查询玩家"}后，在这里查看战绩。</p>)}
              </EmptyState>}
              {pendingDelete && <ConfirmDialog title="删除快照" onClose={() => setPendingDelete(null)}
                onConfirm={() => removeSnapshot(pendingDelete)}>
                确认删除 {pendingDelete.name}{pendingDelete.tag && "#" + pendingDelete.tag}（{pendingDelete.region ?? "未知区服"}）的 {pendingDelete.matchCount} 场本地战绩？此操作无法撤销。
              </ConfirmDialog>}
            </section>
          </section>}

          {page !== "home" && feedback}
          {page !== "home" && !record && !busy && <div className="analysis-empty panel">
            <p>查询玩家或导入快照后即可查看分析。</p>
          </div>}
          {page !== "home" && record && <>
            {record.partial && <div className="notice">部分对局未能读取，分析基于已加载的战绩。</div>}
            {record.omitted > 0 && <div className="notice">有 {record.omitted} 场无法确认归属或时间，已排除。</div>}
          </>}
          {page !== "home" && record && visibleRecord?.matches.length === 0 &&
            <div className="analysis-empty panel">
              <p role="status">{record.matches.length ? "没有符合当前模式和日期筛选的对局。" : "这份战绩没有对局记录。"}</p>
              {record.matches.length > 0 && <Button variant="outline" onClick={() => {
                setAnalysisMode("");
                setStartDate("");
                setEndDate("");
                heading.current?.focus({ preventScroll: true });
              }}>查看全部对局</Button>}
            </div>}
          {page !== "home" && record && visibleRecord && visibleRecord.matches.length > 0 && <>
            {page === "overview" && <Overview key={recordVersion} record={visibleRecord} recentMatchIds={recentMatchIds}
              analyze={() => void analyze()} busy={analyzing} error={analysisError?.message}
              selectMatch={(match) => void openDetail(match)} />}
            {page === "history" && <div className="analysis-content">
              <History key={viewKey} title="对局记录" sortable matches={visibleRecord.matches}
                select={(match) => void openDetail(match)} />
            </div>}
            {page === "champions" && <ChampionAnalysis key={viewKey} record={visibleRecord} select={(match) => void openDetail(match)} />}
            {page === "roles" && <RoleAnalysis record={visibleRecord} />}
            {itemUsage && <ItemAnalysis key={viewKey} usage={itemUsage} busy={analyzing} error={analysisError?.message}
              analyze={canAnalyze && itemUsage.games > itemUsage.matchesWithData - itemUsage.partialMatches
                ? () => void analyze() : undefined} />}
            {page === "calendar" && <DateCalendar key={viewKey} matches={visibleRecord.matches}
              scoreboards={visibleRecord.scoreboards}
              startDate={startDate} endDate={endDate} select={(match) => void openDetail(match)} />}
            {page === "players" && <TeammatePanel key={viewKey}
              teammateMatches={rankedPlayers?.teammateMatches} opponentMatches={rankedPlayers?.opponentMatches}
              selectMatch={(match) => void openDetail(match)}
              teammates={useSavedAllies ? savedRanking.teammates : rankedPlayers?.teammates ?? null}
              opponents={useSavedRivals ? savedRanking.opponents : rankedPlayers?.opponents ?? null}
              teammateSample={useSavedAllies ? savedRanking.teammateSample : rankedPlayers?.teammateSample ?? 0}
              opponentSample={useSavedRivals ? savedRanking.opponentSample : rankedPlayers?.opponentSample ?? 0}
              missing={missingPlayerLists} busy={analyzing} error={analysisError?.message}
              limit={record.limit} matchCount={visibleRecord.matches.length} filteredDates={hasRange}
              analyze={canAnalyze && missingPlayerLists > 0 ? () => void analyze() : undefined} />}
          </>}
        </div>

        {selected && record && <div className="detail-view" hidden={!showingDetail}>
          <MatchDetails key={selected.id} match={selectedMatch ?? selected}
            rows={detailLoading && detailRows.length === 0 ? null : detailRows} error={detailError?.message}
            active={showingDetail} />
        </div>}
      </main>
    </div>
  </Workbench>;
}
