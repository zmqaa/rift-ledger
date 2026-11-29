import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { History } from "../history/History";
import { ClientPresence } from "../search/ClientPresence";
import { MatchDetails } from "../history/MatchDetails";
import { resolveMatchMode } from "../history/matchMode";
import { ChampionAnalysis, Statistics } from "../statistics/Statistics";
import { TeammatePanel } from "../statistics/TeammatePanel";
import { calculateStatistics, matchesInRange, playersInRange } from "../statistics/dateAnalysis";
import { DateCalendar } from "../statistics/DateCalendar";
import { DateRangeFilter } from "../statistics/DateRangeFilter";
import { LatestRequest } from "../history/pagination";
import { isTauri } from "@tauri-apps/api/core";
import { desktop } from "../../ipc/client";
import { downloadOfflineRecord, mergeScoreboards, mostCompleteScoreboard, parseOfflineRecord } from "./offlineRecord";
import { queryError, type LocalRecord, type Match, type QueryError, type ScoreboardRow } from "../../ipc/types";

let requestSequence = Date.now() * 1000;
const pages = [
  { id: "home", label: "首页" },
  { id: "overview", label: "战绩概览" },
  { id: "champions", label: "常用英雄" },
  { id: "players", label: "交集" },
  { id: "calendar", label: "日期分析" },
] as const;
type Page = typeof pages[number]["id"];
type SavedSnapshot = { record: LocalRecord; savedAt?: number };

