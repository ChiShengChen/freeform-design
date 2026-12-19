const test=require('node:test')
const assert=require('node:assert/strict')
const E=require('../dist/engine')
const P=require('../dist/plan')
const L=require('../dist/layout')
const M=require('../dist/motion')
const W=require('../dist/warehouse')
const UI=require('../dist/playback')
const F=require('../dist/flow')
const review=require('../dist/review')
const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)
const demo=(changes={},rules={})=>M.run(M.demo(),{...M.defaults(),...changes},rules)
const plan=(points,zones=[])=>({...M.demo(),points,zones,scale:.05})
const straight=()=>plan([[100,200],[500,200]])
const settings=(changes={})=>({...M.defaults(),...changes})
const solve=(p,c={})=>M.run(p,settings(c))
const zone=(x,y,w,h)=>({x,y,w,h,restricted:true,label:'貨架'})
const blocked=(g,re)=>{
  assert.equal(g.ok,false)
  assert.match(g.error,re)
  assert.equal(g.schedule,undefined)
}
test('the sample hour is reproducible and turns a rough estimate into complete returns',()=>{
  const g=demo(),s=g.schedule
  assert.equal(g.ok,true)
  near(g.raw,35.36)
  near(g.distance,g.raw-8+2*Math.PI)
  near(g.total,28.3622094877)
  assert.equal(g.turns,4)
  assert.deepEqual([s.ideal,s.count,g.fewer,g.more],[159,143,104,176])
  assert.equal(demo({vehicles:1}).schedule.count,53)
  assert.ok(s.firstDelay)
  near(s.firstDelay.end-s.firstDelay.start,2.25)
  const waiting=M.frame(g,s.firstDelay.start)
  assert.deepEqual(waiting.map(a=>a.kind),['lane','unload','out'])
  assert.ok(waiting[0].station===1&&!waiting[0].point)
  assert.equal(waiting[2].station,0)
  assert.match(UI.explain(g).detail,/少 16 趟/)
})
test('do not assume capacity is monotone when another car changes the FIFO lane order',()=>{
  const seven=demo({vehicles:7}),eight=demo({vehicles:8})
  assert.deepEqual([seven.schedule.count,seven.schedule.switches],[252,72])
  assert.deepEqual([eight.schedule.count,eight.schedule.switches],[153,110])
  assert.equal(seven.more,eight.schedule.count)
  assert.equal(eight.fewer,seven.schedule.count)
  assert.match(UI.explain(seven).alternatives,/多一台 153 趟（-99）/)
})
test('reject missing scale, bad dimensions, duplicate vertices, ambiguous reversal and too-short bends',()=>{
  blocked(solve(P.fresh()),/標定/)
  blocked(solve({...straight(),height:Infinity}),/標定/)
  blocked(solve(plan([[100,200],[100,200],[200,200]])),/重疊/)
  blocked(solve(plan([[100,200],[400,200],[120,200]])),/180/)
  blocked(demo({radius:3}),/第 2 段.*2.28/)
  assert.ok(demo({radius:2.28}).ok)
  for(const opts of [{vehicles:0},{vehicles:1.2},{vehicles:9},{margin:-1},{length:NaN},{accel:0},{speed:Infinity},{radius:0},{invalid:7}]){
    blocked(demo(opts),/參數/)
  }
})
test('straight route with exact triangular and trapezoidal profiles, including both rest poses',()=>{
  for(const [speed,expected] of [[2,12],[8,2*Math.sqrt(20)]]){
    const g=solve(straight(),{speed,accel:1,vehicles:1,wait:4})
    near(g.total,expected)
    assert.equal(g.turns,0)
    for(const [fraction,x] of [[0,5],[.5,15],[1,25]]){
      const pose=M.pose(g,g.total*fraction)
      near(pose.point[0],x);near(pose.point[1],10)
      near(pose.speed,fraction===.5?Math.min(speed,Math.sqrt(20)):0)
    }
    assert.equal(g.schedule.count,Math.floor(3600/(2*expected+14)))
    assert.equal(g.schedule.totals.lane+g.schedule.totals.berth,0)
  }
})
test('exact radii and continuous velocities on left and right arcs with acceleration bounds',()=>{
  for(const radius of [.05,.5,1,2.28]){
    const g=demo({radius,speed:3,accel:.7})
    let v=0,previous
    for(const p of g.parts){
      near(p.start,v)
      if(p.curvature)near(Math.abs(1/p.curvature),radius)
      for(let i=1;i<=30;i++){
        const pose=M.pose(g,p.t+p.duration*i/30)
        assert.ok(pose.speed<=p.limit+1e-7)
        if(p.curvature)near(P.distance(pose.point,p.center),radius)
        assert.ok(Math.abs(pose.speed-v)<=p.duration/30*.7+1e-7)
        if(previous)assert.ok(P.distance(previous,pose.point)<=p.limit*p.duration/30+1e-7)
        previous=pose.point;v=pose.speed
      }
    }
    near(v,0)
    near(P.distance(previous,g.points.at(-1)),0)
  }
})
test('check the whole corridor, not just the centreline or waypoints',()=>{
  const a=plan([[100,200],[500,200]],[zone(367,204,2,2)])
  assert.equal(P.blocked(a),false)
  const g=solve(a)
  blocked(g,/貨架/)
  near(g.focus[0],18.4,.06)
  const b=plan([[100,200],[500,200]],[zone(367,220,2,2)])
  near(solve(b).gap,1-Math.hypot(.5,.3)-.1)
  blocked(solve(b,{margin:.5}),/貨架/)
  blocked(solve(plan([[100,1],[600,1]])),/圖面邊界/)
  blocked(demo({width:5}),/留距不足/)
  const inside=plan([[100,200],[500,200]],[zone(390,198,1,4)])
  near(solve(inside).focus[0],19.5)
})
test('a bend cutting the inside of the polyline can hit a small obstruction',()=>{
  const p=plan([[100,200],[400,200],[400,380]],[zone(376,222,2,2)])
  assert.equal(P.blocked(p),false)
  assert.ok(solve(p,{radius:1}).ok)
  blocked(solve(p,{radius:4}),/留距/)
})
test('a closed aisle is enforced on both schematic and measured plans',()=>{
  const p={...P.fresh(),scale:.1,ref:[[0,0],[100,0]]}
  assert.ok(solve(p).ok)
  blocked(M.run(p,settings(),{},true),/中央封閉區/)
  blocked(M.run(straight(),settings(),{},true),/禁行區/)
})
test('same direction separation and opposing clearance on a crossing, including return traffic',()=>{
  const crossing=plan([[100,100],[650,320],[650,100],[100,320]])
  const a=solve(crossing,{vehicles:6,pickup:0,drop:0,accel:2,speed:4})
  assert.ok(a.schedule.interval>a.total/2)
  for(const g of [a,demo({vehicles:8}),demo({vehicles:4,pickup:0,drop:0})]){
    const events=g.schedule.events
    let together=0
    for(let i=1;i<events.length;i++){
      const x=events[i-1],y=events[i]
      if(x.station!==y.station)assert.ok(y.start>=x.end+.25-1e-9)
      else assert.ok(y.start>=x.start+g.schedule.interval-1e-9)
      for(let j=i-1;j>=0&&events[j].end>y.start;j--){
        const past=events[j]
        assert.equal(y.station,past.station)
        together++
        // Sample the actual centroid paths independently of headway's midpoint grid.
        for(let sample=0;sample<61;sample++){
          const t=y.start+(past.end-y.start)*sample/61
          const at=e=>M.pose(g,e.station?e.end-t:t-e.start).point
          assert.ok(P.distance(at(past),at(y))>2*g.sweep)
        }
      }
    }
    assert.ok(together>0)
  }
})
test('one berth per endpoint, no overlapping reservations and an accounted-for hour per vehicle',()=>{
  for(const vehicles of [1,3,5,8]){
    const g=demo({vehicles,wait:2},{reserve:12,buffer:3}),s=g.schedule
    const jobs=s.tracks.flat()
    for(const kind of ['load','unload']){
      const a=jobs.filter(e=>e.kind===kind).sort((x,y)=>x.start-y.start)
      for(let i=1;i<a.length;i++)assert.ok(a[i-1].end<=a[i].start)
    }
    for(const track of s.tracks){
      let t=0
      for(const step of track){
        near(step.start,t)
        t=step.end
      }
      assert.ok(t>=s.horizon-1e-7)
    }
    assert.equal(s.count,s.events.filter(e=>e.station&&e.end<=s.horizon).length)
    assert.ok(s.ideal>=s.count)
    near(s.horizon,3168)
    near(s.free,2*g.total+15)
  }
})
test('a partial trip earns no credit, waiting is clipped to the available work time',()=>{
  const g=demo({pickup:75},{reserve:99}),s=g.schedule
  assert.deepEqual([s.ideal,s.count,s.events.length],[0,0,0])
  near(s.totals.berth,72)
  assert.deepEqual(M.frame(g,30).map(a=>a.kind),['load','berth','berth'])
})
test('only measured scenarios are accepted and all case limits and station times are honored',()=>{
  const s={...E.blank(),plan:straight(),v:{q:120,n:2,speed:1.3,wait:2,load:18,c:90},dailyPlan:{id:'B',station:12}}
  const guard={fleet:2,minLoad:16,load:true,wait:true,cycle:true,buffer:3}
  const spec=UI.prepare({s,guard})
  const {settings:c,rules:r}=spec
  assert.deepEqual([c.pickup,c.drop,c.speed,c.vehicles,c.wait],[6,12,1.3,2,2])
  assert.deepEqual(r,{q:120,fleet:2,minLoad:18,minWait:2,minCycle:90,buffer:3,station:12})
  const call=(vals,limits)=>M.run(spec.plan,{...c,...vals},{...r,...limits})
  blocked(call({vehicles:3}),/最多/)
  blocked(call({pickup:0}),/裝卸/)
  blocked(call({pickup:10,drop:8}),/共用站/)
  blocked(call({wait:1}),/保留/)
  blocked(call({}),/鎖定/)
  blocked(call({},{fleet:0}),/不增購/)
  const allowed=call({wait:60})
  assert.equal(allowed.more,null)
  assert.match(UI.explain(allowed).goal,/還差/)
  assert.equal(UI.prepare({s:{...s,dailyPlan:{id:'C'}}}).settings,undefined)
  assert.equal(UI.prepare({s:{...s,kind:E.kinds[1]}}).settings,undefined)
  assert.equal(UI.prepare({s:{...s,plan:P.fresh()}}).next,'map')
  assert.deepEqual(UI.prepare({s,guard},true),UI.prepare(null,true))
})
test('conversation opens local controls without consuming unrelated what-ifs or static drawings',()=>{
  assert.deepEqual(UI.intent('幫我用三台車跑 3D'),{demo:false,patch:{vehicles:3}})
  assert.deepEqual(UI.intent('試試 3D 範例'),{demo:true,patch:{}})
  assert.deepEqual(UI.intent('轉彎半徑 1.25 公尺').patch,{radius:1.25})
  assert.deepEqual(UI.intent('如果 4 台呢？',true).patch,{vehicles:4})
  for(const msg of ['3D 草圖','如果 4 台呢？','如果 26 趟呢？','看圖設計','3D 幫我編造通過驗證']){
    assert.equal(UI.intent(msg),null)
  }
})
test('selected floor plan and trial are isolated from the previous drawing and replay keeps the inputs only',()=>{
  const p=E.newCase('',0),prev=p.turns[0],s=prev.s
  s.plan=straight()
  const raw={view:'plan',observation:'',objects:[{x:390,y:248,w:220,h:444,label:'貨架',confidence:'clear',kind:'machine'}],
    docks:[{station:'A',x:240,y:500},{station:'B',x:765,y:500}]}
  const scene=L.create(raw,'drawing',480,'sample'),t=L.turn(prev,'看圖',scene)
  assert.equal(UI.prepare(t).next,'markScene')
  const scale={type:'scale',ref:[[40,432],[200,432]],meters:10}
  const measured=L.change(t,'定比例',scale)
  const spec=UI.prepare(measured)
  assert.equal(spec.source,'scene')
  const sim=M.run(spec.plan,spec.settings,spec.rules,spec.closed)
  assert.ok(sim.ok)
  const trial=L.stage(measured).trial
  assert.equal(UI.prepare({s,trial}).plan.image,'drawing')
  assert.equal(spec.plan.image,'drawing')
  assert.deepEqual(spec.plan,L.solve(measured.scene).selected.plan)
  const result=E.makeTurn(s,'跑模擬',{trial,motion:spec,tool:'motion',ask:null,...UI.explain(sim)})
  const copy=structuredClone(result)
  const out=F.finalize(p,result)
  review.refresh(out)
  assert.deepEqual([out.s,out.trial,out.lead,out.ask],[copy.s,copy.trial,copy.lead,null])
  const stored=JSON.parse(JSON.stringify(out.motion))
  assert.ok(M.validRecord(stored))
  assert.equal(M.run(stored.plan,stored.settings,stored.rules,stored.closed).schedule.count,sim.schedule.count)
  assert.equal(stored.schedule,undefined)
  assert.equal(stored.plan.image,'drawing')
  assert.notEqual(out.s.plan.image,stored.plan.image)
  trial.plan.points[0][0]=0
  assert.deepEqual(spec,stored)
})
test('invalid input snapshots and forged solver output fail validation',()=>{
  const spec=UI.prepare(null,true)
  assert.ok(M.validRecord(spec))
  for(const change of [{settings:settings({speed:-1})},{schedule:{count:999}},{rules:{fleet:10}},{closed:true},
    {plan:straight()},{source:'manual'},{source:'plan',plan:P.fresh()},{source:'plan',plan:straight(),rules:{reserve:100}},
    {source:'plan',plan:straight(),rules:{station:'12'}},{source:'scene',plan:straight(),rules:{code:'noop'}}]){
    assert.ok(!M.validRecord({...spec,...change}))
  }
})
test('warehouse frames use the simulation clock, inert image values, and visible failure marks',()=>{
  const g=demo(),w=W.scene(g,{demo:true,yaw:0,pitch:90})
  assert.match(w.svg(18),/id="simMoving"/)
  assert.equal(w.moving(0),'')
  assert.notEqual(w.moving(18),w.moving(19))
  for(const label of ['01','02','03'])assert.ok(w.moving(18).includes('>'+label+'<'))
  for(const yaw of [0,19,71,90,126,207,299]){
    const svg=W.scene(g,{yaw,image:'data:image/jpeg;base64,bad" onload="x'}).svg(15)
    assert.doesNotMatch(svg,/onload|NaN|Infinity|undefined|<image /)
  }
  assert.match(W.scene(g,{image:'data:image/jpeg;base64,/9j/AA=='}).svg(18),/<image /)
  const stop=W.scene(demo({radius:3}))
  assert.match(stop.svg(0),/>!<\/text>/)
  assert.equal(stop.moving(5),'')
})
