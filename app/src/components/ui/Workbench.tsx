import { useEffect, useRef, type ReactNode } from "react";
import { Archive, BookOpen, LoaderCircle, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X, type LucideIcon } from "lucide-react";
import { Button } from "./button";

type Destination = { id: string; label: string; icon: LucideIcon; open: () => void };

function Navigation({ label, items, current }: { label: string; items: Destination[]; current: string }) {
  return <nav aria-label={label}>
    {items.map(({ id, label, icon: Icon, open }) =>
      <button key={id} type="button" aria-label={label} title={label} onClick={open}
        aria-current={current === id ? "page" : undefined}>
        <Icon aria-hidden="true" /><span>{label}</span>
      </button>)}
  </nav>;
}

export function Workbench({ tabs, workspace, views, current, player, collapsed, toggleSidebar,
  theme, toggleTheme, presence, status, children }: {
  tabs: Destination[]; workspace: string; views: Destination[]; current: string;
  player?: string; collapsed: boolean; toggleSidebar: () => void;
  theme: "light" | "dark"; toggleTheme: () => void;
  presence: ReactNode; status: ReactNode; children: ReactNode;
}) {
  const themeLabel = theme === "dark" ? "切换浅色主题" : "切换深色主题";
  const sidebarLabel = collapsed ? "展开侧边栏" : "收起侧边栏";
  return <div className="workbench" data-collapsed={collapsed}>
    <header className="toolbar">
      <button type="button" className="brand" aria-label="Rift Ledger 首页" onClick={tabs[0]?.open}>
        <BookOpen aria-hidden="true" /><strong>Rift Ledger</strong>
      </button>
      <Navigation label="主工作区" items={tabs} current={workspace} />
      <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
        {theme === "dark" ? <Sun /> : <Moon />}
      </Button>
    </header>
    {player && <aside className="rail" id="ledger-sidebar">
      <div className="rail-head">
        <button type="button" className="switch-player" onClick={tabs[0]?.open} title={"切换玩家 · " + player}>{player}</button>
        <Button variant="ghost" size="icon" aria-label={sidebarLabel} title={sidebarLabel}
          aria-expanded={!collapsed} aria-controls="ledger-sidebar" onClick={toggleSidebar}>
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
      </div>
      <Navigation label="战绩视图" items={views} current={current} />
    </aside>}
    {children}
    <footer className="statusbar">{presence}<div>{status}</div></footer>
  </div>;
}

export function SearchField({ label, value, onChange }: {
  label: string; value: string; onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="field-control field-shell">
    <Search aria-hidden="true" />
    <input ref={input} aria-label={label} placeholder={label} value={value}
      onKeyDown={event => { if (event.key === "Escape") onChange(""); }}
      onChange={event => onChange(event.target.value)} />
    {value && <Button size="icon" variant="ghost" aria-label="清除搜索"
      onClick={() => { onChange(""); input.current?.focus(); }}><X /></Button>}
  </div>;
}

export function EmptyState({ busy, label, children }: { busy?: boolean; label: string; children?: ReactNode }) {
  return <div className="empty-state" role="status">
    {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Archive aria-hidden="true" />}
    <strong>{label}</strong>{children}
  </div>;
}

export function ConfirmDialog({ title, children, onClose, onConfirm }: {
  title: string; children: ReactNode; onClose: () => void; onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-labelledby="confirm-title" aria-describedby="confirm-body" onClose={onClose}>
    <h2 id="confirm-title">{title}</h2>
    <p id="confirm-body">{children}</p>
    <form method="dialog">
      <Button type="submit" variant="outline">取消</Button>
      <Button type="submit" variant="danger" onClick={onConfirm}>删除</Button>
    </form>
  </dialog>;
}
