// Client-only controls. The solver owns time, the player only chooses a frame.
;(function(root,M,W,E){
  'use strict'
  function intent(message,followup=false){
    const text=E.normalize(message).replace(/\s+/g,'').replace(/[。!?]+$/,'')
    const special=/3d|動線模擬|模擬動線|多車避碰|多車模擬|模擬播放|轉彎半徑|播放動線/.test(text)
    if(!special&&!followup)return null
    const pattern=/^(?:請|幫我|試試|如果|用|改成|改用|變成|換成|看看|看|開啟|播放|跑|模擬|試跑|載入|再|讓|給我|想看)*(?:(\d+)台(?:車|自走車|amr)?(?:跑|試跑|播放|的)?)?(範例|示範)?(?:3d)?(?:範例|示範)?(?:動線|路線|動畫|車輛|播放|多車|避碰|模擬|動態|空間|播放動線)*(?:(?:轉彎)?半徑(?:改成|設為|用)?(\d+(?:\.\d+)?)(?:公尺|米|m))?(?:呢|嗎)?$/
    const match=text.match(pattern)
    if(!match||(!special&&!match[1]&&!match[3]))return null
    const patch={}
    if(match[1])patch.vehicles=Number(match[1])
    if(match[3])patch.radius=Number(match[3])
    return {demo:/範例|示範/.test(text),patch}
  }
  function prepare(t,demo=false){
    if(demo)return {source:'demo',settings:M.defaults(),closed:false,rules:{}}
    const s=t?.trial||t?.s||E.blank(),v=s.v,scene=t?.scene
    if(s.kind===E.kinds[1])return {error:'固定手臂沒有搬運路線。這裡只模擬可沿原路倒退的自走車。'}
    if(s.dailyPlan?.id==='C')return {error:'牽引車需要鉸接與料車跟隨模型，目前僅支援可原路倒退的單體車。'}
    if(!scene&&s.route==='繞行待選')return {error:'目前路線已封閉，請先選擇繞行路線。'}
    const solved=scene&&(typeof module==='object'&&module.exports?require('./layout.js'):root.FreeformLayout).solve(scene)
    const plan=scene?solved.selected?.plan:s.plan
    if(!plan||!plan.scale)return {error:!plan&&solved?.why||'先在等比例平面圖上標出起終點，點兩點輸入實際距離，再播放這條路線。',
      next:scene?(scene.view==='plan'?'markScene':'image'):'map'}
    const rules=M.rulesFor(s,t.guard,t.s),settings=M.defaults()
    if(t.guard?.cycle&&E.calculate(t.s).c!=null)rules.minCycle=E.calculate(t.s).c
    settings.vehicles=v.n??Math.min(3,rules.fleet||3)
    settings.speed=v.speed??settings.speed
    settings.wait=v.wait??0
    const load=v.load??Math.max(10,rules.minLoad,rules.station||0)
    settings.pickup=+Math.max(0,Math.min(load*.5,load-(rules.station||0))).toFixed(4)
    settings.drop=+(load-settings.pickup).toFixed(4)
    return {source:scene?'scene':'plan',plan:E.clone(plan),settings,rules,closed:!!s.blocked}
  }
  const clock=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
  const fmt=E.fmt
  function explain(g){
    const s=g.schedule,q=g.rules.q
    const neighbor=(label,n)=>n==null?'':label+fmt(n)+' 趟'+(n===s.count?'（相同）':'（'+(n>s.count?'+':'')+fmt(n-s.count)+'）')
    const goal=q==null?'':`需求 ${fmt(q)} 趟，${s.count>=q?'多出 '+fmt(s.count-q):'還差 '+fmt(q-s.count)} 趟。`
    return {lead:`${g.settings.vehicles} 台車共用通道，每小時預估完成 ${fmt(s.count)} 趟。${goal}`,
      detail:`圓弧單程 ${fmt(g.distance)} m，行駛 ${fmt(g.total)} 秒。各車獨立估算 ${fmt(s.ideal)} 趟，通道與裝卸排隊合計少 ${fmt(s.ideal-s.count)} 趟。`,
      alternatives:[neighbor('少一台 ',g.fewer),neighbor('多一台 ',g.more)].filter(Boolean).join(' · '),goal}
  }
  const labels={out:'載貨去程',back:'倒退回程',lane:'等待通道',berth:'等待工位',load:'取貨',unload:'交貨',hold:'另等與緩衝',idle:'結束'}
  function field(k,c){
    const [name,unit,min,max]=M.fields[k]
    return `<label>${name} <small>${unit}</small><input type="number" data-sim="${k}" min="${min}" max="${max}" step="${k==='vehicles'?1:'any'}" value="${c[k]}" required></label>`
  }
  function open(spec,{dialog,icon,save,context,image,origin,patch={},edit='',esc}){
    const demo=spec.source==='demo',plan=demo?M.demo():spec.plan,c={...spec.settings,...patch},r=spec.rules
    const fieldset=keys=>keys.map(k=>field(k,c)).join('')
    const limits=[r.fleet!=null?'車數上限 '+r.fleet+' 台':'',r.reserve?'預留 '+r.reserve+'%':'',r.minLoad?'裝卸至少 '+r.minLoad+' 秒':'',
      r.station?'交貨至少 '+r.station+' 秒':'',r.minWait?'另等至少 '+r.minWait+' 秒':'',r.minCycle?'整趟至少 '+r.minCycle+' 秒':'',
      r.buffer?'每趟加 '+r.buffer+' 秒緩衝':''].filter(Boolean)
    dialog('3D 動線模擬',`<div class="simTop"><strong>${esc(origin)}</strong><span>${demo?'獨立範例，不套用案件條件':esc(context)+' 本次試算不會覆寫草稿。'}</span></div>
      <div class="simGrid">
        <div class="simMain">
          <div class="simStage">
            <div id="simScene" title="左右拖曳旋轉視角"></div>
            <div class="simCam"><button id="simTop" class="smallbtn">俯視</button><button id="simIso" class="smallbtn">立體</button></div>
            <span id="simPosition"></span>
          </div>
          <div class="simControls" id="simControls">
            <button id="simPlay" class="solid"></button>
            <button id="simRewind" class="icon" aria-label="從頭開始">${icon('RotateCcw')}</button>
            <input id="simTime" type="range" aria-label="模擬時間（秒）" min="0" step="any">
            <output id="simClock" for="simTime"></output>
            <select id="simRate" aria-label="播放倍速">${[1,2,4,8,16].map(i=>`<option value="${i}"${i===2?' selected':''}>${i}×</option>`).join('')}</select>
          </div>
          <div id="simError" role="alert" hidden></div>
          <div id="simFleet"></div>
          <div id="simSeek" class="row wrap">
            <button id="simJump" class="smallbtn">${icon('Timer',16)}跳到等車</button>
            <button id="simSpan" class="smallbtn"></button>
            <span class="muted">裝卸與等候在圖外</span>
          </div>
          <div id="simNote" aria-live="polite"></div>
        </div>
        <aside class="simSide">
          <div id="simStats" aria-live="polite"></div>
          <div class="simFields">${fieldset(['vehicles','radius','speed','accel'])}</div>
          <div class="row wrap simPresets">
            ${demo?'<button id="simTight" class="smallbtn">試試半徑 3 m</button>':''}
            <button id="simReset" class="smallbtn">還原參數</button>
          </div>
          <details id="simExtra"><summary>含貨尺寸與裝卸時間</summary>
            <div class="simFields">${fieldset(['length','width','margin','wait','pickup','drop'])}</div>
          </details>
          ${limits.length?`<p class="muted">${limits.join(' · ')}</p>`:''}
          <div class="simActions">${save?`<button class="solid" id="simSave">${icon('Save',16)}記錄到對話</button>`:''}${edit}</div>
        </aside>
      </div>
      <div class="simCaveat">
        <b>${demo?'教學參數':plan.image?(plan.zones?.length?'只檢查已標記的區塊與圖框':'此圖尚未標註障礙物，僅檢查圖框'):'示意貨架與圖框'}。</b>
        以平面外接圓檢查留距。設備高度為示意，未驗證車體立體碰撞、手臂動作及現場安全。
        <details><summary>試算條件與限制</summary>
          <p>${demo?'所有數值都是範例。':'沿用起始車數、等待與裝卸合計（若有）。平均車速暫代直線速限，裝卸預設平分並優先涵蓋 B 站占用。缺值使用示例，全部可在這裡調整。'}調整只改變本次模擬。請確認另等時間未包含本次模擬的排隊。</p>
          <p>假設訂單充足，所有車從 A 空等候區出發，A 取貨、B 交貨各一個工位。沿原路倒退回 A 才算一趟。同向以固定發車間隔進入，反向需等淨空再隔 0.25 秒，依就緒順序調度。站外等候空間充足，進出工位不另計時間。</p>
          <p>轉彎按相切圓弧，縱向與側向各自受加速度上限限制。未計充電、打滑、人流與故障。獨立估算採同樣的路線與預留工時，各車分別取整趟。</p>
        </details>
      </div>`,'large motion')
    const $=id=>document.getElementById('sim'+id)
    const inputs=[...document.querySelectorAll('[data-sim]')]
    const stage=$('Scene'),slider=$('Time'),play=$('Play')
    let g,world,t=0,raf=0,tick=0,full=false,drag=null,yaw=-14,pitch=49
    const duration=()=>full?g.schedule.horizon:g.schedule.preview
    function paint(){
      if(!g?.ok)return
      const moving=$('Moving')
      if(moving)moving.innerHTML=world.moving(t)
      slider.value=t
      $('Clock').textContent=clock(t)+' / '+clock(duration())
      $('Position').textContent=fmt(t,1)+' s'
      for(const car of M.frame(g,t)){
        const el=$('Car'+car.id)
        const text=(car.point?'':'AB'[car.station]+' · ')+labels[car.kind]+(car.bend?' · 轉彎':'')
        const value=car.point?fmt(car.speed,1)+' m/s':car.kind==='idle'?'':'剩 '+fmt(car.remaining,1)+' s'
        if(el.children[1].textContent!==text)el.children[1].textContent=text
        if(el.children[2].textContent!==value)el.children[2].textContent=value
        el.classList.toggle('queued',car.kind==='lane'||car.kind==='berth')
      }
    }
    function camera(){
      if(!g?.points){stage.replaceChildren();return}
      world=W.scene(g,{yaw,pitch,image,demo})
      stage.innerHTML=world.svg(t)
    }
    function stop(){
      cancelAnimationFrame(raf)
      raf=0
      play.innerHTML=icon('Play',16)+'播放'
    }
    function step(now){
      if(!stage.isConnected)return stop()
      if(!document.hidden)t=Math.min(duration(),t+(now-tick)*Number($('Rate').value)/1000)
      tick=now;paint()
      if(t>=duration())return stop()
      raf=requestAnimationFrame(step)
    }
    function seek(time){
      stop();t=Math.max(0,Math.min(duration(),time));paint()
    }
    function range(){
      slider.max=duration()
      $('Span').textContent=full?'看首輪':'看整小時'
      $('Span').hidden=g.schedule.preview===g.schedule.horizon
    }
    function recalc(){
      stop()
      const bad=inputs.find(el=>!M.valid(el.dataset.sim,c[el.dataset.sim]))
      if(bad){
        const [name,unit,min,max]=M.fields[bad.dataset.sim]
        if($('Extra').contains(bad))$('Extra').open=true
        g={error:`請將${name}設為 ${min} 到 ${max} ${unit}${bad.dataset.sim==='vehicles'?'的整數':''}。`}
      }else g=M.run(plan,c,r,spec.closed)
      t=g.ok?Math.min(duration(),(g.schedule.events[0]?.start||0)+g.total*.54):0
      camera()
      $('Controls').hidden=$('Seek').hidden=!g.ok
      $('Error').hidden=!!g.ok
      $('Position').hidden=!g.ok
      if(save)$('Save').disabled=!g.ok
      if(!g.ok){
        $('Error').textContent=g.error
        for(const id of ['Stats','Fleet','Note'])$(id).replaceChildren()
        return
      }
      const s=g.schedule,msg=explain(g)
      $('Stats').innerHTML=`<div><span>共用通道 · 每小時</span><strong>${fmt(s.count)} <small>趟</small></strong></div><div><span>各車獨立估算</span><b>${fmt(s.ideal)} 趟</b><span>排隊少 ${fmt(s.ideal-s.count)} 趟</span></div>
        ${msg.goal?`<p class="${s.count<r.q?'shortfall':''}">${msg.goal}</p>`:''}`
      $('Note').innerHTML=`<div class="simFacts">
        <span>單程 <b>${fmt(g.distance)} m</b></span><span>行駛 <b>${fmt(g.total)} 秒</b></span><span>單車整趟 <b>${fmt(s.free)} 秒</b></span><span>彎道 <b>${g.turns} 處</b></span><span>最小剩餘間隙 <b>${fmt(Math.floor(g.gap*1000)/1000,3)} m</b></span>
        </div>
        <p>同向發車至少隔 ${fmt(Math.ceil(s.interval*100)/100)} 秒，反向等通道淨空。可用 ${fmt(s.horizon/60)} 分鐘內，通道換向 ${fmt(s.switches)} 次，全車隊累計等通道 ${fmt(s.totals.lane/60,1)} 車分、等工位 ${fmt(s.totals.berth/60,1)} 車分。</p>
        <strong>${msg.alternatives}</strong>${g.more!=null&&g.more<s.count||g.fewer!=null&&g.fewer>s.count?'<p>這組試算加車後完成量反而降低。請比較換向次數與通道等待，再決定是否加車。</p>':''}`
      $('Fleet').innerHTML=s.tracks.map((_,id)=>`<div id="simCar${id}"><b style="background:${W.colors[id]}">0${id+1}</b><span></span><small></small></div>`).join('')
      $('Jump').disabled=!s.firstDelay
      $('Jump').title=s.firstDelay?'前往首次等待通道的時刻':'本次沒有等待通道'
      range();paint()
    }
    function reset(values){
      Object.assign(c,values)
      for(const el of inputs)el.value=c[el.dataset.sim]
      recalc()
    }
    for(const el of inputs)el.oninput=()=>{c[el.dataset.sim]=el.valueAsNumber;recalc()}
    $('Reset').onclick=()=>reset(spec.settings)
    if(demo)$('Tight').onclick=()=>reset({radius:3})
    $('Top').onclick=()=>{yaw=0;pitch=90;camera()}
    $('Iso').onclick=()=>{yaw=-14;pitch=49;camera()}
    stage.onpointerdown=e=>{drag={x:e.clientX,yaw};stage.setPointerCapture(e.pointerId)}
    stage.onpointermove=e=>{
      if(!drag)return
      yaw=drag.yaw+(e.clientX-drag.x)*180/stage.clientWidth
      camera()
    }
    stage.onlostpointercapture=()=>{drag=null}
    slider.oninput=()=>seek(+slider.value)
    $('Rewind').onclick=()=>seek(0)
    $('Jump').onclick=()=>{
      const wait=g.schedule.firstDelay
      if(wait.start>=duration()){full=true;range()}
      seek(wait.start)
    }
    $('Span').onclick=()=>{full=!full;range();seek(t>duration()?0:t)}
    play.onclick=()=>{
      if(raf)return stop()
      if(t>=duration())t=0
      play.innerHTML='<svg width="16" height="16" fill="currentColor"><path d="M3 2h4v12H3zm6 0h4v12H9z"/></svg>暫停'
      tick=performance.now();raf=requestAnimationFrame(step)
    }
    if(save)$('Save').onclick=()=>{
      if(!g.ok)return
      stop()
      save({...spec,settings:{...c}},explain(g))
    }
    recalc()
    return stop
  }
  const api={intent,prepare,explain,open}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.Playback=api
})(globalThis,typeof module==='object'&&module.exports?require('./motion.js'):globalThis.Motion,
  typeof module==='object'&&module.exports?require('./warehouse.js'):globalThis.Warehouse,
  typeof module==='object'&&module.exports?require('./engine.js'):globalThis.Freeform)
