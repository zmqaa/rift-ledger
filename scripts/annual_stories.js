// Shared, locally rendered views. All data is embedded in the exported report.
function storyPage(id, kicker, title, tabs) {
  const group = "story-" + id;
  return {title, html: `<section class="slide story">
    <div class="reveal d1 kicker">${kicker}</div>
    <h2 class="reveal d1 headline">${title}</h2>
    <div class="reveal d2 seg-tabs">${tabs.map(([label],i) => `<button aria-pressed="${!i}" data-tab-group="${group}"
      onclick="switchTab(this,'${group}-${i}')">${label}</button>`).join("")}</div>
    ${tabs.map(([,body],i) => `<div id="${group}-${i}" data-tab-group="${group}" class="reveal d2 seg-pane ${i ? '' : 'active'}">${body}</div>`).join("")}
  </section>`};
}

const storyNum = n => n == null ? "—" : n.toLocaleString("zh-CN");
const storyPct = n => n == null ? "—" : n.toFixed(1)+"%";
const storyTime = s => s ? Math.floor(s/60)+" 分 "+s%60+" 秒" : "—";
const storyNote = text => `<div class="story-note">${text}</div>`;
const storyBox = (title,value,info,large=false) => `<div class="story-box"><div class="story-title">${title}</div>
  <b class="${large?'score':''}">${value}</b>${storyNote(info)}</div>`;
