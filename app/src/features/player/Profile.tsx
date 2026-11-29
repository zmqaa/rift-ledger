import type { PlayerProfile } from "../../ipc/types";

export function Profile({ player }: { player: PlayerProfile }) {
  return <section className="profile-card panel" aria-label="玩家档案">
    
    <div className="profile-name">
      <div className="eyebrow">玩家档案 <span className="badge">模拟玩家</span></div>
      <h2>{player.name}<span>#{player.tag}</span></h2>
      <div className="profile-meta">
        <span>编号 {player.number}</span>
        <span>{player.regionName} · {player.target.region}</span>
      </div>
    </div>
    <div className="rank"><div><small>模拟段位</small><strong>{player.rank}</strong></div></div>
  </section>;
}
