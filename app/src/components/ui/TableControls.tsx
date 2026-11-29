import { Button } from "./button";

export const rowsPerPage = 10;
export type SortDirection = "ascending" | "descending";

export function compareTableValues(a: string | number | null, b: string | number | null, direction: SortDirection) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const order = typeof a === "number" && typeof b === "number"
    ? (a < b ? -1 : 1) : String(a).localeCompare(String(b), "zh-CN");
  return direction === "ascending" ? order : -order;
}

export function SortHeading({ label, direction, onSort }: {
  label: string; direction?: SortDirection; onSort: () => void;
}) {
  return <th scope="col" aria-sort={direction}>
    <button type="button" onClick={onSort}>
      {label}{direction && <small>{direction === "ascending" ? "升序" : "降序"}</small>}
    </button>
  </th>;
}

export function TablePagination({ page, total, unit, onPage }: {
  page: number; total: number; unit: string; onPage: (page: number) => void;
}) {
  const pageCount = Math.ceil(total / rowsPerPage);
  if (!pageCount) return null;
  return <div className="history-pager">
    <Button variant="outline" disabled={page === 0} onClick={() => onPage(page - 1)}>上一页</Button>
    <span aria-live="polite">第 {page + 1} / {pageCount} 页 · {page * rowsPerPage + 1}–{Math.min((page + 1) * rowsPerPage, total)} {unit}</span>
    <Button variant="outline" disabled={page + 1 >= pageCount} onClick={() => onPage(page + 1)}>下一页</Button>
  </div>;
}
