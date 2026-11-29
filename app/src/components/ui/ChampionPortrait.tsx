import { useState } from "react";
import portraits from "./champion-portraits.json";

// Aliases and square portraits are from Riot Data Dragon 16.23.1.
const files = new Map(Object.entries(portraits));

export function ChampionPortrait({ champion }: { champion: string }) {
  const name = champion.trim();
  const file = files.get(name);
  const [failedFile, setFailedFile] = useState<string>();

  if (!file || file === failedFile) return null;

  return <span className="champ-token" aria-hidden="true">
    <img src={`${import.meta.env.BASE_URL}champions/${file}`} alt=""
      width={48} height={48} loading="lazy" onError={() => setFailedFile(file)} />
  </span>;
}
