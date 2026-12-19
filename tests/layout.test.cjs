const test=require('node:test')
const assert=require('node:assert/strict')
const E=require('../dist/engine')
const P=require('../dist/plan')
const L=require('../dist/layout')
const V=require('../dist/vision')
const F=require('../dist/flow')
const AI=require('../dist/assist')
const M=require('../dist/advisor')
const {interpret,config,handle}=require('../scripts/gateway.cjs')(AI)
const box=(x,y,w,h,label='設備')=>({x,y,w,h,label,confidence:'clear',kind:'machine'})
const plan=()=>({view:'plan',observation:'左側取貨，右側交貨。',objects:[box(44,377,156,246),box(390,248,220,444,'貨架'),box(805,377,151,246)],
  docks:[{station:'A',x:240,y:500},{station:'B',x:765,y:500}]})
const scene=(source='ai')=>L.create(plan(),'test-image',480,source)
const scale={type:'scale',ref:[[40,432],[200,432]],meters:10}
const last=p=>p.turns[p.cursor]
function push(p,t,msg=''){
  const out=F.finalize(p,t,msg)
  E.push(p,out)
  return out
}
function say(p,msg){
  const prev=last(p)
  return push(p,F.local(prev,msg,{ai:true})||E.respond(prev,msg),msg)
}
function fresh(s=scene()){
  const p=E.newCase('',0)
  push(p,L.turn(last(p),'圖面核對',s))
  return p
}
const image='data:image/jpeg;base64,/9j/AA=='
test('normalizes only bounded visual observations and rejects invalid coordinates and duplicate stops',()=>{
  const input=plan()
  const out=V.parse({...input,points:[[1,2]],route:'直接套用',cost:50,edits:[],objects:input.objects.map(o=>({...o,extra:'ignore'}))})
  assert.deepEqual(out,input)
  for(const patch of [{view:'unknown_device'},{objects:[box(900,0,101,100)]},{objects:[box(0,0,1,0)]},
    {objects:[box(.25,21,200,40)]},{objects:Array(13).fill(box(2,2,2,2))},{docks:[input.docks[0],input.docks[0]]},
    {docks:[{station:'C',x:200,y:300}]},{observation:'x'.repeat(301)},{objects:[{...input.objects[0],kind:'vehicle'}]}])
    assert.throws(()=>V.parse({...input,...patch}),/invalid_vision/)
})
test('a photo or unknown view can be annotated but never yields docks, measurement or a route trial',()=>{
  for(const view of ['photo','unknown']){
    const s=L.create({...plan(),view},'ref',600,'ai')
    assert.deepEqual(s.docks,[])
    assert.equal(L.solve(s).selected,undefined)
    assert.throws(()=>L.edit(s,scale))
    assert.throws(()=>L.edit(s,{type:'locate',station:'A',x:22,y:22}))
    const p=fresh(s)
    assert.equal(say(p,'第二號是柱子').scene.objects[1].label,'柱子')
    assert.equal(say(p,'試算路線').trial,null)
    assert.ok(!L.valid({...s,docks:plan().docks}))
    assert.ok(!L.valid({...s,ref:scale.ref,scale:.1}))
  }
})
test('the local pixel detector reads isolated filled objects, rejects text-sized fragments and never invents semantic labels',()=>{
  const width=400,height=240,rgba=new Uint8ClampedArray(width*height*4).fill(255)
  const rect=(x,y,w,h)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)rgba.set([33,70,90,255],4*(j*width+i))}
  assert.deepEqual(V.detect(rgba,width,height).objects,[])
  rect(14,90,65,59);rect(160,60,80,106);rect(322,90,65,59);rect(74,10,3,3)
  const r=V.detect(rgba,width,height)
  assert.equal(r.objects.length,3)
  assert.ok(r.objects.every(o=>o.confidence==='uncertain'&&o.kind==='unknown'))
  assert.ok(r.docks[0].x<r.docks[1].x)
  assert.equal(L.solve(L.create(r,'local',480,'local')).rows.length,2)
  assert.throws(()=>V.detect([],2048,2048))
  assert.match(V.sample(),/A · INPUT/)
})
test('real CLI fixture geometry prefers the shorter passage and keeps scale strictly user supplied',()=>{
  const raw=scene(),unscaled=L.solve(raw)
  assert.deepEqual(unscaled.rows.map(r=>r.side),['下側','上側'])
  assert.ok(unscaled.rows.every(r=>r.meters===null))
  const s=L.edit(raw,scale),a=L.solve(s)
  assert.deepEqual(a.rows.map(r=>r.meters),[39.27,42.87])
  assert.deepEqual(a.rows.map(r=>r.turns),[2,2])
  assert.ok(a.rows.every(r=>P.check(r.plan)&&!P.blocked(r.plan)))
  assert.equal(raw.scale,null)
  assert.throws(()=>L.edit(s,{...scale,ref:[[0,0],[0,0]]}))
  assert.throws(()=>L.edit(s,{...scale,meters:-10}))
  assert.equal(L.valid({...s,height:8000}),false)
  assert.equal(L.valid({...s,choice:'unknown'}),false)
})
test('only the built-in sample has a known reference, plain uploads ask for user points',()=>{
  const p=fresh(scene('sample'))
  assert.equal(say(p,'用圖上 10 m 定比例').scene.scale,1/16)
  assert.equal(F.local(last(fresh()),'用圖上 10 m 定比例').command,'annotate')
  assert.equal(F.local(last(p),'走上側',{image:true}),null)
})
test('route and dock corrections are replayable without moving the confirmed draft',()=>{
  const p=fresh(L.edit(scene(),scale)),base=E.clone(last(p).s)
  const first=say(p,'2 號是貨架')
  assert.equal(first.scene.objects[1].kind,'rack')
  const a=say(p,'A 站放在 1 號右側')
  assert.equal(L.position(a.scene,'A')[0],188)
  assert.equal(say(p,'走上側').scene.choice,'上側')
  assert.deepEqual(L.solve(say(p,'上側不能走').scene).rows.map(r=>r.side),['下側'])
  assert.match(say(p,'走上側').note,/沒有/)
  assert.equal(L.solve(say(p,'恢復上側').scene).rows.length,2)
  const before=L.solve(last(p).scene).best.meters
  const moved=say(p,'把 B 站往右移 1 公尺')
  assert.equal(L.solve(moved.scene).best.meters,before+1)
  assert.match(say(p,'把 B 站往右移 100 公尺').note,/超出/)
  assert.deepEqual(last(p).s,base)
  const old=E.clone(p);old.cursor=1
  assert.equal(L.resume(old).scene.objects[1].kind,'machine')
  assert.equal(L.resume(old,p.cursor),null)
  assert.ok(L.valid(L.resume(E.clone(p)).scene))
  assert.deepEqual(L.resume(E.clone(p)).s,base)
})
test('a wall across the full frame, missing docks and both directions closed all stop trial creation',()=>{
  const s=scene()
  const wall=L.edit(s,{type:'box',x:500,y:0,w:15,h:1000})
  assert.equal(L.solve(wall).rows.length,0)
  assert.equal(L.stage(last(fresh(wall))).trial,null)
  assert.equal(L.solve({...s,docks:[]}).rows.length,0)
  const p=fresh()
  say(p,'上面不能走')
  const empty=say(p,'下側不能走')
  assert.deepEqual(L.solve(empty.scene).rows,[])
  assert.match(empty.detail,/已排除/)
  assert.equal(say(p,'試算路線').trial,null)
  const ok=say(p,'恢復上側')
  assert.equal(L.solve(ok.scene).selected.side,'上側')
})
test('adding a no-go region recomputes the route and detects impossible or overlapping stops',()=>{
  const s=scene(),top=L.edit(s,{type:'box',x:380,y:0,w:240,h:260})
  assert.deepEqual(L.solve(top).rows.map(x=>x.side),['下側'])
  const undo=L.edit(top,{type:'remove',index:3})
  assert.deepEqual(undo,s)
  assert.throws(()=>L.edit(s,{type:'locate',station:'A',x:400,y:300}))
  assert.throws(()=>L.edit(s,{type:'move',station:'B',side:'左',meters:2}),/比例/)
  assert.throws(()=>L.edit(s,{type:'remove',index:40}))
  const blocked=L.edit(s,{type:'box',x:233,y:460,w:20,h:100})
  assert.match(L.solve(blocked).why,/停靠點/)
  assert.equal(L.solve({...s,docks:s.docks.map(o=>({...o,x:250}))}).rows.length,0)
})
test('new route invalidates old travel and financial evidence, keeps the original draft until acceptance',()=>{
  const p=E.newCase('',0)
  const old=E.patch(last(p).s,{dist:100,cost:400000,save:20000},'客戶給')
  old.v.c=150;old.src.c='實測'
  last(p).s=old
  const before=E.clone(old)
  push(p,L.turn(last(p),'辨識這張平面圖',L.edit(scene(),scale)))
  const t=say(p,'試算路線')
  assert.equal(t.layoutTrial,true)
  assert.equal(t.trial.v.dist,39.27)
  assert.equal(t.trial.src.dist,'圖面量測')
  assert.equal(t.trial.v.c,undefined)
  assert.equal(t.trial.v.cost,undefined)
  assert.equal(t.trial.v.save,undefined)
  assert.equal(t.trial.plan.zones.length,3)
  assert.deepEqual(t.s,before)
  const approved=say(p,'套用到草稿')
  assert.equal(approved.s.v.dist,39.27)
  assert.deepEqual(approved.s.customer,before.customer)
  assert.deepEqual(old,before)
  assert.equal(approved.s.plan.image,'test-image')
})
test('unscaled trial clears stale distance, respects closed routes and prevents fixed-arm transport estimates',()=>{
  const p=fresh(),t=say(p,'試算路線')
  assert.equal(t.trial.v.dist,undefined)
  assert.equal(t.trial.v.c,undefined)
  const arm=E.example(1)
  assert.equal(L.stage(L.turn(arm,'檢查',scene())).trial,null)
  const blocked=E.example(0);blocked.s.blocked=true
  const held=L.stage(L.turn(blocked,'檢查',scene()))
  assert.match(held.note,/封路/)
  assert.equal(held.trial,null)
  const marked=L.edit(scene(),{type:'box',x:450,y:300,w:100,h:200})
  assert.ok(L.stage(L.turn(blocked,'檢查',marked)).trial)
  const blank=L.stage(L.turn(null,'檢查',scene()))
  assert.equal(blank.trial.kind,'')
})
test('zones survive 2D editing, checks reject edge contact and arbitrary serialized markup',()=>{
  const p=L.solve(L.edit(scene(),scale)).best.plan
  assert.ok(P.check(p))
  assert.ok(P.blocked({...p,points:[p.points[0],p.points.at(-1)]}))
  assert.ok(P.hits([20,20],[30,30],{x:30,y:30,w:10,h:10}))
  assert.ok(!P.hits([20,20],[29,29],{x:30,y:30,w:10,h:10}))
  assert.throws(()=>P.moveStation(p,'A','右',10))
  const fake={...p,zones:[{...p.zones[0],x:'0"><script>'}]}
  assert.ok(!P.check(fake))
  assert.ok(!P.check({...p,zones:[{...p.zones[0],w:-5}]}))
  assert.doesNotMatch(P.boxes([{...p.zones[0],label:'<img src=x>'}]),/<img/)
  assert.ok(!P.check({...p,zones:new Array(13).fill(p.zones[0])}))
})
test('120 generated scenes never show paths crossing an annotated rectangle',()=>{
  let count=0
  for(let i=0;i<120;i++){
    const raw=plan()
    raw.objects=[box(350+i%9,100+(i*11)%250,165,360),box(670,(i*17)%720,58,120)]
    if(i%2)raw.docks=[{station:'A',x:480,y:25},{station:'B',x:480,y:932}]
    const s=L.create(raw,'grid',240+(i%8)*95,'ai')
    for(const r of L.solve(s).rows){
      count++
      assert.ok(P.check(r.plan))
      assert.deepEqual(r.points[0],L.position(s,'A'))
      assert.deepEqual(r.points.at(-1),L.position(s,'B'))
      for(let j=1;j<r.points.length;j++){
        const a=r.points[j-1],b=r.points[j]
        for(const o of r.plan.zones){
          // Independent interval overlap test for horizontal and vertical legs.
          assert.ok(a[0]===b[0]||a[1]===b[1])
          assert.ok(Math.max(a[0],b[0])<o.x||Math.min(a[0],b[0])>o.x+o.w||
            Math.max(a[1],b[1])<o.y||Math.min(a[1],b[1])>o.y+o.h)
        }
      }
    }
  }
  assert.ok(count>=200)
})
test('one-shot layout calls use a separate schema and omit all previous context and model-injected edits',async()=>{
  const cfg=config({OPENAI_API_KEY:'dummy'})
  const payload={text:'請標註',task:'layout',image,context:{draft:{v:{cost:500000}},history:[{user:'private'}]}}
  const result=await interpret(cfg,payload,async(url,init)=>{
    const body=JSON.parse(init.body)
    assert.deepEqual(body.text.format.schema,V.schema)
    assert.equal(body.store,false)
    assert.deepEqual(JSON.parse(body.input[0].content[0].text),{message:payload.text})
    assert.equal(body.input[0].content[1].image_url,image)
    assert.doesNotMatch(init.body,/private|500000/)
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[
      {type:'output_text',text:JSON.stringify({...plan(),edits:[{field:'n',value:8}]})}
    ]}]})
  })
  assert.deepEqual(result,plan())
  await assert.rejects(interpret(cfg,{...payload,image:null},()=>assert.fail()),/invalid_image/)
  await assert.rejects(interpret(cfg,{...payload,image:'https://example.org/file'},()=>assert.fail()),/invalid_image/)
  const bad={...plan(),objects:[box(-100,5,10,5)]}
  await assert.rejects(interpret({mode:'codex',vision:true,invoke:async()=>JSON.stringify(bad)},payload),/invalid_response/)
  const url='http://127.0.0.1:8100'
  const r=await handle(new Request(url+'/api/assist',{method:'POST',headers:{Origin:url,'Content-Type':'application/json','X-Freeform-Opt-In':'yes'},body:JSON.stringify(payload)}),{cfg,request:()=>assert.fail()})
  assert.equal(r.status,403)
  assert.equal((await r.json()).error,'image_consent')
})
test('layout review retains constraints, has no financial edits and never attaches pixels to later packets',()=>{
  const p=E.newCase('',0)
  say(p,'不加車，因為沒預算')
  const baseline=E.clone(last(p).s)
  p.images['test-image']='DO-NOT-SEND'
  push(p,L.turn(last(p),'PRIVATE IMAGE COMMENT',scene()))
  say(p,'2 號改成私人設備')
  assert.deepEqual(last(p).s,baseline)
  const packet=AI.packet(p,'再多兩趟')
  assert.deepEqual(M.recall(p).rules,{fleet:1})
  assert.deepEqual(packet.context.memory,{fleet:1})
  assert.doesNotMatch(JSON.stringify(packet),/DO-NOT-SEND|PRIVATE IMAGE COMMENT|私人設備|沒預算|test-image/)
})
test('built worker serves both visual modules, includes the browser demo, and has no CLI package',async()=>{
  const source=require('../scripts/build-worker.cjs').build()
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default
  const get=async path=>(await worker.fetch(new Request('https://example.org/'+path),{})).text()
  assert.match(await get(''),/vision.js[^]*assist.js[^]*plan.js[^]*layout.js[^]*flow.js[^]*app.js/)
  assert.match(await get('vision.js'),/FreeformVision/)
  assert.match(await get('layout.js'),/FreeformLayout/)
  assert.doesNotMatch(source,/child_process|--ephemeral|codexConfig/)
})
