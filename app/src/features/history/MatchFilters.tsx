import { useId, useMemo, useRef } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { pinyin } from "pinyin-pro";
import portraits from "../../components/ui/champion-portraits.json";
import type { Match } from "../../ipc/types";

export const resultLabel = { win: "胜利", loss: "失败", remake: "重开" };
export const emptyMatchFilters = { champion: "", mode: "", outcome: "" };
type MatchFilterValues = typeof emptyMatchFilters;

const portraitByName = new Map(Object.entries(portraits));
const aliasesByPortrait = new Map<string, string[]>();
for (const [name, portrait] of portraitByName) {
  const aliases = aliasesByPortrait.get(portrait) ?? [];
  aliases.push(name);
  aliasesByPortrait.set(portrait, aliases);
}
const searchTermsByName = new Map<string, string[]>();

function normalizePinyin(value: string) {
  return value.toLowerCase().replace(/[üǖǘǚǜ]/g, "v").normalize("NFD")
    .replace(/\p{M}|[\s'-]/gu, "");
}

function championSearchTerms(champion: string) {
  const cached = searchTermsByName.get(champion);
  if (cached) return cached;
  const portrait = portraitByName.get(champion.trim());
  const aliases = portrait ? aliasesByPortrait.get(portrait) ?? [champion] : [champion];
  const terms = aliases.flatMap((name) => [
    normalizePinyin(name),
    normalizePinyin(pinyin(name, { toneType: "none", v: true })),
    normalizePinyin(pinyin(name, { pattern: "first", toneType: "none", v: true })),
  ]);
  searchTermsByName.set(champion, terms);
  return terms;
}

export function useFilteredMatches(matches: Match[], values: MatchFilterValues) {
  const modes = useMemo(() => [...new Set(matches.map((match) => match.mode))], [matches]);
  const mode = modes.includes(values.mode) ? values.mode : "";
  const name = normalizePinyin(values.champion.trim());
  const { outcome } = values;
  const filtering = Boolean(name || mode || outcome);
  const filtered = useMemo(() => matches.filter((match) =>
    (!mode || match.mode === mode) &&
    (!outcome || match.outcome === outcome) &&
    (!name || championSearchTerms(match.champion).some((term) => term.includes(name))),
  ), [matches, name, mode, outcome]);

  return { modes, mode, filtering, filtered };
}

type FilterOption = { value: string; label: string };

function FilterMenu({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: [FilterOption, ...FilterOption[]];
  onChange: (value: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value) ?? options[0];

  return <div className="filter-menu">
    <button ref={trigger} type="button" className="filter-trigger" popoverTarget={id}
      aria-haspopup="menu" aria-label={`${label}：${selected.label}`} data-active={Boolean(value)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        menu.current?.showPopover();
      }}>
      <span>{selected.label}</span>
      <ChevronDown size={14} aria-hidden="true" />
    </button>
    <div ref={menu} id={id} popover="auto" role="menu" aria-label={label} className="filter-options"
      onToggle={(event) => {
        if (event.newState === "open") {
          event.currentTarget.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
        }
      }}
      onKeyDown={(event) => {
        const items = Array.from(event.currentTarget.querySelectorAll("button"));
        const focused = items.indexOf(document.activeElement as HTMLButtonElement);
        switch (event.key) {
          case "ArrowDown": items[(focused + 1) % items.length]?.focus(); break;
          case "ArrowUp": items[(focused + items.length - 1) % items.length]?.focus(); break;
          case "Home": items[0]?.focus(); break;
          case "End": items.at(-1)?.focus(); break;
          default: return;
        }
        event.preventDefault();
      }}>
      {options.map((option) => <button key={option.value} type="button" role="menuitemradio"
        aria-checked={option.value === selected.value} tabIndex={-1} onClick={() => {
          menu.current?.hidePopover();
          onChange(option.value);
          trigger.current?.focus();
        }}>
        <span>{option.label}</span>
        {option.value === selected.value && <Check size={14} aria-hidden="true" />}
      </button>)}
    </div>
  </div>;
}

export function MatchFilters({ values, modes, onChange, label, containerRef }: {
  values: MatchFilterValues;
  modes: string[];
  onChange: (values: MatchFilterValues) => void;
  label: string;
  containerRef?: React.Ref<HTMLDivElement>;
}) {
  return <div ref={containerRef} className="history-filters" role="group" aria-label={label}>
    <label className="history-search">
      <Search size={15} aria-hidden="true" />
      <input type="search" aria-label="英雄名称或拼音" placeholder="搜索英雄" value={values.champion}
        onChange={(event) => onChange({ ...values, champion: event.target.value })} />
    </label>
    <FilterMenu label="游戏模式" value={values.mode}
      options={[{ value: "", label: "全部模式" }, ...modes.map((mode) => ({ value: mode, label: mode }))]}
      onChange={(mode) => onChange({ ...values, mode })} />
    <FilterMenu label="对局结果" value={values.outcome}
      options={[{ value: "", label: "全部结果" }, ...Object.entries(resultLabel).map(([value, label]) => ({ value, label }))]}
      onChange={(outcome) => onChange({ ...values, outcome })} />
  </div>;
}