function snapshotKey(record: LocalRecord) {
  return JSON.stringify([record.region, record.number, record.limit]);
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
  const [page, setPage] = useState<Page>("home");
  const [record, setRecord] = useState<LocalRecord | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [snapshots, setSnapshots] = useState<SavedSnapshot[]>([]);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [exportingSnapshot, setExportingSnapshot] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{ message: string; error: boolean } | null>(null);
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
  const [selected, setSelected] = useState<Match | null>(null);
  const [detailActive, setDetailActive] = useState(false);
  const showingDetail = detailActive && selected !== null && record !== null;
  const heading = useRef<HTMLHeadingElement>(null);
  const previousView = useRef({ page, showingDetail });
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<QueryError | null>(null);
  const [analysis, setAnalysis] = useState<LocalRecord | null>(null);
  const [analysisError, setAnalysisError] = useState<QueryError | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const targetId = useRef<string | null>(null);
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
    heading.current?.focus({ preventScroll: true });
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
            const entries = (await desktop.recentSnapshots()).map((entry) => ({
              record: parseOfflineRecord(JSON.stringify(entry)),
              savedAt: (entry as SavedSnapshot).savedAt,
            }));
            if (!active()) return;
            const latest = entries[0];
            if (latest) {
              setSnapshots(entries);
              showOfflineRecord(latest.record);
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
          setSnapshots([{ record: next }]);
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

  function remember(next: LocalRecord) {
    const savedAt = Date.now();
    const key = snapshotKey(next);
    setSnapshots((entries) => [{ record: next, savedAt },
      ...entries.filter((entry) => snapshotKey(entry.record) !== key)].slice(0, 10));
    if (!desktopAvailable) return;
    snapshotWrites.current = snapshotWrites.current.then(async () => {
      try {
        await desktop.saveRecentSnapshot(next);
        setSnapshotError(null);
      } catch (issue) {
        setSnapshotError(typeof issue === "string" ? issue : "近期快照保存失败。");
      }
    });
  }

  async function exportSnapshot(saved: LocalRecord) {
    setExportFeedback(null);
    setExportingSnapshot(snapshotKey(saved));
    try {
      const message = desktopAvailable
        ? `已导出到 ${await desktop.exportSnapshot(saved)}`
        : `已请求浏览器下载 ${downloadOfflineRecord(saved)}`;
      setExportFeedback({ message, error: false });
    } catch (issue) {
      setExportFeedback({ message: typeof issue === "string" ? issue : "无法导出快照。", error: true });
    } finally {
      setExportingSnapshot(null);
    }
  }

  function removeSnapshot(saved: LocalRecord) {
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
        if (desktopAvailable) await desktop.deleteRecentSnapshot(saved.region, saved.number, saved.limit);
        setSnapshots((entries) => entries.filter(({ record }) => record !== saved));
        if (isCurrent) {
          detailRequests.current.cancel();
          targetId.current = null;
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

  async function query(target?: string) {
    if (!desktopAvailable || busy || !validCount) return;
    const active = requests.current.start();
    const requestId = ++requestSequence;
    currentRead.current = requestId;
    setBusy(true);
    setQuerying(true);
    setError(null);
    setSelected(null);
    detailRequests.current.cancel();
    analysisRequests.current.cancel();
    setAnalysisError(null);
    setAnalyzing(false);
    try {
      const next = await (target === undefined
        ? desktop.ownRecord(count, requestId)
        : desktop.findLocalRecord({ riotId: target }, count, requestId));
      if (active()) {
        detailRequests.current.cancel();
        setSelected(null);
        targetId.current = target ?? null;
        setStartDate("");
        setEndDate("");
        setRecord(next);
        setOffline(false);
        setRiotId(next.tag ? `${next.name}#${next.tag}` : "");
        setRecordVersion((version) => version + 1);
        setAnalysis(next.source === "sgp" ? next : null);
        remember(next);
        setPage("overview");
      }
    } catch (failure) {
      if (active()) setError(queryError(failure));
    } finally {
      if (currentRead.current === requestId) currentRead.current = null;
      if (active()) {
        setBusy(false);
        setQuerying(false);
      }
    }
  }

  function showOfflineRecord(next: LocalRecord) {
    targetId.current = null;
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
      if (active()) {
        detailRequests.current.cancel();
        setSelected(null);
        showOfflineRecord(next);
        remember(next);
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
    const cached = completeScoreboards[match.id] ?? [];
    const mightHaveAugments = ["海克斯大乱斗", "斗魂竞技场", "其他模式"].includes(match.mode);
    const missingAugments = mightHaveAugments &&
      (!cached.length || cached.some(({ augments }) =>
        !Array.isArray(augments) || !augments.some((id) => typeof id === "number" && id > 0)));
    const refreshDetail = desktopAvailable && !offline && (record.source === "lcu" || missingAugments);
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
    if (!record || analyzing) return;
    const active = analysisRequests.current.start();
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await desktop.localAnalysis({
        riotId: targetId.current, number: record.number, limit: record.limit, selection: { kind: "recent" },
      });
      if (active()) {
        if (record.region !== null && result.region !== record.region) {
          setAnalysisError({ kind: "sessionChanged", message: "当前客户端区服已变化，请重新查询战绩。" });
          return;
        }
        setAnalysis(result);
        remember({
          ...record,
          scoreboards: Object.fromEntries(record.matches.map(({ id }) => [
            id, mergeScoreboards(result.scoreboards[id] ?? [], completeScoreboards[id] ?? []),
          ])),
          teammates: result.teammates, teammateSample: result.teammateSample,
          opponents: result.opponents, opponentSample: result.opponentSample,
          detailFailures: result.detailFailures,
        });
      }
    } catch (issue) {
      if (active()) setAnalysisError(queryError(issue));
    } finally {
      if (active()) setAnalyzing(false);
    }
  }

  const hasRange = Boolean(startDate || endDate);
  const matchDates = useMemo(() => [...new Set(record?.matches.map(({ playedOn }) => playedOn.slice(0, 10)))]
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))).sort(), [record?.matches]);
  const completeScoreboards = useMemo(() => {
    if (!record) return {};
    const sources = [...(analysis ? [{ record: analysis }] : []), ...snapshots];
    return Object.fromEntries(record.matches.map(({ id }) => [id, mostCompleteScoreboard(record, id, sources)]));
  }, [record, analysis, snapshots]);
  const detailRows = selected ? completeScoreboards[selected.id] ?? [] : [];
  const resolvedRecord = useMemo(() => {
    if (!record) return null;
    const matches = record.matches.map((match) => {
      const mode = resolveMatchMode(match.mode, completeScoreboards[match.id]);
      return mode === match.mode ? match : { ...match, mode };
    });
    return { ...record, matches };
  }, [record, completeScoreboards]);
  const visibleRecord = useMemo(() => {
    if (!resolvedRecord || (!startDate && !endDate)) return resolvedRecord;
    const matches = matchesInRange(resolvedRecord.matches, startDate, endDate);
    return { ...resolvedRecord, matches, statistics: calculateStatistics(matches) };
  }, [resolvedRecord, startDate, endDate]);
  const rankedPlayers = useMemo(() => page === "players" && visibleRecord
    ? playersInRange(visibleRecord.matches, completeScoreboards) : null, [page, visibleRecord, completeScoreboards]);
  const savedRanking = hasRange ? null : analysis ?? record;
  const useSavedAllies = savedRanking && savedRanking.teammateSample > 0 &&
    savedRanking.teammateSample >= (rankedPlayers?.teammateSample ?? 0);
  const useSavedRivals = savedRanking && savedRanking.opponentSample > 0 &&
    savedRanking.opponentSample >= (rankedPlayers?.opponentSample ?? 0);
  const canAnalyze = desktopAvailable && record?.source === "lcu" && !offline && !busy;
  const missingPlayerLists = rankedPlayers?.missing ?? 0;
  useEffect(() => {
    if (page !== "players" || showingDetail || !canAnalyze || analyzing ||
        !missingPlayerLists || autoAnalyzedVersion.current === recordVersion) return;
    autoAnalyzedVersion.current = recordVersion;
    void analyze();
  }, [page, showingDetail, canAnalyze, analyzing, missingPlayerLists, recordVersion]);

  const viewKey = `${recordVersion}:${startDate}:${endDate}`;
  const feedback = <>
    {busy && deletingSnapshot === null && <div className="record-progress">
      <span role="status">{querying ? "正在查询战绩…" : "正在读取快照…"}</span>
      {querying && <Button variant="ghost" onClick={() => {
        requests.current.cancel();
        cancelRead(currentRead.current);
        currentRead.current = null;
        setBusy(false);
        setQuerying(false);
      }}>取消查询</Button>}
    </div>}
    {error && <div role="alert" className="notice error">{error.message}</div>}
    {snapshotError && <div role="alert" className="notice error">{snapshotError}</div>}
  </>;

  return <>
    <header className="analysis-topbar">
      <div className="topbar-inner">
        <button type="button" className="brand" onClick={() => { setDetailActive(false); setPage("home"); }}>
          <span>Rift Ledger</span>
        </button>
        <nav aria-label="战绩分析">
          {pages.map(({ id, label }) => <button key={id}
            type="button" aria-current={!showingDetail && page === id ? "page" : undefined}
            onClick={() => { setDetailActive(false); setPage(id); }}>{label}</button>)}
          {selected && <button type="button" aria-current={showingDetail ? "page" : undefined}
            onClick={() => setDetailActive(true)}>对局详情</button>}
        </nav>
        <div className="topbar-actions">
          {desktopAvailable ? <ClientPresence /> : <span className="region-label">离线模式</span>}
          <Button className="theme-toggle" variant="outline" onClick={toggleTheme}>
            {theme === "dark" ? "切换浅色" : "切换深色"}
          </Button>
        </div>
      </div>
    </header>
    <main className={showingDetail ? "analysis-main analysis-main-detail" : "analysis-main"}
      aria-labelledby={showingDetail ? "match-detail-heading" : "own-record-heading"}>
      <div hidden={showingDetail}>
      {page === "home" ? <section className="query-home">
        <header className="page-heading">
          <h1 id="own-record-heading" ref={heading} tabIndex={-1}>战绩查询</h1>
        </header>
        {feedback}
        <div className="home-grid">
            <form className="query-fields" aria-label="战绩查询" aria-describedby={!validCount ? "count-error" : undefined} onSubmit={(event) => {
              event.preventDefault();
              if (riotId.trim()) void query(riotId.trim());
            }}>
              <label>
                <span>召唤师名称</span>
                <span className="search-input">
                  <input placeholder="玩家名#标签" required maxLength={160} value={riotId}
                    disabled={!desktopAvailable || busy} onChange={(event) => setRiotId(event.target.value)} />
                </span>
              </label>
              <label>
                <span>查询场次</span>
                <input className="count-field" type="text" inputMode="numeric" value={countInput}
                  disabled={!desktopAvailable || busy} aria-invalid={!validCount}
                  aria-describedby={!validCount ? "count-error" : undefined}
                  onChange={(event) => setCountInput(event.target.value)} />
              </label>
              <Button type="submit" disabled={!desktopAvailable || busy || !validCount || !riotId.trim()}>
                查询玩家
              </Button>
              {desktopAvailable && <Button type="button" variant="outline" onClick={() => void query()}
                disabled={busy || !validCount}>读取我的战绩</Button>}
              {!validCount && <p id="count-error" className="query-error error text-sm">查询场次请输入正整数。</p>}
            </form>
          <section className="panel recent-snapshots" aria-labelledby="recent-snapshots-heading" aria-busy={busy && !querying}>
            <div className="snapshot-heading">
              <div className="card-heading">
                <div><h2 id="recent-snapshots-heading">近期快照</h2><p>打开已保存的战绩，或导入 JSON 快照。</p></div>
              </div>
              <Button variant={desktopAvailable ? "outline" : "default"} disabled={busy}
                onClick={() => fileInput.current?.click()}>导入快照</Button>
            </div>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void importRecord(file);
              }} />
            {snapshots.length > 0 ? <ul>{snapshots.map(({ record: saved, savedAt }) => <li className="saved-record-row" key={snapshotKey(saved)}>
              <button className="saved-record" type="button" disabled={busy} onClick={() => {
                if (!record || snapshotKey(record) !== snapshotKey(saved)) showOfflineRecord(saved);
                setPage("overview");
              }}>
                <span><strong>{saved.name}{saved.tag && `#${saved.tag}`}</strong>
                  <small>{saved.region ?? "区服未知"} · {saved.matches.length} / {saved.limit} 场
                    {typeof savedAt === "number" && ` · ${new Date(savedAt).toLocaleDateString("zh-CN")}`}</small></span>
                <span className="saved-record-link">查看概览</span>
              </button>
              <Button className="saved-record-export" variant="ghost" disabled={busy || exportingSnapshot !== null}
                title="导出快照"
                aria-label={`导出 ${saved.name}${saved.tag ? `#${saved.tag}` : ""} · ${saved.limit} 场快照`}
                onClick={() => void exportSnapshot(saved)}>
                {exportingSnapshot === snapshotKey(saved) ? "导出中…" : "导出"}
              </Button>
              <Button className="saved-record-delete" variant="ghost" type="button" disabled={busy || deletingSnapshot !== null}
                title="删除快照"
                aria-label={`删除 ${saved.name}${saved.tag ? `#${saved.tag}` : ""} · ${saved.region ?? "未知区服"} · ${saved.limit} 场快照`}
                onClick={() => removeSnapshot(saved)}>
                {deletingSnapshot === snapshotKey(saved) ? "删除中…" : "删除"}
              </Button>
            </li>)}</ul> : <p className="snapshot-empty muted">{busy ? "正在读取快照…" : "还没有可打开的快照。"}</p>}
            {exportFeedback && <p className={`snapshot-export-feedback text-sm ${exportFeedback.error ? "error" : "muted"}`}
              role={exportFeedback.error ? "alert" : "status"}>{exportFeedback.message}</p>}
          </section>
        </div>
      </section> : <header key={page} className="page-heading analysis-heading">
        <div>
          <h1 id="own-record-heading" ref={heading} tabIndex={-1}>{pages.find((item) => item.id === page)?.label}</h1>
          {record && <div className="analysis-context">
            <span><strong>{record.name}{record.tag && `#${record.tag}`}</strong> · {record.region ?? "区服未知"}</span>
            <span>{offline ? "离线快照" : record.source === "sgp" ? "腾讯 SGP" : "本地客户端"} · 已读取 {record.matches.length} / {record.limit} 场</span>
            <Button variant="ghost" onClick={() => setPage("home")}>修改查询</Button>
          </div>}
        </div>
        {record && <DateRangeFilter key={`${recordVersion}:${page}:${showingDetail}`} range={{ start: startDate, end: endDate }}
          matchDates={matchDates} onChange={({ start, end }) => { setStartDate(start); setEndDate(end); }} />}
      </header>}
      {page !== "home" && feedback}
      {page !== "home" && !record && !busy && <div className="analysis-empty">
        <p>查询玩家或导入快照后即可查看分析。</p>
      </div>}
      {page !== "home" && record && <>
        {record.partial && <div className="notice">部分对局未能读取，分析基于已加载的战绩。</div>}
        {record.omitted > 0 && <div className="notice">有 {record.omitted} 场无法确认归属或时间，已排除。</div>}
      </>}
      {page !== "home" && visibleRecord && hasRange && visibleRecord.matches.length === 0 &&
        <p className="analysis-empty">已加载的战绩中没有这个日期区间的对局。</p>}
      {page !== "home" && record && resolvedRecord && visibleRecord && (!hasRange || visibleRecord.matches.length > 0) && <>
        {page === "overview" && <div className="analysis-content">
          <Statistics stats={visibleRecord.statistics} />
          <History key={viewKey} matches={visibleRecord.matches} hasMore={false} busy={false} error={null}
            loadMore={() => {}} retry={() => {}} cancel={() => {}} select={(match) => void openDetail(match)}
            simulation={false} sgp={record.source === "sgp"} />
        </div>}
        {page === "champions" && <ChampionAnalysis key={viewKey} record={visibleRecord} select={(match) => void openDetail(match)} />}
        {page === "calendar" && <DateCalendar key={viewKey} matches={visibleRecord.matches}
          startDate={startDate} endDate={endDate} select={(match) => void openDetail(match)} />}
        {page === "players" && <TeammatePanel key={recordVersion}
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
        <MatchDetails key={selected.id} match={resolvedRecord?.matches.find(({ id }) => id === selected.id) ?? selected}
          rows={detailLoading && detailRows.length === 0 ? null : detailRows} error={detailError?.message}
          active={showingDetail} />
      </div>}
    </main>
  </>;
}
