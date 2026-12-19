'use strict';
(()=>{
const E=globalThis.Freeform, P=globalThis.Plan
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
  db.current=p.id;$('#search').value='';input.value='';resizeInput()
  document.body.classList.remove('nav-open')
  save();render()
}
function add(p){db.projects.unshift(p);switchTo(p)}
function history(by){
  const p=project(),i=p.cursor+by
  if(i< -1 || i>=p.turns.length)return
  p.cursor=i;save();render()
}
function trimImages(p){
  const refs=new Set(p.turns.flatMap(t=>[t.s.plan?.image,t.trial?.plan?.image]))
  for(const k of Object.keys(p.images))if(!refs.has(k))delete p.images[k]
}
function record(t) {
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
function facts(s){
  return `<details class="facts"><summary>${icon('ListChecks',16)}事實與假設 ${icon('ChevronDown',15)}</summary>${factList(s)}</details>`
}
function metrics(s){
  const a=E.calculate(s),u=E.unit(s)
  return `<div class="metrics">${[['每小時需求',a.q,u],['單'+u+(u==='次'?'節拍':'時間'),a.c,'秒'],['設備使用率',a.use,'%']].map(([k,x,y])=>`<div><span>${k}</span><b>${E.fmt(x,1)} <small>${x!=null?y:''}</small></b></div>`).join('')}</div>`
}
const currentOf=t=>t.trial||t.s
function routeCard(s,full,edit){
  const p=s.plan||P.fresh(s.route), sketch=!full&&!s.plan&&s.route==='中央通道'&&!s.blocked
  return `<div class="routecard">
   <div class="mapbar">${icon('Route')}<b>${sketch?'搬運動線':'路線草圖'}</b><span>${s.route==='繞行待選'?'待選路線':s.plan?.scale?'單程 '+E.fmt(P.measured(s.plan))+' m':s.route.includes('通道')&&!sketch?s.route:'示意'}</span><div class="grow"></div>${edit?action('map','編輯佈局','SquarePen','smallbtn'):''}</div>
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
function scenarioHead(s,trial,goal){
  const a=E.calculate(s),b=E.calculate(trial)
  const rows=goal==='finance'?[['回收期',a.payback,b.payback,'月']]:[['使用率',a.use,b.use,'%'],['所需台數',a.min,b.min,'台'],['每小時上限',a.max,b.max,E.unit(trial)]]
  const val=(x,y)=>x==null?'待補':E.fmt(x,1)+' '+y
  return `<table><thead><tr><th>比較</th><th>目前草稿</th><th>本次試算</th></tr></thead><tbody>${rows.map(([k,x,y,u])=>`<tr><td>${k}</td><td>${val(x,u)}</td><td>${val(y,u)}</td></tr>`).join('')}</tbody></table>`
}
function scenario(t){
  const s=t.trial,financial=t.goal==='finance',v=s.v
  let keys=financial?['cost','save']:['q','n',...(v.c!=null||!v.speed&&v.dist==null?['c']:['dist','speed','load','wait']),'reserve']
  const limits={q:Math.max(40,Math.ceil((t.s.v.q||0)*1.7)),n:10,c:360,dist:200,speed:3,load:180,wait:180,reserve:60}
  return `<section class="toolcard" id="live"><div class="toolhead">${icon('SlidersHorizontal')}<b>情境試算</b><span>未套用</span></div>
    <div class="sliders ${financial?'pair':''}">${keys.map(k=>{
      const x=v[k]??(k==='n'?1:k==='reserve'?0:null)
      if(financial||x==null)return numeric(s,k,x)
      const [name,u]=E.label(s,k),min=E.fields[k][2],step=k==='speed'?.01:Number.isInteger(x)?1:.1
      return `<label class="slider"><span>${name}</span><input type="range" data-field="${k}" min="${Math.max(min,step===1?Math.ceil(min):min)}" max="${Math.max(limits[k],x*1.2)}" step="${step}" value="${x}" aria-label="${name}"><output>${E.fmt(x)} ${u}</output></label>`
    }).join('')}</div>
    <div id="comparison">${scenarioHead(t.s,s,t.goal)}</div>
    <div class="endrow">${action('say','保留原案','','outline','保留原案')}${action('say','套用到草稿','Check','solid','套用到草稿')}</div>
    </section>`
}
function assistant(t,last){
  const s=currentOf(t)
  const tool=t.tool==='sketch'?routeCard(s,false,last):t.tool==='layout'?routeCard(s,true,last):t.tool==='map'?routeCard(s,false,last):''
  const finance=t.tool==='finance'&&last?action('finance','調整投資與節省','Calculator','outline spaced'):''
  const ask=t.ask?`<div class="question">${esc(t.ask.text)}<button class="why" aria-label="為什麼問這個？" data-act="why" data-p="${esc(t.ask.why)}">${icon('CircleHelp',16)}</button></div>`:''
  return `<article class="exchange"><div class="user">${esc(t.msg)}</div>
    <div class="assistant ${last?'latest':''}"><div class="avatar">${logo}</div>
    <div class="answer">
     <div class="identity">Freeform ${t.trial?'<span>情境試算</span>':''}</div>
     ${t.note?`<div class="note">${esc(t.note)}</div>`:''}
     <div class="lead">${esc(t.lead)}</div>
     <div class="detail">${esc(t.detail)}</div>
     ${tool}${finance}${last&&t.trial?scenario(t):''}
     <div class="inquiry">${ask}</div>
     ${facts(s)}
    </div></div></article>`
}
function suggestions(t) {
  if(!t)return ''
  const s=currentOf(t)
  if(t.ask?.key==='kind')return E.kinds.map((k,i)=>chip(k,['Truck','Settings2','Combine'][i])).join('')
  if(t.trial)return ''
  if(t.tool==='layout')return ''
  if(t.ask){
    if(t.goal==='finance')return chip('輸入金額','Coins','finance')+chip('先看產能','Gauge','say','目前產能是多少？')
    if(t.ask.key==='c')return (s.kind!==E.kinds[1]?chip('我有平面圖','Map','image'):'')+chip('還不知道','MessageSquare')+chip('填寫數值','Settings2','data')
    return chip('填寫數值','Settings2','data')+chip('先跳過','MessageSquare')
  }
  const q=s.v.q===20?26:Math.max(1,Math.ceil((s.v.q||20)*1.25))
  return chip('如果 '+q+' '+E.unit(s)+'呢？','SlidersHorizontal')+
    (s.kind===E.kinds[1]?chip('如果用兩台呢？','Combine'):s.blocked?chip('查看平面圖','Map'):chip('中間走道不能走','Route'))+
    chip('試算回收期','Calculator','finance')
}
function welcome(){
  return `<div class="welcome"><div class="welcome-logo">${logo}</div><h1>想改善哪一段作業？</h1><p>直接描述現場，先從你知道的條件開始。</p>
    <div class="examples">${E.examples.map(([n,m],i)=>`<button data-act="seed" data-p="${i}">${icon(['Warehouse','Settings2','Truck'][i],24)}<b>${n}</b><span>${m}</span></button>`).join('')}</div>
    ${action('image','從平面圖開始','ImagePlus','outline')}</div>`
}
function render() {
  const p=project(), t=latest()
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
  const t=latest(),k=el.dataset.field, val=el.value===''?null:Number(el.value)
  if(val!==null&&!E.valid(k,val)){el.setCustomValidity('請填寫有效數值');return}
  el.setCustomValidity('')
  t.trial=E.patch(t.trial,{[k]:val},'試算採用');if(val!=null)t.trial.src[k]='情境假設'
  const a=t.trial
  const output=el.parentElement.querySelector('output')
  if(output)output.textContent=E.fmt(val)+' '+E.label(a,k)[1]
  ;[t.lead,t.detail]=E.describe(a,t.goal)
  t.ask=E.question(a,t.goal)
  $('.latest .lead').textContent=t.lead;$('.latest .detail').textContent=t.detail
  $('.latest .inquiry').textContent=t.ask?.text||''
  $('#comparison').innerHTML=scenarioHead(t.s,a,t.goal)
  $('.latest .facts').outerHTML=facts(a)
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
  const res=E.respond(latest(),msg)
  if(res.command)return act(res.command)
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
  record(res)
}
const provider=$('#mode').dataset.provider
let assist=false,busy=false
function modelDialog(){
  if(!provider)return
  dialog('模型輔助', '<p>開啟後，只有本機解析未能理解的文字會送到 <b>'+esc(provider)+'</b>，同時提供目前的數值與設備類型。底圖和歷史訊息不會傳送。</p><p>模型提供的欄位會先放進試算，請核對後再採用。重新整理會關閉此功能。</p><div class="endrow">'+action('close','取消','','plain')+action('consent',assist?'關閉輔助':'同意並開啟','Check','solid')+'</div>')
}
async function submitMessage(text){
  if(!assist||!provider||busy)return send(text)
  const last=latest(), local=E.respond(last,text)
  if(local.command||!local.lead.includes('無法')&&!local.lead.includes('先確認要自動化'))return send(text)
  const selected=project(),s=state(),snapshot=JSON.stringify(s.v)
  const stillActive=()=>assist&&project()===selected&&latest()===last&&JSON.stringify(state().v)===snapshot
  try{
    busy=true;$('#mode').textContent='分析中…';resizeInput()
    const r=await fetch('/api/assist',{method:'POST',headers:{'Content-Type':'application/json','X-Freeform-Opt-In':'yes'},
      body:JSON.stringify({text,context:{v:s.v,kind:s.kind}}),signal:AbortSignal.timeout(20000)})
    if(!r.ok)throw Error('unavailable')
    const proposal=await r.json()
    if(!stillActive())return
    const fields=Object.entries(proposal.values).filter(([k,x])=>E.valid(k,x))
    const kind=E.kinds.includes(proposal.kind)?proposal.kind:''
    if(fields.length||kind&&kind!==s.kind){
      const draft=E.patch(s,Object.fromEntries(fields),'待核對',{kind})
      const names=fields.map(([k,x])=>E.label(draft,k)[0]+' '+E.fmt(x)+' '+E.label(draft,k)[1])
      if(kind)names.unshift(kind)
      record(E.makeTurn(base(),text,{trial:draft,tool:'scenario',goal:proposal.goal,note:'模型建議，請先核對 · '+names.join('、')}))
    }else record(E.makeTurn(base(),text,{trial:last?.trial||null,lead:'模型建議 · 待核對',detail:proposal.answer,ask:null}))
  }catch{
    if(stillActive()){record(local);toast('模型沒有回傳有效結果，已用本機解析。')}
  }finally{
    busy=false;$('#mode').textContent=assist?'模型輔助':'本機解析';resizeInput()
  }
}
if(provider){
  const mode=$('#mode');mode.tabIndex=0;mode.setAttribute('role','button')
  mode.style.cursor='pointer';mode.title='設定模型輔助'
  mode.onclick=modelDialog;mode.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();modelDialog()}}
}
function dialog(title,html,wide=''){
  box.className=wide
  box.innerHTML=`<header><h2 id="modalTitle">${esc(title)}</h2><div class="grow"></div><button data-act="close" class="icon" aria-label="關閉">${icon('X',20)}</button></header><div class="modal-body">${html}</div>`
  if(!box.open)box.showModal()
}
function close(){if(box.open)box.close();editor=null}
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
    if(s.blocked&&P.blocked(editor))return toast('路徑穿越示意圖的封閉區，請增加轉折繞開。')
    const m=P.measured(editor)
    if(m!=null&&!E.valid('dist',m))return toast('量測距離超出範圍，請重新標定。')
    const old=JSON.parse(planStart)
    const changed=['image','points','scale'].some(k=>JSON.stringify(old[k])!==JSON.stringify(editor[k]))
    const next=E.patch(s,changed&&m!=null?{dist:m}:{},'圖面量測',{kind:s.kind||'自走車',plan:editor,route:changed?'自訂路線':s.route,invalidate:changed})
    const trial=!!latest()?.trial
    close()
    record(E.makeTurn(trial?base():next,'套用編輯後的平面圖',{trial:trial?next:null,tool:'map',note:changed?'路徑已更新，舊實測時間不再沿用。':'已儲存圖面。'}))
  }
  redraw()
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
    const id=crypto.randomUUID()
    current.images[id]=cv.toDataURL('image/jpeg',.78)
    const p=P.fresh('原路線');p.height=h;p.image=id;p.points=[[100,h/2],[400,h/2],[700,h/2]]
    planDialog(p)
    toast('已載入本機底圖，請定位站點並標定比例。')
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
  for(const t of p.turns){
    if(!t.s||typeof t.msg!=='string'||typeof t.lead!=='string'||typeof t.detail!=='string'||t.ask&&typeof t.ask.text!=='string')throw Error()
    for(const s of [t.s,t.trial].filter(Boolean)){
      if(!['',...E.kinds].includes(s.kind)||typeof s.route!=='string'||typeof s.src!=='object'||!s.src)throw Error()
      for(const v of [s.v,s.customer])for(const [k,x] of Object.entries(v))if(!E.valid(k,x))throw Error()
      if(s.plan&&(!P.check(s.plan)||s.plan.image&&!Object.hasOwn(p.images,s.plan.image)))throw Error()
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
  const content=`<div class="summary"><small>FREEFORM　/　方案草稿</small><h2>${esc(p.title)}</h2>
    <p>${esc(s.kind||'應用待確認')}　·　${s.kind===E.kinds[1]?'固定工站':esc(s.route)}　·　${new Date().toLocaleDateString('zh-TW')}</p>
    <h3>${esc(lead)}</h3><p>${esc(detail)}</p>
    ${metrics(s)}
    ${s.plan?P.draw(s.plan,p.images,s.blocked,false,s.route==='繞行待選')+s.plan.pins.map((o,i)=>`<p>${i+1}. ${esc(o.text)}</p>`).join(''):p.example&&s.kind===E.kinds[0]&&s.route==='中央通道'?P.illustration():''}
    ${s.v.cost!=null||s.v.save!=null?'<h3>投資效益</h3><p>'+esc(E.describe(s,'finance').join(''))+'</p>':''}
    <h3>事實與假設</h3>${factList(s)}
    <p class="muted">依一小時平均工時與整趟數估算。尚未檢查碰撞、轉彎半徑、實際動作及尖峰排隊。</p></div>`
  $('#print').innerHTML=content
  dialog('匯出案件',`${latest()?.trial?'<p class="warn">方案摘要只包含草稿。若要納入情境，請先套用。JSON 會保留完整對話與底圖。</p>':''}${content}
    <div class="endrow">${action('json','下載案件 JSON','FileJson','outline')}${action('print','列印 / PDF','Printer','solid')}</div>`)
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
    <h3>試算或修改</h3><p>「如果 26 趟呢？」先比較，不會改動草稿。「客戶確認改成 26 趟」會直接更新。可以按上一步還原。</p>
    <h3>用圖面補距離</h3><p>按迴紋針加入 JPG、PNG 或 WebP。在圖上點兩個位置定比例，拖動 A、B，再加上轉折。系統不會自動辨識設備。</p>
    <h3>估算方式</h3><p>優先用實測總時間，否則以兩倍單程距離除以車速，加上裝卸和等待。每台可跑完整趟數向下取整，再算最低台數。使用率依完整一小時估計。</p>
    <h3>資料留在這裡</h3><p>本機模式使用中文規則辨識條件，未接雲端模型。清除瀏覽器資料會清除案件。請定期匯出 JSON，分享前確認底圖及歷史對話可供對方閱讀。</p>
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
    case 'consent':if(provider){assist=!assist;$('#mode').textContent=assist?'模型輔助':'本機解析';close()}break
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
    case 'why':toast(param);break
    case 'say':send(param);break
    case 'data':dataDialog();break
    case 'finance':dataDialog(true);break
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
$('#tools').innerHTML=[...(provider?[['model','模型輔助','Sparkles']]:[]),['say','情境試算','SlidersHorizontal','試算不同條件'],['map','編輯 2D 佈局','Route'],['finance','試算回收期','Calculator'],['data','案件資料','ListChecks'],['report','方案摘要','FileText']].map(([a,t,i,p])=>action(a,t,i,'plain',p)).join('')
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
$('#upload').onchange=e=>{imageFile(e.target.files[0]);e.target.value=''}
$('#import').onchange=e=>{importFile(e.target.files[0]);e.target.value=''}
$('#thread').oninput=e=>{if(e.target.matches('#live [data-field]'))updateScenario(e.target)}
$('#thread').onchange=()=>{if(trialDirty){save();trialDirty=false}}
$('#compose').onsubmit=e=>{e.preventDefault();if(busy||!input.value.trim())return;const msg=input.value.trim();input.value='';resizeInput();submitMessage(msg)}
input.oninput=resizeInput
input.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&!e.shiftKey&&e.keyCode!==229&&!matchMedia('(pointer:coarse)').matches){e.preventDefault();$('#compose').requestSubmit()}
})
box.addEventListener('close',()=>{if(!box.open){editor=null;trimImages(project())}})
save();render();resizeInput()
})()

