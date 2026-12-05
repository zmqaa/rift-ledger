import portraits from "./champion-portraits.json";
import roles from "./champion-roles.json";

export const championRoleLabels = {
  Marksman: "射手",
  Mage: "法师",
  Fighter: "战士",
  Tank: "坦克",
  Assassin: "刺客",
  Support: "辅助",
};

const portraitByName = new Map(Object.entries(portraits));
// Riot Data Dragon 16.23.1, keyed by the same image filenames as the portrait aliases.
const rolesByPortrait = new Map(Object.entries(roles));

export function hasChampionRole(champion: string, role: string) {
  const portrait = portraitByName.get(champion.trim());
  return portrait !== undefined && rolesByPortrait.get(portrait)?.includes(role) === true;
}
