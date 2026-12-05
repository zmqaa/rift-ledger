import itemCatalog from "./item-catalog.json";

// Riot Data Dragon 16.23.1, plus the retired item 3097 from 16.16.1.
const itemSprites = new Map(Object.entries(itemCatalog.sprites));
const itemIcons = new Map(Object.entries(itemCatalog.items));

export function itemName(item: number | null | undefined) {
  const name = itemIcons.get(String(item))?.[0];
  return typeof name === "string" ? name : undefined;
}

export function ItemIcon({ item, label, size = 24, trinket }: {
  item: number | null | undefined; label?: string; size?: number | string; trinket?: boolean;
}) {
  const icon = itemIcons.get(String(item));
  const sheet = icon && itemSprites.get(String(icon[1]));
  const scaled = (pixels: number) => typeof size === "number"
    ? `${pixels * size / 48}px`
    : `calc(${size} * ${pixels / 48})`;

  return <span className="scoreboard-item" data-trinket={trinket || undefined}
    title={label} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    style={{
      width: size, height: size,
      ...(icon && sheet && {
        backgroundImage: `url("${import.meta.env.BASE_URL}item-sprites/${icon[1]}")`,
        backgroundSize: `${scaled(Number(sheet[0]))} ${scaled(Number(sheet[1]))}`,
        backgroundPosition: `${scaled(-Number(icon[2]))} ${scaled(-Number(icon[3]))}`,
      }),
    }}>
    {!icon && typeof item === "number" && item > 0 ? "?" : null}
  </span>;
}
