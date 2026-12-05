import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  CircleUserRound,
  ClipboardCheck,
  Compass,
  Crosshair,
  Download,
  History as HistoryIcon,
  LayoutDashboard,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Sun,
  Swords,
  Trash2,
  Upload,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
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
import { TeammatePanel } from "../statistics/TeammatePanel";
import { calculateStatistics, matchesInRange, playersInRange } from "../../domain/matchStatistics";
import { calculateItemUsage } from "../statistics/itemUsage";
import { DateCalendar } from "../statistics/DateCalendar";
import { DateRangeFilter } from "../../components/calendar/DateRangeFilter";
import { SnapshotValidation } from "./SnapshotValidation";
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
] as const;
const analysisPages = pages.slice(1);
type Page = typeof pages[number]["id"] | "group" | "validation";

const SNAPSHOT_UPDATE_LIMIT = 200;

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

function LedgerMark() {
  return <span className="brand-mark" aria-hidden="true">
    <svg width="22" height="22" viewBox="0 0 16 16" fill="none">
      <path d="M8 1.5L13.5 4.7V11.3L8 14.5L2.5 11.3V4.7L8 1.5Z" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 4.8V11.2M5.2 6.4L10.8 9.6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  </span>;
}

function SidebarLink({ label, icon: Icon, current, collapsed, onClick }: {
  label: string;
  icon: LucideIcon;
  current: boolean;
  collapsed: boolean;
  onClick: () => void;
}) {
  return <button type="button" className="nav-item" aria-current={current ? "page" : undefined}
    title={collapsed ? label : undefined} onClick={onClick}>
    <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
    <span className={collapsed ? "sr-only" : undefined}>{label}</span>
  </button>;
}

