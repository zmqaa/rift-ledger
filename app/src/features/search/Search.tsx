import { Button } from "../../components/ui/button";

export const examples = [
  { id: "星河漫游#CN1", title: "分页样例" },
  { id: "雪夜来信#DEMO", title: "零死亡样例" },
  { id: "初入峡谷#CN1", title: "空战绩" },
  { id: "暂不可用#DEMO", title: "服务错误" },
  { id: "私密档案#DEMO", title: "权限拒绝" },
];

export function Search({ input, updateInput, submit, cancel, busy }:
  { input: string; updateInput: (value: string) => void; submit: (value: string) => void;
    cancel: () => void; busy: boolean }) {
  return <section className="search-section" aria-labelledby="search-heading">
    <h1 id="search-heading">战绩查询</h1>
    <p className="muted">输入 Riot ID，查看玩家档案与近期对局表现。</p>
    <form className="search-form" onSubmit={(event) => { event.preventDefault(); submit(input); }}>
      <label className="search-input">
        <input aria-label="Riot ID" placeholder="输入 Riot ID，例如 星河漫游#CN1"
          maxLength={160} value={input} onChange={(event) => updateInput(event.target.value)} />
      </label>
      <Button type="submit" disabled={busy} className="search-submit">
        {busy ? "查询中" : "搜索玩家"}
      </Button>
      {busy && <Button variant="outline" onClick={cancel}>取消</Button>}
    </form>
    <div className="examples">
      <span>模拟样例</span>
      {examples.map(({ id, title }) =>
        <button className="example" key={id} onClick={() => submit(id)} title={id}>{title}</button>)}
    </div>
  </section>;
}
