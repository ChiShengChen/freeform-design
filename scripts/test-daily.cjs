// Opt-in end-to-end check. Two real calls, synthetic inputs only.
const {once}=require('node:events')
const assert=require('node:assert/strict')
const E=require('../dist/engine'),D=require('../dist/daily'),F=require('../dist/flow')
const {server}=require('./serve.cjs')
const {codexConfig}=require('./codex.cjs')
async function main(){
  const cfg=codexConfig(),app=server(cfg),p=E.newCase('daily synthetic')
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const origin='http://127.0.0.1:'+app.address().port
  const say=msg=>{
    const t=F.local(p.turns.at(-1),msg,{ai:true,project:p})
    assert.ok(t?.daily)
    E.push(p,F.finalize(p,t,msg))
    return t
  }
  async function ask(msg){
    const prev=p.turns.at(-1),t=say(msg)
    assert.ok(D.wantsAI(prev,t))
    const data=D.packet(t,msg)
    assert.doesNotMatch(JSON.stringify(data),/daily synthetic|留在本機/)
    const res=await fetch(origin+'/api/assist',{method:'POST',signal:AbortSignal.timeout(80000),body:JSON.stringify(data),
      headers:{Origin:origin,'Content-Type':'application/json','X-Freeform-Opt-In':'yes',Accept:'application/x-ndjson'}})
    const stages=[]
    const out=await F.readResponse(res,stage=>stages.push(stage))
    assert.ok(stages.includes('checking'))
    const next=D.withAdvice(t,out,cfg.model)
    assert.deepEqual(next.s,E.blank())
    assert.equal(next.trial,null)
    const c=D.compare(next)
    console.log(JSON.stringify({model:cfg.model,msg,stages,advice:out,preferred:c.best?.id||null,ask:next.ask?.key||null}))
    return next
  }
  try{
    const start=await ask('這個工廠每天要搬 500 箱。')
    assert.equal(start.ask.key,'hours')
    assert.deepEqual(D.rows(start).map(x=>x.trips),[500,250,125])
    say('每天有效工時 8 小時，每趟含來回與裝卸 150 秒')
    say('每趟最多 4 箱，每箱 10 公斤')
    say('A 每台 30 萬，B 每台 42 萬，C 每台 90 萬，建置費 10 萬')
    const b=say('最多 3 台，因為留在本機')
    assert.equal(D.compare(b).best.id,'B')
    const result=await ask('所有車共用交接站，每趟占用 130 秒。請說明現在的瓶頸和設備配置建議。')
    const c=D.compare(result)
    assert.deepEqual(c.list.map(r=>r.n),[3,2,1])
    assert.deepEqual(c.possible.map(r=>r.id),['C'])
    assert.equal(c.best.cost,1000000)
    assert.match(result.aiText,/交接|共用|站/)
    assert.match(result.aiText,/C|牽引|料車/i)
    assert.equal(D.stage(result,'C').trial.v.q,16)
    console.log('PASS · 2 CLI calls · shared station changes B to C · original draft retained')
  }finally{app.close()}
}
main().catch(e=>{console.error('FAIL',/^[a-z_]+$/.test(e.message)?e.message:e.code||'daily_check');process.exitCode=1})