const storyGrid = (...parts) => `<div class="story-grid">${parts.join("")}</div>`;
const storyLayout = (left,right) => `<div class="story-layout"><div>${left}</div><div>${right}</div></div>`;
const storyTable = (head,rows) => `<table class="story-table"><thead><tr>${head.map(x=>`<th>${esc(x)}</th>`).join("")}</tr></thead>
  <tbody>${rows.map(row=>`<tr>${row.map(x=>`<td>${esc(x ?? "—")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const storyRates = rows => `<div class="story-list">${rows.map(r=>`<div>
  <div class="story-line"><span>${esc(r.label)}</span><small>${r.wins} 胜 / ${r.n} 场　<strong>${storyPct(r.rate)}</strong></small></div>
  <div class="story-bar"><i style="width:${r.rate || 0}%"></i></div></div>`).join("")}</div>`;

function storyPlot(rows, suffix="%") {
  const max = Math.max(0,...rows.map(r=>r.value || 0));
  return `<div class="story-plot">${rows.map(r=>`<i style="height:${max ? 100*r.value/max : 0}%"
    class="${r.value === max && max ? 'best':''}" title="${esc(r.label)} · ${r.value ?? '—'}${suffix}">
    <b>${r.hide ? '' : r.value == null ? '—' : r.value+suffix}</b><span>${esc(r.label)}</span></i>`).join("")}</div>`;
}

function paceTable(rows,hero=false) {
  const cell = r=>`<div><strong>${storyPct(r.rate)}</strong> · ${r.n} 场
    <div class="track-fill"><i style="width:${r.rate || 0}%"></i></div></div>`;
  return `<div class="pace-row"><span>${hero?"英雄 · 平均时长":"符文"}</span><span>不足 15 分</span><span>15 分及以上</span></div>
    ${rows.map(r=>`<div class="pace-row"><div class="feat-hero">${hero?storyPortrait(r.label):""}
      <span>${esc(r.label)}${hero?`<small>${Math.floor(r.avg/60)}:${String(r.avg%60).padStart(2,"0")}</small>`:""}</span></div>
      ${cell(r.short)}${cell(r.long)}</div>`).join("")}`+
    storyNote("按出场频率选取。条形长度表示该时长区间的胜率。");
}

function battleSlide(p) {
  const {extremes,margins,lengths,tower,rankings} = p.stories.battle;
  const details = x=>`<div class="match-lead">${storyPortrait(x.champ)}
    <span>${esc(x.champ)}<small>${esc(x.kda)}</small></span></div>
    <div class="match-stamp"><span>${x.date}</span><span>${storyTime(x.sec)}</span></div>`;
  const finals = extremes.map((x,i)=>{
    const label = i?"击杀更多，却输了":"击杀更少，却赢了";
    if (!x) return storyBox(label,"—","没有符合条件的记录");
    const [a,b] = x.score;
    return `<div class="story-box final-card">
      <div class="story-title">${label}</div>
      <b class="score">${a} ∶ ${b}</b>
      <div class="kill-split"><i style="flex:${a}"></i><i style="flex:${b}"></i></div>
      <div class="match-stamp"><span>我方</span><span>对方</span></div>
      ${details(x)}
      ${x.ties.length ? `<details><summary class="story-toggle">还有 ${x.ties.length} 场并列</summary>
        ${x.ties.map(t=>`<br>${t.score.join(" ∶ ")} · ${details(t)}`).join("")}</details>` : ""}
    </div>`;
  });
  const best = lengths.filter(r=>r.n>=30).sort((a,b)=>b.rate-a.rate)[0];
  return storyPage("battle","NEXUS · 胜负之外","人头与水晶，谁笑到最后？",[
    ["终局反差",storyGrid(...finals)+
      `<div class="habit-line">少杀却赢了 <strong>${extremes[0]?.n || 0}</strong> 场，多杀却输了 <strong>${extremes[1]?.n || 0}</strong> 场。</div>`+
      storyNote("上方是两类比赛中终局击杀差最大的记录。")],
    ["击杀差",storyRates(margins)+storyNote("按终局团队击杀差分组，只计双方击杀数据完整的 5 对 5 对局。细线为 50% 胜率。")],
    ["拆塔贡献",storyLayout(storyGrid(
      storyBox("全年推塔伤害",storyNum(tower.n?tower.total:null),`${tower.n} 场有全队记录`),
      storyBox("队伍贡献",storyPct(tower.share),"个人累计 ÷ 全队累计"),
      storyBox("场均推塔",storyNum(tower.avg),"对防御塔造成的伤害"),
      storyBox("单场最高",storyNum(tower.peak?.[1]),esc(tower.peak?.[0]))),storyRates(rankings))+
      storyNote("第一名含并列，伤害须大于零。各组可能重叠，优势局也更容易获得推塔机会。")],
    ["比赛时长",storyLayout(storyBox("胜率最高的时长区间",best?.label || "—",
      best ? `${best.n} 场 · 胜率 ${storyPct(best.rate)}<br>仅比较至少 30 场的区间` : "区间样本不足",true),storyRates(lengths))+
      storyNote("按实际时长分组，区间含起点、不含终点。长局样本偏少时请谨慎比较。")],
    ["英雄节奏",paceTable(p.stories.battle.champions,true)]
  ]);
}

function trendPlot(data,labels,options) {
  const plots = options.map(([key,label,suffix],i)=>`<div ${i?"hidden":""}>
    ${storyPlot(data.map((r,j)=>({label:labels[j],value:r[key]})),suffix)}</div>`);
  return `<div class="trend">
    ${storySelect("切换图表指标",options.map(([,label],i)=>[i,label]),"showTrend(this)")}
    ${plots.join("")}</div>`;
}

function showTrend(select) {
  select.closest(".trend").querySelectorAll(":scope > div").forEach((node,i)=>node.hidden=i!==select.selectedIndex);
}

function habitSlide(p) {
  const {after,rounds,triples,late,longest} = p.stories.habit;
  const cards = after.map((r,i)=>`<div class="story-box next-game">
    <div class="story-title">${i?"输了还开":"赢了还开"}</div>
    <div class="gauge"><svg viewBox="0 0 120 64" aria-hidden="true">
      <path d="M6 58a54 54 0 0 1 108 0" stroke="#253650"/>
      <path d="M6 58a54 54 0 0 1 108 0" stroke="currentColor" pathLength="100" stroke-dasharray="${r.rate||0} 100"/>
    </svg><strong>${storyPct(r.rate)}</strong></div>
    <div class="repeat-count">${storyNum(r.again)} / ${storyNum(r.n)} 场</div>
    <div class="repeat-stat">10 分钟内再开<b>${storyNum(r.fast)} 次</b></div>
    <div class="repeat-stat">间隔中位数<b>${r.wait ?? "—"} 分钟</b></div>
  </div>`);
  const delta = after[1].rate-after[0].rate;
  const line = after.every(r=>r.n) ? `<div class="habit-line">${delta===0?"输赢之后，你续局的概率一样高。":
    `${delta>0?"输":"赢"}了以后，你再开一把的概率高出 <strong>${Math.abs(delta).toFixed(1)}</strong> 个百分点。`}</div>` : "";
  return storyPage("habit","ONE MORE · 连打习惯","说好最后一把",[
    ["还开吗",storyGrid(...cards)+line+storyNote("上一局结束到下一场海克斯开局不超过 60 分钟，记为续局。只统计有准确时间和时长的记录。")],
    ["状态曲线",trendPlot(rounds,rounds.map((_,i)=>`第 ${i+1} 把`),[["rate","胜率","%"],["kda","KDA",""],["dpm","分均伤害",""],["deaths","场均死亡",""],["kp","参团率","%"]])+
      storyTable(["场次","胜率","KDA","分均伤害","场均死亡","参团率"],rounds.map((r,i)=>[i+1,storyPct(r.rate),r.kda,storyNum(r.dpm),r.deaths,storyPct(r.kp)]))+
      storyNote(`同一批 ${rounds[0].n} 轮连续打满五把的记录。金色标出当前指标最高值。`)],
    ["深夜与连败",storyGrid(
      storyBox("三连败后继续开",`${triples[0]} / ${triples[1]}`,"每段连败只在第三败时计一次"),
      storyBox("单轮最长连败",longest+" 场","间隔超过 60 分钟重新计数"),
      storyBox("凌晨两点后又打了",late[0] == null ? "—" : late[0]+" 场",`${late[1]} 轮中，首次在 02–06 点开局后平均再打的场次`),
      storyBox("十分钟内又开了",after.reduce((n,r)=>n+r.fast,0)+" 次","前一局结束起算，含第 10 分钟"))]
  ]);
}

function lineupSlide(p) {
  const labels = {Tank:"坦克",Marksman:"射手",Mage:"法师",Assassin:"刺客",Support:"辅助",Fighter:"战士"};
  return storyPage("team","DRAFT · 阵容偏好","这把谁来当前排？",Object.entries(labels).map(([role,label])=>{
    const [ally,enemy,only] = p.stories.team[role];
    const panel = (name,rows)=>`<div class="story-box"><b>${name} · ${label}</b>${storyRates(rows)}</div>`;
    return [label,storyLayout(panel("我方",ally),panel("对方",enemy))+
      storyNote(`你是队内唯一${label}的场次共 ${only.n} 场，胜率 ${storyPct(only.rate)}。<br>按英雄职业标签统计，双职业英雄可出现在两个分类。只计完整阵容，细线为 50%。`)];
  }));
}

function storySelect(label,options,action) {
  return `<label class="story-control">${label}<select onchange="${action}">${options.map(([k,v])=>
    `<option value="${esc(k)}">${esc(v)}</option>`).join("")}</select></label>`;
}

function recipeTable(kind) {
  const lab = REPORT_DATA.players.find(p=>p.id===currentView)?.stories.lab;
  return recipeRows(lab.combos[kind],kind);
}

function recipeRows(rows,kind) {
  if (kind==="pace") return paceTable(rows);
  if (kind==="unique") return (rows.length ? storyRates(rows) : "没有重复出现的独家配方。")+
    storyNote("在本群记录中，只有你在该英雄身上拿到过这一对符文。至少出现两次，按频次取前五。");
  const extra = kind==="hero" ? ["同英雄未选"] : kind==="pair" ? ["使用人数"] : [];
  return storyTable(["组合","场次","胜率",...extra],rows.map(r=>[r.label,r.n,storyPct(r.rate),
    ...(r.other ? [`${storyPct(r.other.rate)} / ${r.other.n}场`] : r.users ? [r.users+" 人"] : [])])) +
    storyNote(`按出现次数取前五，至少 ${kind==="pair"?2:5} 场。${kind==="hero"?"对照列为同一英雄未选该符文时的胜率和场次。":kind==="pair"?"使用人数统计群内拿过此配方的不同玩家。":"装备取结算时的核心物品。"} 样本少时只作趣味参考。`);
}

function runeSummary(r) {
  const [games,wins] = REPORT_DATA.group.community.runes[r.label];
  return `${r.label} · ${r.wins} 胜 / ${r.n} 场 · ${storyPct(r.rate)} · 其他群友 ${storyPct(games>r.n ? 100*(wins-r.wins)/(games-r.n) : null)}`;
}

function pickRune(el,index) {
  const panel = el.closest(".seg-pane");
  const r = REPORT_DATA.players.find(p=>p.id===currentView).stories.lab.pool[index];
  panel.querySelectorAll(".story-scatter button").forEach((b,i)=>b.setAttribute("aria-pressed",i===index));
  panel.querySelector("select").value = index;
  panel.querySelector("output").textContent = runeSummary(r);
}

function labSlide(p) {
  const {quality,runs,combos,quadrants,threshold,base,pool} = p.stories.lab;
  const names = ["常选 · 胜率较高","常选 · 胜率较低","少选 · 胜率较高","少选 · 胜率较低"];
  const options = [["hero","英雄 × 符文"],["build","英雄 × 装备"],["mix","符文 × 装备"],["pair","英雄 × 双符文"],["unique","全群独家配方"],["pace","符文 × 时长"]];
  const max = Math.max(1,...pool.map(r=>r.n));
  const first = pool[0];
  const scatter = first ? `<div class="story-scatter">
    <i style="width:100%;height:1px;bottom:${base}%"></i><i style="height:100%;width:1px;left:${100*threshold/max}%"></i>
    ${pool.map((r,i)=>`<button aria-label="${esc(r.label)}" aria-pressed="${!i}" title="${esc(r.label)} · ${r.n} 场 · ${r.rate}%"
      tabindex="-1" style="left:${100*r.n/max}%;bottom:${r.rate}%" onclick="pickRune(this,${i})"></button>`).join("")}</div>
    ${storySelect("查看符文",pool.map((r,i)=>[i,r.label]),"pickRune(this,+this.value)")}
    <output class="story-title">${esc(runeSummary(first))}</output>` : "暂无符合条件的符文";
  return storyPage("lab","HEXTECH LAB · 海克斯实验室","偏爱和胜率，合拍吗？",[
    ["偏爱地图",storyLayout(scatter,storyGrid(...quadrants.map((r,i)=>storyBox(names[i],esc(r?.label || "—"),
      r ? `${r.n} 场 · ${storyPct(r.rate)}` : "暂无记录"))))+
      storyNote(`越靠右选得越多，越靠上胜率越高。分界线为选用场次中位数（${threshold} 场）和有符文记录的胜率（${storyPct(base)}）。每区展示最常选的一枚，至少选过 5 场。`)],
    ["配方实验",storySelect("配方类型",options,"this.parentElement.nextElementSibling.innerHTML=recipeTable(this.value)")+
      `<div>${recipeRows(combos.hero,"hero")}</div>`],
    ["彩色档案",storyLayout(storyGrid(storyBox("连续拿到彩色",runs[1]+" 场","至少一枚"),
      storyBox("连续无彩色",runs[0]+" 场","按开局时间排序"),
      storyBox("多彩仍落败",quality.slice(2).reduce((n,r)=>n+r.n-r.wins,0)+" 场","至少两枚彩色"),
      storyBox("无彩也能赢",quality[0].wins+" 场","已识别符文中没有彩色")),storyRates(quality))+
      storyNote("按结算记录中已识别的强化统计。缺失记录会中断连续计数，候选和刷新过程未知。")]
  ]);
}

function storyPortrait(name) {
  return avatarHtml(name,REPORT_DATA.storyPortraits[name],"sm");
}

function skillSlide(p) {
  const s = p.stories.skill;
  const dead = s.totalTimeSpentDead, life = s.longestTimeSpentLiving, first = s.firstBloodKill?.first;
  const survival = [
    ["survivedSingleDigitHpCount","个位数血量逃生","heart"],
    ["survivedThreeImmobilizesInFight","连吃三控仍存活","shield"],
    ["tookLargeDamageSurvived","扛下重伤仍存活","bolt"],
    ["saveAllyFromDeath","救下濒死队友","users"]
  ];
  const records = survival.map(([key,label,icon])=>{
    const r = s[key];
    return `<article><div class="feat-name">${ico(icon)}${label}</div>
      <strong>${storyNum(r?.total)}<small> 次</small></strong>
      <div class="feat-hero">${r?.peak ? storyPortrait(r.champ) : ""}
        <span>${r?.peak ? esc(r.champ) : "暂无纪录"}<small>单场最高 ${r?.peak ?? "—"} 次</small></span>
      </div></article>`;
  }).join("");
  const coverage = survival.map(([key])=>s[key]?.n || 0);
  const sample = new Set(coverage).size===1 ? `以下纪录来自 ${storyNum(coverage[0])} 场对局` :
    `各项有效场次依次为 ${coverage.join("、")}`;
  const time = `<div class="life-clock">
    <div class="life-dial" style="--dead:${dead?.pct || 0}%">
      <div>${ico("ghost")}<strong>${storyPct(dead?.pct)}</strong>黑屏占比</div>
    </div>
    <div class="life-copy">等待复活的时间
      <b>${dead ? (dead.total/3600).toFixed(1) : "—"}<small> 小时</small></b>
      ${dead ? `相当于打了 <em>${dead.equiv}</em> 场<br><small>按 ${storyNum(dead.n)} 场的平均时长折算</small>` : "暂无记录"}
    </div></div>
    <div class="life-best">${life ? storyPortrait(life.champ) : ""}
      <span>最长一次存活<small>${esc(life?.champ)} · ${storyNum(life?.n)} 场有效</small></span>
      <strong>${storyTime(life?.peak)}</strong>
    </div>`;
  const metrics = (fields,minute=false)=>{
    const data = Object.entries(fields).map(([key,label])=>({label,r:s[key]}));
    const max = Math.max(1,...data.map(({r})=>(minute?r?.perMin:r?.total)||0));
    return `<div class="action-tracks">${data.map(({label,r})=>{
      const value = minute?r?.perMin:r?.total;
      return `<div class="action-track">
        <div class="action-value"><span>${label}</span><b>${storyNum(value)}<small>${minute?" 次/分":" 次"}</small></b></div>
        <div class="track-fill"><i style="width:${100*(value||0)/max}%"></i></div>
        <small>${storyNum(r?.n)} 场有效${minute?" · 共 "+storyNum(r?.total)+" 次":""}</small>
        <div class="feat-hero">${r?.peak ? storyPortrait(r.champ) : ""}<span>${esc(r?.peak?r.champ:"—")}<small>单场最高 ${storyNum(r?.peak)}</small></span></div>
      </div>`;
    }).join("")}</div>`;
  };
  const keys = ["Q","W","E","R"].map((label,i)=>({label,r:s["spell"+(i+1)+"Casts"]}));
  const total = keys.reduce((sum,k)=>sum+(k.r?.total || 0),0);
  return storyPage("skill","REPLAY · 战斗细节","那些差一点黑屏的瞬间",[
    ["生存",`<div class="life-spread"><div>${time}</div><div>
      <div class="feat-heading">极限生存 <small>${sample}</small></div>
      <div class="feat-grid">${records}</div></div></div>`],
    ["进攻",metrics({multikillsAfterAggressiveFlash:"闪现后多杀",killsNearEnemyTurret:"敌塔附近击杀",killsUnderOwnTurret:"己方塔下击杀",
      soloKills:"单杀",outnumberedKills:"以少打多击杀",knockEnemyIntoTeamAndKill:"击退接击杀",firstBloodKill:"拿下一血"})+
      storyNote(first?`拿下一血的 ${first.n} 场里赢了 ${first.wins} 场，胜率 ${storyPct(first.rate)}。各项可重叠。`:"暂无一血记录")],
    ["操作频率",metrics({abilityUses:"释放技能",skillshotsHit:"技能命中",skillshotsDodged:"躲避技能",snowballsHit:"雪球命中",dodgeSkillShotsSmallWindow:"短时连续躲避"},true)+
      storyNote("每分钟次数按该项有记录的对局总时长计算。右侧是单场次数最高的英雄。")],
    ["按键",`<div class="spell-strip">${keys.map(({label,r})=>`<div><kbd>${label}</kbd>
      <strong>${storyNum(r?.total)}</strong><small>${total && r ? storyPct(r.total*100/total):"—"}</small></div>`).join("")}</div>
      <div class="spell-share">${keys.map(({r})=>`<i style="flex:${r?.total||0}"></i>`).join("")}</div>`+
      storyTable(["技能","有效场","单场最高","峰值英雄"],keys.map(({label,r})=>[label,r?.n,r?.peak,r?.champ]))+
      storyNote("色带按 Q、W、E、R 顺序展示每个技能槽的释放占比，重施技能可能计多次。")]
  ]);
}

function partnerDetail(player,name) {
  const groups = player?.stories.partners[name];
  if (!groups) return "";
  const rows = [["胜率","rate",true],["场均伤害","damage"],["场均死亡","deaths"],["参团率","kp",true],
    ["伤害占比","share",true],["场均治疗队友","heal"],["选坦克比例","front",true]];
  return `<details class="story-duo"><summary>${esc(player.name)} 的表现 · 同队 / 未碰面 / 对手</summary>
    ${storyTable(["@"+player.name,"同队","未碰面","对手"],[["场次",...groups.map(g=>g.n)],
      ...rows.map(([label,key,pct])=>[label,...groups.map(g=>pct?storyPct(g[key]):storyNum(g[key]))])])}
    ${storyNote("只比较完整阵容，缺失指标单独跳过。阵容、版本和其他队友也会影响表现。")}</details>`;
}

function growthSlide(p) {
  const q = p.stories.growth;
  const quarter = ["一季度","二季度","三季度","四季度"];
  const entries = Object.entries(p.stories.partners).sort((a,b)=>b[1][0].n-a[1][0].n);
  const cohort = entries.filter(([,g])=>g[0].n>=20 && g[1].n>=20).slice(0,5);
  const favorite = (v,unit="场")=>v ? `${esc(v[0])} · ${v[1]}${unit}` : "—";
  return storyPage("growth","SEASONS · 四季档案","这一年，你变了多少？",[
    ["季度表现",trendPlot(q,quarter,[["rate","胜率","%"],["n","场次",""],["dpm","分均伤害",""],["deaths","场均死亡",""],["kp","参团率","%"],["front","坦克占比","%"]])+
      storyTable(["季度","场次","分均伤害","场均死亡","参团率","坦克占比"],q.map((g,i)=>[quarter[i],g.n,storyNum(g.dpm),g.deaths,storyPct(g.kp),storyPct(g.front)]))+
      storyNote("金色标出当前指标最高值。分均伤害按有效对局总时长计算，版本变化和英雄选择都会影响结果。")],
    ["四季足迹",storyGrid(...q.map((g,i)=>storyBox(quarter[i]+" · "+g.heroes+" 位英雄",
      `<span class="feat-hero">${g.champion ? storyPortrait(g.champion[0]):""}${favorite(g.champion)}</span>`,
      `常选符文　${favorite(g.rune)}<br>常见队友　${favorite(g.buddy)}<br>开局高峰　${g.hour ? g.hour[0]+" 点 · "+g.hour[1]+" 场" : "—"}`)))],
    ["搭档对照",storyTable(["常见队友","同队场次","同队胜率","未碰面胜率","相差"],cohort.map(([name,[a,b]])=>
      [name,a.n,storyPct(a.rate),storyPct(b.rate),(a.rate>b.rate?"+":"")+(a.rate-b.rate).toFixed(1)+" 个百分点"]))+
      storyNote("按同队场次取前五，两组各至少 20 场。未碰面指双方阵容中都没有这名队友，只计完整阵容。")+
      (entries.length ? storySelect("选择搭档",entries.map(([name])=>[name,name]),"")+
        `<button class="action-btn" onclick="openDuoModal(currentView,this.previousElementSibling.querySelector('select').value)">查看所选搭档的羁绊档案 ↗</button>`:"暂无同场记录")]
  ]);
}

function communitySlide() {
  const c = REPORT_DATA.group.community;
  const peak = Math.max(...c.crowd);
  const leaders = (label,people)=>`<div class="story-box"><b>${label}</b>${storyTable(["群友","天数"],people)}</div>`;
  const pairs = (label,items)=>`<div class="story-box"><b>${label}</b>${items.map(([a,b,n,pct])=>
      `<div class="story-title">${esc(a)} × ${esc(b)}</div>${storyNote(`共同开局时段 ${n} 个 · 重合度 ${storyPct(pct)}`)}`).join("<br>")}</div>`;
  const players = REPORT_DATA.players.filter(p=>p.stories.battle.tower.n).sort((a,b)=>b.stories.battle.tower.total-a.stories.battle.tower.total);
  const awards = [
    ["键盘冒烟","abilityUses","技能释放"],["走位怪","skillshotsDodged","技能躲避"],
    ["雪球狙击手","snowballsHit","雪球命中"],["弹幕制造机","skillshotsHit","技能命中"],
    ["塔下战神","killsUnderOwnTurret","己方塔下击杀"],["单挑达人","soloKills","单杀"]
  ].map(([title,key,action])=>{
    const eligible = REPORT_DATA.players.filter(p=>p.stories.skill[key]?.n>=50);
    const best = Math.max(...eligible.map(p=>p.stories.skill[key].perMin));
    const winners = eligible.filter(p=>p.stories.skill[key].perMin===best);
    return storyBox(title,esc(winners.map(p=>p.name).join("、") || "—"),winners.length?`每分钟${action} ${best} 次`:"有效场次不足");
  });
  return storyPage("community","AFTER HOURS · 群友档案","谁开门，谁守夜？",[
    ["出没时间",storyPlot(c.crowd.map((value,h)=>({value,label:h%3===0?h+"时":"",hide:value!==peak})),"天")+
      storyGrid(leaders("最早开局",c.early),leaders("最晚收工",c.late))+
      storyNote(`至少五人开局的高峰在 ${c.crowd.indexOf(peak)} 点，共 ${peak} 天。按北京时间统计每小时有五人以上开局的天数，首尾榜同场并列。 `)],
    ["作息重合",storyLayout(pairs("经常同时出现",c.together),pairs("总是错开",c.apart))+
      storyNote("同一天同一整点小时内各自开过局即为重合。重合度为共同活跃时段数除以两人活跃时段并集，不要求同队。")],
    ["拆塔榜",storyTable(["群友","有效场","推塔总伤害","场均","队内占比"],players.slice(0,8).map(p=>{
      const t = p.stories.battle.tower;
      return [p.name,t.n,storyNum(t.total),storyNum(t.avg),storyPct(t.share)];
    }))+storyNote("按推塔总伤害取前八。只统计五位队友均有防御塔伤害记录的对局。")],
    ["操作奖",storyGrid(...awards)+storyNote("各项至少 50 场有效记录，按每分钟次数评选，保留两位小数后相同则并列。")],
    ["内战名局",storyLayout(...c.wars.map((w,i)=>w ? storyBox(i?"十人总伤害最高":"终局击杀最接近",w.score.join(" ∶ "),
      `${w.date} · 总伤害 ${storyNum(w.damage)}<br><br>${w.win?"胜":"负"}　${esc(w.a.join("、"))}<br>${w.win?"负":"胜"}　${esc(w.b.join("、"))}`,true):"暂无完整内战记录"))+
      storyNote("按对局去重，只列出两边的群友。比分顺序与名单一致，相同击杀差优先展示总击杀更多的一局。")]
  ]);
}
