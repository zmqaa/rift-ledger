const openingTabs={1:0,3:0};
const chapterNames={
 '年度总览开篇':'序章','全群彩蛋大数据':'全群战绩','海克斯符文与配方':'符文图鉴',
 '全群经典车队':'固定车队','全群关系星图':'关系星图','意难平孤勇者':'孤勇战绩',
 '年度整活名场面':'翻车名场面','微操与心理档案':'深渊观察室','选择专属报告':'群友图鉴',
 '年度身份封面':'个人序章','个人极限纪录':'纪录与勋章','年度巅峰统治局':'巅峰一局',
 '本命英雄与神装':'本命与神装','意难平与孤勇者':'逆风局','深渊温暖羁绊':'并肩作战',
 '2027 祈福盲盒':'新年祈福','年度纪念海报':'纪念名片'
};
const captions={
 '全群关系星图':'我们之间的连线','意难平孤勇者':'有些败局，值得记住',
 '年度整活名场面':'这局，谁也别提了','微操与心理档案':'数据暴露的小习惯',
 '选择专属报告':'翻开你的那一册','海克斯符文与配方':'你偏爱的强化符文',
 '个人极限纪录':'你把纪录留在了哪一局？','年度巅峰统治局':'那一局，尽在掌握',
 '本命英雄与神装':'你的本命与拿手装备','意难平与孤勇者':'逆风时，谁在扛？',
 '操作显微镜':'你可能没发现的自己','年度整活与翻车':'这局，留给大家笑一年',
 '深渊温暖羁绊':'陪你走过深渊的人','2027 祈福盲盒':'把好运带到 2027',
 '年度纪念海报':'你的海克斯名片'
};
function selectCollectionPanel(i,k){
 openingTabs[i]=k;
 const page=reportDeck.children[i];
 page.innerHTML=collectionOpening(i,openingTabs);
 page.querySelectorAll('.tabs button')[k].focus({preventScroll:true});
}
function openingLinks(){
 const g=REPORT_DATA.group;
 return `<div class="book-links">
 <button onclick="goToSlide(1)">最热闹的一天 ↗<small>${esc(g.busiestDay.date)} · ${g.busiestDay.games} 场</small></button>
 <button onclick="goToSlide(currentSlideMeta.findIndex(s=>s.title==='关系星图'))">关系星图 ↗<small>${g.pairs.length} 组搭档</small></button>
 <button onclick="goToSlide(totalSlides-1)">群友图鉴 ↗<small>${g.playerCount} 位群友的故事</small></button></div>`;
}
function squadPage(){
 const rows=REPORT_DATA.group.classicSquads.slice(0,6).sort((a,b)=>b.games-a.games);
 return `<section class="slide teams"><div class="kicker">经典车队</div>
 <h2 class="headline">总是一起出现的人</h2>
 <div class="teams-list">${rows.map((s,i)=>`<div class="team">
   <span>0${i+1}</span>
   <div><small>${s.size} 人固定车队</small>
   <div>${s.members.map(m=>`<button data-player="${esc(m)}" onclick="switchView(this.dataset.player)">${esc(m)}</button>`).join(' · ')}</div></div>
   <div><strong>${s.games}</strong> 场<br><small>胜率 ${s.winRate}%</small></div>
 </div>`).join('')}</div></section>`;
}
function playerOpening(p){
 const c=p.topChamps[0]||{},st=p.maxWinStreak;
 const facts=[
  ['海克斯大乱斗',p.games.toLocaleString(),'场',`总投入 ${p.hours} 小时`],
  ['点亮英雄图鉴',p.uniqueChamps,'位',`覆盖约 ${Math.round(p.uniqueChamps/173*100)}% 英雄池`],
  ['累计参与击杀',p.totalTakedowns.toLocaleString(),'',`场均 ${esc(p.avgKda)}`],
  ['最长连胜',st.count,'场',`${esc(st.start.slice(5))} — ${esc(st.end.slice(5))}`]
 ];
 return `<section class="slide portrait">
 <div class="insignia"><div class="kicker">${esc(p.dateRange)}</div>
 <div class="medallion">${avatarHtml(c.name,c.portrait)}</div>
 <h1 class="headline">${esc(p.name)}</h1><small>#${esc(p.tag)}</small>
 <div class="honor">◇　${esc(p.title)}　◇</div>
 <p>${esc(p.flavor)}</p><div class="traits">${p.tags.map(t=>`<span>${esc(t)}</span>`).join('')}</div></div>
 <div class="facts">${facts.map(([title,val,unit,note])=>`<div>${title}<strong>${val} <small>${unit}</small></strong><small>${note}</small></div>`).join('')}</div>
 </section>`;
}
function collectionSlides(pages,id){
 const p=REPORT_DATA.players.find(x=>x.id===id);
 if(p)pages[0].html=playerOpening(p);
 else {
   for(let i=0;i<4;i++){
     pages[i].html=`<section class="slide folio leaf-${i}">${collectionOpening(i,openingTabs)}${i===0?openingLinks():''}</section>`;
   }
   pages.find(s=>s.title==='全群经典车队').html=squadPage();
 }
 for(const s of pages){
   s.caption=captions[s.title];
   s.title=chapterNames[s.title]||s.title;
 }
}
function styleCollection(deck){
 const player=REPORT_DATA.players.find(p=>p.id===currentView);
 Array.from(deck.children).forEach((page,i)=>{
   const name=currentSlideMeta[i].title;
   page.dataset.chapter=name;
   if(page.classList.contains('folio'))return;
   const kicker=page.querySelector(':scope > .kicker'),heading=page.querySelector(':scope > h2');
   if(kicker)kicker.textContent=kicker.textContent.split(' · ').at(-1);
   if(heading&&currentSlideMeta[i].caption)heading.textContent=currentSlideMeta[i].caption;
   if(name==='关系星图')kicker.textContent=`${REPORT_DATA.group.playerCount} 人开黑星盘`;
   if(player&&name==='全勤热力图')heading.innerHTML=`<b>${player.activeDays} <small>天</small></b>你在深渊留下了足迹`;
   if(player&&name==='深渊时钟与心理')heading.innerHTML=`<b>${player.peakHour}:00</b> 你最常上线的时间`;
   if(name==='群友内战'&&heading.textContent.includes('场内战')){
     heading.innerHTML=heading.textContent.replace(/(\d+) 场内战/,' <b>$1</b> 场内战');
   }
 });
 const nav=document.getElementById('collectionIndex');
 nav.replaceChildren();
 const brand=document.createElement('button');
 brand.textContent='◇　海克斯典藏册';
 brand.onclick=()=>switchView('cover');
 nav.append(brand);
 currentSlideMeta.forEach(({title},i)=>{
   const btn=document.createElement('button');
   btn.innerHTML=`<small>${String(i+1).padStart(2,'0')}</small>${esc(title)}`;
   btn.onclick=()=>goToSlide(i);
   nav.append(btn);
 });
}
function collectionFooter(){
 const title=currentSlideMeta[currentSlideIdx]?.title;
 const hint=document.getElementById('swipeHint');
 hint.textContent=title;
 hint.title='查看章节目录';
 const nav=document.getElementById('collectionIndex');
 const selected=nav.children[currentSlideIdx+1];
 for(const b of nav.children)b.classList.toggle('reading',b===selected);
 if(selected&&nav.clientHeight){
   if(selected.offsetTop<nav.scrollTop)nav.scrollTop=selected.offsetTop;
   if(selected.offsetTop+selected.offsetHeight>nav.scrollTop+nav.clientHeight)
     nav.scrollTop=selected.offsetTop+selected.offsetHeight-nav.clientHeight;
 }
}
function collectionPoster(ctx,w,h){
 const bg=ctx.createLinearGradient(0,0,w,h);
 bg.addColorStop(0,'#173541'); bg.addColorStop(.55,'#0b1c29'); bg.addColorStop(1,'#08121c');
 ctx.fillStyle=bg; ctx.fillRect(0,0,w,h);
 ctx.strokeStyle='#c5aa7366';ctx.lineWidth=1.5;ctx.strokeRect(36,36,w-72,h-72);
 ctx.save();ctx.translate(w-158,158);
 for(let i=0;i<12;i++){
   ctx.rotate(Math.PI/12);ctx.strokeStyle='#d9c08325';ctx.strokeRect(-89,-89,178,178);
 }
 ctx.restore();
 return '#dec08c';
}

