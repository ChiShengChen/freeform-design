// One opted-in real CLI call using a synthetic case only. No private files.
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {server}=require('./serve.cjs')
const {codexConfig}=require('./codex.cjs')
const M=require('../dist/advisor')
const F=require('../dist/flow')
const E=require('../dist/engine')
const AI=require('../dist/assist')
async function main(){
  const cfg=codexConfig(),app=server(cfg),p=E.newCase('',0)
  function say(msg){
    const prev=p.turns.at(-1)
    const turn=M.command(prev,msg)||F.route(prev,msg)||E.respond(prev,msg)
    E.push(p,M.prepare(p,turn,msg))
  }
  say('不加車，因為今年預算鎖定')
  for(const q of [23,24,25,27,26])say('如果 '+q+' 趟呢？')
  const text='沿用這個案子一直以來的限制，請用一句話說出設備數量的上限以及該優先看哪段工時，先別調整任何數字。'
  const data=AI.packet(p,text)
  assert.deepEqual(data.context.memory,{fleet:1})
  assert.equal(data.context.history.length,4)
  assert.doesNotMatch(JSON.stringify(data),/預算鎖定/)
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const origin='http://127.0.0.1:'+app.address().port
  try{
    const response=await fetch(origin+'/api/assist',{
      method:'POST',signal:AbortSignal.timeout(80000),body:JSON.stringify(data),
      headers:{Origin:origin,'Content-Type':'application/json','X-Freeform-Opt-In':'yes',Accept:'application/x-ndjson'}
    })
    const stages=[]
    const result=await F.readResponse(response,phase=>stages.push(phase))
    assert.ok(stages.includes('checking'),'no_cli_check')
    assert.equal(result.edits.length,0,'unexpected_edits')
    const t=M.prepare(p,F.afterAI(p.turns.at(-1),text,result,cfg.model),text)
    console.log(JSON.stringify({model:cfg.model,stages,history:data.context.history.length,memory:data.context.memory,answer:result.answer}))
    assert.match(result.answer,/(?:一|1|單)\s*(?:部|台|臺|輛|車)/,'missing_fleet_limit')
    assert.equal(t.s.v.q,20,'draft')
    assert.equal(t.trial.v.q,26,'trial')
    assert.deepEqual(M.propose(t).rows.map(r=>r.id),['cycle'])
    console.log('PASS · 1 CLI call · decision retained beyond four turns · private reason omitted')
  }finally{app.close()}
}
main().catch(e=>{
  console.error('FAIL',/^[\w-]{1,40}$/.test(e.message)?e.message:'memory_check')
  process.exitCode=1
})
