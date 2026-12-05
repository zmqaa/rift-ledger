import { useMemo } from "react";
import { Search } from "lucide-react";
import { pinyin } from "pinyin-pro";
import portraits from "../../components/ui/champion-portraits.json";
import { championRoleLabels, hasChampionRole } from "../../components/ui/championRoles";
import { SelectMenu } from "../../components/ui/SelectMenu";
import type { Match } from "../../ipc/types";

export const resultLabel = { win: "胜利", loss: "失败", remake: "重开" };
export const emptyMatchFilters = { champion: "", outcome: "", role: "" };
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
  const name = normalizePinyin(values.champion.trim());
  const { outcome, role } = values;
  const filtering = Boolean(name || outcome || role);
  const baseMatches = useMemo(() => matches.filter((match) =>
    (!outcome || match.outcome === outcome) &&
    (!name || championSearchTerms(match.champion).some((term) => term.includes(name))),
  ), [matches, name, outcome]);

  const filtered = useMemo(() => role
    ? baseMatches.filter((match) => hasChampionRole(match.champion, role))
    : baseMatches, [baseMatches, role]);
  return { filtering, filtered };
}

export function MatchFilters({ values, onChange, label, containerRef, showRoles = false }: {
  values: MatchFilterValues;
  onChange: (values: MatchFilterValues) => void;
  label: string;
  containerRef?: React.Ref<HTMLDivElement>;
  showRoles?: boolean;
}) {
  return <div ref={containerRef} className={showRoles ? "history-filters with-roles" : "history-filters"}
    role="group" aria-label={label}>
    <label className="field-control field-shell history-search">
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label="英雄名称或拼音" placeholder="搜索英雄或拼音" value={values.champion}
        onChange={(event) => onChange({ ...values, champion: event.target.value })} />
    </label>
    <SelectMenu label="对局结果" value={values.outcome} active={Boolean(values.outcome)}
      options={[{ value: "", label: "全部结果" }, ...Object.entries(resultLabel).map(([value, label]) => ({ value, label }))]}
      onChange={(outcome) => onChange({ ...values, outcome })} />
    {showRoles && <SelectMenu label="英雄职业" value={values.role} active={Boolean(values.role)}
      options={[{ value: "", label: "全部职业" }, ...Object.entries(championRoleLabels).map(([value, label]) => ({ value, label }))]}
      onChange={(role) => onChange({ ...values, role })} />}
  </div>;
}
