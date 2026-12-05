import { useMemo, useRef, useState, type RefObject } from "react";
import { Upload } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { LocalRecord, Match, ScoreboardRow } from "../../ipc/types";
import { parseOfflineRecord } from "./offlineRecord";
import { hextechMode, resolveMatchMode } from "../../domain/matches";

const matchFields = [
  ["gameVersion", "游戏版本"], ["queueId", "原始队列号"], ["gameDuration", "对局时长（秒）"],
  ["gameStartTimestamp", "开始时间"], ["gameEndTimestamp", "结束时间"], ["firstTurretKilledTime", "一塔时间（秒）"],
] as const satisfies ReadonlyArray<readonly [keyof Match, string]>;

const playerFields = [
  ["totalTimeSpentDead", "阵亡总时长（秒）"], ["damageSelfMitigated", "自我减免伤害"],
  ["totalDamageShieldedOnTeammates", "队友护盾"], ["timeCCingOthers", "控制时长（秒）"],
  ["enemyChampionImmobilizations", "定身次数"], ["damageDealtToTurrets", "对塔伤害"],
  ["snowballsHit", "雪球命中"], ["skillshotsHit", "技能命中"], ["skillshotsDodged", "技能躲避"],
] as const satisfies ReadonlyArray<readonly [keyof ScoreboardRow, string]>;

const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const time = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "medium" });

function hasValue(value: unknown): value is string | number {
  return (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value.trim() !== "");
}

function showValue(key: string, value: unknown) {
  if (!hasValue(value)) return "—";
  if (typeof value === "string") return value;
  if (key.endsWith("Timestamp")) {
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) ? time.format(date) : "—";
  }
  return key === "queueId" ? String(value) : number.format(value);
}

function FieldTable<Row extends object, Key extends keyof Row>({ fields, rows, example, exampleLabel }: {
  fields: ReadonlyArray<readonly [Key, string]>;
  rows: readonly Row[];
  example: Row | undefined;
  exampleLabel: string;
}) {
  return <div className="table-scroll"><table className="data-table group-table">
    <thead><tr><th scope="col">字段</th><th scope="col">有值</th><th scope="col">其中为 0</th>
      <th scope="col">缺失</th><th scope="col">{exampleLabel}</th></tr></thead>
    <tbody>{fields.map(([key, label]) => {
      const present = rows.filter((row) => hasValue(row[key])).length;
      const zero = rows.filter((row) => row[key] === 0).length;
      return <tr key={String(key)}><th scope="row">{label}</th>
        <td>{number.format(present)}</td><td>{number.format(zero)}</td><td>{number.format(rows.length - present)}</td>
        <td>{showValue(String(key), example?.[key])}</td></tr>;
    })}</tbody>
  </table></div>;
}

export function SnapshotValidation({ headingRef }: { headingRef: RefObject<HTMLHeadingElement | null> }) {
  const input = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<{ record: LocalRecord; fileName: string } | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const record = loaded?.record;
  const matches = useMemo(() => record?.matches.filter((match) =>
    resolveMatchMode(match, record.scoreboards[match.id]) === hextechMode).sort((a, b) =>
    b.playedOn.localeCompare(a.playedOn) || (b.gameStartTimestamp ?? 0) - (a.gameStartTimestamp ?? 0)) ?? [], [record]);
  const rows = useMemo(() => matches.flatMap((match) => record?.scoreboards[match.id] ?? []), [matches, record]);
  const selected = matches.find(({ id }) => id === selectedId) ?? matches[0];
  const focus = selected && record?.scoreboards[selected.id]?.find((row) => row.focus);

  async function inspect(file: File) {
    setBusy(true);
    setError("");
    try {
      const record = parseOfflineRecord(await file.text());
      setLoaded({ record, fileName: file.name });
      setSelectedId("");
    } catch (issue) {
      setLoaded(null);
      setError(issue instanceof SyntaxError ? "文件内容不是有效的 JSON。"
        : issue instanceof Error ? issue.message : "无法读取快照。");
    } finally {
      setBusy(false);
    }
  }

  return <section className="group-analysis">
    <header className="page-heading group-toolbar">
      <div><h1 id="snapshot-validation-heading" ref={headingRef} tabIndex={-1}>数据验证</h1>
        <p className="muted">选择 JSON 快照，查看海克斯大乱斗的字段覆盖和单局样例。文件仅在此页读取。</p></div>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void inspect(file);
      }} />
      <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>
        <Upload size={17} aria-hidden="true" />选择快照
      </Button>
    </header>
    {busy && <p className="notice" role="status">正在读取快照…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {loaded && <div className="panel group-panel">
      <div className="group-toolbar">
        <div><h2>{loaded.record.name}{loaded.record.tag && `#${loaded.record.tag}`}</h2>
          <p className="muted break-all">{loaded.fileName}</p></div>
        {selected && <label className="form-field"><span className="field-label">单局样例</span>
          <select className="field-control" value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
            {matches.map((match) => <option key={match.id} value={match.id}>
              {match.playedOn} · {match.champion} · {match.id}
            </option>)}
          </select>
        </label>}
      </div>
      <p className="muted" role="status">{number.format(loaded.record.matches.length)} 场总记录 ·
        海克斯大乱斗 {number.format(matches.length)} 场 · {number.format(rows.length)} 条记分板记录</p>
      {matches.length > 0 ? <>
        <h2>对局字段</h2>
        <FieldTable fields={matchFields} rows={matches} example={selected} exampleLabel="本场数据" />
        <h2>玩家字段</h2>
        <FieldTable fields={playerFields} rows={rows} example={focus} exampleLabel="本场查询玩家" />
      </> : <p className="muted">这份快照没有识别到海克斯大乱斗。</p>}
    </div>}
  </section>;
}
