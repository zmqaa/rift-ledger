function illustration(){
  let seed=87;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const dial=`<g fill="none" stroke="#dfc18b" stroke-width=".6">
    <circle r="93" opacity=".4"/><circle r="82" opacity=".5"/><circle r="67" opacity=".25"/>
    ${repeat(72,i=>`<path transform="rotate(${5*i})" d="M0 -82v${i%6?3:9}" opacity="${i%6?.43:.95}"/>`)}
    <path d="M0 -108L60 0 0 108 -60 0Z M-113 0H113 M0 -115V115" opacity=".54"/>
    <path d="M0 -88L50 -29V29L0 88 -50 29V-29Z M0 -88L-50 29H50Z M0 88L-50 -29H50Z" opacity=".6"/>
    ${repeat(4,i=>`<path transform="rotate(${i*90})" d="M0 -100L3 -93 0 -86 -3 -93Z" fill="#e4bf82"/>`)}
  </g>`;
  const stars=repeat(130,()=>`<circle cx="${random()*400}" cy="${random()*228}" r="${random()*.9}" fill="#ffdfa4" opacity="${random()}"/>`);
  const mountains=repeat(5,i=>{
    const points=Array.from({length:81},(_,j)=>Math.round(147+23*i-62*Math.abs(j-40)/40+8*Math.sin(j*.43+i)+11*Math.cos(j*.23+i*4)-random()*11));
    const line=points.map((y,j)=>`${j*5},${y}`).join(' ');
    return `<polygon points="0,250 ${line} 400,250" fill="${['#2a515a','#20404d','#16303e','#0f2331','#091521'][i]}"/>
    <polyline points="${line}" fill="none" stroke="#c2c7ad" stroke-width=".6" opacity=".55"/>
    ${points.map((y,j)=>`<path d="M${j*5} ${y}l${(40-j)*.7} 28" stroke="#c3d8ce" opacity="${.12*random()}"/>`).join('')}`;
  });
  return `<svg class="frontispiece" viewBox="0 0 400 240" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="mist"><stop stop-color="#76d9d7" stop-opacity=".45"/><stop offset="1" stop-color="#348497" stop-opacity="0"/></radialGradient>
      <linearGradient id="gem" x2=".3" y2="1"><stop stop-color="#f2ffef"/><stop offset=".53" stop-color="#7ddcd9"/><stop offset="1" stop-color="#136581"/></linearGradient>
      <linearGradient id="fog" x2="0" y2="1"><stop stop-color="#091521" stop-opacity="0"/><stop offset="1" stop-color="#091521"/></linearGradient>
      <linearGradient id="edges"><stop stop-color="white" stop-opacity="0"/><stop offset=".08" stop-color="white"/><stop offset=".92" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
      <mask id="fade"><rect width="400" height="240" fill="url(#edges)"/></mask>
    </defs>
    <g mask="url(#fade)"><ellipse cx="200" cy="116" rx="193" ry="116" fill="url(#mist)"/>${stars}
    <g transform="translate(200 110)">${dial}</g>${mountains}
    <rect y="177" width="400" height="63" fill="url(#fog)"/>
    <g transform="translate(200 106)">
      <ellipse cy="73" rx="73" ry="10" fill="url(#mist)"/>
      <path d="M0 -66L35 -10 24 25 0 60 -24 25 -35 -10Z" fill="url(#gem)" stroke="#e2eacb"/>
      <path d="M0 -66L-15 -5 -35 -10 -24 25Z" fill="#c0fcf7"/>
      <path d="M0 -66L35 -10 15 -5 0 60Z" fill="#2788a1"/>
      <path d="M-35 -10L-15 -5 0 60 -24 25Z" fill="#23708a"/>
      <path d="M0 60L15 -5 35 -10 24 25Z" fill="#103952"/>
      <path d="M0 -66L15 -5 0 60 -15 -5Z" fill="url(#gem)" stroke="#ccfffb" stroke-width=".8"/>
      <path d="M-35 -10L0 12 35 -10 0 1Z" fill="#ecce92"/>
      <path d="M0 -16L7 5 0 22 -7 5Z" fill="#103446" stroke="#fff1bb" stroke-width="2"/>
      <path d="M0 -6L3 5 0 13 -3 5Z" fill="#fff6d1"/>
    </g></g></svg>`;
}
function collectionOpening(i,panels){
 const g=REPORT_DATA.group,d=g.busiestDay,e=g.epicMoments;
 const n=x=>x.toLocaleString('en-US');
 const num=x=>fmtWan(x).replace(/ (亿|万)/,'<small>$1</small>');
 const triple=rows=>`<div class="summary">${rows.map(([a,b,c])=>`<div><span>${a}</span><strong>${b}</strong><small>${c}</small></div>`).join('')}</div>`;
 const tabs=labels=>`<div class="tabs">${labels.map((label,k)=>`<button aria-pressed="${panels[i]===k}" onclick="selectCollectionPanel(${i},${k})">${label}</button>`).join('')}</div>`;
 function cover(){
  return `<div class="cover">
    ${illustration()}
    <div class="eyebrow">海克斯大乱斗 · 群友年度报告</div>
    <h1>这一年，${g.playerCount} 位群友留下了</h1>
    <div class="number">${n(g.uniqueGames)}</div>
    <p>场有效对局</p>
   </div>
   ${triple([['累计时长',n(g.totalHours)+' h',`约 ${Math.round(g.totalHours/24)} 个日夜`],['好友组队',n(g.groupPartyGames),`满编五黑 ${g.fiveStackGames} 场`],['符文触发',n(g.totalAugments),`棱彩 ${n(g.prismaticAugments)} 次`]])}
   <div class="actions"><button onclick="openDuoModal()">双人羁绊检测 ↗</button><button onclick="openQuizModal()">猜猜这是谁 ↗</button></div>`;
 }
 function memory(){
  const k=panels[1],weekly=k===2;
  const values=[d.hourly,g.hourly,g.dayOfWeek.map(v=>v.games)][k];
  const max=Math.max(...values),peak=values.indexOf(max);
  const label=h=>weekly?g.dayOfWeek[h].day:`${String(h).padStart(2,'0')}:00`;
  const note=h=>`${label(h)} · ${n(values[h])} 场${weekly&&g.dayOfWeek[h].winRate!=null?' · 胜率 '+g.dayOfWeek[h].winRate+'%':''}`;
  return `<div><div class="eyebrow">最热闹的一天</div>
   <div class="number">${d.date.slice(5).replace('-','.')}<small> / ${d.date.slice(0,4)}</small></div>
   <h2>${g.playerCount} 人里，来了 <span class="gold">${d.playerCount}</span> 人。</h2>
   <p>那天，大家一共打了 ${d.games} 场大乱斗。</p></div>
   <div>${tabs(['当天开局','全年 24 小时','星期分布'])}
   <div class="hist">${values.map((v,h)=>`<button title="${note(h)}" aria-label="${note(h)}" onfocus="document.getElementById('readout').textContent=this.title" onclick="this.focus()" class="${v===max?'peak':!weekly&&h<6?'night':''}" style="height:${v/max*100}%">${v===max?`<b>${n(v)}</b>`:''}<small>${weekly?label(h):h%4?'':label(h).slice(0,2)}</small></button>`).join('')}</div>
   <div class="spreadline notes"><span>${weekly?'金色为开局高峰':'紫色为凌晨 0–5 点'}</span><span class="gold" id="readout">高峰 ${note(peak)}</span></div></div>
   <div><div class="eyebrow">那天上线的人</div><div class="attend">${d.players.map(name=>`<button data-player="${esc(name)}" onclick="switchView(this.dataset.player)">${esc(name)}</button>`).join('')}</div></div>`;
 }
 function stats(){
  const metrics=[
   ['伤害 10 万+',n(g.dmg100k),'场',`三彩及以上 ${n(g.pris3)} 场`],
   ['单局击杀 20+',n(g.k20),'场',`单局助攻 30+ ${n(g.a30)} 场`],
   ['一拖四 / 二拖三',`${n(g.carry1Total)} / ${n(g.carry2Total)}`,'场',`败方 SVP ${n(g.svpTotal)} 次`],
   ['队友治疗与护盾',num(g.totalTeammateHeal+g.totalTeammateShield),'',`奶 ${fmtWan(g.totalTeammateHeal)} · 盾 ${fmtWan(g.totalTeammateShield)}`],
   ['零阵亡完美团灭',n(e.totalFlawlessAces),'次',`五杀 ${n(e.totalPentas)} · 四杀 ${n(e.totalQuadras)}`],
   ['裸水晶绝境翻盘',n(e.totalOpenNexusComebacks),'次','两座门牙塔全掉后逆转']
  ];
  const t=g.fastestFirstTurret;
  return `<div><div class="eyebrow">全群年度战绩</div><h2>这一年，我们打出了</h2>
   <div class="number">${num(g.totalDamage)}</div>
   <p>对英雄伤害，相当于打爆 <span class="gold">${n(Math.round(g.totalDamage/11400))}</span> 条大龙。</p></div>
   ${triple([['雪球命中',num(g.totalSnowballs)+'<small>颗</small>',''],['躲避技能',num(g.totalDodged)+'<small>次</small>',''],['控制时间',g.totalCcHours+'<small>小时</small>','']])}
   <div class="metrics">${metrics.map(([a,b,c,l])=>`<div>${a}<strong>${b} <small>${c}</small></strong><p>${l}</p></div>`).join('')}</div>
   ${t?`<div class="spreadline notes"><span>最快推掉一塔</span><span class="gold">${esc(t.text)}</span>${esc(t.date)}</div>`:''}`;
 }
 function runes(){
  const k=panels[3],list=g.topAugs.slice(0,6),first=list[0],c=g.topAugCombos;
  const icon=(name,tier)=>`<span class="crest" data-tier="${tier}" title="${tierLabel(tier)}"><img alt="${tierLabel(tier)}" src="${getAugIconUri(name)}"></span>`;
  const pair=x=>`<div class="pair"><div><span>${icon(x.a,x.tierA)}${esc(x.a)}</span> + <span>${icon(x.b,x.tierB)}${esc(x.b)}</span></div><strong>${x.winRate}%<small>${x.games} 场联动</small></strong></div>`;
  return `<div><div class="eyebrow">海克斯图鉴</div><h2>${['我们最常选的符文','胜率最高的双符文','最常一起出现的符文'][k]}</h2></div>
  ${tabs(['热门单符文','黄金双符文配方','高频联动'])}
  ${k?`<div><p class="notes">符文组合 · 胜率与联动场次</p>${(k===1?c.best:c.most).map(pair).join('')}</div>${k===1&&c.gambleTrap?`<div><div class="gold">赌狗翻车陷阱</div>${pair(c.gambleTrap)}</div>`:''}`:
   `<div class="winner">${icon(first.name,first.tier)}<div><div class="eyebrow">01 · ${tierLabel(first.tier)} · ${n(first.count)} 次</div><strong>${esc(first.name)}</strong><p class="notes">胜率 ${first.winRate}%　全群占比 ${first.share}%</p></div></div>
   <div><div class="ranking"><span>#</span><span>强化符文</span><span>次数</span><span>胜率</span><span>占比</span></div>
   ${list.slice(1).map((a,j)=>`<div class="ranking" data-tier="${a.tier}"><span class="notes">0${j+2}</span><span>${icon(a.name,a.tier)}${esc(a.name)}</span><span>${n(a.count)}</span><span>${a.winRate}%</span><span>${a.share}%</span><i style="width:${a.count/first.count*100}%"></i></div>`).join('')}</div>`}
   <div class="legend">${['彩色','金色','银色'].map(t=>`<span data-tier="${t}"><em style="color:var(--tier)">◆ ${tierLabel(t)}</em>　${n(g.tierCounts[t])}</span>`).join('')}</div>`;
 }
 return [cover,memory,stats,runes][i]();
}
