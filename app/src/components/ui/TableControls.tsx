import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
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
    <button type="button" className="sort-trigger" onClick={onSort}>
      <span>{label}</span>
      {direction === "ascending" ? <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
        : direction === "descending" ? <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
        : <ArrowUpDown size={12} strokeWidth={1.6} className="sort-idle" aria-hidden="true" />}
      {direction && <span className="sr-only">{direction === "ascending" ? "升序" : "降序"}</span>}
    </button>
  </th>;
}

export function TablePagination({ page, total, unit, onPage, pageSize = rowsPerPage }: {
  page: number; total: number; unit: string; onPage: (page: number) => void; pageSize?: number;
}) {
  const pageCount = Math.ceil(total / pageSize);
  if (!pageCount) return null;
  return <div className="history-pager">
    <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
      <ChevronLeft size={14} aria-hidden="true" />
      <span>上一页</span>
    </Button>
    <span className="pager-meta" aria-live="polite">
      第 {page + 1} / {pageCount} 页 · {page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} {unit}
    </span>
    <Button variant="outline" size="sm" disabled={page + 1 >= pageCount} onClick={() => onPage(page + 1)}>
      <span>下一页</span>
      <ChevronRight size={14} aria-hidden="true" />
    </Button>
  </div>;
}
