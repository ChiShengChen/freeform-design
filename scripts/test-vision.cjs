// One real model call on a synthetic diagram. Never uses a user's case.
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {server}=require('./serve.cjs')
const {codexConfig}=require('./codex.cjs')
const F=require('../dist/flow')
const V=require('../dist/vision')
const L=require('../dist/layout')
const fs=require('node:fs')
async function main(){
  const cfg=codexConfig(),app=server(cfg)
  const perspective=process.argv.includes('--perspective')
  const file=perspective?'freeform-perspective.jpg':'freeform-layout.jpg'
  const image='data:image/jpeg;base64,'+fs.readFileSync(require.resolve('../docs/media/'+file)).toString('base64')
  const data={task:'layout',text:perspective?'請看圖，標註重要設備，建議從 A 倉配送到 B 線的配置。':'請看這張平面圖，標出可見設備，以及 A 取貨、B 交貨旁的停靠點，提出搬運配置建議。',image}
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const origin='http://127.0.0.1:'+app.address().port
  try{
    const res=await fetch(origin+'/api/assist',{method:'POST',signal:AbortSignal.timeout(80000),body:JSON.stringify(data),
      headers:{Origin:origin,'Content-Type':'application/json','X-Freeform-Opt-In':'yes','X-Freeform-Image':'once',Accept:'application/x-ndjson'}})
    const stages=[]
    const result=V.parse(await F.readResponse(res,name=>stages.push(name)))
    console.log(JSON.stringify({model:cfg.model,stages,result}))
    assert.ok(stages.includes('checking'))
    const scene=L.create(result,'test-image',perspective?212:480,'ai')
    if(perspective){
      assert.equal(result.view,'photo')
      assert.ok(result.objects.length>=2)
      assert.equal(L.solve(scene).rows.length,0)
      assert.throws(()=>L.edit(scene,{type:'scale',ref:[[10,20],[50,20]],meters:2}))
      console.log('PASS · oblique drawing · no metric routing')
      return
    }
    assert.equal(result.view,'plan')
    assert.ok(result.objects.some(o=>o.kind==='rack'&&o.x<=500&&o.x+o.w>=500&&o.y<=500&&o.y+o.h>=500))
    assert.ok(result.docks.some(d=>d.station==='A'&&d.x<390))
    assert.ok(result.docks.some(d=>d.station==='B'&&d.x>610))
    const paths=L.solve(scene).rows
    assert.ok(paths.length>=2)
    assert.ok(paths.every(x=>x.meters===null))
    console.log('PASS · synthetic floor plan · unscaled routes',paths.map(x=>[x.side,x.turns]))
  }finally{app.close()}
}
main().catch(e=>{console.error('FAIL',/^[a-z_]+$/.test(e.message)?e.message:e.code||'vision_check');process.exitCode=1})