export function OwnRecord({ theme, toggleTheme }: { theme: "light" | "dark"; toggleTheme: () => void }) {
  const [page, setPage] = useState<Page>("home");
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
  const [snapshotFeedback, setSnapshotFeedback] = useState<{ message: string; error: boolean } | null>(null);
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
  const validationHeading = useRef<HTMLHeadingElement>(null);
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
    const activeHeading = page === "group" ? groupHeading : page === "validation" ? validationHeading : heading;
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

  useEffect(() => {
    if (page !== "group") {
      setGroupRecords([]);
      return;
    }
    let active = true;
    setGroupLoading(true);
    setGroupError(null);
    void Promise.all(snapshots.map(readSnapshot)).then((records) => {
      if (active) setGroupRecords(records.map((record) => ({ record })));
    }).catch((issue: unknown) => {
      if (active) setGroupError(typeof issue === "string" ? issue : "无法读取开黑分析的快照。");
    }).finally(() => {
      if (active) setGroupLoading(false);
    });
    return () => { active = false; };
  }, [page, snapshots, desktopAvailable]);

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

  async function query(target?: string, snapshot?: SnapshotSummary) {
    if (!onlineAvailable || busy || (!snapshot && !validCount)) return;
    const active = requests.current.start();
    const requestId = ++requestSequence;
    const limit = snapshot ? SNAPSHOT_UPDATE_LIMIT : count;
    const updatesCurrent = !snapshot || (record !== null && snapshotKey(record) === snapshotKey(snapshot));
    currentRead.current = requestId;
    setBusy(true);
    setQuerying(true);
    setError(null);
    if (snapshot) {
      setSnapshotFeedback(null);
      setUpdatingSnapshot(snapshotKey(snapshot));
    }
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
        setSnapshotFeedback({ error: true, message: `当前客户端返回的玩家或区服与 ${snapshot.name} 的快照不一致，请确认已登录 ${snapshot.region}。` });
        return;
      }
      if (snapshot && !next.matches.length) {
        setSnapshotFeedback({ error: true, message: `${snapshot.name} 本次没有返回可合并的对局。` });
        return;
      }
      setQuerying(false);
      const saved = await remember(next);
      if (!active()) return;
      if (previous && saved) {
        const { added, mayHaveGap } = snapshotUpdateCoverage(previous.matches, next.matches);
        const notes = [
          `${previous.name} 新增 ${added} 场，累计 ${saved.matches.length} 场。`,
          mayHaveGap && "本次与旧快照没有重叠对局，中间可能有缺口。可在首页查询更多场次补查。",
          (next.partial || next.omitted > 0) && "本次查询有部分对局未能读取。",
        ];
        setSnapshotFeedback({ error: false, message: notes.filter(Boolean).join(" ") });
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
    } catch (failure) {
      if (active()) {
        const issue = queryError(failure);
        if (snapshot) setSnapshotFeedback({ error: true, message: `${snapshot.name} 更新失败。${issue.message}` });
        else setError(issue);
      }
    } finally {
      if (currentRead.current === requestId) currentRead.current = null;
      if (active()) {
        setBusy(false);
        setQuerying(false);
        setUpdatingSnapshot(null);
      }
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
  const themeLabel = theme === "dark" ? "切换浅色主题" : "切换深色主题";
  const sidebarLabel = sidebarCollapsed ? "展开侧边栏" : "收起侧边栏";
  const queryLabel = onlineAvailable ? "战绩查询" : "离线快照";
  const subjectLabel = record
    ? `${onlineAvailable ? "切换玩家或重新查询" : "切换离线快照"} · ${record.name}${record.tag ? `#${record.tag}` : ""}`
    : undefined;
  const presenceNode = onlineAvailable
    ? <ClientPresence />
    : <span className="region-label" title="离线模式"><span className="presence-dot" aria-hidden="true" /><span>离线模式</span></span>;
  const importButton = <Button className={onlineAvailable ? undefined : "home-import"}
    variant={onlineAvailable ? "outline" : "default"} size={onlineAvailable ? "default" : "lg"} disabled={busy}
    onClick={() => fileInput.current?.click()}>
    <Upload size={18} aria-hidden="true" />
    <span>导入快照</span>
  </Button>;

  const feedback = <>
    {busy && deletingSnapshot === null && <div className="record-progress">
      <span role="status">{querying
        ? updatingSnapshot ? `正在读取该玩家最近 ${SNAPSHOT_UPDATE_LIMIT} 场对局…` : "正在查询战绩…"
        : "正在处理快照…"}</span>
      {querying && <Button variant="ghost" size="sm" onClick={() => {
        requests.current.cancel();
        cancelRead(currentRead.current);
        currentRead.current = null;
        setBusy(false);
        setQuerying(false);
        setUpdatingSnapshot(null);
      }}>取消查询</Button>}
    </div>}
    {error && <div role="alert" className="notice error">{error.message}</div>}
    {snapshotError && <div role="alert" className="notice error">{snapshotError}</div>}
  </>;

  function navigateTo(nextPage: Page) {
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

  return <div className="app-layout" data-sidebar-collapsed={sidebarCollapsed}>
    <aside id="ledger-sidebar" className="app-sidebar" aria-label="工作台导航">
      <div className="sidebar-header">
        <button type="button" className="brand" onClick={() => navigateTo("home")}
          aria-label="Rift Ledger 首页" title={sidebarCollapsed ? "返回首页" : undefined}>
          <LedgerMark />
          <span className={sidebarCollapsed ? "sr-only" : "brand-text"}><strong>Rift Ledger</strong></span>
        </button>
        <Button className="sidebar-toggle" variant="ghost" size="icon" onClick={toggleSidebar}
          aria-label={sidebarLabel} title={sidebarLabel} aria-controls="ledger-sidebar" aria-expanded={!sidebarCollapsed}>
          {sidebarCollapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </Button>
      </div>

      {record && <button type="button" className="sidebar-subject" onClick={() => navigateTo("home")}
        aria-label={subjectLabel} title={subjectLabel}>
        <span className="subject-icon"><CircleUserRound size={18} aria-hidden="true" /></span>
        {!sidebarCollapsed && <>
          <span className="sidebar-subject-name">{record.name}</span>
          <ChevronRight size={15} className="muted" aria-hidden="true" />
        </>}
      </button>}

      <div className="sidebar-nav">
        <nav className="nav-group" aria-label="主工作区">
          <SidebarLink label={queryLabel} icon={onlineAvailable ? Search : Archive}
            current={!showingDetail && page === "home"} collapsed={sidebarCollapsed} onClick={() => navigateTo("home")} />
          <SidebarLink label="开黑分析" icon={UserCheck}
            current={!showingDetail && page === "group"} collapsed={sidebarCollapsed} onClick={() => navigateTo("group")} />
          <SidebarLink label="数据验证" icon={ClipboardCheck}
            current={!showingDetail && page === "validation"} collapsed={sidebarCollapsed} onClick={() => navigateTo("validation")} />
        </nav>

        {(record || (page !== "home" && page !== "group" && page !== "validation")) && <nav className="nav-group" aria-label="战绩视图">
          {analysisPages.map(({ id, label, icon }) => <SidebarLink key={id} label={label} icon={icon}
            current={!showingDetail && page === id} collapsed={sidebarCollapsed} onClick={() => navigateTo(id)} />)}
          {selected && <SidebarLink label="对局详情" icon={Crosshair} current={showingDetail}
            collapsed={sidebarCollapsed} onClick={() => setDetailActive(true)} />}
        </nav>}
      </div>

      <div className="sidebar-footer">
        {presenceNode}
        <Button variant="outline" size="icon"
          onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
          {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </Button>
      </div>
    </aside>

    <header className="mobile-topbar">
      <div className="mobile-topbar-row">
        <button type="button" className="brand" onClick={() => navigateTo("home")}>
          <LedgerMark />
          <span className="brand-text"><strong>Rift Ledger</strong></span>
        </button>
        <div className="mobile-topbar-actions">
          {presenceNode}
          <Button variant="outline" size="icon"
            onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
            {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          </Button>
        </div>
      </div>
      <nav className="mobile-nav" aria-label="移动端导航">
        <button type="button" className="nav-item"
          aria-current={!showingDetail && page === "home" ? "page" : undefined}
          onClick={() => navigateTo("home")}>
          {onlineAvailable ? <Search size={17} aria-hidden="true" /> : <Archive size={17} aria-hidden="true" />}<span>首页</span>
        </button>
        <button type="button" className="nav-item"
          aria-current={!showingDetail && page === "group" ? "page" : undefined}
          onClick={() => navigateTo("group")}>
          <UserCheck size={17} aria-hidden="true" /><span>开黑分析</span>
        </button>
        <button type="button" className="nav-item"
          aria-current={!showingDetail && page === "validation" ? "page" : undefined}
          onClick={() => navigateTo("validation")}>
          <ClipboardCheck size={17} aria-hidden="true" /><span>数据验证</span>
        </button>
        {record && analysisPages.map(({ id, label, icon: Icon }) => <button key={id} type="button" className="nav-item"
          aria-current={!showingDetail && page === id ? "page" : undefined}
          onClick={() => navigateTo(id)}>
          <Icon size={17} aria-hidden="true" /><span>{label}</span>
        </button>)}
        {selected && <button type="button" className="nav-item"
          aria-current={showingDetail ? "page" : undefined}
          onClick={() => setDetailActive(true)}>
          <Crosshair size={17} aria-hidden="true" /><span>对局详情</span>
        </button>}
      </nav>
    </header>

    <div className="app-content-column" data-page={showingDetail ? "detail" : page}>
      {!showingDetail && page !== "home" && page !== "group" && page !== "validation" && <header className="context-topbar">
        <div className="context-inner">
          <div className="topbar-title-area">
            <h1 id="own-record-heading" ref={heading} tabIndex={-1}>{currentTitle}</h1>
            {record && <div className="context-meta">
              <span className="context-subject">
                <strong>{record.name}</strong>
                {record.tag && <span className="tag">#{record.tag}</span>}
              </span>
              <span>{record.region ?? "区服未知"}</span>
              <span>
                {offline ? "离线快照" : record.source === "sgp" ? "SGP" : "LCU"} · 累计 {record.matches.length} 场
                {!offline && latestQuery.current && ` · 本次读取 ${latestQuery.current.matches.length} 场`}
              </span>
            </div>}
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
        aria-labelledby={showingDetail ? "match-detail-heading" : page === "group" ? "group-analysis-heading"
          : page === "validation" ? "snapshot-validation-heading" : "own-record-heading"}>

        <div hidden={page !== "group"}>
          <GroupAnalysis snapshots={groupRecords} loading={groupLoading || (busy && !querying)}
            error={groupError ?? snapshotError} headingRef={groupHeading} />
        </div>

        <div hidden={showingDetail || page !== "validation"}>
          <SnapshotValidation headingRef={validationHeading} />
        </div>

        <div hidden={showingDetail || page === "group" || page === "validation"}>
          {page === "home" && <section className="query-home">
            <header className="home-lead">
              <div>
                <h1 id="own-record-heading" ref={heading} tabIndex={-1}>{onlineAvailable ? "战绩查询" : "离线战绩"}</h1>
                <p>{onlineAvailable ? "查询国服玩家战绩，查看近期对局和表现统计。" : "导入 JSON 战绩快照，查看对局详情与表现统计。"}</p>
              </div>
              {!onlineAvailable && importButton}
            </header>
            {feedback}
            {onlineAvailable && <section className="panel command-card" aria-label="召唤师检索">
              <div className="command-card-header">
                <div>
                  <h2>玩家档案检索</h2>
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

            <section className="panel recent-snapshots" aria-labelledby="recent-snapshots-heading" aria-busy={busy && !querying}>
              <div className="snapshot-heading">
                <div className="card-heading">
                  <span className="section-icon"><Archive size={21} aria-hidden="true" /></span>
                  <div>
                    <h2 id="recent-snapshots-heading">近期快照</h2>
                    <p>{desktopAvailable ? "同一区服、同一玩家的对局会去重并累积保存。" : "从已保存的快照打开战绩概览。"}</p>
                  </div>
                </div>
                {onlineAvailable && importButton}
              </div>
              <input ref={fileInput} type="file" accept=".json,application/json" hidden
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void importRecord(file);
                }} />
              {snapshotFeedback && <p className={`snapshot-feedback ${snapshotFeedback.error ? "error" : "muted"}`}
                role={snapshotFeedback.error ? "alert" : "status"}>{snapshotFeedback.message}</p>}
              {snapshots.length > 0 ? <ul>{snapshots.map((saved) => {
                const key = snapshotKey(saved);
                const isCurrent = record !== null && snapshotKey(record) === key;
                const canUpdate = Boolean(saved.region && (saved.tag || saved.own));
                return <li className="saved-record-row" key={key} data-current={isCurrent}>
                  <button className="saved-record" type="button" disabled={busy} onClick={() => void openSnapshot(saved)}>
                    <span className="saved-record-main">
                      <span className="saved-record-title">
                        <strong>{saved.name}</strong>
                        {saved.tag && <span className="saved-record-tag">#{saved.tag}</span>}
                        {isCurrent && <span className="context-chip">当前</span>}
                      </span>
                      <span className="saved-record-meta">
                        {saved.region ?? "区服未知"} · {saved.matchCount} 场
                        {typeof saved.savedAt === "number" && ` · ${new Date(saved.savedAt).toLocaleDateString("zh-CN")}`}
                      </span>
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
                    onClick={() => void query(saved.tag ? `${saved.name}#${saved.tag}` : undefined, saved)}>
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
                    onClick={() => removeSnapshot(saved)}>
                    <Trash2 size={17} aria-hidden="true" />
                  </Button>
                </li>;
              })}</ul> : <p className="snapshot-empty muted">{busy ? "正在读取快照…" : "还没有可打开的快照。"}</p>}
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
  </div>;
}
