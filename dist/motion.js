// Kinematic planning model for a reversible AMR on one measured, shared lane.
// Distances are in metres, times in seconds. No frame rate enters the solver.
;(function(root,P){
  'use strict'
  const fields={
    vehicles:['車數','台',1,8,3],speed:['直線速限','m/s',.05,10,1.5],radius:['轉彎半徑','m',.05,50,1],
    accel:['加速度上限','m/s²',.05,5,.8],length:['車長含貨物','m',.1,15,1],width:['車寬含貨物','m',.1,10,.6],
    margin:['每側留距','m',0,5,.1],pickup:['A 取貨','秒',0,3600,4],drop:['B 交貨','秒',0,3600,6],
    wait:['每趟另等','秒',0,3600,0]
  }
  const defaults=()=>Object.fromEntries(Object.entries(fields).map(([k,x])=>[k,x[4]]))
  const valid=(k,n)=>Object.hasOwn(fields,k)&&Number.isFinite(n)&&n>=fields[k][2]&&n<=fields[k][3]&&(k!=='vehicles'||Number.isInteger(n))
  const validConfig=c=>!!c&&Object.keys(c).length===Object.keys(fields).length&&Object.keys(fields).every(k=>valid(k,c[k]))
  function demo(){
    const z=(x,y,w,h,label,restricted=false)=>({x,y,w,h,label,restricted})
    return {height:420,scale:.04,ref:[[50,376],[300,376]],pins:[],image:'motion-demo',
      points:[[72,267],[245,267],[245,153],[555,153],[555,267],[728,267]],
      zones:[z(55,52,135,47,'原料架'),z(55,132,135,47,'週轉箱架'),z(301,202,198,93,'中央禁行區',true),
        z(293,50,214,43,'包裝耗材架'),z(610,52,135,47,'成品架'),z(610,132,135,47,'出貨架'),
        z(55,334,135,42,'備料架'),z(610,334,135,42,'空箱架')]}
  }
  const plus=(p,u,k)=>[p[0]+k*u[0],p[1]+k*u[1]]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
  const sub=(p,q)=>[p[0]-q[0],p[1]-q[1]]
  const normal=u=>[-u[1],u[0]]
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
  const nearest=(p,a,b)=>{
    const d=sub(b,a)
    return plus(a,d,clamp(dot(sub(p,a),d)/(dot(d,d)||1),0,1))
  }
  // Exact for an axis-aligned box and a straight segment, including tangency.
  function boxGap(a,b,z){
    const x=z.x+z.w,y=z.y+z.h
    if(P.hits(a,b,z)){
      const entry=(lo,hi,i)=>b[i]===a[i]?0:((b[i]>a[i]?lo:hi)-a[i])/(b[i]-a[i])
      return [0,plus(a,sub(b,a),Math.max(0,entry(z.x,x,0),entry(z.y,y,1)))]
    }
    const endpoint=p=>[Math.hypot(p[0]-clamp(p[0],z.x,x),p[1]-clamp(p[1],z.y,y)),p]
    const gap=p=>{const q=nearest(p,a,b);return [P.distance(p,q),q]}
    return [endpoint(a),endpoint(b),...[[x,y],[x,z.y],[z.x,y],[z.x,z.y]].map(gap)].reduce((m,v)=>v[0]<m[0]?v:m)
  }
  function atDistance(seg,d){
    const angle=seg.heading+seg.curvature*d
    if(!seg.curvature)return {point:plus(seg.a,seg.u,d),angle}
    return {point:plus(seg.center,[Math.sin(angle),-Math.cos(angle)],1/seg.curvature),angle}
  }
  // Circular fillets use the requested radius exactly. A short straight cannot
  // be borrowed twice by adjacent bends. No silent radius reductions.
  function geometry(plan,c,closed=false){
    if(!validConfig(c))return {ok:false,error:'請核對模擬參數。'}
    if(!P.check(plan)||!plan.scale)return {ok:false,error:'請先用等比例平面圖標定距離。'}
    const m=plan.scale,W=800*m,H=plan.height*m
    if(Math.max(W,H)>10000||Math.min(W,H)<.1)return {ok:false,error:'請核對圖面比例。模擬支援最長邊 10 公里以內的圖面。'}
    const points=plan.points.map(([x,y])=>[x*m,y*m])
    const zones=plan.image?plan.zones||[]:Array.from({length:12},(_,i)=>({
      x:230+58*(i%6),y:i<6?88:225,w:50,h:47,label:'示意貨架 '+(i+1),restricted:false
    }))
    const boxes=zones.map(z=>({...z,x:z.x*m,y:z.y*m,w:z.w*m,h:z.h*m}))
    if(closed&&!plan.image)boxes.push({x:304*m,y:148*m,w:192*m,h:64*m,label:'中央封閉區',restricted:true})
    const sweep=Math.hypot(c.length,c.width)/2+c.margin
    const world={W,H,points,boxes,sweep,raw:P.length(points),scale:m}
    const problem=(error,focus)=>({...world,ok:false,error,focus})
    if(closed&&plan.image&&!boxes.some(z=>z.restricted))return problem('這一案已封路，請先在看圖設計標出禁行區。')
    if(world.raw<.1||world.raw>10000)return problem('請確認路線長度介於 0.1 和 10,000 公尺。')
    const edges=[]
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],length=P.distance(a,b)
      if(length<.001)return problem('第 '+i+' 段太短或兩點重疊，請移除重複的路徑點。',a)
      edges.push({a,b,length,u:sub(b,a).map(x=>x/length)})
    }
    const cuts=points.map(()=>0),angles=points.map(()=>0)
    for(let i=1;i<edges.length;i++){
      const u=edges[i-1].u,v=edges[i].u
      const delta=Math.atan2(dot(normal(u),v),dot(u,v))
      if(Math.PI-Math.abs(delta)<1e-6)return problem('第 '+i+' 處折返接近 180°，請改畫迴轉空間。',points[i])
      if(Math.abs(delta)>1e-9){angles[i]=delta;cuts[i]=Math.tan(Math.abs(delta)/2)}
    }
    const parts=[],r=c.radius
    for(const [i,e] of edges.entries()){
      const sum=cuts[i]+cuts[i+1],line=e.length-r*sum
      if(line< -1e-8){
        const max=Math.floor(e.length/sum*1000)/1000
        return problem('第 '+(i+1)+' 段容不下 '+r+' m 轉彎半徑。此段幾何上限 '+max+' m，請拉開轉折點或改道。',plus(e.a,e.u,e.length/2))
      }
      const heading=Math.atan2(e.u[1],e.u[0])
      if(line>1e-9)parts.push({a:plus(e.a,e.u,r*cuts[i]),u:e.u,heading,length:line,curvature:0,limit:c.speed})
      const delta=angles[i+1]
      if(delta){
        const a=plus(e.b,e.u,-r*cuts[i+1]),side=Math.sign(delta)
        parts.push({a,center:plus(a,normal(e.u),side*r),curvature:side/r,heading,
          length:r*Math.abs(delta),limit:Math.min(c.speed,Math.sqrt(c.accel*r))})
      }
    }
    const path=[points[0]]
    let gap=Infinity,hit,focus
    for(const seg of parts){
      const rad=Math.abs(seg.length*seg.curvature)
      // Every curved point is at most 'sag' away from its chord (<= 1 mm).
      const count=rad?Math.ceil(rad/Math.min(Math.PI/32,2*Math.acos(1-.001/r))):1
      const sag=rad?r*(1-Math.cos(rad/count/2)):0
      for(let j=1;j<=count;j++){
        const a=path.at(-1),b=atDistance(seg,seg.length*j/count).point
        const consider=(distance,at,label)=>{
          const free=distance-sag-sweep
          if(free<gap){gap=free;hit=label;focus=at}
        }
        for(const pt of [a,b])consider(Math.min(pt[0],pt[1],W-pt[0],H-pt[1]),pt,'圖面邊界')
        for(const z of boxes)consider(...boxGap(a,b,z),z.label||'標註區')
        path.push(b)
      }
    }
    Object.assign(world,{path,gap,distance:parts.reduce((n,s)=>n+s.length,0),turns:parts.filter(s=>s.curvature).length})
    if(gap<=1e-8)return problem('車身包絡與「'+hit+'」留距不足。請調整路線，或核對含貨外形與標註。',focus)
    const total=timeProfile(parts,c.accel)
    return {...world,ok:true,parts,total}
  }
  // Forward and backward sweeps bound the attainable speed at every junction.
  // Each part then has an exact triangular or trapezoidal longitudinal profile.
  function timeProfile(parts,a){
    const v=[0,...parts.map(s=>s.limit)]
    v[parts.length]=0
    for(const [i,s] of parts.entries())v[i+1]=Math.min(v[i+1],Math.sqrt(v[i]**2+2*a*s.length),parts[i+1]?.limit??0)
    for(let i=parts.length-1;i>=0;i--)v[i]=Math.min(v[i],Math.sqrt(v[i+1]**2+2*a*parts[i].length))
    let t=0
    for(const [i,s] of parts.entries()){
      const start=v[i],end=v[i+1],top=Math.min(s.limit,Math.sqrt(a*s.length+(start**2+end**2)/2))
      const up=Math.max(0,(top-start)/a),down=Math.max(0,(top-end)/a)
      const steady=Math.max(0,(s.length-(top+start)*up/2-(top+end)*down/2)/top)
      Object.assign(s,{t,start,end,top,up,down,aMax:a,duration:up+down+steady})
      t+=s.duration
    }
    return t
  }
  function pose(g,time){
    const t=clamp(time,0,g.total)
    const s=g.parts.find(p=>p.t+p.duration>=t)||g.parts.at(-1)
    const x=t-s.t,y=s.duration-x
    let speed,d
    if(x<s.up){speed=s.start+x*s.aMax;d=x*(s.start+speed)/2}
    else if(y<s.down){speed=s.end+y*s.aMax;d=s.length-y*(s.end+speed)/2}
    else{speed=s.top;d=(s.start+s.top)*s.up/2+(x-s.up)*speed}
    return {...atDistance(s,clamp(d,0,s.length)),speed:Math.max(0,speed),bend:!!s.curvature}
  }
  // Conservative separation in continuous time, including self-crossings.
  // During one slab a centre moves <= vmax * dt/2 from its midpoint. For any
  // two possibly overlapping slabs, forbid entry lags up to their outer ends.
  function headway(g,c){
    const divisions=240,dt=g.total/divisions
    const locations=Array.from({length:divisions},(_,i)=>pose(g,(i+.5)*dt).point)
    const reach=2*g.sweep+c.speed*dt+1e-7
    let delta=0
    for(let i=0;i<divisions;i++)for(let j=divisions-1;j>i+delta;j--){
      if(P.distance(locations[i],locations[j])<=reach){delta=j-i;break}
    }
    return (delta+1)*dt+.001
  }

  // The two endpoints have off-lane queues and one loading berth each. Process
  // requests FIFO. Equal transit times imply monotone arrivals at both berths.
  function reserve(g,c,rules,interval){
    const horizon=3600*(1-(rules.reserve||0)/100)
    const tracks=Array.from({length:c.vehicles},()=>[])
    const requests=[],berths=[0,0],events=[],finish=[]
    const totals={lane:0,berth:0}
    const pauses=c.wait+(rules.buffer||0)
    let last=null,turn=0,firstDelay=null
    function span(id,kind,start,end,station){
      if(end<=start||start>=horizon)return
      const event={kind,start,end,station}
      tracks[id].push(event)
      if(kind==='lane'||kind==='berth'){
        totals[kind]+=Math.min(end,horizon)-start
        if(kind==='lane'&&(!firstDelay||firstDelay.start>start))firstDelay=event
      }
    }
    function dispatch(id,station,arrival){
      if(arrival>=horizon)return
      const service=Math.max(berths[station],arrival)
      const end=service+(station?c.drop:c.pickup)
      berths[station]=end
      span(id,'berth',arrival,service,station)
      span(id,station?'unload':'load',service,end,station)
      const ready=end+(station?0:pauses)
      span(id,'hold',end,ready,station)
      requests.push({id,station,ready,order:turn++})
    }
    tracks.forEach((_,id)=>dispatch(id,0,0))
    while(requests.length){
      requests.sort((a,b)=>a.ready-b.ready||a.order-b.order)
      const {id,station,ready}=requests.shift()
      const earliest=last?(last.station===station?last.start+interval:last.end+.25):0
      const start=Math.max(earliest,ready),end=start+g.total
      span(id,'lane',ready,start,station)
      if(start>=horizon)continue
      last={id,station,start,end}
      events.push(last)
      span(id,station?'back':'out',start,end,station)
      if(station&&end<=horizon+1e-9)finish.push({id,end})
      dispatch(id,1-station,end)
    }
    const free=2*g.total+c.pickup+c.drop+pauses
    const ideal=Math.floor(horizon/free+1e-10)*c.vehicles
    const switches=events.reduce((n,e,i)=>n+(i>0&&events[i-1].station!==e.station?1:0),0)
    return {tracks,events,finish,totals,firstDelay,free,horizon,ideal,interval,switches,count:finish.length,
      preview:Math.min(horizon,finish[c.vehicles-1]?.end||finish[0]?.end||horizon)}
  }
  const limits={reserve:[0,99],buffer:[0,86400],q:[1,100000],fleet:[0,1000],minLoad:[0,86400],minWait:[0,86400],minCycle:[0,21000000],station:[0,86400]}
  const rulesOK=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.entries(o).every(([k,x])=>
    Object.hasOwn(limits,k)&&Number.isFinite(x)&&x>=limits[k][0]&&x<=limits[k][1]&&(!['fleet','q'].includes(k)||Number.isInteger(x)))
  function rulesFor(s,guard={},base=s){
    const r={}
    for(const [k,v] of Object.entries({reserve:s.v.reserve,buffer:guard.buffer,q:s.v.q,fleet:guard.fleet,
      minLoad:Math.max(guard.minLoad||0,guard.load?base.v.load||0:0),minWait:guard.wait?base.v.wait:null,
      minCycle:guard.cycle?base.v.c:null,station:s.dailyPlan?.station}))if(v!=null)r[k]=v
    return r
  }
  function run(plan,c,rules={},closed=false){
    const g=geometry(plan,c,closed)
    if(!g.ok)return g
    const fail=error=>({...g,ok:false,error})
    if(!rulesOK(rules))return fail('請核對案件條件。')
    if(rules.fleet===0)return fail('本案限制不增購，請先在案件資料確認現有台數。')
    if(c.vehicles>rules.fleet)return fail('本案最多 '+rules.fleet+' 台，請降低車數後再試。')
    if(c.pickup+c.drop+1e-9<rules.minLoad)return fail('裝卸合計不能低於本案的 '+rules.minLoad+' 秒。')
    if(c.drop+1e-9<rules.station)return fail('B 站交貨時間須涵蓋本案共用站占用 '+rules.station+' 秒。')
    if(c.wait<rules.minWait)return fail('本案須保留每趟等待 '+rules.minWait+' 秒。')
    if(2*g.total+c.pickup+c.drop+c.wait<rules.minCycle)return fail('低於案件鎖定的單趟時間，請核對分段或另等秒數。')
    const interval=headway(g,c),schedule=reserve(g,c,rules,interval)
    const alternative=vehicles=>reserve(g,{...c,vehicles},rules,interval).count
    const fewer=c.vehicles>1?alternative(c.vehicles-1):null
    const more=c.vehicles<Math.min(8,rules.fleet??8)?alternative(c.vehicles+1):null
    return {...g,schedule,more,fewer,settings:{...c},rules:{...rules}}
  }
  function frame(result,time){
    const {schedule:s}=result,t=clamp(time,0,s.horizon)
    return s.tracks.map((events,id)=>{
      let a=0,b=events.length
      while(a<b){const m=(a+b)>>1;if(events[m].end<=t)a=m+1;else b=m}
      const step=events[a]||{kind:'idle',station:0,start:t,end:t}
      const info={...step,id,remaining:step.end-t}
      if(step.kind!=='out'&&step.kind!=='back')return info
      const elapsed=t-step.start
      return {...info,...pose(result,step.station?result.total-elapsed:elapsed)}
    })
  }
  // Keep only the reproducible inputs in the conversation. Rebuild the
  // trajectory and the ledger when reopening a result, including after import.
  const validRecord=x=>!!x&&['demo','plan','scene'].includes(x.source)&&validConfig(x.settings)&&rulesOK(x.rules)&&
    typeof x.closed==='boolean'&&Object.keys(x).every(k=>['source','settings','rules','closed','plan'].includes(k))&&
    (x.source==='demo'?x.plan==null&&!x.closed&&Object.keys(x.rules).length===0:!!P.check(x.plan)&&!!x.plan.scale)
  const api={fields,defaults,valid,validConfig,demo,boxGap,geometry,pose,headway,run,frame,rulesFor,validRecord}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.Motion=api
})(globalThis,typeof module==='object'&&module.exports?require('./plan.js'):globalThis.Plan)
