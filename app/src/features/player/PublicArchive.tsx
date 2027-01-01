import { useEffect, useState } from "react";
import { ChevronRight, Users } from "lucide-react";
import { ChampionPortrait } from "../../components/ui/ChampionPortrait";
import { EmptyState, SearchField, Workbench } from "../../components/ui/Workbench";
import "./public-archive.css";

type Player = {
  id: string; name: string; games: number; winRate: number; hours: number; avgKda: string;
  champions: { name: string; games: number; winRate: number }[];
};

function PublicArchive() {
  const [players, setPlayers] = useState<Player[]>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch(import.meta.env.BASE_URL + "annual.json", { signal: controller.signal })
      .then(response => response.json())
      .then(rows => {
        if (!Array.isArray(rows)) throw new Error();
        setPlayers(rows);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  const term = query.trim().toLowerCase();
  const visible = players?.filter(p => p.name.toLowerCase().includes(term));
  return <section className="panel recent-snapshots public-archive">
    <div className="snapshot-heading">
      <h2><Users aria-hidden="true" />群友档案 <span className="muted">{visible?.length}</span></h2>
      <SearchField label="搜索群友" value={query} onChange={setQuery} />
    </div>
    {!visible?.length ? <EmptyState busy={!players && !failed}
      label={failed ? "群友档案加载失败，请刷新重试" : players ? "没有找到这位群友" : "正在读取群友档案…"} />
    : <ul>{visible.map(p => <li key={p.id}>
      <details>
        <summary className="saved-record">
          {p.champions[0] && <ChampionPortrait champion={p.champions[0].name} />}
          <span className="saved-record-main">
            <strong className="saved-record-title">{p.name}</strong>
            <span>{p.games.toLocaleString()} 场</span>
            <span>胜率 {p.winRate}%</span>
            <span>{p.hours} 小时</span>
          </span>
          <ChevronRight size={16} aria-hidden="true" />
        </summary>
        <div className="player-summary">
          <p>场均击杀 / 死亡 / 助攻　{p.avgKda}</p>
          {p.champions.map(c => <div key={c.name}><ChampionPortrait champion={c.name} />
            <strong>{c.name}</strong><span>{c.games} 场</span><span>{c.winRate}% 胜率</span></div>)}
          <a href={"/#player=" + encodeURIComponent(p.id)}>查看个人年度报告 →</a>
        </div>
      </details>
    </li>)}</ul>}
  </section>;
}

export function PublicWorkbench({ theme, toggleTheme }: { theme: "light" | "dark"; toggleTheme: () => void }) {
  return <Workbench theme={theme} toggleTheme={toggleTheme} collapsed={false} toggleSidebar={() => {}}
    workspace="home" current="home" views={[]}
    tabs={[{ id: "home", label: "群友战绩", icon: Users, open: () => window.scrollTo(0, 0) }]}
    presence={<span>网页版预览</span>} status={<span>2026 海克斯典藏册</span>}>
    <main className="analysis-main">
      <section className="query-home">
        <header className="home-lead">
          <div>
            <h1>2026 群友战绩</h1>
            <p>数据来自年度报告。展开查看常用英雄，逐场战绩尚未同步。</p>
          </div>
          <a className="report-link" href="/">打开年度报告 →</a>
        </header>
        <PublicArchive />
      </section>
    </main>
  </Workbench>;
}
