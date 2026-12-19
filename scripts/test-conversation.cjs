// Two real text calls on a trusted loopback server, followed by six local turns.
// No user history or API key is needed. No latency thresholds for a remote service.
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {server}=require('./serve.cjs')
const {codexConfig}=require('./codex.cjs')
const F=require('../dist/flow')
const M=require('../dist/advisor')
const E=require('../dist/engine')
const AI=require('../dist/assist')
async function main(){
  const cfg=codexConfig(),app=server(cfg),project=E.newCase('',0)
  const initial=E.clone(project.turns[0].s)
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const origin='http://127.0.0.1:'+app.address().port
  const ask=async(text,expectLocal)=>{
    const prev=project.turns.at(-1),start=performance.now(),stages=[]
    let t=F.local(prev,text,{ai:true})
    assert.equal(!!t,expectLocal,'routing')
    if(!t){
      const response=await fetch(origin+'/api/assist',{
        method:'POST',signal:AbortSignal.timeout(80000),body:JSON.stringify(AI.packet(project,text)),
        headers:{Origin:origin,'Content-Type':'application/json','X-Freeform-Opt-In':'yes',Accept:'application/x-ndjson'}
      })
      const result=await F.readResponse(response,s=>stages.push(s))
      assert.ok(stages.includes('started')&&stages.includes('checking'),'progress')
      t=F.afterAI(prev,text,result,cfg.model)
    }
    t=F.finalize(project,t,text)
    assert.deepEqual(t.s,initial,'draft')
    E.push(project,t)
    console.log(JSON.stringify({text,via:expectLocal?'local':cfg.model,stages,
      ms:Math.round(performance.now()-start),trial:t.trial?.v,result:t.lead,next:t.ask?.key}))
    return t
  }
  try{
    const a=await ask('如果變成 26 趟呢？但老闆不想買新車。',false)
    assert.equal(a.ask?.key,'load','load')
    assert.equal(E.design(a.trial).target,138.4,'cycle')
    const b=await ask('40 秒左右，然後訂單通常都擠在早上前十分鐘。',false)
    const m=F.metrics(b)
    assert.equal(b.ask?.key,'limit','limit')
    assert.equal(b.trial.v.c,150,'gross_time')
    assert.equal(b.trial.v.load,40,'handling')
    assert.equal(m?.right?.state.v.load,28.4,'improved')
    assert.equal(m.left.completed,24,'initial_count')
    assert.equal(m.right.completed,26,'new_count')
    assert.equal((m.right.wait95/60).toFixed(1),'46.1','p95')
    const c=await ask('5 分鐘',true)
    assert.equal(F.metrics(c).right.passes,false,'deadline')
    assert.deepEqual(c.guard,{fleet:1},'fleet_limit')
    assert.deepEqual(M.propose(c).rows.map(r=>r.id),['load-even'],'combined_proposal')
    assert.equal(c.ask?.key,'canLevel')
    const d=await ask('可以分批叫料',true)
    assert.equal(d.ask?.key,'buffer')
    const preview=await ask('如果每趟多花 3 秒呢？',true)
    assert.equal(preview.stress,3)
    assert.equal(preview.guard.buffer,undefined)
    const robust=await ask('每趟預留 3 秒',true)
    assert.equal(robust.guard.buffer,3)
    const row=M.propose(robust).rows[0]
    assert.equal(row.state.v.load,25.4)
    assert.equal(row.queue.completed,26)
    assert.equal(row.queue.wait95,0)
    E.push(project,F.finalize(project,E.respond(robust,'保留原案')))
    assert.equal((await ask('如果 26 趟呢？',true)).trial.v.q,26,'fast_trial')
    assert.equal((await ask('再少兩趟',true)).trial.v.q,24,'fast_delta')
    console.log('PASS · 2 CLI calls · 6 local answers · original draft intact')
  }finally{app.close()}
}
main().catch(e=>{
  console.error('FAIL',/^[\w-]{1,40}$/.test(e.message)?e.message:'conversation_check')
  process.exitCode=1
})
