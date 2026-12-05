import { useState } from "react";
import { Button } from "../../components/ui/button";
import { rowsPerPage, TablePagination } from "../../components/ui/TableControls";
import { ItemIcon, itemName } from "../history/ItemIcon";
import type { calculateItemUsage } from "./itemUsage";

export function ItemAnalysis({ usage, busy, error, analyze }: {
  usage: ReturnType<typeof calculateItemUsage>; busy: boolean; error?: string; analyze?: () => void;
}) {
  const [page, setPage] = useState(0);
  const { items, games, matchesWithData, partialMatches } = usage;
  const maxCount = items[0]?.count ?? 1;
  const currentPage = Math.max(0, Math.min(page, Math.ceil(items.length / rowsPerPage) - 1));
  const start = currentPage * rowsPerPage;

  return <section className="analysis-content" aria-labelledby="item-usage-heading">
    <div className="panel item-usage">
      <header className="history-header">
        <div className="section-label">
          <h2 id="item-usage-heading">出装排行</h2>
          <p id="item-usage-method" className="muted text-sm">按结算装备栏计次。胜率按对局计算，同一场的相同装备只计一场。饰品和重开局除外。</p>
        </div>
        <div className="history-summary">
          <span aria-live="polite">装备数据 {matchesWithData} / {games} 场
            {partialMatches > 0 && ` · ${partialMatches} 场缺少部分栏位`}</span>
          {analyze && !busy && <Button variant="outline" onClick={analyze}>
            {error ? "重试读取对局详情" : "补读对局详情"}
          </Button>}
          {busy && <span role="status">正在读取对局详情…</span>}
        </div>
      </header>
      {error && <p className="item-usage-error error text-sm" role="alert">{error}</p>}
      {items.length > 0 ? <div className="table-scroll history-table-scroll">
        <table className="data-table" aria-labelledby="item-usage-heading" aria-describedby="item-usage-method">
          <thead><tr><th scope="col">装备</th><th scope="col" aria-sort="descending">出现次数</th><th scope="col">胜率</th></tr></thead>
          <tbody>{items.slice(start, start + rowsPerPage).map(({ id, count, winRate }) => <tr key={id}>
            <th scope="row"><span className="item-usage-name">
              <ItemIcon item={id} size={36} /><span>{itemName(id) ?? `装备 #${id}`}</span>
            </span></th>
            <td><span className="item-usage-count">
              <span className="item-usage-track" aria-hidden="true">
                <span style={{ width: `${count / maxCount * 100}%` }} />
              </span>
              <span>{count}</span>
            </span></td>
            <td>{Math.round(winRate * 100)}%</td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="history-message">{matchesWithData ? "这些对局的结算装备栏中没有装备。" : "当前战绩没有可用的装备数据。"}</p>}
      {items.length > rowsPerPage && <footer className="history-footer">
        <TablePagination page={currentPage} total={items.length} unit="种" onPage={setPage} />
      </footer>}
    </div>
  </section>;
}
