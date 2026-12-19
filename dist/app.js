'use strict';
(()=>{
const E=globalThis.Freeform, P=globalThis.Plan, F=globalThis.FreeformFlow, M=globalThis.FreeformAdvisor, R=globalThis.FreeformReview,X=globalThis.FreeformExplore,V=globalThis.FreeformVision,L=globalThis.FreeformLayout,D=globalThis.FreeformDaily
const $=q=>document.querySelector(q), all=q=>[...document.querySelectorAll(q)]
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const icon=(i,w=18)=>`<svg class="symbol" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${Symbols[i]||Symbols.Box}</svg>`
const logo=`<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><path d="M2 9 16 1 30 8 16 16Z" fill="#0e7a5a"/><path d="M2 13 16 20 28 13.5 28 20 16 27 2 20Z" fill="#43b78e"/><path d="M2 23 13 28.5 8 31 2 28Z" fill="#096a54"/></svg>`
const action=(act,txt,ic='',css='plain',param='')=>`<button type="button" class="${css}" data-act="${act}" data-p="${esc(param)}">${ic?icon(ic):''}${esc(txt)}</button>`
const chip=(msg,ic,act='say',p=msg)=>action(act,msg,ic,'chip',p)
const box=$('#modal'),input=$('#message'),key='freeform.design.local.1'
for(const el of all('[data-i]'))el.innerHTML=icon(el.dataset.i,el.tagName==='BUTTON'?19:17)
$('[data-logo]').innerHTML=logo
let db,toastTimer,editor=null,planStart=null,trialDirty=false
function toast(text) {
  if(box.open){
    let notice=box.querySelector('.error')
    if(!notice){notice=document.createElement('p');notice.className='error';notice.setAttribute('role','alert');box.querySelector('header').after(notice)}
    notice.textContent=text;notice.scrollIntoView({block:'nearest'});return
  }
  const el=$('#toast');el.textContent=text;el.hidden=false
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,4100)
}
function initial(){
  const projects=[E.newCase('',0)]
  return {current:projects[0].id,projects}
}
try{
  db=JSON.parse(localStorage.getItem(key))
  if(!db?.projects?.some(x=>x.id===db.current))db=initial()
}catch{db=initial()}
const project=()=>db.projects.find(p=>p.id===db.current)
const latest=()=>project().turns[project().cursor]
const base=()=>latest()?.s||E.blank()
const state=()=>latest()?.trial||base()
function save(){
  try{
    localStorage.setItem(key,JSON.stringify(db))
    $('#storage').textContent='本機儲存'
    return true
  }catch{
    $('#storage').textContent='尚未儲存'
    toast('本機空間不足或不允許儲存，請匯出 JSON 備份。')
    return false
  }
}
function showNav(on){
  const mobile=matchMedia('(max-width: 840px)').matches
  document.body.classList.toggle(mobile?'nav-open':'nav-hidden',mobile?on:!on)
}
function switchTo(p){
  resetAI()
  db.current=p.id;$('#search').value='';input.value='';resizeInput()
  document.body.classList.remove('nav-open')
  save();render()
}
function add(p){db.projects.unshift(p);switchTo(p)}
function history(by){
  if(busy)cancelAI(true)
  const p=project(),i=p.cursor+by
  if(i< -1 || i>=p.turns.length)return
  p.cursor=i;save();render()
}
function trimImages(p){
  const refs=new Set(p.turns.flatMap(t=>[t.s.plan?.image,t.trial?.plan?.image,t.scene?.image,t.motion?.plan?.image]))
  for(const v of p.variants||[])if(v.state.plan?.image)refs.add(v.state.plan.image)
  for(const k of Object.keys(p.images))if(!refs.has(k))delete p.images[k]
}
function record(t,input='') {
  if(busy)cancelAI(true)
  t=F.finalize(project(),t,input)
  E.push(project(),t);trimImages(project());save();render()
}
function listProjects(){
  const filter=$('#search').value.trim().toLowerCase()
  $('#projects').innerHTML=db.projects.filter(p=>p.title.toLowerCase().includes(filter)).map(p=>
    `<div class="project ${db.current===p.id?'selected':''}"><button data-act="open" data-p="${esc(p.id)}">${icon('MessageSquare',17)}<span>${esc(p.title)}</span></button><button class="icon more" data-act="options" data-p="${esc(p.id)}" aria-label="管理 ${esc(p.title)}">${icon('Ellipsis')}</button></div>`
  ).join('')||'<small>找不到相符案件</small>'
}
function factList(s){
  return `<div class="facts-list">${E.facts(s).map(([k,v,src])=>`<div><span>${esc(k)}</span><b>${esc(v)}</b><span>${esc(src)}</span></div>`).join('')}</div>`
}
function facts(s,t={}){
  if(t.daily)return dailyFacts(t)
  const quotes=Array.isArray(t.aiEvidence)?t.aiEvidence.filter(r=>r&&E.valid(r.field,r.result)&&typeof r.evidence==='string'&&t.msg.includes(r.evidence)):[]
  const source=quotes.length?`<div class="aiSource"><b>AI 本輪解讀</b>${quotes.map(r=>{
    const [label,u]=E.label(s,r.field)
    return `<div>「${esc(r.evidence)}」 · ${label}${r.change?' '+esc(r.change):''}，試算 ${E.fmt(r.result)} ${u}</div>`
  }).join('')}</div>`:''
  return `<details class="facts"><summary>${icon('ListChecks',16)}事實與假設 ${icon('ChevronDown',15)}</summary>${source}${burstNotes(t)}${factList(s)}</details>`
}
function metrics(s){
  const a=E.calculate(s),u=E.unit(s)
  return `<div class="metrics">${[['每小時需求',a.q,u],['單'+u+(u==='次'?'節拍':'時間'),a.c,'秒'],['設備使用率',a.use,'%']].map(([k,x,y])=>`<div><span>${k}</span><b>${E.fmt(x,1)} <small>${x!=null?y:''}</small></b></div>`).join('')}</div>`
}
const currentOf=t=>t.trial||t.s
function routeCard(s,full,edit){
  const p=s.plan||P.fresh(s.route), sketch=!full&&!s.plan&&s.route==='中央通道'&&!s.blocked
  return `<div class="routecard">
   <div class="mapbar">${icon('Route')}<b>${sketch?'搬運動線':'路線草圖'}</b><span>${s.route==='繞行待選'?'待選路線':s.plan?.scale?'單程 '+E.fmt(P.measured(s.plan))+' m':s.route.includes('通道')&&!sketch?esc(s.route):'示意'}</span><div class="grow"></div>${edit?action('map','編輯佈局','SquarePen','smallbtn'):''}</div>
   ${sketch?P.illustration():P.draw(p,project().images,s.blocked,false,s.route==='繞行待選')}
   ${!full?metrics(s):''}
   ${full&&edit&&!s.plan?.image?`<div class="row wrap inside">${chip('走上側','Route')}${chip('走下側','Route')}${action('map','自訂路線','Pencil','plain')}</div>`:''}
   </div>`
}
function numeric(s,k,x,src=false){
  const [name,u]=E.label(s,k),[,,min,max,step]=E.fields[k]
  const control=`<label class="number"><span>${name} <small>${u}</small></span><input type="number" inputmode="decimal" data-field="${k}" aria-label="${name}" min="${min}" max="${max}" step="${step===1?1:'any'}" value="${x==null?'':E.fmt(x,5).replaceAll(',','')}" placeholder="未提供"></label>`
  return src?`<div class="fieldrow">${control}<select aria-label="${name}來源" data-src="${k}">${E.sources.map(name=>`<option ${s.src[k]===name?'selected':''}>${name}</option>`).join('')}</select></div>`:control
}
function compactCompare(t){
  const s=currentOf(t),a=E.calculate(t.s),b=E.calculate(s)
  if(!a.q||!b.q||!a.c||!b.c||s.kind!==t.s.kind)return ''
  const max=Math.max(110,a.use,b.use)
  const line=(label,x)=>`<div><span>${label} · ${E.fmt(x.q)} ${E.unit(s)}</span>
    <div class="bar"><i style="width:${100*x.use/max}%"></i><em style="left:${10000/max}%"></em></div>
    <b class="${x.max<x.q?'deficit':''}">${E.fmt(x.use,1)}%</b></div>`
  return `<div class="miniPlot" role="group" aria-label="草稿與試算使用率，直線為百分之百">
      ${line('草稿',a)}${line('試算',b)}</div>`
}
function burstTable(t,m){
  const b=t.burst, cols=[m.left,m.right].filter(Boolean)
  const row=(name,field)=>`<tr><td>${name}</td>${cols.map(c=>`<td>${field(c)}</td>`).join('')}</tr>`
  const top=Math.max(60,b.limit||0,...cols.map(c=>c.wait95))
  const wait=c=>`<b class="${c.passes===false?'deficit':''}">${E.fmt(c.wait95/60,1)} 分</b>
    <div class="bar"><i style="width:${c.wait95/top*100}%"></i>
    ${b.limit!=null?`<em style="left:${b.limit/top*100}%"></em>`:''}</div>`
  return `<table class="burstTable"><thead><tr><th>每小時 ${E.fmt(m.q)} 筆</th>${cols.map(c=>`<th>${esc(c.title)}</th>`).join('')}</tr></thead>
    <tbody>${row('原始工時',c=>E.fmt(c.cycle)+' 秒')}
    ${t.guard?.buffer?row('含工時緩衝',c=>E.fmt(c.effective)+' 秒'):''}
    ${row('完成量',c=>`<b class="${c.pending?'deficit':''}">${c.completed} / ${m.q}</b>`)}
    ${row('最多排隊',c=>c.maxQueue+' 筆')}
    ${row('P95 等待',wait)}</tbody></table>
    ${m.detail?`<div class="targetNote">${icon('Timer',15)}${esc(m.detail)}</div>`:''}`
}
function burstView(t){
  const b=t.burst,m=F.metrics(t)
  if(!m)return t.trial?trialButtons():''
  const tabs=m.toggle?`<div class="switches" role="group" aria-label="比較方式">${[['improve','縮短工時'],['extra','多一台']].map(([mode,name])=>`<button data-act="compareMode" data-p="${mode}" aria-pressed="${mode===m.mode}">${name}</button>`).join('')}</div>`:''
  return `<section class="toolcard inlinePeak" aria-label="尖峰試算">
    <div class="toolhead">${icon('ChartColumn')}<b>尖峰試算</b><div class="grow"></div>${tabs}</div>
    ${b.even?'<div class="muted">整個小時均勻到單</div>':`<label class="burstControl">
      <span>前 ${b.window/60} 分鐘到單</span><input id="burstRange" type="range" aria-label="前 ${b.window/60} 分鐘到單數" min="0" max="${m.q}" step="1" value="${b.first}">
      <output for="burstRange">${b.first} 筆</output></label>`}
    <div id="burstResult" aria-live="polite">${burstTable(t,m)}</div>
    <div class="peakActions">${action('peak','調整到單與停機','SlidersHorizontal','plain smallbtn')}
      ${m.right?action('useComparison','試算'+(m.mode==='improve'?'改善後工時':m.right.n+' 台'),'','outline smallbtn'):''}</div>
    ${t.trial?`<details class="peakDraft" ${!m.left.pending&&m.left.passes===true?'open':''}><summary>保留或套用目前條件</summary>
      <div class="muted">套用目前的 ${m.left.n} 台、每小時 ${m.q} 筆，每${E.unit(m.left.state)} ${E.fmt(m.left.cycle)} 秒。${t.guard?.buffer?'試算另加 '+E.fmt(t.guard.buffer)+' 秒緩衝。':''}尖峰條件會帶入下一輪。</div>${trialButtons()}</details>`:''}
    </section>`
}
function rankView(t){
  const {rows,by}=t.ranking
  const format=x=>x.issue||({cost:()=>E.fmt(x.cost)+' 元',capacity:()=>E.fmt(x.max)+' '+E.unit(currentOf(t))+'／時',
    units:()=>E.fmt(x.n)+' 台',payback:()=>E.fmt(x.payback,1)+' 月'})[by]()
  return `<section class="toolcard inlineRank" aria-label="已存方案排名">
    <div class="toolhead">${icon('GitBranch')}<b>比較方案</b><div class="grow"></div>
      <select id="sortInline" aria-label="排序目標">${Object.entries(F.titles).map(([k,label])=>`<option value="${k}" ${k===by?'selected':''}>${label}</option>`).join('')}</select></div>
    <ol>${rows.slice(0,5).map((r,i)=>`<li class="${r.issue?'excluded':''}"><span>${r.issue?'–':i+1}</span>
      <div>${esc(r.name)}</div><b>${esc(format(r))}</b></li>`).join('')}</ol>
    <div class="peakActions">${action('rank','全部 '+rows.length+' 個方案','','plain smallbtn')}
      ${action('variants','帶回方案','GitBranch','outline smallbtn')}</div>
    ${t.trial?trialButtons():''}</section>`
}
function stressPanel(t,plan){
  const data=R.table(t,plan)
  if(!data)return ''
  const {rows,title,custom}=data
  const s=currentOf(t),u=E.unit(s),q=s.v.q
  const choice=custom?.seconds??t.guard?.buffer
  const one=rows.find(x=>x.seconds===1)
  const sample=x=>{
    const label=x.seconds?'＋'+E.fmt(x.seconds)+' 秒':'原工時'
    const count=x.queue?x.queue.completed+' / '+q:E.fmt(x.max)+' '+u+'／時'
    return `<button class="probe ${x.pass?'meets':'misses'}" data-act="stress" data-p="${x.seconds}"
      aria-label="試算${label}，${esc(R.counts(t,x))}" aria-pressed="${choice===x.seconds}">
      <span>${label}</span><b>${count}</b><small>${x.pass?'達標':'未達標'}</small></button>`
  }
  const summary=rows[0].pass&&!one.pass?'每'+u+'慢 1 秒就會未達標':one.queue?'核對完成量與排隊':'核對產能變化'
  const open=custom||t.ask?.key==='buffer'||t.guard?.buffer!=null
  return `<details class="stressPanel" ${open?'open':''}>
    <summary>${icon('Gauge',17)}<b>工時壓力測試</b><span>${summary}</span>${icon('ChevronDown',16)}</summary>
    <div class="stressBody">
    <div class="probeName">${esc(title)} · ${E.fmt(rows[0].cycle)} 秒／${u}</div>
    <div class="probes">${rows.map(sample).join('')}</div>
    <small>每格單獨從原工時增加秒數，點選可比較。${one.queue?'同時核對完成量與已設定的等待上限。':''}這些情境不代表發生機率。</small>
    ${custom?`<div class="reviewActions">${action('backPlan','回到提案','','plain')}
      ${choice!==t.guard?.buffer?action('setBuffer',choice?'預留 '+E.fmt(choice)+' 秒重算':'以原工時重算','Check','solid',choice):''}</div>`:''}
    </div></details>`
}
function exploreView(t){
  const {rows,winner,by,criteria,baseline,missing}=X.search(t)
  if(currentOf(t).route==='繞行待選')return action('map','查看動線','Map','outline spaced')
  if(!rows.length)return action(t.ask?'data':'memory',t.ask?'查看案件資料':'檢視設計限制','ListChecks','outline spaced')
  const s=currentOf(t),u=E.unit(s),q=s.v.q
  const targets=Object.entries(X.titles).map(([key,name])=>
    `<button type="button" data-act="explore" data-p="${key}" aria-pressed="${by===key}">${name}</button>`).join('')
  function option(x){
    const selected=winner?.id===x.id
    const title=x.title+(x.needsLevel?'（待確認分批）':'')
    const cost=x.cost==null?'待報價':'NT$ '+E.fmt(x.cost)
    const queue=x.queue?' · 完成 '+x.queue.completed+'／'+q+' · P95 等待 '+E.fmt(x.queue.wait95/60,1)+' 分鐘':''
    const probes=x.probes.map(p=>`<span class="${p.pass?'ok':'short'}">＋${p.extra} 秒<span>${p.pass?'達標':p.done===q?'等待超標':p.done+'／'+q}</span></span>`).join('')
    return `<div class="candidate ${selected?'preferred':''}">
      <div class="optionTop"><b class="letter">${x.id}</b><b>${esc(title)}</b>
        ${selected?`<span class="choice">${by==='cost'&&missing?'暫列':'推薦'}</span>`:''}
      </div>
      <div class="optionSummary">
        <div><span>${x.n} 台 · ${E.fmt(x.cycle)} 秒／${u}${queue}</span>
        <div class="optionMetrics"><b>上限 ${E.fmt(x.max)} ${u}／時</b><span>${cost}</span></div></div>
        ${action('tryOption','試算 '+x.id,'',selected?'solid':'outline',x.id)}
      </div>
      <details><summary><span>額外工時測試</span><span class="dots" aria-hidden="true">${x.probes.map(p=>`<i class="${p.pass?'ok':'short'}"></i>`).join('')}</span>
        <span>${x.score}／3 達標</span>${icon('ChevronDown',14)}</summary>
        <div class="optionProbes">${probes}</div>
        <small>${esc(x.detail)}${x.even?' 此案以整小時均勻到單重算。':''}${x.seconds?' 已另計 '+E.fmt(x.seconds)+' 秒緩衝。':''}</small>
        ${x.keys.length?action('excludeOption','排除此做法','','plain smallbtn',x.id):''}
      </details>
    </div>`
  }
  const ordered=winner?[winner,...rows.filter(x=>x.id!==winner.id)]:rows
  const base=baseline.queue?'原條件完成 '+baseline.queue.completed+'／'+q+' 筆，P95 等待 '+E.fmt(baseline.queue.wait95/60,1)+' 分鐘':'原上限 '+E.fmt(baseline.max)+' '+u+'／時'
  return `<section class="toolcard explorer" aria-label="自主探索">
    <div class="toolhead">${icon('GitBranch')}<b>自主探索 · ${rows.length} 案</b><div class="grow"></div>
    ${action('quotes',missing?'補報價':'編輯報價','Coins','outline smallbtn')}</div>
    <div class="goals" role="group" aria-label="推薦目標">${targets}</div>
    <p class="shared">每小時 ${E.fmt(q)} ${u} · ${base}${s.v.reserve?' · 預留 '+E.fmt(s.v.reserve)+'%':''}${t.guard?.buffer?' · 每'+u+'加 '+E.fmt(t.guard.buffer)+' 秒':''}${t.burst?.limit!=null?' · P95 上限 '+E.duration(t.burst.limit):''}${!s.v.n?' · 假設現有 1 台':''}</p>
    ${ordered.map(option).join('')}
    <details class="method"><summary>如何推薦與試算</summary>
      <p>${esc(criteria)} 工時測試會在既有緩衝外，每${u}分別增加 1、3、5 秒。達標組數只代表這三種情境。</p>
      <p>上限依每台能跑完的完整${u}數計算。${baseline.queue?'有尖峰資料時，另檢查整小時完成量與等待上限。':'目前未提供到單時間，尚未檢查排隊。'}工時目標、動線與設備空間仍須現場確認。報價只套用於這輪探索。</p>
    </details></section>`
}
function dailyFacts(t){
  const v=t.daily.v,details=D.facts(t.daily)
  if(t.guard?.buffer)details.push(['每趟緩衝',E.fmt(t.guard.buffer)+' 秒','案件限制'])
  if(t.guard?.fleet!=null)details.push(['台數上限',t.guard.fleet?t.guard.fleet+' 台':'不增購','案件限制'])
  if(currentOf(t).v.reserve)details.push(['預留工時',E.fmt(currentOf(t).v.reserve)+'%','沿用本案'])
  if(v.kg)details.push(['整批淨重','未含包裝、料架及治具','待核對'])
  return `<details class="facts"><summary>${icon('ListChecks',16)}事實與假設 ${icon('ChevronDown',15)}</summary>
    <div class="facts-list">${details.map(([k,x,src])=>`<div><span>${esc(k)}</span><b>${esc(x)}</b><span>${esc(src)}</span></div>`).join('')}</div></details>`
}
function dailyChips(t){
  const what=t.ask?.key,alternative=D.relief(t)
  if(alternative)return chip('試試'+alternative.label,'SlidersHorizontal','shortReply','如果'+alternative.label+'呢？')+chip('案件記憶','Bookmark','memory')
  const replies={
    hours:['8 小時','12 小時'],cycle:['每趟 120 秒','每趟 150 秒','每趟 180 秒'],
    batch:['只能單箱','每趟最多 2 箱','每趟最多 4 箱'],
    station:['沒有共用站','交接站 60 秒','交接站 130 秒'],fleet:['目前 1 台','目前 2 台']
  }[what]||[]
  return replies.map(m=>chip(m,'MessageSquare','shortReply')).join('')+
    (what==='prices'?chip('補單價','Coins','dailyPrice'):'')+
    (what?chip('先跳過','ChevronRight','shortReply'):'')+
    (assist&&provider&&!t.aiText?chip('AI 看方案','Sparkles','shortReply'):'')+
    chip('看圖設計','ImagePlus','visual')
}
function dailyView(t){
  const {list,best}=D.compare(t),v=t.daily.v
  const known=[E.fmt(v.boxes)+' 箱／日',v.hours&&E.fmt(v.hours)+' 小時',v.cycle&&'共用基準 '+E.fmt(v.cycle)+' 秒／趟',
    v.batch&&'最多 '+v.batch+' 箱／趟',v.station!=null&&(v.station?'交接站 '+E.fmt(v.station)+' 秒':'無共用站'),
    v.budget&&'預算 '+D.money(v.budget),t.guard?.buffer&&'緩衝 '+t.guard.buffer+' 秒',
    currentOf(t).v.reserve&&'預留 '+currentOf(t).v.reserve+'%',t.guard?.fleet&&'最多 '+t.guard.fleet+' 台'].filter(Boolean)
  function row(r){
    const choice=r.id===best?.id
    const details=[r.hint,r.kg&&'每趟貨物 '+E.fmt(r.kg)+' kg，另核對包裝與料架。',
      r.threshold!=null&&'單台每趟工時上限 '+E.fmt(r.threshold)+' 秒。',r.cycle&&'比較工時 '+E.fmt(r.cycle)+' 秒。',
      r.capacity!=null&&'按此台數每小時最多 '+E.fmt(r.capacity)+' 趟。',
      r.cost!=null&&E.fmt(r.n)+' 台 × '+D.money(r.unit)+(v.setup==null?'，不含建置費。':' ＋ 建置費 '+D.money(v.setup)+'。')].filter(Boolean)
    const hint=r.q==null?r.hint:r.n==null?'單台每趟上限 '+E.fmt(r.threshold)+' 秒':r.issues.length?'':r.cost!=null?
      (v.setup==null?'設備小計 ':'合計 ')+D.money(r.cost):r.ceiling!=null?'單價至多 '+D.money(r.ceiling)+(v.setup==null?'，未扣建置費':''):'單價待確認'
    return `<div class="dayOption ${choice?'winner':r.issues.length?'limited':''}">
      <div class="dayHead"><b class="letter">${r.id}</b><b>${r.name}</b>
        ${choice?'<span class="choice">優先核對</span>':''}<div class="grow"></div>
        ${r.ready?action('dailyPick','試算 '+r.id,'',choice?'solid smallbtn':'outline smallbtn',r.id):''}</div>
      <div class="dayNumbers"><b>${r.size} 箱／趟</b><span>${E.fmt(r.trips)} 趟／日</span>
        ${r.q?`<span>${E.fmt(r.q)} 趟／時</span>`:''}${r.n?`<b>${E.fmt(r.n)} 台</b>`:''}</div>
      ${r.issues.length?`<p class="dayIssue">${esc(r.issues.join(' · '))}</p>`:''}
      ${r.q?`<details><summary>${esc(hint||'查看配置')} ${icon('ChevronDown',14)}</summary><p>${esc(details.join(' '))}</p></details>`:`<p>${esc(hint)}</p>`}
    </div>`
  }
  const examples=list.filter(r=>r.ready&&!r.unit)
  const demo=examples.length===3?`<details class="dayDemo"><summary>用虛構單價看估價範例</summary>
    <p>僅示範設備費，未含建置或維護。不參與推薦，也不存入報價。</p>
    ${examples.map((r,i)=>`<p>${r.id}　${r.n} 台 × ${[30,42,90][i]} 萬 ＝ ${E.fmt(r.n*[30,42,90][i])} 萬</p>`).join('')}</details>`:''
  return `<section class="toolcard dayCard" aria-label="日搬運設計">
    <div class="toolhead">${icon('Truck')}<b>日搬運設計</b><div class="grow"></div>${action('dailyPrice','比較報價','Coins','outline smallbtn')}</div>
    <div class="dayBase">${esc(known.join(' · '))}</div>
    ${list.map(row).join('')}${demo}
    <small>${v.cycle?'各載法先用同一工時比較，可說「B 每趟 180 秒」修正。':''}${v.station==null?'尚未核對共用站。':''}依均勻出貨估算。載重、通道和尖峰排隊需另驗。</small>
    </section>`
}
function dailyPrice(){
  const t=latest()
  if(!t?.daily)return
  const d=E.clone(t.daily)
  const inputs=['unitA','unitB','unitC','unit','setup','budget']
  dialog('日搬運估價',`<form id="dailyPrices">
    <p>輸入新台幣的單台價格。各案單價優先，共同比較單價只用在缺價的方案。未確認的金額可留白。</p>
    <div class="dailyPrices">${inputs.map(k=>`<label class="stack">${k.startsWith('unit')&&k.length===5?k[4]+' · '+D.names[k[4]]:D.labels[k][0]}
      <input type="number" name="${k}" min="${D.labels[k][2]}" max="1000000000000" step="1" inputmode="numeric" value="${d.v[k]??''}" placeholder="待確認"></label>`).join('')}</div>
    <p class="muted">總額為所需台數乘以單價，再加一次建置費。建置費留白只比較設備小計，明確為零可填 0。</p>
    ${buttons('重算方案')}</form>`)
  $('#dailyPrices').onsubmit=e=>{
    e.preventDefault()
    if(latest()!==t)return close()
    for(const [k,x] of new FormData(e.target)){
      if(!x){delete d.v[k];delete d.src[k]}
      else if(d.v[k]!==+x){d.v[k]=+x;d.src[k]='你提供'}
    }
    if(!D.validDaily(d))return toast('請核對金額。')
    close();record(D.turn(t,'更新日搬運報價',d))
  }
}

function quoteDialog(){
  const t=latest()
  if(!t?.explore)return
  const {rows}=X.search(t)
  dialog('各方案總投資',`<form id="quoteForm">
    <p>請用相同的報價範圍，填入新台幣總額。尚未取得的報價可留白。</p>
    ${rows.map(o=>`<label class="stack spaced">${o.id} · ${esc(o.title)}
      <input type="number" inputmode="numeric" min="1" max="1000000000000" step="1" name="${o.id}" value="${o.cost??''}" placeholder="尚無報價">
      ${o.inherited!=null?' <small>這一案留白時沿用目前的總投資。</small>':''}
    </label>`).join('')}
    <p class="muted spaced">報價會隨本輪探索儲存。切換目標仍保留金額，更改設計條件後請重新核價。</p>
    ${buttons('儲存並比較')}</form>`)
  $('#quoteForm').onsubmit=e=>{
    e.preventDefault()
    if(latest()!==t)return close()
    const changes={}
    for(const [id,value] of new FormData(e.target)){
      if((rows.find(x=>x.id===id)?.cost??null)!==(value?Number(value):null))changes[id]=value?Number(value):null
    }
    if(!Object.keys(changes).length)return close()
    const next=X.setQuotes(t,changes)
    if(!next)return toast('請核對金額與方案代號。')
    close();record(next)
  }
}
function exploreLink(t){
  const result=X.search(t)
  const best=result.winner
  if(!best)return ''
  const summary=result.rows.length+' 案可試 · '+(best.gain?'試試 '+E.fmt(best.cycle)+' 秒／'+E.unit(best.state):best.title)
  return `<button type="button" class="plain exploreLink" data-act="explore">${icon('GitBranch',17)}<b>自主探索</b><span>${esc(summary)}</span>${icon('ChevronRight',15)}</button>`
}
function advice(t){
  if(t.motion||t.scene||t.layoutTrial||t.daily||t.dailyTrial)return ''
  const p=project(),active=Object.values(M.recall(p).active)
  const limits=active.filter(e=>e.key!=='note')
  const memory=limits.length?`<button class="guard" data-act="memory">${icon('Bookmark',15)}<span>${esc(limits.map(M.label).join(' · '))}</span>${icon('ChevronDown',14)}</button>`:''
  if(t.explore)return memory+exploreView(t)
  const plan=M.propose(t)
  const conflict=plan.issues.length?`<div class="warn">${esc(plan.issues.join('、'))}。草稿未套用這組條件。${action('memory','查看限制','','plain smallbtn')}</div>`:''
  if(t.stress!=null&&plan.baseline)return `${memory}<section class="toolcard plans reviewOnly">${stressPanel(t,plan)}</section>`
  if(!plan.show||!plan.baseline&&!plan.why||t.ranking||t.goal==='finance'){
    const check=plan.baseline&&(R.reviewKey(t.ask?.key)||t.guard?.buffer)&&!t.ranking&&t.goal!=='finance'
    return memory+conflict+(check?stressPanel(t,plan):'')
  }
  const u=E.unit(currentOf(t)),q=currentOf(t).v.q
  const metrics=x=>[x.n+' 台',E.fmt(x.cycle,2)+' 秒／'+u,x.seconds?'含緩衝 '+E.fmt(x.effective)+' 秒':'',x.queue?'完成 '+x.queue.completed+'／'+q:'上限 '+E.fmt(x.max)+' '+u+'／時',
    x.queue?'P95 等待 '+E.fmt(x.queue.wait95/60,1)+' 分鐘':''].filter(Boolean).join(' · ')
  const row=(x,i)=>`<div class="proposal">
      <div><b>${esc(x.title)}</b>
      <span class="evidence">${esc(metrics(x))}</span>
      <small>${esc(x.detail)}${x.even&&x.id!=='level-even'?'需能整小時均勻叫料。':''}</small>
      ${x.slack<30&&x.id!=='reserve'?`<small class="tight">每小時合計只剩 ${E.fmt(x.slack)} 秒餘裕，請核對工時波動。</small>`:''}</div>
      <div class="proposalActions">${x.keys.length?action('exclude','排除','','plain smallbtn',x.id):''}
      ${action('tryPlan','試算','',i===0?'solid':'outline smallbtn',x.id)}</div></div>`
  const failed=plan.failed[0]
  return `${conflict}<section class="toolcard plans" aria-label="主動設計">
    <div class="toolhead">${icon('Sparkles')}<b>主動設計</b><div class="grow"></div>
    ${action('memory','案件記憶'+(active.length?' · '+active.length:''),'Bookmark','plain smallbtn')}</div>
    ${memory}
    ${plan.why?`<p class="planWhy">${esc(plan.why)}</p>`:''}
    ${failed&&failed.queue?`<div class="recheck">只做「${esc(failed.title)}」仍未達標，完成 ${failed.queue.completed}／${q} 筆，P95 等待 ${E.fmt(failed.queue.wait95/60,1)} 分鐘。</div>`:''}
    ${plan.rows.map(row).join('')}
    ${plan.rows.length?exploreLink(t):''}
    ${plan.rows.length&&!plan.issues.length&&(!t.ask||R.reviewKey(t.ask.key))?stressPanel(t,plan):''}
    ${plan.rows.length?`<p class="muted">維持每小時 ${E.fmt(q)} ${u}${currentOf(t).v.reserve?'、預留 '+E.fmt(currentOf(t).v.reserve)+'% 工時':''}。${t.burst&&t.burst.limit!=null?'P95 上限 '+E.duration(t.burst.limit)+'。':''}${!currentOf(t).v.n?'現有台數暫以 1 台估算。':''}試算達標仍需現場驗證。</p>`:''}
  </section>`
}
function memoryDialog(){
  const p=project(),t=latest(),{active,log}=M.recall(p)
  const headline=s=>{
    const a=E.calculate(s)
    return [s.kind||'類型待確認',a.q&&E.fmt(a.q)+' '+E.unit(s)+'／時',s.v.n&&s.v.n+' 台',a.c&&E.fmt(a.c)+' 秒／'+E.unit(s)].filter(Boolean).join(' · ')
  }
  const decision=e=>`<div class="decision">
    <div><b>${esc(M.label(e))}</b> <small>第 ${e.index+1} 輪</small><p>${esc(e.reason||(['flex','buffer'].includes(e.key)?'已確認':'未填原因'))}</p></div>
    <div>${['flex','buffer'].includes(e.key)?'':action('editDecision',e.key==='note'?'編輯':'改原因','','plain smallbtn',e.key)}
    ${action('release',e.key==='note'?'移除':e.key==='minLoad'?'解除下限':e.key==='buffer'?'移除緩衝':e.key==='flex'?'重新確認':'重新納入','','outline smallbtn',e.key)}</div></div>`
  const prior=log.slice().reverse().map(e=>`<li>第 ${e.index+1} 輪　${esc(e.key==='applied'?'採用試算 · '+headline(p.turns[e.index].s):
    (e.off?'解除 · ':'記下 · ')+M.label(e)+(e.reason?'　'+e.reason:''))}</li>`).join('')
  dialog('案件記憶',`<div class="memo">
    <small>${esc(p.title)} · 本機儲存</small>
    <details><summary>草稿　${esc(headline(base()))}</summary>${factList(base())}</details>
    ${t?.trial?`<details><summary>試算　${esc(headline(t.trial))}</summary>${factList(t.trial)}</details>`:''}
    ${t?.burst?burstNotes(t):''}
    ${t?.ask?`<p class="muted spaced">下一個待確認條件　${esc(t.ask.text)}</p>`:''}
    ${D.recent(p)?`<h3>日搬運設計</h3><p>${E.fmt(D.recent(p).v.boxes)} 箱／日 · ${D.recent(p).v.hours?E.fmt(D.recent(p).v.hours)+' 小時':'有效工時待確認'} ${action('daily','回到比較','GitBranch','plain smallbtn')}</p>`:''}
    <h3>目前限制與備註</h3>
    ${Object.values(active).map(decision).join('')||'<p class="muted">可直接說「不加車，因為今年沒有預算」或「裝卸至少 35 秒」。也可以在方案旁按「排除」。</p>'}
    <div class="row wrap spaced">${action('addDecision','新增限制','Plus','outline smallbtn')}${active.note?'':action('editDecision','現場備註','Pencil','plain smallbtn','note')}</div>
    ${prior?`<details><summary>決策紀錄 · ${log.length}</summary><ol>${prior}</ol></details>`:''}
    <p class="muted spaced">重新納入後會依目前條件重算。原因與備註保存在這個瀏覽器，也會隨案件 JSON 匯出。現場備註只用於查閱。</p>
    <div class="endrow">${action('close','關閉','','plain')}${action('plan','主動設計','Sparkles','solid')}</div></div>`)
}
function decisionDialog(options,edit=false){
  const p=project(),a=M.recall(p).active
  const key=options[0],note=key==='note'
  const text=k=>k==='fleet'?'不增加現有設備'+(base().v.n?'（最多 '+base().v.n+' 台）':'（台數待補）'):M.labels[k]
  dialog(note?'現場備註':edit?'更新排除原因':'記住設計限制',`<form id="decisionForm">
    ${note?'':edit?`<p>${esc(M.label(a[key]))}</p>`:`<label class="stack">這個案件要排除哪種做法？
      <select id="scope">${options.map(k=>`<option value="${k}">${esc(text(k))}</option>`).join('')}</select></label>`}
    <label class="stack spaced">${note?'現場備註':'排除原因（選填）'}<textarea id="reason" maxlength="240" rows="3" placeholder="${note?'例如，週五需和產線核對工時':'例如，客戶不接受改變叫料時間'}" ${note?'required':''}>${esc(a[key]?.reason||'')}</textarea></label>
    <p class="muted">${note?'僅供本案查閱，更新會取代目前的備註。':'這項限制持續有效，直到在案件記憶中重新納入。'}原因與備註不會自動傳給模型。</p>
    ${buttons(edit||note?'儲存':'排除並重算')}</form>`)
  $('#decisionForm').onsubmit=e=>{
    e.preventDefault()
    const k=$('#scope')?.value||key
    if(!options.includes(k))return
    const reason=$('#reason').value.trim()
    if(note&&!reason)return toast('請先填寫備註。')
    const v=edit?a[k]?.value:k==='fleet'?base().v.n:null
    const item=M.event(k,v??null,reason)
    close();record(M.planTurn(latest(),note?'儲存現場備註':(edit?'更新原因 · ':'設計限制 · ')+M.label(item),[item],!note))
  }
}

function autoView(t){
  if(t.motion)return t.trial?trialButtons():''
  if(t.daily)return dailyView(t)
  if(t.dailyTrial)return trialButtons()
  if(t.scene)return sceneCard(t)
  if(t.layoutTrial)return trialButtons()
  if(t.explore||t.stress!=null)return ''
  if(t.burst)return burstView(t)
  if(t.ranking)return rankView(t)
  if(!t.trial)return ''
  if(t.goal==='design')return trialButtons()
  return ['peak','video','space'].includes(t.tool)?trialButtons():scenario(t)
}
function burstNotes(t){
  if(!t.burst)return ''
  const b=t.burst
  const value=b.even?'全小時均勻到單':b.first==null?'集中筆數待補':`前 ${b.window/60} 分鐘均勻到 ${b.first} 筆，其餘分布在剩餘時間`
  return `<p class="muted">${value}。由空佇列開始，先到先服務。未另計共用工站或同步停機。P95 計到服務開始，涵蓋當小時所有到單。${b.limit==null?'':'等待上限 '+E.duration(b.limit)+'。'}比較結果仍需現場驗證。</p>`
}
function changePeak(patch,live=false){
  const before=latest()
  if(!before?.burst)return
  if(busy)cancelAI(true)
  const t=R.refresh(F.tweak(before,patch))
  project().turns[project().cursor]=t
  if(!live){save();render();return}
  $('#advice').innerHTML=advice(t)
  const card=$('.latest .inlinePeak')
  card.querySelector('output').textContent=t.burst.first+' 筆'
  $('#burstResult').innerHTML=burstTable(t,F.metrics(t))
  $('.latest .lead').textContent=t.lead
  $('.latest .detail').textContent=t.detail
  $('.latest .inquiry').innerHTML=askLine(t.ask)
  $('.latest .facts').outerHTML=facts(currentOf(t),t)
  $('#suggest').innerHTML=suggestions(t)
  trialDirty=true
}
function scenarioHead(s,trial,goal){
  const a=E.calculate(s),b=E.calculate(trial)
  const rows=goal==='finance'?[['回收期',a.payback,b.payback,'月']]:[['使用率',a.use,b.use,'%'],['所需台數',a.min,b.min,'台'],['每小時上限',a.max,b.max,E.unit(trial)]]
  const val=(x,y)=>x==null?'待補':E.fmt(x,y==='%'&&Math.abs(x-100)<.1?2:1)+' '+y
  return `<table><thead><tr><th>比較</th><th>目前草稿</th><th>本次試算</th></tr></thead><tbody>${rows.map(([k,x,y,u])=>`<tr><td>${k}</td><td>${val(x,u)}</td><td>${val(y,u)}</td></tr>`).join('')}</tbody></table>`
}
function askLine(ask){
  return ask?`<div class="question">${esc(ask.text)}<button class="why" aria-label="為什麼問這個？" data-act="why" data-p="${esc(ask.why)}">${icon('CircleHelp',16)}</button></div>`:''
}
function trialButtons(){
  const conflict=M.violations(state(),latest()?.guard,base()).length
  const next=conflict?action('memory','檢視限制','Bookmark','outline'):action('say','套用到草稿','Check','solid','套用到草稿')
  return `<div class="endrow actions">${action('bookmark','另存方案','Bookmark','plain')}<div class="grow"></div>${action('say','保留原案','','outline','保留原案')}${next}</div>`
}
function designChips(t){
  const s=currentOf(t), a=E.calculate(s),q=s.v.q, arm=s.kind===E.kinds[1]
  const canPlan=a.c&&q&&s.kind
  let html=''
  if(t.goal==='design'){
    if(t.ask?.key==='load'&&project().example&&!arm&&a.q===26&&a.c===150)
      html+=chip('試試裝卸 40 秒、前 10 分鐘全到','ChartColumn','shortReply','假設上下料 40 秒，訂單都擠在前 10 分鐘。')
    if(t.ask)html+=chip('先跳過','MessageSquare')
    if(!t.ask)html+=chip('主動設計','Sparkles','plan')
    if(!arm)html+=chip('影片計時','Play','video')
    if(!t.ask)html+=chip('試算尖峰','ChartColumn','peak')
  }else if(canPlan&&t.goal!=='finance'){
    if(a.max<q)html+=chip('主動設計','Sparkles','plan')
    else html+=chip('試算尖峰','ChartColumn','peak')
  }
  if(canPlan&&t.goal!=='finance')html+=chip('自主探索','GitBranch','explore')
  if(project().variants?.length)html+=chip('比較方案','GitBranch','variants')
  return html
}
function scenario(t){
  const s=t.trial,financial=t.goal==='finance',v=s.v
  const keys=financial?['cost','save']:['q','n',...(v.c!=null||!v.speed&&v.dist==null?['c']:['dist','speed','load','wait']),'reserve']
  const limits={q:Math.max(40,Math.ceil((t.s.v.q||0)*1.7)),n:10,c:360,dist:200,speed:3,load:180,wait:180,reserve:60}
  return `<section class="toolcard" id="live"><div class="toolhead">${icon('SlidersHorizontal')}<b>情境試算</b><span>未套用</span></div>
    <div class="sliders ${financial?'pair':''}">${keys.map(k=>{
      const x=v[k]??(k==='n'?1:k==='reserve'?0:null)
      if(financial||x==null)return numeric(s,k,x)
      const [name,u]=E.label(s,k),min=E.fields[k][2],step=k==='speed'?.01:Number.isInteger(x)?1:.1
      return `<label class="slider"><span>${name}</span><input type="range" data-field="${k}" min="${Math.max(min,step===1?Math.ceil(min):min)}" max="${Math.max(limits[k],x*1.2)}" step="${step}" value="${x}" aria-label="${name}"><output>${E.fmt(x)} ${u}</output></label>`
    }).join('')}</div>
    <div id="comparison">${financial?'':compactCompare(t)}${scenarioHead(t.s,s,t.goal)}</div>
    ${trialButtons()}
    </section>`
}
function assistant(t,last){
  const s=currentOf(t)
  const choices={map:['查看 2D 佈局','Map'],peak:['試算尖峰','ChartColumn'],video:['影片計時','Play'],space:['3D 動線模擬','Box'],variants:['比較方案','GitBranch'],data:['案件資料','ListChecks']}
  const showTool=last&&Object.hasOwn(choices,t.aiTool)&&!(t.aiTool==='variants'&&!project().variants?.length)
  const recommended=showTool?action(t.aiTool==='space'?'motion':t.aiTool,...choices[t.aiTool],'outline spaced'):''
  const tool=t.tool==='sketch'?routeCard(s,false,last):t.tool==='layout'?routeCard(s,true,last):t.tool==='map'?routeCard(s,false,last):''
  const volume=t.tool==='space'&&s.plan?`<div class="routecard"><div class="mapbar">${icon('Box')}立體草圖 · 未驗證<div class="grow"></div>${last?action('space','旋轉視角','Move3D','smallbtn'):''}</div><div class="spatial">${P.space(s.plan,project().images,s.blocked)}</div></div>`:''
  const finance=t.tool==='finance'&&last?action('finance','調整投資與節省','Calculator','outline spaced'):''
  const ask=askLine(t.ask)
  return `<article class="exchange"><div class="user">${esc(t.msg)}</div>
    <div class="assistant ${last?'latest':''}"><div class="avatar">${logo}</div>
    <div class="answer">
     <div class="identity">Freeform ${t.fast?'<span>本機快算</span>':''}${t.aiModel?`<span title="${esc(t.aiModel)}">${t.aiImage?'AI 看圖':'AI 對話'}</span>`:''}${t.trial?'<span>情境試算</span>':''}</div>
     ${t.aiText?`<div class="aiAnswer">${esc(t.aiText)}</div>`:''}
     ${t.note?`<div class="note">${esc(t.note)}</div>`:''}
     <div class="lead">${esc(t.lead)}</div>
     <div class="detail">${esc(t.detail)}</div>
     <div class="inquiry" aria-live="polite">${ask}</div>
     ${recommended}${tool}${volume}${finance}${last?`<div id="advice">${advice(t)}</div>`+autoView(t):''}
     ${t.motion?action('replayMotion','重播這次模擬','Play','outline spaced',project().turns.indexOf(t)):t.scene?(!last?action('resumeScene','重看這張圖','Map','plain smallbtn',project().turns.indexOf(t)):''):facts(s,t)}
    </div></div></article>`
}
function suggestions(t) {
  if(!t)return ''
  const s=currentOf(t)
  if(t.daily)return dailyChips(t)
  if(t.dailyTrial)return chip('回到日搬運設計','GitBranch','daily')+chip('另存方案','Bookmark','bookmark')
  if(t.motion)return chip('調整模擬','SlidersHorizontal','motion')+
    (t.motion.source==='scene'?chip('回到看圖設計','Map','resumeScene',project().cursor):t.motion.source==='plan'?chip('編輯佈局','Map','map'):chip('改用自己的平面圖','Map','visual'))+
    (t.motion.settings.vehicles<Math.min(t.motion.rules.fleet??8,8)?chip('如果 '+(t.motion.settings.vehicles+1)+' 台呢？','Truck','shortReply'):'')
  if(t.scene)return sceneChips(t.scene)
  if(t.layoutTrial&&project().turns[project().cursor-1]?.scene)return chip('3D 動線模擬','Play','motion')+chip('回到看圖設計','GitBranch','undo')+chip('編輯佈局','Map','map')
  if(t.fromOption&&project().turns[project().cursor-1]?.explore)return chip('回到方案比較','GitBranch','undo')+chip('另存方案','Bookmark','bookmark')
  if(t.explore&&!t.ask)return chip('案件記憶','Bookmark','memory')+chip('回到提案','Target','backPlan')
  if(t.stress!=null)return chip('回到提案','Target','backPlan')+chip('案件記憶','Bookmark','memory')
  if(t.ask?.key==='canLevel')return chip('可以分批叫料','Check','shortReply')+chip('不能分批叫料','X','shortReply')+chip('先跳過','MessageSquare','shortReply')
  if(t.ask?.key==='buffer')return chip('自主探索','GitBranch','explore')+[1,3,5].map(n=>chip('預留 '+n+' 秒','Timer','shortReply','每'+E.unit(s)+'預留 '+n+' 秒')).join('')+chip('先跳過','MessageSquare','shortReply')
  if(t.burst){
    if(t.ask?.key==='q'||t.ask?.key==='c')return chip('案件資料','ListChecks','data')
    if(t.ask?.key==='first')return chip('全部','ChartColumn','shortReply')+chip('先跳過','MessageSquare','shortReply')
    if(t.ask?.key==='limit')return chip('5 分鐘','Timer','shortReply')+chip('10 分鐘','Timer','shortReply')+chip('先跳過','MessageSquare','shortReply')
    return chip('調整尖峰','SlidersHorizontal','peak')+(project().variants?.length?chip('比較方案','GitBranch','variants'):chip('另存方案','Bookmark','bookmark'))
  }
  if(t.ask?.key==='kind')return E.kinds.map((k,i)=>chip(k,['Truck','Settings2','Combine'][i])).join('')
  if(t.tool==='map'&&s.plan?.scale)return chip('3D 動線模擬','Play','motion')+chip('編輯佈局','Map','map')+designChips(t)
  if(t.tool==='space')return chip('3D 動線模擬','Play','motion')+chip('旋轉視角','Move3D','space')+chip('編輯平面圖','Route','map')
  if(t.tool==='video'&&t.goal!=='design')return designChips(t)+chip('重新計時','Timer','video')
  if(t.tool==='peak')return chip('調整尖峰','ChartColumn','peak')+(E.calculate(s).n<(t.guard?.fleet??1000)?chip('比較多一台','Layers','say','如果再加一台呢？'):'')
  if(t.trial||t.goal==='design')return designChips(t)
  if(t.tool==='layout')return ''
  if(t.ask){
    if(t.goal==='finance')return chip('輸入金額','Coins','finance')+chip('先看產能','Gauge','say','目前產能是多少？')
    if(t.ask.key==='c')return (s.kind!==E.kinds[1]?chip('我有平面圖','Map','image')+chip('影片計時','Play','video'):chip('填寫數值','Settings2','data'))+chip('還不知道','MessageSquare')
    return chip('填寫數值','Settings2','data')+chip('先跳過','MessageSquare')
  }
  if(E.calculate(s).c && E.calculate(s).max<s.v.q)return designChips(t)+chip('試算尖峰','ChartColumn','peak')
  const q=s.v.q===20?26:Math.max(1,Math.ceil((s.v.q||20)*1.25))
  const example=project().example&&s.kind===E.kinds[0]&&s.v.q===20&&s.v.c===150&&s.v.n===1
  return chip('如果 '+q+' '+E.unit(s)+'呢？','SlidersHorizontal')+
    (example?chip('26 趟，不加車呢？','Target','shortReply','如果變成 26 趟呢？但老闆不想買新車。')+chip('試跑 3D 範例','Play','demoMotion'):s.plan?.scale?chip('3D 動線模擬','Play','motion'):'')+
    chip('日搬運設計','Truck','daily')+chip('看圖設計','ImagePlus','visual')+chip('自主探索','GitBranch','explore')+chip('主動設計','Sparkles','plan')+
    (s.kind===E.kinds[1]?(t.guard?.fleet==null?chip('如果用兩台呢？','Combine'):chip('案件記憶','Bookmark','memory')):s.blocked?chip('查看平面圖','Map'):chip('中間走道不能走','Route'))+
    (project().variants?.length?chip('比較方案','GitBranch','variants'):chip('試算回收期','Calculator','finance'))
}
function welcome(){
  return `<div class="welcome"><div class="welcome-logo">${logo}</div><h1>想改善哪一段作業？</h1><p>直接描述現場，先從你知道的條件開始。</p>
    <div class="examples">${E.examples.map(([n,m],i)=>`<button data-act="seed" data-p="${i}">${icon(['Warehouse','Settings2','Truck'][i],24)}<b>${n}</b><span>${m}</span></button>`).join('')}</div>
    <div class="dayStart">${action('shortReply','每天搬 500 箱，怎麼配車？','Truck','outline','這個工廠每天要搬 500 箱。')}${action('visual','從照片或平面圖開始','ImagePlus','outline')}${action('demoMotion','試跑 3D 範例','Play','outline')}</div></div>`
}
function render() {
  const p=project(), t=latest()
  const mem=M.recall(p)
  if(t){t.guard=M.scope(mem.rules,t);if(t.daily)D.refresh(t);else if(t.explore)X.refresh(t);else R.refresh(t)}
  $('#memBtn i').hidden=!Object.keys(mem.active).length
  $('#name').textContent=p.title;$('#sample').hidden=!p.example
  document.title=p.title+' · Freeform'
  listProjects()
  $('[data-act="undo"]').disabled=p.cursor<0
  $('[data-act="redo"]').disabled=p.cursor>=p.turns.length-1
  $('#thread').innerHTML=t?p.turns.slice(0,p.cursor+1).map((x,i)=>assistant(x,i===p.cursor)).join(''):welcome()
  $('#suggest').innerHTML=suggestions(t)
  $('#stream').classList.toggle('empty',!t)
  const stream=$('#stream')
  requestAnimationFrame(()=>{
    const last=$('.exchange:last-child')
    if(last)stream.scrollTop=last.getBoundingClientRect().top-stream.getBoundingClientRect().top+stream.scrollTop-18
    else stream.scrollTop=0
  })
}
function updateScenario(el){
  if(busy)cancelAI(true)
  const t=latest(),k=el.dataset.field, val=el.value===''?null:Number(el.value)
  if(val!==null&&!E.valid(k,val)){el.setCustomValidity('請填寫有效數值');return}
  el.setCustomValidity('')
  t.trial=E.patch(t.trial,{[k]:val},'試算採用');if(val!=null)t.trial.src[k]='情境假設'
  const a=t.trial
  const output=el.parentElement.querySelector('output')
  if(output)output.textContent=E.fmt(val)+' '+E.label(a,k)[1]
  ;[t.lead,t.detail]=E.describe(a,t.goal)
  t.lastField=k
  if(t.guard?.fleet!=null&&t.detail.includes('按整'))t.detail='依目前限制尋找可行工時。'
  if(t.aiEvidence)delete t.aiEvidence
  t.ask=E.question(a,t.goal)
  R.refresh(t)
  if((t.aiModel&&t.note)||t.note?.includes('＝')||t.note?.startsWith('只試算')){
    t.note='已調整試算，草稿沒有變動。'
    $('.latest .note').textContent=t.note
  }
  $('.latest .lead').textContent=t.lead;$('.latest .detail').textContent=t.detail
  $('.latest .inquiry').innerHTML=askLine(t.ask)
  $('#suggest').innerHTML=suggestions(t)
  $('#advice').innerHTML=advice(t)
  $('#live .actions').outerHTML=trialButtons()
  $('#comparison').innerHTML=(t.goal==='finance'?'':compactCompare(t))+scenarioHead(t.s,a,t.goal)
  $('.latest .facts').outerHTML=facts(a,t)
  trialDirty=true
}
function resizeInput(){
  input.style.height='auto';input.style.height=Math.min(input.scrollHeight,144)+'px'
  $('#send').disabled=busy||!input.value.trim()
}
function send(text){
  const msg=text.trim();if(!msg)return
  const invalid=all('#live [data-field]').find(el=>!el.checkValidity())
  if(invalid&&!/保留原案|取消試算/.test(msg)){invalid.reportValidity();return}
  if(/^(?:看|開啟|顯示|查看)?(?:立體草圖|3D 草圖|3D 佈局|3D 配置|3D|立體配置圖)[？?]?$/i.test(msg))return spaceDialog()
  if(/^(?:挑選方案|最佳方案|推薦方案|優化方案|方案排序|自動最佳化)$/.test(msg)&&project().variants?.length)return rankDialog()
  if(/^(?:上傳(?:現場|搬運)?影片|影片計時|分析影片|我有影片)[？?]?$/.test(msg))return videoDialog()
  if(/^(?:試算尖峰|尖峰模擬|尖峰回放|看看尖峰|模擬排隊)[？?]?$/.test(msg))return peakDialog()
  if(/^(?:比較方案|查看方案|方案比較)$/.test(msg))return variants()
  if(/^(?:另存方案|儲存方案)$/.test(msg))return bookmark()
  const res=E.respond(latest(),msg)
  if(res.command==='moveStation')return moveFromText(msg,res.param)
  if(res.command)return act(res.command)
  if(state().plan?.zones&&['map','layout'].includes(res.tool)&&(res.s.route!==base().route||res.trial&&res.trial.route!==state().route)){
    const revived=L.resume(project())
    if(revived&&revived.scene.image===state().plan.image){
      const corrected=L.command(revived,msg)
      if(corrected&&!corrected.command)return record(corrected)
    }
    return toast('這張圖有設備標註，請回到看圖設計選擇路線或標出禁行區。')
  }
  if(res.tool==='layout'&&res.s.blocked&&!res.s.plan?.image&&!res.trial&&res.s.route==='繞行待選')res.s.plan=null
  if(res.s.plan?.image&&res.s.route!==base().route&&!res.trial&&res.s.route!=='自訂路線'){
    const p=E.clone(res.s.plan)
    if(res.tool!=='layout'){
      const a=p.points[0],b=p.points.at(-1),via=p.height*(res.s.route==='上側通道'?.12:.88)
      p.points=res.s.route==='中央通道'?[a,b]:[a,[a[0],via],[b[0],via],b]
      res.tool='map';res.note+='請在底圖上核對新路線。'
    }
    res.s.plan=p
  }
  if(res.s.route!==base().route&&!res.trial&&!res.s.plan?.image&&res.s.route!=='自訂路線')res.s.plan=null
  if(!res.trial&&!res.s.plan&&['上側通道','下側通道'].includes(res.s.route))res.s.plan=P.fresh(res.s.route)
  record(res,msg)
}
const AI=globalThis.FreeformAI
const mode=$('#mode')
let assist=false,busy=false,withHistory=true,provider=null,aiTicket=null,aiImage='',aiImageHeight=0,aiGeneration=0
const errorText={
  cli_missing:'未找到 Codex CLI，請在這台電腦安裝後重啟。',cli_login:'請先在本機執行 codex login。',
  cli_readonly:'Codex CLI 缺少可寫入的暫存目錄，請檢查本機登入環境。',
  cli_failed:'Codex CLI 未完成推論。請確認版本、登入狀態與模型權限。',
  unavailable:'連不到模型服務。',unconfigured:'網站尚未設定模型金鑰。',login:'請先登入再開啟 AI。',restricted:'這個帳號未開放 AI。',
  forbidden:'請回到原網站，重新開啟 AI。',invalid_message:'請確認訊息為 1 到 2,000 個字。',invalid_image:'請重新選取圖片。',
  image_consent:'請重新確認是否附圖。',refused:'模型無法處理這項要求。',incomplete:'模型回覆不完整。',
  rate_limit:'連線次數過多或 API 額度不足。',timeout:'等待模型逾時。',too_large:'圖片或訊息太大。',
  invalid_response:'無法核對模型提供的欄位。',provider_auth:'模型金鑰無效或缺少存取權。',provider_config:'請檢查模型名稱與輸出格式設定。'
}
function aiMessage(e){
  if(e?.name==='TimeoutError')return errorText.timeout
  return Object.hasOwn(errorText,e?.message)?errorText[e.message]:errorText.unavailable
}
function paintMode(){
  mode.classList.toggle('connected',assist)
  mode.innerHTML=icon('Sparkles',15)+(busy?'AI 處理中':assist?'AI 已開啟':'連接 AI')
  mode.setAttribute('aria-label',assist?'AI 對話設定':'連接 AI')
  mode.title=assist?provider.model+' · 僅此案件':'目前使用本機解析'
  $('#compose').setAttribute('aria-busy',String(busy))
  $('#waiting').hidden=!busy
  $('#attachAI').hidden=!assist||!provider?.vision||busy
  $('#pendingImage').hidden=!aiImage||busy
  if(aiImage)$('#imageThumb').src=aiImage;else $('#imageThumb').removeAttribute('src')
  input.readOnly=busy
  $('#storeNote').textContent=assist?'AI 對話已開啟':'資料留在此瀏覽器'
  $('#message').placeholder=assist?'問 AI、補充現場條件，或接著試算…':'描述需求、調整條件，或問「如果…」'
  resizeInput()
}
function cancelAI(restore=false){
  const ticket=aiTicket
  aiTicket=null
  if(ticket){
    ticket.finish?.()
    ticket.controller.abort()
    if(restore&&ticket.selected===project()&&!input.value){input.value=ticket.text;aiImage=ticket.image}
  }
  busy=false
  paintMode()
}
function resetAI(){
  aiGeneration++;assist=false;aiImage='';provider=null
  cancelAI()
}
function beginProgress(ticket){
  const stream=$('#stream'),thread=$('#thread')
  const stateAtSend=E.calculate(state())
  const a=stateAtSend
  const context=a.q&&a.c?`沿用${latest()?.trial?'試算':'草稿'} · 每小時 ${E.fmt(a.q)} ${E.unit(state())} · 每${E.unit(state())} ${E.fmt(a.c)} 秒`:'沿用這一案的條件'
  const node=document.createElement('article')
  node.className='exchange';node.id='inFlight'
  node.innerHTML=`<div class="user">${esc(ticket.text)}</div>
    <div class="assistant"><div class="avatar">${logo}</div><div class="answer">
    <div class="identity">Freeform <span>${ticket.image?'AI 看圖':'AI 對話'}</span></div>
    <div class="progressLine"><b id="stageName"></b><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></div>
    <div class="muted">${context}</div></div></div>`
  const welcome=thread.querySelector('.welcome')
  if(welcome)welcome.hidden=true
  thread.append(node);stream.classList.remove('empty')
  $('#pendingText').textContent=provider.model
  $('#elapsed').textContent='0 秒'
  const stage=phase=>{
    if(aiTicket!==ticket)return
    const label=({sending:'正在送出需求',started:'CLI 已啟動',thinking:'模型處理中',checking:'核對回覆與數值',calculating:'正在本機試算'})[phase]
    $('#progressText').textContent=label
    node.querySelector('#stageName').textContent=label
  }
  stage(provider.cli?'sending':'thinking')
  const started=performance.now()
  const interval=setInterval(()=>{$('#elapsed').textContent=Math.floor((performance.now()-started)/1000)+' 秒'},1000)
  ticket.finish=()=>{
    clearInterval(interval)
    node.remove()
    if(welcome){welcome.hidden=false;stream.classList.toggle('empty',!latest())}
  }
  requestAnimationFrame(()=>{if(aiTicket===ticket)stream.scrollTop=stream.scrollHeight})
  return stage
}
async function callAI(data,controller,service=provider,onStage){
  const headers={'Content-Type':'application/json','X-Freeform-Opt-In':'yes'}
  if(service?.cli&&onStage)headers.Accept='application/x-ndjson'
  if(data.image)headers['X-Freeform-Image']='once'
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(service?.cli?80000:35000)])
  const response=await fetch('/api/assist',{method:'POST',headers,body:JSON.stringify(data),
    cache:'no-store',redirect:'error',signal})
  const body=await F.readResponse(response,onStage)
  return data.task==='layout'?V.parse(body):data.task==='daily'?D.response(body):AI.proposal(body,data.text,data.context)
}
function settings(info){
  const active=assist
  const title=active?'AI 對話設定':'開啟 AI 對話'
  const labels=[
    ['模型',info.model],['服務',info.origin],['適用範圍','目前案件，切換或重新整理後關閉']
  ]
  const imageNote=info.cli?'透過這台電腦登入的 Codex CLI 傳給雲端模型，會使用該帳號的額度。可選擇單次附圖。':info.vision?'可為單一訊息另選一張圖片。':'此服務只接收文字。'
  dialog(title,`<div class="aiOptions">
    <div class="statusCard">${labels.map(([k,v])=>`<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
    <p>明確的單項調整與尖峰追問可直接在瀏覽器試算。需要模型時，會送出當前訊息、草稿與試算數值、計算結果、設備類型、通道封閉狀態、尖峰條件、有效的設計限制和待補條件。探索中的方案數值、推薦代號、工時測試和已填的總投資金額也會送出。日搬運設計會送出本輪文字、箱量、重量、工時、有效限制、預算、單價與方案試算，不附歷史、圖片或案件名稱。記錄限制或備註的輪次會從歷史摘錄排除。你這次輸入的文字仍會隨請求送出。${imageNote}「看圖設計」僅送這一張圖與本次文字，圖片與標註會存入本機案件及 JSON。選「只問圖片」會附上目前案件資料，圖片不留在案件中。底圖、影片、案件名稱與其他案件不會自動送出。</p>
    <label class="historyOpt"><input type="checkbox" id="historyOpt" ${withHistory?'checked':''}>附上最近四輪的對話摘錄，可能包含先前的看圖說明</label>
    <details class="aiPreview"><summary>查看會送出的案件內容</summary><pre id="aiPacket"></pre></details>
    <p class="muted">模型只會提出試算，按「套用到草稿」才會改動。雲端用量依模型服務計費。「測試連線」只會傳送一句虛構需求，也會呼叫一次模型。</p>
    <div class="row wrap spaced"><button type="button" class="outline" id="probe">測試連線</button><span id="probeResult" role="status"></span></div>
    <div class="endrow">${active?action('stopAI','關閉 AI','','outline'):action('close','取消')}<button class="solid" id="optIn">${icon('Check',16)}${active?'儲存設定':'同意並開啟'}</button></div>
  </div>`)
  const history=$('#historyOpt'),toggle=$('#optIn'),probe=$('#probe'),notice=$('#probeResult')
  const preview=()=>{
    const context=AI.packet(project(),'',history.checked).context
    const view=latest()?.daily?{一般對話:context,日搬運設計:D.packet(latest(),'').context}:context
    $('#aiPacket').textContent=JSON.stringify(view,null,2)
  }
  history.onchange=preview;preview()
  toggle.onclick=()=>{
    withHistory=history.checked;assist=true;provider=info;paintMode();close()
    toast('已開啟 '+info.model+'。新條件會先進入試算。')
  }
  probe.onclick=async()=>{
    const controller=new AbortController()
    box.addEventListener('close',()=>controller.abort(),{once:true})
    probe.disabled=true;notice.textContent='正在測試…'
    try{
      const reply=await callAI({text:'討論自走車規劃，請簡述為什麼需要確認回程時間。'},controller,info)
      notice.textContent='連線成功 · '+reply.answer.slice(0,100)
    }catch(e){notice.textContent=aiMessage(e)}
    finally{probe.disabled=false}
  }
}
function modelDialog(){
  if(busy)return toast('AI 正在處理訊息，可先按「停止」。')
  if(assist)return settings(provider)
  const generation=++aiGeneration
  dialog('連接 AI','<p id="checkingAI" role="status">正在檢查服務設定…</p>')
  const checking=$('#checkingAI')
  ;(async()=>{
    let info={status:'offline'}
    if(/^https?:$/.test(location.protocol)){
      try{
        const r=await fetch('/api/ai/status',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000)})
        info=r.ok?await r.json():{status:'offline'}
      }catch{info={status:'unreachable'}}
    }
    if(!box.open||!checking.isConnected||generation!==aiGeneration)return
    if(info?.status==='ready'&&info.origin&&info.model)return settings(info)
    const reasons={
      offline:['此版本只提供本機試算','單檔或靜態網頁無法保管模型金鑰。請使用設有 AI 服務的網站，或在電腦上用 npm start 執行專案。'],
      unconfigured:['尚未設定模型服務','請由網站管理者在伺服器設定 OpenAI 金鑰。若在本機使用，也可依專案說明連接 Ollama。請勿將金鑰貼進對話。'],
      login:['登入後即可檢查使用權限','這個網站只讓獲授權的帳號使用付費模型。登入後回到這裡，再按一次「連接 AI」。'],
      restricted:['這個帳號尚未開通','付費模型只提供給網站管理者指定的帳號。'],
      unreachable:['暫時連不到 AI 服務','請稍後再試，或繼續在本機試算。']
    }
    const [title,detail]=Object.hasOwn(reasons,info?.status)?reasons[info.status]:reasons.unreachable
    dialog('連接 AI',`<div class="aiOptions"><div class="aiTitle">${icon('Cpu',22)}${title}</div>
      <p>${detail}</p><p class="muted">目前使用本機規則，沒有傳送案件內容。</p>
      <div class="endrow">${action('close','繼續本機試算','','outline')}${info?.status==='login'?'<a href="/signin-with-chatgpt?return_to=%2F" class="solid aiSignIn" target="_top">用 ChatGPT 登入</a>':action('model','重新檢查','','solid')}</div></div>`)
  })()
}
async function pickAIImage(file) {
  if(!file||!assist||busy||!provider.vision)return
  const gen=aiGeneration,selected=project()
  let image
  try{
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>16e6)throw Error()
    image=await createImageBitmap(file)
    if(!assist||gen!==aiGeneration||selected!==project()||busy)return
    const cv=document.createElement('canvas'),r=Math.min(1,1280/Math.max(image.width,image.height))
    cv.width=Math.max(1,Math.round(r*image.width));cv.height=Math.max(1,Math.round(r*image.height))
    const ctx=cv.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,cv.width,cv.height)
    ctx.drawImage(image,0,0,cv.width,cv.height)
    const jpeg=cv.toDataURL('image/jpeg',.80)
    if(jpeg.length>2400000)throw Error()
    attachDesign(jpeg,Math.round(800*cv.height/cv.width))
  }catch{toast('請選用 16 MB 以內的 JPG、PNG 或 WebP 圖片。')}
  finally{image?.close()}
}
async function submitMessage(text){
  if(busy)return
  const invalid=all('#live [data-field]').find(el=>!el.checkValidity())
  if(invalid&&!/保留原案|取消試算/.test(text)){input.value=text;resizeInput();invalid.reportValidity();return}
  if(!aiImage&&/^(?:回到看圖設計|重看這張圖|繼續看圖)[？?]?$/.test(text.trim())){
    const restored=L.resume(project())
    return restored?record(restored):visualDialog()
  }
  if(!aiImage&&/^(?:看圖設計|上傳平面圖|辨識設備|看圖規劃)[？?]?$/.test(text.trim()))return visualDialog()
  if(!aiImage&&/^(?:試試|載入|開啟)?(?:範例平面圖|看圖範例|平面圖範例)[？?]?$/.test(text.trim()))return sampleScene()
  const playback=!aiImage&&Playback.intent(text,!!latest()?.motion)
  if(playback)return motionDialog(playback)
  const local=F.local(latest(),text,{ai:assist&&!!provider,image:!!aiImage,variants:project().variants,project:project()})
  if(local?.command==='annotate')return markDialog(latest().scene.view==='plan'?'scale':'box')
  if(local?.command==='memory')return memoryDialog()
  if(local?.command)return send(text)
  const daily=assist&&provider&&D.wantsAI(latest(),local)?D.finish(project(),local):null
  if(local&&!daily)return record(local,text)
  if(!daily&&(!assist||!provider||!aiImage&&AI.localAction(text)))return send(text)
  const selected=project(),last=latest(),snapshot=JSON.stringify(state())
  const ticket={text,selected,image:aiImage,height:aiImageHeight,layout:!!aiImage&&$('#imageTask').value==='layout',controller:new AbortController()}
  if(ticket.layout&&(ticket.height<80||ticket.height>3200)){input.value=text;resizeInput();return toast('圖片比例過長，請裁切或選「只問圖片」。')}
  const current=()=>aiTicket===ticket&&assist&&project()===selected&&latest()===last&&JSON.stringify(state())===snapshot
  aiTicket=ticket;busy=true;aiImage=''
  paintMode()
  const stage=beginProgress(ticket)
  try{
    const data=ticket.layout?{text,task:'layout'}:daily?D.packet(daily,text):AI.packet(selected,text,withHistory)
    if(ticket.image)data.image=ticket.image
    const result=await callAI(data,ticket.controller,provider,stage)
    if(!current())return
    stage('calculating')
    let turn
    if(ticket.layout){
      const id=crypto.randomUUID(),scene=L.create(result,id,ticket.height,'ai')
      turn=L.turn(last,text,scene)
      turn.aiModel=provider.model;turn.aiImage=true
      selected.images[id]=ticket.image
    }else if(daily)turn=D.withAdvice(daily,result,provider.model)
    else turn=F.afterAI(last,text,result,provider.model,!!ticket.image,selected.variants)
    ticket.finish()
    aiTicket=null;busy=false;paintMode();record(turn,text)
  }catch(e){
    if(current()){
      cancelAI(true)
      toast(aiMessage(e)+' 草稿未變動，可重送或關閉 AI。')
    }
  }finally{
    if(aiTicket===ticket){cancelAI(true);toast('條件已變更，已略過這次回覆。')}
  }
}
function dialog(title,html,wide=''){
  stopMotion();stopMotion=()=>{}
  box.className=wide
  box.innerHTML=`<header><h2 id="modalTitle">${esc(title)}</h2><div class="grow"></div><button data-act="close" class="icon" aria-label="關閉">${icon('X',20)}</button></header><div class="modal-body">${html}</div>`
  if(!box.open)box.showModal()
}
function close(){stopMotion();stopVideo();if(box.open)box.close();editor=null}
function buttons(label='儲存草稿'){
  return `<div class="endrow">${action('close','取消','','plain')}<button class="solid" type="submit">${icon('Check')}${label}</button></div>`
}
function dataDialog(finance=false){
  const s=state()
  const provisional=!!(finance||latest()?.trial)
  const group=(title,keys)=>`<h3>${title}</h3>${keys.map(k=>numeric(s,k,s.v[k],!provisional)).join('')}`
  const controls=`<label class="pick">應用類型<select id="kind"><option value="">待確認</option>${E.kinds.map(x=>`<option ${x===s.kind?'selected':''}>${x}</option>`).join('')}</select></label>
    ${group('需求與節拍',['q','n','c','reserve'])}
    <p class="muted">完整實測時間優先。若變更距離、速度或裝卸，會停用舊實測時間。</p>
    ${group('移動與停站',['dist','speed','load','wait'])}
    ${group('負載與取放',['kg','reach'])}`
  dialog(finance?'試算回收期':latest()?.trial?'編輯試算條件':'案件資料',`<form id="fields">
    ${finance?'<p>請輸入同一幣別的總額。每月淨節省需先扣除維護、電力等費用。</p>':controls}
    ${group('投資效益',['cost','save'])}
    ${buttons(finance||latest()?.trial?'更新試算':'更新草稿')}</form>`)
  for(const sel of all('[data-src]'))if(!E.sources.includes(s.src[sel.dataset.src]))sel.value='你提供'
  $('#fields').onsubmit=e=>{
    e.preventDefault()
    const values={},src={}
    for(const el of all('#fields [data-field]')){
      const k=el.dataset.field,x=el.value===''?null:Number(el.value)
      src[k]=$('[data-src="'+k+'"]')?.value||s.src[k]
      if(x!==(s.v[k]??null)||(x!==null&&src[k]!==s.src[k]))values[k]=x
    }
    const changed=$('#kind')?.value??s.kind
    const isTrial=!!(finance||latest()?.trial)
    const next=E.patch(s,values,isTrial?'試算採用':src,{kind:changed})
    if(!changed)next.kind=''
    if(isTrial)for(const k of Object.keys(values))if(next.v[k]!=null)next.src[k]='情境假設'
    const goal=finance?'finance':'capacity'
    close()
    record(E.makeTurn(isTrial?base():next,finance?'試算投資回收期':'更新案件資料',{trial:isTrial?next:null,goal,tool:isTrial?'scenario':'',note:!next.v.c&&s.v.c?'已停用舊實測時間。':''}))
  }
}

let stopMotion=()=>{}
function motionDialog({demo=false,patch={},index=null,fresh=false}={}){
  const p=project(),t=latest()
  if(busy)return toast('請等這次回覆完成，或先停止回覆。')
  const prior=index==null?(!fresh&&!demo?t?.motion:null):p.turns[index]?.motion
  const spec=prior||Playback.prepare(t,demo)
  if(spec.error){
    const links={markScene:'標註與定比例',image:'加入平面圖',map:'編輯 2D 佈局'}
    return dialog('3D 動線模擬',`<p>${esc(spec.error)}</p><div class="endrow">
      ${action('demoMotion','試跑範例倉庫','Play','outline')}
      ${spec.next?action(spec.next,links[spec.next],'Map','solid'):''}</div>`)
  }
  const old=index!=null&&index!==p.cursor
  const origin=spec.source==='demo'?'範例倉庫':spec.source==='scene'?'看圖設計'+(t?.scene?.source==='sample'?' · 範例圖':''):(t?.trial?'試算佈局':'案件佈局')
  const refs=state().v
  const imported=[refs.n!=null?'車數':'',refs.speed!=null?'車速':'',refs.load!=null?'裝卸合計':'',refs.wait!=null?'等待':''].filter(Boolean)
  const context=prior?'已載入當時的參數與限制。':(imported.length?'帶入'+imported.join('、')+'。':'')+'其餘參數為假設。'
  const edit=old||prior||spec.source==='demo'?'':spec.source==='scene'?action('markScene','修改標註','Map','outline'):action('map','編輯路線','Route','outline')
  const save=old?null:(values,msg)=>{
    const plan=values.source==='demo'?'範例倉庫':values.source==='scene'?'看圖設計':'案件佈局'
    const name=plan+' · '+values.settings.vehicles+' 台車，半徑 '+E.fmt(values.settings.radius,3)+' m'
    const turn=E.makeTurn(base(),name,{tool:'motion',motion:values,trial:t?.trial||null,ask:null,
      lead:msg.lead,detail:msg.detail+' '+msg.alternatives,note:(values.source==='demo'?'獨立範例':'圖面模擬')+' · 未改草稿與原工時'})
    close();record(turn)
  }
  stopMotion=Playback.open(spec,{dialog,icon,save,context,image:p.images[spec.plan?.image],patch,edit,esc,
    origin:prior?('重播 · '+(prior.source==='plan'?'歷史佈局':origin)):origin})
}
function spaceDialog(){
  const s=state()
  if(s.kind===E.kinds[1])return toast('立體草圖適用於有搬運動線的案件。')
  if(s.route==='繞行待選')return toast('請先選擇一條繞行路線。')
  const p=s.plan||P.fresh(s.route)
  dialog('立體草圖',`<p class="muted">高度和設備外形僅供示意。定比例後可進入動線模擬，試算轉彎與通道等待。</p>
    <div id="space"></div><div class="pair peak-inputs">
      <label class="stack">旋轉視角<input type="range" id="yaw" min="-180" max="180" value="-25"></label>
      <label class="stack">俯視角度<input type="range" id="pitch" min="22" max="85" value="41"></label>
    </div>
    <p>${p.scale?'單程 '+E.fmt(P.measured(p))+' 公尺。可以說「把 B 站往左移 2 公尺」試排。':'先在平面圖定比例，之後就能用對話移動 A、B 站。'}</p>
    <div class="endrow">${action('close','關閉','','outline')}${action('map','編輯平面圖','Route','outline')}${action('motion','3D 動線模擬','Play','solid','fresh')}</div>`,'large')
  const draw=()=>$('#space').innerHTML=P.space(p,project().images,s.blocked,+$('#yaw').value,+$('#pitch').value)
  $('#yaw').oninput=$('#pitch').oninput=draw
  draw()
}
function moveFromText(msg,move){
  const s=state()
  const hold=detail=>record(E.makeTurn(base(),msg,{trial:latest()?.trial||null,lead:'位置暫時不變。',detail,ask:null,tool:s.kind===E.kinds[1]?'':'map'}))
  try{
    if(!move||s.kind===E.kinds[1])return hold('請指定搬運站點和移動量，例如「把 B 站往左移 2 公尺」。')
    if(s.route==='繞行待選')return hold('請先選擇繞行路線。')
    const plan=P.moveStation(s.plan,move.station,move.direction,move.meters,s.blocked)
    const dist=P.measured(plan)
    if(!E.valid('dist',dist))return hold('路徑長度超出可用範圍。')
    const next=E.patch(s,{dist},'圖面量測',{plan,route:'自訂路線',invalidate:true})
    const note=move.station+' 站向'+move.direction+'移 '+E.fmt(move.meters)+' 公尺，單程變為 '+E.fmt(dist)+' 公尺。舊路線的工時已停用。'
    record(E.makeTurn(base(),msg,{trial:next,tool:'space',note}))
  }catch(e){hold(e.message)}
}
function planDialog(initial=null){
  const s=state()
  editor=initial||E.clone(s.plan||P.fresh(s.route==='繞行待選'?'上側通道':s.route))
  planStart=JSON.stringify(s.plan||P.fresh(s.route))
  let mode='drag', dragging=null, undo=[]
  const remember=()=>{undo.push(E.clone(editor));if(undo.length>40)undo.shift()}
  dialog('編輯 2D 佈局',`<div class="row wrap maptools">
    ${[['drag','移動','Move'],['add','加轉折','Plus'],['del','刪轉折','Trash2'],['scale','定比例','Ruler'],['pin','意見針','MapPin']].map(([m,l,i])=>`<button type="button" class="mapmode" data-mode="${m}">${icon(i,16)}${l}</button>`).join('')}
    ${action('image','底圖','ImagePlus','plain')}
    <button type="button" class="icon" id="mapUndo" aria-label="復原圖面編輯">${icon('Undo2')}</button>
   </div>
   <p class="muted" id="instructions"></p>
   <div id="canvas"></div>
   <div class="row wrap distance"><span id="measure"></span><div class="grow"></div><span id="mark"></span></div>
   <div class="row wrap" id="scaleBar" hidden><label>兩點實長（公尺）<input id="meters" type="number" inputmode="decimal" step="any" min="0.01" placeholder="實長"></label><button class="outline" id="useScale">確認比例</button></div>
   <div id="notes"></div>
   <p class="muted">圖面只量路徑中心線，未檢查車寬、設備間距或轉彎半徑。改動動線後會重新估算。</p>
   <div class="endrow">${action('close','取消','','plain')}<button class="solid" id="applyPlan">${icon('Check')}套用佈局</button></div>`,'large')
  const canvas=$('#canvas')
  function redraw(){
    if(!editor)return
    canvas.innerHTML=P.draw(editor,project().images,s.blocked,true)
    const m=P.measured(editor)
    $('#measure').textContent=m!=null?'單程 '+E.fmt(m)+' m':'未定比例'
    $('#mark').textContent=editor.points.length+' 個路徑點'
    $('#mapUndo').disabled=!undo.length
    for(const b of all('[data-mode]'))b.classList.toggle('active',b.dataset.mode===mode)
    $('#instructions').textContent=({drag:'拖曳 A、B 站點或中間的轉折點。',scale:editor.ref.length===1?'再點第二點，輸入兩點間的實際距離。':'點選圖上已知距離的兩個端點。',add:'點一下圖面，將轉折加到最近的線段。',del:'點要移除的轉折點。起點與終點會保留。',pin:'點選要留意見的位置，再填寫下方備註。'})[mode]
    $('#scaleBar').hidden=mode!=='scale'||editor.ref.length!==2
    $('#notes').innerHTML=editor.pins.map((pin,i)=>`<label class="row">${i+1}<input data-pin="${i}" maxlength="160" placeholder="輸入現場備註" value="${esc(pin.text)}"><button class="icon" aria-label="移除意見針" data-delete-pin="${i}">${icon('X')}</button></label>`).join('')
  }
  function xy(e){
    const svg=canvas.querySelector('svg'), pt=svg.createSVGPoint()
    pt.x=e.clientX;pt.y=e.clientY
    const pos=pt.matrixTransform(svg.getScreenCTM().inverse())
    return [Math.max(0,Math.min(800,Math.round(pos.x))),Math.max(0,Math.min(editor.height,Math.round(pos.y)))]
  }
  function nearest(pt,a,b){
    const dx=b[0]-a[0],dy=b[1]-a[1]
    const t=Math.max(0,Math.min(1,((pt[0]-a[0])*dx+(pt[1]-a[1])*dy)/(dx*dx+dy*dy||1)))
    return P.distance(pt,[a[0]+t*dx,a[1]+t*dy])
  }
  for(const b of all('[data-mode]'))b.onclick=()=>{
    if(mode==='scale'&&editor.ref.length&&!editor.scale){editor.ref=[];editor.scale=null}
    mode=b.dataset.mode;redraw()
  }
  $('#mapUndo').onclick=()=>{if(undo.length){editor=undo.pop();redraw()}}
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    e.preventDefault()
    const pt=xy(e), points=editor.points, idx=Number(e.target.closest('[data-point]')?.dataset.point)
    if(mode==='drag'&&idx>=0){
      remember();dragging=idx;canvas.setPointerCapture(e.pointerId)
    }else if(mode==='add'&&points.length<40){
      remember()
      const ranks=points.slice(1).map((b,i)=>nearest(pt,points[i],b))
      points.splice(1+ranks.indexOf(Math.min(...ranks)),0,pt)
    }else if(mode==='del'&&idx>0&&idx<points.length-1){
      remember();points.splice(idx,1)
    }else if(mode==='scale'){
      remember()
      if(editor.ref.length===2){editor.ref=[];$('#meters').value=''}
      editor.scale=null;editor.ref.push(pt)
    }else if(mode==='pin'&&editor.pins.length<30){
      remember();editor.pins.push({xy:pt,text:''})
    }
    redraw()
    if(mode==='pin')all('[data-pin]').at(-1)?.focus()
  }
  canvas.onpointermove=e=>{
    if(dragging==null||!e.isPrimary)return
    editor.points[dragging]=xy(e);redraw()
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>dragging=null
  $('#notes').oninput=e=>{if(e.target.matches('[data-pin]'))editor.pins[e.target.dataset.pin].text=e.target.value}
  $('#notes').onclick=e=>{const b=e.target.closest('[data-delete-pin]');if(b){remember();editor.pins.splice(+b.dataset.deletePin,1);redraw()}}
  $('#useScale').onclick=()=>{
    const meters=Number($('#meters').value),d=P.distance(...editor.ref)
    if(d<=1||!Number.isFinite(meters)||meters<=0)return toast('請選兩個不同位置並輸入正的實長。')
    remember();editor.scale=meters/d;mode='drag';redraw()
  }
  $('#applyPlan').onclick=()=>{
    if(editor.ref.length&&!editor.scale)return toast('請先完成兩點定比例，或復原標記。')
    if(!P.check(editor)||P.length(editor.points)<1)return toast('請確認起終點和路線長度。')
    if((s.blocked||editor.zones)&&P.blocked(editor))return toast('路徑穿越已標註區域，請增加轉折繞開。')
    const m=P.measured(editor)
    if(m!=null&&!E.valid('dist',m))return toast('量測距離超出範圍，請重新標定。')
    const old=JSON.parse(planStart)
    const changed=['image','points','scale'].some(k=>JSON.stringify(old[k])!==JSON.stringify(editor[k]))
    const next=E.patch(s,changed&&m!=null?{dist:m}:{},'圖面量測',{kind:s.kind||'',plan:editor,route:changed?'自訂路線':s.route,invalidate:changed})
    const trial=!!latest()?.trial
    close()
    record(E.makeTurn(trial?base():next,'套用編輯後的平面圖',{trial:trial?next:null,tool:'map',note:changed?'路徑已更新，舊實測時間不再沿用。':'已儲存圖面。'}))
  }
  redraw()
}
function visualDialog(){
  const connected=assist&&provider?.vision
  const last=project().turns.slice(0,project().cursor+1).findLastIndex(t=>t.scene)
  dialog('看圖設計',`<div class="visualIntro">
    <p>用平面圖標出設備與停靠點，比較繞行方向。現場照片可用來核對設備與配置。</p>
    ${last>=0?action('resumeScene','繼續上次的標註','Map','outline',last):''}
    <button class="sceneSample" data-act="sampleScene">${V.sample()}<span>${icon('Sparkles')}試用範例平面圖 ${icon('ChevronRight')}</span></button>
    <div class="row wrap">${action('image','選本機圖片','Paperclip','outline')}
      ${connected?action('pickAI','AI 附圖','Sparkles','solid'):action('model','連接 AI','Sparkles','outline')}</div>
    <p class="muted">本機可找出平面圖上的實心色塊。辨識設備名稱與照片配置建議需連接支援看圖的模型，並明確選擇 AI 附圖。</p></div>`)
}
function attachDesign(jpeg,height){
  if(!assist||!provider?.vision||busy)return
  aiImage=jpeg;aiImageHeight=height
  $('#imageTask').value='layout'
  paintMode();input.focus()
  if(!input.value){input.value='請標出設備，建議取放位置與搬運動線。';resizeInput()}
}
function sceneChips(s){
  if(s.view!=='plan')return chip('補標設備','SquarePen','markScene','box')+chip('加入平面圖','Map','image')
  const rows=L.solve(s).rows
  const demo=s.source==='sample'&&!s.scale
  return (demo?chip('用圖上 10 m 定比例','Ruler','shortReply','用圖上 10 m 定比例'):'')+
    chip('標註與定比例','SquarePen','markScene')+
    (rows.length?chip('試算路線','Route','stageScene'):'')+
    (s.scale&&rows.length?chip('3D 動線模擬','Play','motion'):'')+
    s.avoid.map(side=>chip('恢復'+side,'Undo2','shortReply')).join('')
}
function sceneSvg(s,result,editing=false,pending=null){
  const {height:h}=s,src=project().images[s.image]
  const poly=(pts,color,width,dash='')=>`<polyline points="${pts.map(p=>p.join(',')).join(' ')}" stroke="${color}" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="${width}" stroke-dasharray="${dash}"/>`
  const dot=([x,y],label,fill)=>`<circle cx="${x}" cy="${y}" r="${label?19:8}" fill="${fill}" stroke="white" stroke-width="3"/><text x="${x}" y="${y+7}" text-anchor="middle" font-size="21" font-weight="bold" fill="white">${label}</text>`
  const paths=result.rows.filter(r=>r!==result.selected).map(r=>poly(r.points,'#526da3',4,'10 7')).join('')
  const line=result.selected?.points,marks=s.docks.map(o=>dot(L.position(s,o.station),o.station,'#087458')).join('')
  const ruler=s.ref.length?poly(s.ref,'#9e6009',4)+s.ref.map(p=>dot(p,'','#9e6009')).join(''):''
  return `<svg class="sceneMap ${editing?'markable':''}" role="img" aria-label="設備標註與候選動線" viewBox="0 0 800 ${h}">
    <image href="${src}" width="800" height="${h}"/>${P.boxes(L.zones(s))}${paths}
    ${line?poly(line,'white',11)+poly(line,'#03805f',6):''}${marks}${ruler}${pending?dot(pending,'','#c46520'):''}</svg>`
}
function sceneCard(t){
  const s=t.scene,r=L.solve(s),plan=s.view==='plan',selected=r.selected
  const label=s.source==='ai'?'AI 標註':s.source==='sample'?'範例 · 本機辨識':'本機標註'
  const options=r.rows.map(row=>{
    const metric=row.meters==null?'未定比例':E.fmt(row.meters)+' m'
    const speed=currentOf(t).v.speed
    const travel=speed&&row.meters!=null?' · 來回行駛 '+E.fmt(2*row.meters/speed,1)+' 秒':''
    return `<button data-act="sceneRoute" data-p="${row.side}" aria-pressed="${row===selected}">
      <b>${row.side}${row===r.best&&r.rows.length>1?' · 較短':''}</b>
      <span>${metric} · ${row.turns} 轉折${travel}</span></button>`
  }).join('')
  const list=s.objects.map((o,i)=>`<button data-act="sceneItem" data-p="${i}" title="編輯 ${i+1} 號標註"><b>${i+1}</b>${esc(o.label)}${o.confidence==='uncertain'?' ?':''}${icon('Pencil',13)}</button>`).join('')
  return `<section class="toolcard sceneCard" aria-label="看圖設計">
    <div class="toolhead">${icon('Map')}<b>看圖設計</b><span>${label} · 待核對</span></div>
    ${sceneSvg(s,r)}
    ${options?`<div class="sceneOptions">${options}</div>`:''}
    ${s.avoid.length?`<p class="sceneClosed">已排除 ${s.avoid.join('、')}</p>`:''}
    <div class="sceneTags">${list}</div>
    <div class="sceneActions">${action('markScene',plan?'標註與定比例':'補標設備','SquarePen','outline',plan?'':'box')}
      ${selected?action('stageScene','試算路線','Route','solid'):!plan?action('image','加入平面圖','Map','solid'):''}</div>
    ${s.observation?`<details class="sceneNote" ${!plan?'open':''}><summary>${s.source==='ai'?'初次看圖建議':'辨識依據'}</summary><p>${esc(s.observation)}</p></details>`:''}
    <small>${plan?'綠線為選定路徑，虛線為其他候選。僅避開已標註的框，未核對淨寬、轉彎或現場安全。':'透視與遮擋會影響位置判讀，照片不換算距離。'} 點編號修正名稱，或說「2 號是貨架」。</small>
  </section>`
}
function editObject(index){
  const t=latest(),o=t?.scene?.objects[index]
  if(!o)return
  dialog('編輯 '+(index+1)+' 號標註',`<form id="objectForm"><label class="stack">名稱<input id="objectLabel" value="${esc(o.label)}" maxlength="40" required></label>
    <p class="muted spaced">設備框在規劃時都視為無法穿越的區域。若是錯誤標註，可移除後重畫。</p>
    ${t.scene.view==='plan'?`<div class="row wrap spaced"><label>停靠點 <select id="assignTo"><option value="A">取貨 A</option><option value="B">交貨 B</option></select></label>
      <select id="assignSide" aria-label="設備側邊">${['右','左','上','下'].map(side=>`<option value="${side}">${side}側</option>`).join('')}</select>
      <button type="button" id="assignDock" class="outline">移到這裡</button></div>`:''}
    <div class="endrow"><button type="button" id="removeObject" class="danger">移除圖框</button><div class="grow"></div>
    ${action('close','取消','','outline')}<button class="solid" type="submit">儲存名稱</button></div></form>`)
  const apply=(a,msg)=>{
    if(t!==latest())return close()
    const next=L.change(t,msg,{index,...a})
    if(next.note)return toast(next.note)
    close();record(next)
  }
  $('#objectForm').onsubmit=e=>{
    e.preventDefault()
    const label=$('#objectLabel').value.trim()
    if(!label)return toast('請填寫標註名稱。')
    apply({type:'rename',label},(index+1)+' 號改成'+label)
  }
  $('#removeObject').onclick=()=>apply({type:'remove'},'移除 '+(index+1)+' 號框')
  if($('#assignDock'))$('#assignDock').onclick=()=>{
    const station=$('#assignTo').value,side=$('#assignSide').value
    apply({type:'assign',station,side},station+' 站放在 '+(index+1)+' 號'+side+'側')
  }
}
function markDialog(initial=''){
  const t=latest()
  if(!t?.scene)return
  let s=E.clone(t.scene),pending=null,mode=initial||(s.docks.length===2?'scale':!L.position(s,'A')?'A':'B')
  const steps=[]
  const modes=s.view==='plan'?[['A','取貨 A'],['B','交貨 B'],['box','加禁行區'],['scale','定比例']]:[['box','補標設備']]
  dialog('標註圖面',`<div class="sceneTools row wrap">${modes.map(([k,v])=>`<button class="outline" data-mark="${k}">${v}</button>`).join('')}
    <button id="undoMark" class="icon" aria-label="復原標註">${icon('Undo2')}</button></div>
    <p id="markTip" class="muted"></p><div id="markCanvas"></div>
    <div id="markScale" class="row wrap spaced"><label>實長（公尺） <input id="markMeters" type="number" min=".01" max="100000" step="any" inputmode="decimal" placeholder="量測值"></label></div>
    <div class="endrow">${action('close','取消','','plain')}<button id="saveMarks" class="solid">更新標註與動線</button></div>`,'large')
  const cv=$('#markCanvas')
  function draw(){
    cv.innerHTML=sceneSvg(s,L.solve(s),true,pending)
    $('#undoMark').disabled=!steps.length&&!pending
    $('#markScale').hidden=mode!=='scale'
    $('#markTip').textContent=mode==='scale'?(pending?'點第二點，依輸入的實長定比例。':s.scale?'已標定，可更新或重新選第一點。':'輸入實長，再依序點選標尺兩端。'):
      mode==='box'?(pending?'點選矩形對角。':'點選矩形第一個角落。'):'點設備旁的空地設定 '+mode+' 站。'
    for(const b of all('[data-mark]'))b.setAttribute('aria-pressed',String(b.dataset.mark===mode))
    const old=box.querySelector('.error');if(old)old.remove()
  }
  for(const b of all('[data-mark]'))b.onclick=()=>{pending=null;mode=b.dataset.mark;draw()}
  $('#undoMark').onclick=()=>{if(pending)pending=null;else if(steps.length)s=steps.pop();draw()}
  cv.onclick=e=>{
    const svg=cv.querySelector('svg'),pt=svg.createSVGPoint()
    pt.x=e.clientX;pt.y=e.clientY
    const a=pt.matrixTransform(svg.getScreenCTM().inverse())
    if(a.x<0||a.x>800||a.y<0||a.y>s.height)return
    const p=[a.x,a.y]
    const norm=([x,y])=>[Math.round(x*1000/800),Math.round(y*1000/s.height)]
    let action
    if(mode==='box'||mode==='scale'){
      if(!pending){pending=p;return draw()}
      if(mode==='scale'){
        const meters=Number($('#markMeters').value)
        if(!E.valid('dist',meters))return toast('請輸入兩點距離，然後再點第二點。')
        action={type:'scale',ref:[pending,p],meters}
      }else{
        const [x1,y1]=norm(pending),[x2,y2]=norm(p)
        action={type:'box',x:Math.min(x1,x2),y:Math.min(y1,y2),w:Math.abs(x2-x1),h:Math.abs(y2-y1)}
      }
    }else{
      const [x,y]=norm(p)
      action={type:'locate',station:mode,x,y}
    }
    try{
      const next=L.edit(s,action)
      steps.push(s);s=next;pending=null
      if(mode==='A'&&!L.position(s,'B'))mode='B'
      draw()
    }catch(e){toast(e.message)}
  }
  $('#saveMarks').onclick=()=>{
    if(t!==latest())return close()
    if(pending)return toast('請選完第二點，或按復原。')
    if(!steps.length)return toast('請先在圖上標註。')
    close();record(L.turn(t,'更新圖面標註',s))
  }
  draw()
}
function analyzeRaster(cv,photo=false){
  if(photo)return {view:'photo',observation:'照片保留在本機。可新增圖框並補名稱，使用 AI 附圖可取得配置建議。',objects:[],docks:[]}
  const mini=document.createElement('canvas'),r=Math.min(1,640/Math.max(cv.width,cv.height))
  mini.width=Math.max(1,Math.round(cv.width*r));mini.height=Math.max(1,Math.round(cv.height*r))
  const ctx=mini.getContext('2d')
  ctx.drawImage(cv,0,0,mini.width,mini.height)
  return V.detect(ctx.getImageData(0,0,mini.width,mini.height).data,mini.width,mini.height)
}
function beginScene(cv,jpeg,source='local',photo=false){
  const id=crypto.randomUUID(),h=Math.round(800*cv.height/cv.width)
  const scene=L.create(analyzeRaster(cv,photo),id,h,source)
  const msg=source==='sample'?'用範例平面圖比較兩條搬運動線':photo?'在本機標註這張照片':'在本機找出平面圖的設備框'
  const t=L.turn(latest(),msg,scene)
  project().images[id]=jpeg
  close();record(t)
}
async function sampleScene(){
  const selected=project(),last=latest()
  const image=new Image()
  try{
    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(V.sample())
    await image.decode()
    if(selected!==project()||last!==latest())return
    const cv=document.createElement('canvas')
    cv.width=1000;cv.height=600
    cv.getContext('2d').drawImage(image,0,0)
    beginScene(cv,cv.toDataURL('image/jpeg',.88),'sample')
  }catch{toast('範例圖載入失敗，請重新整理後再試。')}
}
async function imageFile(file) {
  if(!file)return
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16*1024*1024)return toast('請選 16 MB 以下的 JPG、PNG 或 WebP 圖片。')
  const current=project()
  try{
    const img=await createImageBitmap(file)
    if(project()!==current){img.close();return}
    const h=Math.round(800*img.height/img.width)
    if(h<80||h>3200){img.close();return toast('圖片過長，請先裁切到需要的區段。')}
    const cv=document.createElement('canvas'),ratio=Math.min(1,1500/Math.max(img.width,img.height))
    cv.width=Math.max(1,Math.round(img.width*ratio));cv.height=Math.max(1,Math.round(img.height*ratio))
    const ctx=cv.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,cv.width,cv.height)
    ctx.drawImage(img,0,0,cv.width,cv.height);img.close()
    const jpeg=cv.toDataURL('image/jpeg',.78)
    const connected=assist&&provider?.vision
    dialog('這張圖片怎麼用？',`<div class="visualIntro">
      <img class="sceneThumb" alt="本機圖片預覽" src="${jpeg}">
      <p>圖片目前只在這台裝置。僅等比例俯視圖適合量距。</p>
      <div class="row wrap"><button class="solid" id="detectLocal">平面圖 · 找圖框</button>
      <button class="outline" id="photoLocal">照片 · 手動標註</button>
      <button class="outline" id="manualMap">只當平面底圖</button></div>
      <p class="muted">本機辨識適合分離的深色實心框，名稱及通行範圍需核對。${connected?'選 AI 附圖後，按送出才會傳給模型。':'要辨識設備名稱，可先連接 AI，再選「AI 附圖」。'}</p>
      ${connected?'<button class="outline" id="useVision">改用 AI 附圖</button>':action('model','連接 AI','Sparkles','plain')}</div>`)
    $('#detectLocal').onclick=()=>beginScene(cv,jpeg)
    $('#photoLocal').onclick=()=>beginScene(cv,jpeg,'local',true)
    $('#manualMap').onclick=()=>{
      const id=crypto.randomUUID()
      current.images[id]=jpeg
      const p=P.fresh('原路線');p.height=h;p.image=id;p.points=[[100,h/2],[400,h/2],[700,h/2]]
      planDialog(p)
    }
    if(connected)$('#useVision').onclick=()=>{close();pickAIImage(file)}
  }catch{toast('無法讀取圖片，請換一個檔案。')}
}
function exportJSON(){
  const p=E.clone(project());trimImages(p)
  const url=URL.createObjectURL(new Blob([JSON.stringify({format:1,project:p})],{type:'application/json'}))
  const a=document.createElement('a');a.download='Freeform-'+p.title.replace(/[^\w一-龥-]+/g,'-')+'.json';a.href=url;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
}
function checkCase(payload){
  const p=payload?.project
  if(payload?.format!==1||!p||typeof p.title!=='string'||p.title.length>90||!Array.isArray(p.turns)||p.turns.length>2000||!Number.isInteger(p.cursor)||p.cursor< -1||p.cursor>=p.turns.length||!p.images||Array.isArray(p.images)||typeof p.images!=='object')throw Error()
  for(const [k,img] of Object.entries(p.images)){
    if(!/^[a-z0-9-]{1,60}$/i.test(k)||typeof img!=='string'||!/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(img))throw Error()
  }
  if(p.variants!=null&&(!Array.isArray(p.variants)||p.variants.some(v=>!v?.state||typeof v.name!=='string'||v.name.length>56)))throw Error()
  const saved=(p.variants||[]).map(v=>({s:v.state,msg:'',lead:'',detail:''}))
  for(const t of [...p.turns,...saved]){
    if(Object.hasOwn(t,'scene')&&(!L.valid(t.scene)||!Object.hasOwn(p.images,t.scene.image)||t.tool!=='vision'||t.explore||t.ranking))throw Error()
    if(Object.hasOwn(t,'motion')||t.tool==='motion'){
      if(t.tool!=='motion'||!Motion.validRecord(t.motion)||t.scene||t.daily||t.explore||t.ranking||
        t.motion.plan?.image&&!Object.hasOwn(p.images,t.motion.plan.image))throw Error()
    }
    if(t.layoutTrial!==undefined&&(t.layoutTrial!==true||!t.trial?.plan||t.tool!=='map'))throw Error()
    if(!D.validTurn(t)||!M.validTurn(t)||!X.validTurn(t)||t.burst&&!F.validBurst(t.burst))throw Error()
    delete t.guard
    if(t.ranking&&(!Object.hasOwn(F.titles,t.ranking.by)||!Array.isArray(t.ranking.rows)||
      t.ranking.rows.some(r=>!r||typeof r.name!=='string'||typeof r.issue!=='string'||
        ['max','n','cost','payback'].some(k=>r[k]!=null&&!Number.isFinite(r[k])))))throw Error()
    if(!t.s||typeof t.msg!=='string'||typeof t.lead!=='string'||typeof t.detail!=='string'||t.ask&&typeof t.ask.text!=='string')throw Error()
    for(const s of [t.s,t.trial].filter(Boolean)){
      if(!['',...E.kinds].includes(s.kind)||typeof s.route!=='string'||typeof s.src!=='object'||!s.src)throw Error()
      for(const v of [s.v,s.customer])for(const [k,x] of Object.entries(v))if(!E.valid(k,x))throw Error()
      if(s.included!=null&&(!Array.isArray(s.included)||s.included.some(k=>k!=='load'&&k!=='wait')||!s.v.c||s.included.reduce((n,k)=>n+(s.v[k]??0),0)>s.v.c+1e-8))throw Error()
      if(s.plan&&(!P.check(s.plan)||s.plan.zones&&P.blocked(s.plan)||s.plan.image&&!Object.hasOwn(p.images,s.plan.image)))throw Error()
    }
  }
  p.id=crypto.randomUUID()
  return p
}
async function importFile(f) {
  if(!f)return
  try{
    if(f.size>12e6)throw Error()
    const p=checkCase(JSON.parse(await f.text()))
    add(p);toast('已匯入為獨立案件。')
  }catch{toast('無法匯入，請選用本工具匯出的完整 JSON。')}
}
function report() {
  const s=base(),p=project(),[lead,detail]=E.describe(s)
  const limits=Object.values(M.recall(p).active).filter(x=>x.key!=='note').map(M.label)
  const body=limits.length&&detail.includes('按整')?'請依目前的設計限制核對產能。':detail
  const buffer=M.recall(p).rules.buffer
  const timed=buffer&&M.evaluate({},s,false,buffer)
  const content=`<div class="summary"><small>FREEFORM　/　方案草稿</small><h2>${esc(p.title)}</h2>
    <p>${esc(s.kind||'應用待確認')}　·　${s.kind===E.kinds[1]?'固定工站':esc(s.route)}　·　${new Date().toLocaleDateString('zh-TW')}</p>
    <h3>${timed?'不含工時緩衝　':''}${esc(lead)}</h3><p>${esc(body)}</p>
    ${timed?`<h3>含緩衝的產能</h3><p>每${E.unit(s)} ${E.fmt(timed.effective)} 秒，每小時上限 ${timed.max} ${E.unit(s)}，${timed.pass?'達標':'未達標'}。</p>`:''}
    ${limits.length?`<p>設計限制　${esc(limits.join('、'))}</p>`:''}
    ${s.dailyPlan?`<p>日搬運方案 ${s.dailyPlan.id}　${D.names[s.dailyPlan.id]} · 每天 ${E.fmt(s.dailyPlan.boxes)} 箱，${E.fmt(s.dailyPlan.hours)} 小時，每趟 ${s.dailyPlan.size} 箱。請核對實際裝載量與交接動線。</p>`:''}
    ${metrics(s)}
    ${s.plan?P.draw(s.plan,p.images,s.blocked,false,s.route==='繞行待選')+s.plan.pins.map((o,i)=>`<p>${i+1}. ${esc(o.text)}</p>`).join(''):p.example&&s.kind===E.kinds[0]&&s.route==='中央通道'?P.illustration():''}
    ${s.v.cost!=null||s.v.save!=null?'<h3>投資效益</h3><p>'+esc(E.describe(s,'finance').join(''))+'</p>':''}
    <h3>事實與假設</h3>${factList(s)}
    <p class="muted">本摘要依一小時平均工時與整趟數估算，未套用獨立的 3D 動線模擬或尖峰排隊結果。</p></div>`
  $('#print').innerHTML=content
  dialog('匯出案件',`${latest()?.daily?'<p class="warn">日搬運比較尚未套用，摘要只列目前草稿。</p>':''}${latest()?.trial?'<p class="warn">方案摘要只包含草稿。若要納入情境，請先套用。JSON 會保留完整對話與底圖。</p>':''}${content}
    <div class="endrow">${action('json','下載案件 JSON','FileJson','outline')}${action('print','列印 / PDF','Printer','solid')}</div>`)
}
let stopVideo=()=>{}
function videoDialog(){
  if(state().kind===E.kinds[1])return toast('影片分段適用於自走車或移動式手臂。')
  dialog('影片計時',`<p>選一段完整的搬運影片。用固定鏡位拍攝，從開始上料到車輛回到起點。</p>
    <input id="clip" type="file" accept="video/mp4,video/webm,video/quicktime" aria-label="選擇搬運影片">
    <p class="muted">影片只在這部裝置讀取。帶回試算時只保留秒數，停站時間可能含等待。</p>
    <div id="timing" hidden>
      <video id="review" playsinline controls muted></video>
      <div class="row wrap spaced"><button type="button" class="outline" id="findSplits">${icon('ScanLine')}建議分段</button><small id="splitStatus" role="status">可拖曳影片後按「標記」，或直接填秒數。</small></div>
      <div id="markers">${['上料開始','離開 A 站','抵達 B 站','離開 B 站','回到 A 站'].map((label,i)=>`<div class="stamp">
        <label for="sec${i}">${label}</label><input id="sec${i}" type="number" min="0" inputmode="decimal" step="any" placeholder="秒"><button type="button" class="outline" data-stamp="${i}">標記</button></div>`).join('')}</div>
      <p id="sumTimes" aria-live="polite"></p>
      <label class="row"><input id="checkedTimes" type="checkbox">已看過影片，確認各段與時間相符</label>
      <div class="endrow">${action('close','取消','','plain')}<button id="useTiming" class="solid" disabled>帶回試算</button></div>
    </div>`)
  let url='',run=0,ready=false
  const video=$('#review'),status=$('#splitStatus'),accept=$('#checkedTimes'),use=$('#useTiming'),auto=$('#findSplits')
  const inputs=all('#markers input')
  const times=()=>inputs.map(el=>el.value===''?NaN:Number(el.value))
  function show(recheck=true){
    if(recheck)accept.checked=false
    use.disabled=true
    try{
      const t=E.videoTurn(latest(),times(),video.duration)
      $('#sumTimes').textContent='整趟 '+E.fmt(t.trial.v.c)+' 秒，裝卸合計 '+E.fmt(t.trial.v.load)+' 秒。'
      use.disabled=!accept.checked||!ready
    }catch(e){$('#sumTimes').textContent=e.message}
  }
  stopVideo=()=>{
    run++;video.pause();video.removeAttribute('src');video.load()
    if(url)URL.revokeObjectURL(url)
    url='';stopVideo=()=>{}
  }
  $('#clip').onchange=e=>{
    const file=e.target.files[0];if(!file)return
    run++;ready=false;auto.disabled=false;video.controls=true;$('#timing').hidden=true
    if(url)URL.revokeObjectURL(url)
    url=URL.createObjectURL(file)
    inputs.forEach(el=>{el.value='';el.disabled=false})
    video.src=url
    video.onloadedmetadata=()=>{
      if(!Number.isFinite(video.duration)||video.duration<=.1)return toast('無法取得影片長度，請換一段影片。')
      inputs[0].value=0;inputs[4].value=Math.floor(video.duration*100)/100
      status.textContent='可手動標記，或依畫面變化建議三個切點。'
      $('#timing').hidden=false;ready=true;show()
    }
    video.onerror=()=>{if(url)toast('這部裝置無法解碼影片，請改用瀏覽器支援的格式。')}
  }
  $('#markers').oninput=()=>show()
  accept.onchange=()=>show(false)
  for(const b of all('[data-stamp]'))b.onclick=()=>{
    if(!ready)return
    video.pause()
    inputs[+b.dataset.stamp].value=Math.floor(video.currentTime*100)/100
    show()
  }
  auto.onclick=async()=>{
    const start=inputs[0].valueAsNumber,end=inputs[4].valueAsNumber
    if(!(start>=0&&end>start&&end<=video.duration))return toast('請先標記有效的起訖時間。')
    const token=++run
    video.pause();ready=false;video.controls=false;auto.disabled=true
    inputs.forEach(el=>el.disabled=true)
    accept.checked=false;use.disabled=true
    const canvas=document.createElement('canvas')
    canvas.width=80;canvas.height=45
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    const n=Math.min(108,Math.max(36,Math.round((end-start)*1.5)))
    const signal=[]
    try{
      let prev
      for(let i=0;i<=n;i++){
        status.textContent='讀取畫面 '+Math.round(i*100/n)+'%'
        const at=Math.min(start+(end-start)*i/n,end-.0001)
        if(Math.abs(video.currentTime-at)>.0001||video.readyState<2){
          await new Promise((resolve,reject)=>{
            const done=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);resolve()}
            const timer=setTimeout(()=>{video.removeEventListener('seeked',done);reject(Error())},4000)
            video.addEventListener('seeked',done)
            video.currentTime=at
          })
        }
        if(token!==run)return
        ctx.drawImage(video,0,0,80,45)
        const now=ctx.getImageData(0,0,80,45).data
        if(prev){
          let d=0
          for(let j=0;j<now.length;j+=4)d+=Math.abs(now[j+1]-prev[j+1])
          signal.push(d/3600)
        }
        prev=now
      }
      const split=E.splits(signal)
      if(split)split.forEach((f,i)=>inputs[i+1].value=Math.round((start+f*(end-start))*100)/100)
      status.textContent=split?'依動靜變化提出切點，請逐段確認。':'動靜變化不明顯，請手動標記。'
    }catch{if(token===run)status.textContent='讀取畫面失敗，可繼續手動標記。'}
    finally{
      if(token===run){
        inputs.forEach(el=>el.disabled=false)
        video.currentTime=start;ready=true;auto.disabled=false;video.controls=true;show()
      }
    }
  }
  use.onclick=()=>{
    if(!ready||!accept.checked)return
    try{const t=E.videoTurn(latest(),times(),video.duration);close();record(t)}catch(e){toast(e.message)}
  }
}
function peakDialog(){
  const s=state(),a=E.calculate(s),q=a.q
  if(!q||!a.c||q>5000)return toast('先提供單次時間和每小時需求，最多支援 5,000 筆。')
  const u=E.unit(s),burst=latest()?.burst,first=burst?.first??Math.ceil(q*.5)
  const windowSec=burst?.window||latest()?.peak?.window||600
  const minutes=Number.isInteger(windowSec/60)&&windowSec>=60&&windowSec<3600?windowSec/60:10
  dialog('試算尖峰',`<p>每小時 ${q} ${u}，每${u} ${E.fmt(a.c)} 秒。可用工時 ${E.fmt(a.cap/60)} 分鐘。</p>
    <label class="stack spaced">到單方式<select id="shape"><option value="peak">前 ${minutes} 分鐘集中到單</option><option value="even">全小時均勻到單</option><option value="actual">貼上每筆到單時間</option></select></label>
    <label class="stack spaced" id="burst">前 ${minutes} 分鐘到單數 <output id="firstCount"></output><input aria-label="前 ${minutes} 分鐘到單數" type="range" min="0" max="${q}" value="${first}" id="first"></label>
    <label id="stamps" hidden class="stack spaced">每筆從整點起算的秒數，逗號或空格分隔<textarea id="arrival" rows="3" placeholder="0, 10, 12, 20, 315…"></textarea></label>
    <div class="pair peak-inputs">
      <label class="stack">共用工站（秒／${u}）<input id="station" type="number" min="0" max="${a.c}" step="any" placeholder="不共用"></label>
      <label class="stack">同步停機（分鐘）<input id="stop" type="number" min="0" max="30" step="any" placeholder="無"></label>
    </div>
    <div id="peakData" aria-live="polite"></div>
    <details class="explain"><summary>試算假設</summary><p>先到先服務，整點沒有積單。各時段內均勻到單。共用工站在每趟開頭使用，已含在單趟時間內。若原始實測含排隊，請先扣除以免重算。停機從第 30 分鐘開始，全體一起充電或保養，工作不可跨越停機。另把已預留的工時放在整點前扣除，兩者請勿重複。第 95 百分位等待時間涵蓋當小時全部到單，也包括延後執行的訂單。未考慮車輛交會及下一小時的新訂單。</p></details>
    <div class="endrow">${action('close','關閉','','outline')}<button class="solid" id="recordPeak">放回對話</button></div>`)
  const fields=['shape','first','arrival','station','stop']
  if(burst?.even)$('#shape').value='even'
  if(latest()?.peak){
    const x=latest().peak
    $('#shape').value=Array.isArray(x.arrivals)?'actual':x.first==null?'even':'peak'
    $('#first').value=x.first??first
    $('#arrival').value=Array.isArray(x.arrivals)?x.arrivals.join(', '):''
    $('#station').value=x.station||''
    $('#stop').value=x.stop/60||''
  }
  let result
  function refresh(){
    const mode=$('#shape').value
    $('#burst').hidden=mode!=='peak';$('#stamps').hidden=mode!=='actual'
    const k=+$('#first').value
    $('#firstCount').textContent=k+' 筆，占 '+E.fmt(k/q*100,1)+'%'
    try{
      const opts={window:minutes*60,first:mode==='peak'?k:null,
        arrivals:mode==='actual'?$('#arrival').value.trim().split(/[，,\s]+/).filter(Boolean).map(Number):null,
        station:+$('#station').value,stop:+$('#stop').value*60}
      if(!$('#station').checkValidity()||!$('#stop').checkValidity())throw Error('請核對工站與停機欄位。')
      const buffer=latest()?.guard?.buffer||0
      const r=E.queue(M.buffered(s,buffer),opts)
      const cap=latest()?.guard?.fleet??1000
      const otherN=a.n<cap?a.n+1:null
      const other=otherN?E.queue(M.buffered(E.patch(s,{n:otherN}),buffer),opts):null
      const desc=(opts.arrivals?'依指定的 '+q+' 筆到單時間':mode==='peak'?'前 '+minutes+' 分鐘 '+k+' 筆，其餘分布於後 '+(60-minutes)+' 分鐘':'每小時均勻到單')+'，工站占用 '+opts.station+' 秒，同步停機 '+E.fmt(opts.stop/60)+' 分鐘。'
      const lead=(buffer?'每'+u+'含 '+E.fmt(buffer)+' 秒緩衝，':'')+a.n+' 台能在時限內完成 '+r.completed+'／'+q+' '+u+'。'
      const detail='最多排隊 '+r.maxQueue+' 筆，95% 訂單等待不超過 '+E.fmt(r.wait95/60,1)+' 分鐘。'+(other?'改用 '+otherN+' 台時，能完成 '+other.completed+' '+u+'，95% 等待時間為 '+E.fmt(other.wait95/60,1)+' 分鐘。':'')
      result={note:desc,lead,detail,peak:opts}
      const data=[['時限內完成','completed',' '+u],['尚未完成','pending',' '+u],['最多排隊','maxQueue',' 筆'],['P95 等待','wait95',' 分',60],['超時','overrun',' 分',60]]
      const rows=[r,other].filter(Boolean)
      $('#peakData').innerHTML=`<table><thead><tr><th>試算</th><th>${a.n} 台</th>${other?`<th>${otherN} 台</th>`:''}</tr></thead><tbody>${data.map(([label,key,unit,divisor=1])=>`<tr><td>${label}</td>${rows.map(x=>`<td>${E.fmt(x[key]/divisor,1)}${unit}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    }catch(e){result=null;$('#peakData').textContent=e.message}
    $('#recordPeak').disabled=!result
  }
  fields.forEach(id=>$('#'+id).oninput=refresh)
  $('#recordPeak').onclick=()=>{
    if(!result)return
    const t=E.makeTurn(base(),'試算尖峰到單',{...result,trial:latest()?.trial||null,tool:'peak',ask:null})
    close();record(t)
  }
  refresh()
}
function bookmark(){
  const p=project(),s=state(),a=E.calculate(s)
  if(!latest())return toast('先描述一個需求。')
  const name=[s.kind,a.q&&a.q+' '+E.unit(s),a.n+' 台',a.c&&E.fmt(a.c)+' 秒'].filter(Boolean).join(' · ')
  dialog('另存方案',`<form id="bookmark"><label class="stack">方案名稱<input id="variantName" value="${esc(name||'我的方案')}" maxlength="56" required></label><p class="muted">保留目前條件與圖面，之後可以比較或帶回試算。草稿不會變動。</p>${buttons('儲存方案')}</form>`)
  $('#bookmark').onsubmit=e=>{
    e.preventDefault()
    const name=$('#variantName').value.trim()
    if(!name)return
    p.variants??=[]
    if(p.variants.some(x=>x.name===name))return toast('這個名稱已使用，請換個名稱。')
    p.variants.push({name,state:E.clone(s)})
    close()
    if(save())toast('已另存「'+name+'」')
    $('#suggest').innerHTML=suggestions(latest())
    variants()
  }
}
function rankDialog(){
  const p=project(),s=state(),v=p.variants||[]
  if(!v.length)return bookmark()
  if(!s.kind||!s.v.q)return toast('請先確認設備類型和每小時需求。')
  dialog('挑選方案',`<p>統一使用目前每小時 ${E.fmt(s.v.q)} ${E.unit(s)}、預留 ${E.fmt(s.v.reserve??0)}%。${latest()?.guard?.buffer?'每'+E.unit(s)+'另計 '+E.fmt(latest().guard.buffer)+' 秒緩衝。':''}先排除不符條件的方案，再依目標排序。</p>
    <label class="stack spaced">優先目標<select id="objective"><option value="capacity">最高產能</option><option value="units">最少台數</option><option value="cost">最低總投資</option><option value="payback">最短回收期</option></select></label>
    <div id="ranking" class="spaced" aria-live="polite"></div>
    <p class="muted">只比較已儲存的方案，未計交會和排隊。金額沿用原方案，請核對是否適用於目前需求。</p>
    <div class="endrow">${action('variants','方案比較','GitBranch','outline')}${action('close','關閉','','solid')}</div>`)
  function rank(){
    const goal=$('#objective').value,ordered=M.rank(s,v,goal,M.recall(p).rules)
    $('#ranking').innerHTML=ordered.map((r,i)=>{
      const x=r.metrics
      const text=r.issue||x.n+' 台 · 每小時上限 '+E.fmt(x.max)+' '+E.unit(s)+(x.cost!=null?' · '+E.fmt(x.cost)+' 元':'')+(x.payback?' · '+E.fmt(x.payback,1)+' 個月':'')
      return `<button type="button" class="option" data-ranked="${r.index}" ${r.issue?'disabled':''}><span><b>${i===0&&!r.issue?'優先考慮 · ':''}${esc(r.name)}</b><small>${esc(text)}</small></span><span class="try">${r.issue?'未列入':'試算'}</span></button>`
    }).join('')
    for(const el of all('[data-ranked]'))el.onclick=()=>{
      try{
        const branch=E.clone(v[+el.dataset.ranked])
        branch.state=E.patch(branch.state,{q:s.v.q,reserve:s.v.reserve??0},'試算採用')
        const t=E.recall(latest(),branch)
        t.note='已按目前需求與預留比例重算。投資與淨節省仍待核對。'
        close();record(t)
      }catch(e){toast(e.message)}
    }
  }
  $('#objective').onchange=rank;rank()
}
function variants(){
  const p=project(),rows=p.variants||[]
  if(!rows.length)return bookmark()
  if(!latest())return toast('請先返回有對話的草稿。')
  const hasTrial=!!latest().trial
  dialog('方案比較',`${hasTrial?'<label class="stack">比較基準<select id="vsBase"><option value="base">目前草稿</option><option value="trial">未套用試算</option></select></label>':''}<label class="stack">選擇已儲存方案<select id="branchPick">${rows.map((v,i)=>`<option value="${i}" ${i===rows.length-1?'selected':''}>${esc(v.name)}</option>`).join('')}</select></label>
    <div id="vs" class="spaced"></div>
    <label class="stack spaced">帶回目前試算的內容<select id="scope"><option value="full">完整方案</option><option value="demand">只帶入每小時需求</option><option value="fleet">只帶入台數與預留工時</option><option value="finance">只帶入投資與每月淨節省</option></select></label>
    <p class="muted">部分帶入僅合併已填寫的數值。未套用前，摘要維持草稿版本。</p>
    <div class="endrow">${action('rank','挑選方案','Target','outline')}${action('bookmark','另存目前方案','Bookmark','plain')}<div class="grow"></div><button class="solid" id="restoreVariant">帶入試算</button></div>`)
  const selected=()=>rows[+$('#branchPick').value]
  function summary(){
    const useTrial=hasTrial&&$('#vsBase').value==='trial'
    const states=[useTrial?state():base(),selected().state]
    const values=states.map(s=>{
      const a=E.calculate(s)
      const val=(x,u)=>x==null?'—':E.fmt(x,2)+' '+u
      return [s.kind||'待確認',s.kind===E.kinds[1]?'固定工站':s.route,val(a.q,E.unit(s)),val(a.c,'秒'),val(a.n,'台'),val(s.v.reserve??0,'%'),val(a.max,E.unit(s)),val(a.min,'台'),val(a.use,'%'),val(a.payback,'個月')]
    })
    $('#vs').innerHTML=`<table class="compare"><thead><tr><th>項目</th><th>${useTrial?'試算中':'草稿'}</th><th>選取方案</th></tr></thead><tbody>${['設備','動線','每小時需求','單次時間','目前台數','預留','每小時上限','所需台數','使用率','回收期'].map((label,i)=>`<tr class="${values[0][i]!==values[1][i]?'diff':''}"><td>${label}</td><td>${esc(values[0][i])}</td><td>${esc(values[1][i])}</td></tr>`).join('')}</tbody></table>`
  }
  if(hasTrial)$('#vsBase').onchange=summary
  $('#branchPick').onchange=summary
  $('#restoreVariant').onclick=()=>{
    try{
      const t=E.recall(latest(),selected(),$('#scope').value)
      close();record(t)
    }catch(e){toast(e.message)}
  }
  summary()
}
function manage(id){
  const p=db.projects.find(x=>x.id===id)
  dialog('管理案件',`<form id="options"><label class="stack">案件名稱<input maxlength="60" id="newName" value="${esc(p.title)}" required></label>
    <div class="row wrap spaced">${action('copy','複製案件','Copy','plain',id)}${action('remove','刪除案件','Trash2','danger',id)}</div>${buttons('儲存')}</form>`)
  $('#options').onsubmit=e=>{e.preventDefault();const name=$('#newName').value.trim();if(!name)return;p.title=name;save();close();render()}
}
function help(){
  dialog('使用指南',`<div class="help">
    <h3>從一句話開始</h3><p>「客戶要自走車每小時 20 趟，會議說一趟 150 秒。」可以直接補數字，也能在案件資料裡改來源。</p>
    <h3>試算或修改</h3><p>「如果 26 趟呢？」先比較，不會改動草稿。本機模式下，「客戶確認改成 26 趟」會直接更新。可以按上一步還原。</p>
    <h3>接續試算</h3><p>「再多六趟」會加在目前情境上。「客戶確認再多六趟」則從草稿增量。指定另一個總量時請說「改成 26 趟」。</p>
    <h3>自主探索</h3><p>先試「如果 26 趟呢？」再說「幫我找幾種方案」。點產能或穩定優先切換推薦。按「補報價」或說「方案 A 報價 12 萬」。按「試算」預覽，最後由你決定是否套用。</p>
    <h3>關鍵追問與工時波動</h3><p>先回答「可以分批叫料」或「不能分批叫料」。工時吃緊時，按「工時壓力測試」比較每趟多花 1、3 或 5 秒的結果。說「如果每趟多花 3 秒呢？」只預覽，說「每趟預留 3 秒」才加入本案，原始量測會保留。緩衝秒數和每小時預留百分比會分開計算。</p>
    <h3>案件記憶與主動設計</h3><p>說「不加車，因為預算已用完」或「裝卸至少 35 秒」。遇到產能或排隊瓶頸，會依限制比較可試的做法。按「排除」可記下理由。從上方書籤查看記憶或重新納入，也能用上一步復原。主動設計不會自動修改草稿。</p>
    <h3>反向設計</h3><p>試試「如果多 6 趟，但我不想多買一台車」。回答「上下料 40 秒」就能查看該段的目標。這些時間是待驗證的試算，按套用才會改草稿。</p>
    <h3>日搬運設計</h3><p>說「每天搬 500 箱」，再補可用小時和來回工時。說「每趟最多 4 箱」「交接站 130 秒」或「B 每台 42 萬」。按試算後才決定是否套用。日需求先均勻分配，不能代替尖峰排隊與現場選型驗證。</p>
    ${action('dailyExample','試用每天 500 箱','Truck','outline')}
    <h3>看圖設計</h3><p>按迴紋針加入圖片。等比例平面圖可在本機找實心圖框，或用「AI 附圖」辨識設備。先核對框，再試「2 號是貨架」「A 站放在 1 號右側」「走下側」。按「標註與定比例」補禁行區、移動站點或指定實長，最後按「試算路線」。照片只供標註及配置建議。</p>
    ${action('sampleScene','試用範例平面圖','Map','outline')}
    <h3>估算方式</h3><p>優先用實測總時間，否則以兩倍單程距離除以車速，加上裝卸和等待。每台可跑完整趟數向下取整，再算最低台數。使用率依完整一小時估計。</p>
    <h3>另存與比較</h3><p>把一台車改善裝卸和兩台車的條件分別另存。在「比較方案」選完整方案或合併部分數值。「挑選方案」會把需求和預留比例統一，再依產能、台數、投資或回收期排序。</p>
    <h3>試算尖峰</h3><p>試著說「訂單都擠在前十分鐘」。卡片會比較完成量與排隊時間，拖動到單筆數即可重算。也可從「工具」貼上整點後的逐筆到單秒數，調整共用工站和停機。</p>
    <h3>影片計時與立體草圖</h3><p>在本機使用固定鏡位的一趟影片，依畫面變化建議分段，人工核對後帶回試算。立體草圖可旋轉查看，定比例後可說「把 B 站往左移兩公尺」。輸入「3D 動線模擬」可查看雙向自走車轉彎與等待，按「記錄到對話」保留參數。輸入「3D 範例」可直接體驗。模擬不能取代現場驗證。</p>
    <h3>連接 AI</h3><p>按輸入框旁的「連接 AI」，確認服務與傳送內容後開啟。僅作用於這個案件。AI 產生的數字須核對後套用。使用「AI 附圖」的圖片只會隨下一則訊息送出。一般迴紋針加入的底圖留在本機。</p>
    <h3>資料與備份</h3><p>本機模式使用中文規則辨識條件。清除瀏覽器資料會清除案件。請定期匯出 JSON，分享前確認底圖及歷史對話可供對方閱讀。</p>
    <h3>載入獨立範例</h3><div class="row wrap">${E.examples.map(([name],i)=>action('example',name,'','outline',i)).join('')}</div></div>`)
}

function toggleTools(on){
  $('#tools').hidden=!on
  $('[data-act="tools"]').setAttribute('aria-expanded',String(on))
}
function act(id,param=''){
  const p=project()
  if(id!=='tools')toggleTools(false)
  switch(id){
    case 'cancelAI':cancelAI(true);break
    case 'stopAI':resetAI();close();toast('已關閉 AI，接下來只用本機規則。');break
    case 'pickAI':close();$('#visionUpload').click();break
    case 'clearAI':aiImage='';paintMode();break
    case 'sidebar':showNav(matchMedia('(max-width:840px)').matches?!document.body.classList.contains('nav-open'):document.body.classList.contains('nav-hidden'));break
    case 'new':add(E.newCase());input.focus();break
    case 'example':close();add(E.newCase('',+param));break
    case 'seed':p.title=E.examples[param][0];p.example=true;record(E.example(+param));break
    case 'search':$('#search').hidden=!$('#search').hidden;$('#search').value='';listProjects();if(!$('#search').hidden)$('#search').focus();break
    case 'open':switchTo(db.projects.find(x=>x.id===param));break
    case 'options':manage(param);break
    case 'rename':manage(p.id);break
    case 'copy':{
      const copy=E.clone(db.projects.find(x=>x.id===param));copy.id=crypto.randomUUID();copy.title=copy.title.slice(0,53)+' 副本';copy.example=false
      close();add(copy);break
    }
    case 'remove':dialog('刪除案件',`<p>要從這部裝置刪除「${esc(db.projects.find(x=>x.id===param).title)}」與它的對話紀錄嗎？</p><div class="endrow">${action('close','取消','','outline')}${action('delete','確認刪除','Trash2','danger',param)}</div>`);break
    case 'delete':
      db.projects=db.projects.filter(a=>a.id!==param)
      if(!db.projects.length)db.projects=[E.newCase()]
      close();switchTo(project()||db.projects[0]);break
    case 'undo':history(-1);break
    case 'redo':history(1);break
    case 'close':close();break
    case 'help':help();break
    case 'memory':memoryDialog();break
    case 'stress':{
      if(!latest())return toast('請先描述現場需求。')
      const x=Number(param)
      if(E.valid('wait',x))record(R.stress(latest(),x,x?'如果每'+E.unit(state())+'多花 '+E.fmt(x)+' 秒呢？':'只看原工時'))
      break
    }
    case 'setBuffer':{
      const x=Number(param)
      if(x===latest()?.stress&&E.valid('wait',x))record(R.commit(latest(),x,'每'+E.unit(state())+'預留 '+E.fmt(x)+' 秒'))
      break
    }
    case 'explore':{
      if(!latest())return toast('請先描述現場需求。')
      const by=param||'balanced'
      if(latest().explore?.by!==by)record(X.start(latest(),by,param?X.titles[by]:'自主探索方案'))
      break
    }
    case 'dailyExample':close();add(E.newCase());submitMessage('這個工廠每天要搬 500 箱。');break
    case 'daily':{
      close()
      if(D.recent(p))submitMessage('回到日搬運設計')
      else if(!input.value){input.value='每天要搬 ';resizeInput();input.focus()}
      else input.focus()
      break
    }
    case 'dailyPick':if(latest()?.daily)record(D.stage(latest(),param));break
    case 'dailyPrice':dailyPrice();break
    case 'quotes':quoteDialog();break
    case 'tryOption':{
      const next=X.pick(latest(),param)
      if(next)record(next)
      break
    }
    case 'excludeOption':{
      const row=X.search(latest()).rows.find(x=>x.id===param)
      if(row?.keys.length)decisionDialog(row.keys)
      break
    }
    case 'backPlan':record(M.planTurn(latest(),'回到提案'));break
    case 'plan':close();record(M.planTurn(latest(),'幫我出幾個方案'));break
    case 'tryPlan':{
      const next=M.pick(latest(),param)
      if(next)record(next)
      break
    }
    case 'addDecision':decisionDialog(['fleet','load','wait','level','cycle']);break
    case 'editDecision':if(param==='note'||M.recall(p).active[param])decisionDialog([param],true);break
    case 'exclude':{
      const row=M.propose(latest()).rows.find(x=>x.id===param)
      if(row?.keys.length)decisionDialog(row.keys)
      break
    }
    case 'release':{
      const old=M.recall(p).active[param]
      if(!old)break
      close();record(M.planTurn(latest(),param==='note'?'移除現場備註':'解除「'+M.label(old)+'」',[M.event(param,null,'',true)],param!=='note'))
      break
    }
    case 'why':toast(param);break
    case 'say':send(param);break
    case 'shortReply':if(!busy&&!aiImage)submitMessage(param);else if(aiImage)toast('請先送出或移除附圖。');break
    case 'compareMode':changePeak({mode:param});break
    case 'useComparison':{
      const next=F.select(latest())
      if(next)record(next)
      break
    }
    case 'space':spaceDialog();break
    case 'motion':motionDialog({fresh:param==='fresh'});break
    case 'demoMotion':motionDialog({demo:true});break
    case 'replayMotion':motionDialog({index:+param});break
    case 'rank':rankDialog();break
    case 'video':videoDialog();break
    case 'peak':peakDialog();break
    case 'bookmark':bookmark();break
    case 'variants':variants();break
    case 'data':dataDialog();break
    case 'finance':dataDialog(true);break
    case 'visual':visualDialog();break
    case 'resumeScene':{
      const restored=L.resume(p,Number(param))
      if(restored){close();record(restored)}
      break
    }
    case 'sampleScene':sampleScene();break
    case 'markScene':markDialog(param);break
    case 'stageScene':if(latest()?.scene)record(L.stage(latest()));break
    case 'sceneRoute':if(latest()?.scene)record(L.change(latest(),'選擇'+param+'路線',{type:'choose',side:param}));break
    case 'sceneItem':editObject(+param);break
    case 'map':planDialog();break
    case 'image':$('#upload').click();break
    case 'openFile':$('#import').click();break
    case 'model':modelDialog();break
    case 'tools':toggleTools($('#tools').hidden);break
    case 'report':report();break
    case 'json':exportJSON();break
    case 'print':close();window.print();break
  }
}
$('#tools').innerHTML=[['motion','3D 動線模擬','Play'],['daily','日搬運設計','Truck'],['visual','看圖設計','ImagePlus'],['sampleScene','範例平面圖','Map'],['explore','自主探索','GitBranch'],['plan','主動設計','Sparkles'],['stress','工時壓力測試','Gauge','1'],['memory','案件記憶','Bookmark'],['model','AI 對話設定','Sparkles'],['say','情境試算','SlidersHorizontal','試算不同條件'],['say','反向設計','Target','維持現有台數，分析改善空間'],['map','編輯 2D 佈局','Route'],['space','立體草圖','Box'],['finance','試算回收期','Calculator'],['data','案件資料','ListChecks'],['video','影片計時','Play'],['peak','試算尖峰','ChartColumn'],['bookmark','另存方案','Bookmark'],['variants','比較方案','GitBranch'],['report','方案摘要','FileText']].map(([a,t,i,p])=>action(a,t,i,'plain',p)).join('')
document.addEventListener('click',e=>{
  if(!e.target.closest('#tools,[data-act="tools"]'))toggleTools(false)
  const b=e.target.closest('button[data-act]')
  if(b && !b.disabled)act(b.dataset.act,b.dataset.p)
})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!box.open){toggleTools(false);document.body.classList.remove('nav-open')}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!box.open&&!e.target.matches('input,textarea')){e.preventDefault();history(e.shiftKey?1:-1)}
})
$('#search').oninput=listProjects
$('#visionUpload').onchange=e=>{pickAIImage(e.target.files[0]);e.target.value=''}
$('#upload').onchange=e=>{imageFile(e.target.files[0]);e.target.value=''}
$('#import').onchange=e=>{importFile(e.target.files[0]);e.target.value=''}
$('#thread').oninput=e=>{
  if(e.target.matches('#live [data-field]'))updateScenario(e.target)
  if(e.target.id==='burstRange')changePeak({first:Number(e.target.value)},true)
}
$('#thread').onchange=e=>{
  if(e.target.id==='sortInline'){
    const t=latest()
    if(t?.ranking)record(F.ranking(E.makeTurn(base(),'依'+F.titles[e.target.value]+'排序',{trial:t.trial}),project().variants,e.target.value))
  }
  if(trialDirty){save();trialDirty=false}
}
$('#compose').onsubmit=e=>{e.preventDefault();if(busy||!input.value.trim())return;const msg=input.value.trim();input.value='';resizeInput();submitMessage(msg)}
input.oninput=resizeInput
input.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&e.keyCode!==229&&!matchMedia('(pointer:coarse)').matches){e.preventDefault();$('#compose').requestSubmit()}
})
box.addEventListener('close',()=>{if(!box.open){stopMotion();stopMotion=()=>{};stopVideo();editor=null;trimImages(project())}})
save();render();paintMode()
})()