const indexNav=document.createElement('nav');
indexNav.id='collectionIndex';
indexNav.setAttribute('aria-label','章节目录');
document.querySelector('.stage').before(indexNav);
const hintButton=document.createElement('button');
hintButton.id='swipeHint';
hintButton.onclick=openChaptersModal;
document.getElementById('swipeHint').replaceWith(hintButton);
const masthead=document.createElement('span');
masthead.className='imprint';
masthead.textContent='◇　RIFT LEDGER　/　2026';
document.querySelector('.hud-row').prepend(masthead);
document.getElementById('openChaptersBtn').setAttribute('aria-label','章节目录');
document.addEventListener('keydown',e=>{
 if(document.querySelector('.drawer-mask.open')||e.target.matches('select,input,textarea'))return;
 if(['ArrowRight','ArrowLeft'].includes(e.key)){
   e.preventDefault();
   goToSlide(currentSlideIdx+(e.key==='ArrowRight'?1:-1));
 }
});
let startX,startY;
reportDeck.addEventListener('touchstart',e=>{
 startX=e.touches[0].clientX;startY=e.touches[0].clientY;
},{passive:true});
reportDeck.addEventListener('touchend',e=>{
 const dx=startX-e.changedTouches[0].clientX,dy=startY-e.changedTouches[0].clientY;
 if(Math.abs(dx)>62&&Math.abs(dx)>2*Math.abs(dy)&&!e.target.closest('select,input,.seg-tabs'))
   goToSlide(currentSlideIdx+Math.sign(dx));
},{passive:true});
