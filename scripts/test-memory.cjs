// Opted-in real CLI calls using a synthetic case only. No private files.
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
  const review=process.argv.includes('--review'),explore=process.argv.includes('--explore')
  function say(msg){
    const prev=p.turns.at(-1)
    const turn=F.local(prev,msg)||E.respond(prev,msg)
    E.push(p,F.finalize(p,turn,msg))
  }
  say('不加車，因為今年預算鎖定')
  if(review){
    say('可以分批叫料')
    say('每趟預留 3 秒')
  }
  for(const q of [23,24,25,27,26])say('如果 '+q+' 趟呢？')
  const exploreText='沿用本案限制，我想知道還有哪些可走的路。請直接展開幾套全新的設計方向，兼顧工時波動與設備投入，先別動需求。'
  const text=explore?'以這一輪探索的方案為準，只解釋推薦的代號與工時目標秒數，以及它和 A 相比遇到波動會有什麼不同。不要修改任何數值或建立新方案。':review?'請讀取本案已確認的限制，告訴我每趟額外的工時緩衝是幾秒，能否均勻分批叫料。只解釋，請勿改動實測工時。':'沿用這個案子一直以來的限制，請用一句話說出設備數量的上限以及該優先看哪段工時，先別調整任何數字。'
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const origin='http://127.0.0.1:'+app.address().port
  async function ask(data){
    assert.deepEqual(data.context.memory,review?{fleet:1,flex:true,buffer:3}:{fleet:1})
    assert.equal(data.context.history.length,4)
    assert.doesNotMatch(JSON.stringify(data),/預算鎖定/)
    const response=await fetch(origin+'/api/assist',{
      method:'POST',signal:AbortSignal.timeout(80000),body:JSON.stringify(data),
      headers:{Origin:origin,'Content-Type':'application/json','X-Freeform-Opt-In':'yes',Accept:'application/x-ndjson'}
    })
    const stages=[]
    const result=await F.readResponse(response,phase=>stages.push(phase))
    assert.ok(stages.includes('checking'),'no_cli_check')
    assert.equal(result.edits.length,0,'unexpected_edits')
    const t=F.finalize(p,F.afterAI(p.turns.at(-1),data.text,result,cfg.model),data.text)
    console.log(JSON.stringify({model:cfg.model,stages,history:data.context.history.length,memory:data.context.memory,tool:result.tool,answer:result.answer}))
    return {t,result}
  }
  try{
    if(explore){
      assert.equal(F.local(p.turns.at(-1),exploreText,{ai:true}),null)
      const first=await ask(AI.packet(p,exploreText))
      assert.equal(first.result.tool,'explore','wrong_tool')
      assert.equal(first.t.s.v.q,20,'draft')
      E.push(p,first.t)
    }
    const data=AI.packet(p,text)
    if(explore){
      assert.equal(data.context.exploration.recommended,'B')
      assert.deepEqual(data.context.exploration.options.map(o=>o.n),[1,1,1])
    }
    const {t,result}=await ask(data)
    if(explore){
      assert.equal(result.tool,'none')
      assert.match(result.answer,/B/i,'missing_option')
      assert.match(result.answer,/135\.4/,'missing_seconds')
      assert.equal(t.trial.v.c,150,'measurement')
      assert.equal(t.explore.by,'balanced')
    }else if(review){
      assert.match(result.answer,/(?:三|3)\s*秒/,'missing_buffer')
      assert.match(result.answer,/分批|均勻/,'missing_level')
      assert.equal(t.trial.v.c,150,'measurement')
      assert.equal(M.propose(t).rows[0].cycle,135.4,'design_target')
    }else assert.match(result.answer,/(?:一|1|單)\s*(?:部|台|臺|輛|車)/,'missing_fleet_limit')
    assert.equal(t.s.v.q,20,'draft')
    assert.equal(t.trial.v.q,26,'trial')
    assert.deepEqual(M.propose(t).rows.map(r=>r.id),['cycle'])
    console.log('PASS · '+(explore?'2 CLI calls':'1 CLI call')+' · decision retained beyond four turns · private reason omitted')
  }finally{app.close()}
}
main().catch(e=>{
  console.error('FAIL',/^[\w-]{1,40}$/.test(e.message)?e.message:'memory_check')
  process.exitCode=1
})
