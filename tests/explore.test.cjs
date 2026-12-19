const test=require('node:test')
const assert=require('node:assert/strict')
const E=require('../dist/engine')
const M=require('../dist/advisor')
const AI=require('../dist/assist')
const F=require('../dist/flow')
const X=require('../dist/explore')
const last=p=>p.turns[p.cursor]
const fresh=()=>E.newCase('',0)
function push(p,turn,msg=''){
  const t=F.finalize(p,turn,msg)
  assert.ok(X.validTurn(t))
  E.push(p,t)
  return t
}
function say(p,msg){
  const prev=last(p)
  const t=F.local(prev,msg,{variants:p.variants})||E.respond(prev,msg)
  assert.ok(!t.command,msg)
  return push(p,t,msg)
}
function example(){
  const p=fresh()
  say(p,'如果 26 趟呢？')
  say(p,'幫我找幾種方案')
  return p
}
const burst='假設上下料 40 秒，訂單都擠在前 10 分鐘。'
test('explore a new set without saved variants, keep stable IDs and state under objective changes',()=>{
  const p=example(),original=E.clone(last(p))
  const {rows,winner}=X.search(last(p))
  const ids=rows.map(x=>[x.id,x.n,x.cycle,x.max,x.score])
  assert.deepEqual(ids,[['A',1,138.4,26,0],['B',2,150,48,3],['C',1,135.4,26,2],['D',1,133.4,26,3]])
  assert.equal(winner.id,'C')
  assert.match(last(p).detail,/22 趟/)
  for(const [msg,id] of [['哪個最穩？','D'],['產能優先','B'],['成本優先',undefined],['均衡','C']]){
    const t=say(p,msg),x=X.search(t)
    assert.equal(x.winner?.id,id)
    assert.deepEqual(x.rows.map(o=>[o.id,o.n,o.cycle,o.max,o.score]),ids)
    assert.deepEqual(t.s,original.s)
    assert.deepEqual(t.trial,original.trial)
  }
  assert.deepEqual(p.turns[2],original)
  assert.equal(p.variants,undefined)
})
test('quoted totals are user supplied, never inferred from unit count or copied from another design',()=>{
  const p=fresh()
  last(p).s=E.patch(last(p).s,{cost:800000,save:25000},'客戶給')
  const initial=E.clone(last(p).s)
  const comparison=say(p,'成本優先')
  assert.equal(X.search(comparison).rows[0].cost,800000)
  assert.ok(X.search(comparison).rows.slice(1).every(o=>o.cost===null&&!o.state.v.save))
  const t=say(p,'如果 26 趟呢？')
  assert.equal(X.search(t).winner,undefined)
  assert.match(t.lead,/還缺總投資/)
  assert.ok(X.search(t).rows.every(o=>o.cost===null&&!o.state.v.save))
  const a=say(p,'方案 A 報價 12 萬'),b=say(p,'方案 B 報價 NT$ 100,000')
  assert.equal(X.search(a).winner.cost,120000)
  assert.equal(X.search(b).winner.id,'B')
  assert.match(b.detail,/最低成本未定/)
  const all=push(p,X.setQuotes(b,{C:150000,D:220000}))
  assert.equal(X.search(all).missing,0)
  assert.doesNotMatch(all.detail,/未定/)
  assert.match(all.detail,/少 NT\$ 20,000/)
  assert.equal(X.search(say(p,'穩定優先')).winner.cost,220000)
  const trial=say(p,'試算方案 B')
  assert.deepEqual(trial.s,initial)
  assert.equal(trial.trial.v.cost,100000)
  assert.equal(trial.trial.v.save,undefined)
  assert.equal(E.calculate(trial.trial).payback,null)
  const ok=say(p,'套用到草稿')
  assert.equal(ok.s.v.n,2)
  assert.equal(ok.s.v.cost,100000)
  assert.deepEqual(ok.s.customer,initial.customer)
})
test('missing, invalid, stale and cleared quotes cannot become a winner or edit the draft',()=>{
  const p=example(),t=say(p,'成本優先')
  assert.equal(X.pick(t,'Z'),null)
  for(const n of [-1,0,.1,1e13,Infinity,NaN,'125000',{}])assert.equal(X.quote(t,'A',n),null)
  assert.equal(X.setQuotes(t,{A:230000,B:-1}),null)
  for(const msg of ['方案 A 報價 -2 萬','方案 Z 報價 8 萬','方案 C 報價 0 元','方案 A 報價 1.3 元']){
    const u=say(p,msg)
    assert.match(u.note,/尚未寫入/)
    assert.equal(X.search(u).winner,undefined)
    assert.deepEqual(u.s,t.s)
  }
  const good=say(p,'A 報價 12.5 萬')
  assert.equal(X.search(good).winner.cost,125000)
  const tampered=E.clone(good)
  tampered.explore.quotes.A.key='wrong option'
  assert.equal(X.search(tampered).winner,undefined)
  assert.equal(X.search(say(p,'清除方案 A 報價')).winner,undefined)
  say(p,'方案 A 報價 105000 元')
  const changed=say(p,'改成 30 趟')
  assert.equal(changed.trial.v.q,30)
  assert.equal(changed.explore.by,'cost')
  assert.equal(X.search(changed).winner,undefined)
  assert.match(changed.note,/重新核對報價/)
})
test('undo, JSON reload and branching recover only that case and the visible quote set',()=>{
  const p=example()
  say(p,'方案 C 報價 10 萬')
  say(p,'成本優先')
  const reloaded=JSON.parse(JSON.stringify(p))
  assert.equal(X.search(last(reloaded)).winner.id,'C')
  reloaded.cursor-=2
  assert.equal(X.search(last(reloaded)).missing,4)
  say(reloaded,'穩定優先')
  assert.equal(reloaded.turns.length,reloaded.cursor+1)
  assert.equal(X.search(last(reloaded)).missing,4)
  assert.equal(X.search(last(p)).missing,3)
  assert.equal(X.search(last(example())).missing,4)
})
test('choice by name or recommendation is a separate trial, never an implicit acceptance',()=>{
  const p=example()
  const t=say(p,'套用到草稿')
  assert.equal(t.s.v.q,20)
  assert.match(t.note,/先選/)
  const u=say(p,'試算推薦方案')
  assert.equal(u.trial.v.c,135.4)
  assert.equal(u.s.v.c,150)
  assert.ok(!u.explore)
  const a=say(p,'套用')
  assert.equal(a.s.v.c,135.4)
  assert.equal(a.s.v.q,26)
  assert.equal(a.s.customer.q,20)
})
test('one-sentence demand and exploration, temporary fleet scope and permanent rejections',()=>{
  const p=fresh()
  const t=say(p,'每小時 26 趟，幫我找幾種方案')
  assert.equal(t.trial.v.q,26)
  assert.equal(t.s.v.q,20)
  say(p,'如果不加車呢？')
  say(p,'自主探索')
  const scoped=say(p,'產能優先')
  assert.ok(X.search(scoped).rows.every(x=>x.n===1))
  assert.deepEqual(M.recall(p).rules,{})
  const q=example()
  const cap=say(q,'不能加車，因為年度預算已鎖定')
  assert.equal(cap.guard.fleet,1)
  assert.ok(X.search(cap).rows.every(x=>x.n===1))
  const locked=say(q,'不能縮短整趟工時')
  assert.equal(X.search(locked).rows.length,0)
  assert.match(locked.lead,/沒有可推薦/)
  const released=say(q,'可以加車了')
  assert.deepEqual(X.search(released).rows.map(x=>x.n),[2])
  assert.match(released.lead,/只有/)
})
test('a queue deadline is a question, never a new cycle, and a buffer is counted once',()=>{
  const p=example()
  say(p,'不加車')
  assert.equal(say(p,burst).ask.key,'limit')
  const t=say(p,'5 分鐘')
  assert.equal(t.burst.limit,300)
  assert.equal(t.trial.v.c,150)
  assert.equal(t.ask.key,'canLevel')
  const choices=X.search(t)
  assert.ok(choices.rows.length&&choices.rows.every(o=>o.needsLevel))
  assert.deepEqual(choices.rows.map(o=>o.state.v.load),[28.4,25.4,23.4])
  assert.equal(say(p,'可以').guard.flex,true)
  const buffered=say(p,'預留 3 秒')
  assert.deepEqual(X.search(buffered).rows.map(o=>o.effective),[138.4,135.4,133.4])
  const a=say(p,'試算 A')
  assert.ok(!a.explore)
  assert.equal(a.burst.even,true)
  assert.equal(a.burst.original.first,26)
  assert.equal(a.trial.v.c,135.4)
  assert.equal(a.trial.v.load,25.4)
  assert.deepEqual(a.trial.included,['load'])
  const restored=say(p,'不能分批叫料')
  assert.equal(restored.burst.first,26)
  assert.equal(restored.burst.even,false)
  assert.equal(restored.burst.limit,300)
  assert.ok(X.search(say(p,'自主探索')).rows.every(o=>!o.even))
})
test('cycle probes honor a minimum handling time, explicit bans and the original arrival trace',()=>{
  const p=example()
  say(p,'不加車')
  say(p,burst)
  say(p,'5 分鐘')
  say(p,'裝卸至少 27 秒')
  const t=say(p,'不能縮短整趟工時')
  assert.equal(X.search(t).rows.length,0)
  const u=say(p,'可以加車了')
  const rows=X.search(u).rows
  assert.ok(rows.length)
  for(const x of rows){
    assert.equal(x.cycle,150)
    assert.equal(x.state.v.load,40)
    assert.equal(x.even,false)
    assert.ok(x.queue.wait95<=300)
  }
})
test('required facts and blocked routes stop optimization, clean baselines can be kept',()=>{
  const empty=E.newCase()
  const t=say(empty,'自主探索')
  assert.equal(t.ask.key,'kind')
  assert.equal(X.search(t).rows.length,0)
  const p=fresh(),old=say(p,'自主探索')
  assert.equal(X.search(old).winner.method,'keep')
  assert.ok(X.search(old).rows.every(o=>o.state.v.q===20))
  const blocked=E.clone(old)
  blocked.s.route='繞行待選'
  assert.match(X.search(blocked).lead,/可通行/)
  const unknown=E.clone(old)
  delete unknown.s.v.n;unknown.guard={fleet:0}
  assert.equal(X.search(unknown).ask.key,'n')
  assert.equal(X.search(unknown).rows.length,0)
})
test('independent recomputation of candidate and stress outcomes over 192 guard and timing combinations',()=>{
  let cases=0,count=0
  for(const q of [16,23,26,32])for(const buffer of [0,3])for(const fleet of [1,3])for(const level of [false,true])
  for(const reserve of [0,10])for(const trace of ['hour','burst','stamps']){
    const s=E.patch(E.example(0).s,{q,load:40,wait:10,reserve},'實測',{included:['load','wait']})
    const t=X.start(E.makeTurn(s,'example'))
    t.guard={level,buffer,fleet,minLoad:15}
    if(trace==='burst')t.burst={first:q,all:true,window:600,limit:300,mode:'improve'}
    if(trace==='stamps')t.peak={arrivals:Array.from({length:q},(_,i)=>i*30),stop:75,station:20}
    const {rows}=X.search(t)
    assert.ok(rows.length<=6)
    assert.equal(rows.length,new Set(rows.map(x=>x.key)).size)
    cases++
    for(const x of rows){
      count++
      assert.ok(x.n<=fleet&&x.state.v.load>=15)
      assert.equal(x.state.v.q,q)
      assert.equal(x.state.v.reserve,reserve)
      if(level||trace!=='burst')assert.ok(!x.even)
      for(const extra of [0,1,3,5]){
        const slow=E.clone(x.state)
        slow.v.c=x.cycle+buffer+extra
        const max=x.n*Math.floor(3600*(1-reserve/100)/slow.v.c+1e-9)
        const opts=t.peak||(t.burst?{first:x.even?null:q,window:600}:null)
        const queue=opts&&E.queue(slow,opts)
        const pass=max>=q&&(!queue||!queue.pending&&(!t.burst||queue.wait95<=300+1e-7))
        if(!extra){assert.equal(x.max,max);assert.equal(pass,true);assert.deepEqual(x.queue,queue)}
        else{
          const probe=x.probes.find(p=>p.extra===extra)
          assert.equal(probe.pass,pass)
          assert.equal(probe.done,queue?.completed??Math.min(max,q))
        }
      }
    }
  }
  assert.equal(cases,192)
  assert.ok(count>200)
})
test('no automatic lowering of demand or loss of measured travel for derived cycles and arm designs',()=>{
  for(const i of [1,2]){
    const p=E.newCase('',i),old=E.clone(last(p).s)
    const t=say(p,i===1?'每小時 155 次，幫我找幾種做法':'每小時 27 趟，幫我找幾種做法')
    assert.ok(t.explore)
    const {rows}=X.search(t)
    assert.ok(rows.length)
    for(const o of rows){
      assert.equal(o.state.v.q,i===1?155:27)
      assert.equal(o.state.kind,old.kind)
      if(i===2){
        assert.equal(o.state.v.c,undefined)
        assert.equal(o.state.v.dist,old.v.dist)
        assert.equal(o.state.v.speed,old.v.speed)
      }
    }
  }
})
test('schema rejects malformed persisted objectives, arbitrary metadata, forged IDs or unsafe quotes',()=>{
  const t=last(example())
  for(const changes of [{by:'constructor'},{by:['cost']},{quotes:{Z:{amount:1,key:'foo'}}},{quotes:{A:{key:'x',amount:-1}}},
    {quotes:[]},{allRows:[]},{hold:1},{quotes:{A:{key:'foo',amount:34,info:'untrusted'}}}]){
    assert.equal(X.validTurn({...t,explore:{...t.explore,...changes}}),false)
  }
  assert.equal(X.validTurn({...t,ranking:{}}),false)
  assert.equal(X.validTurn({...t,fromOption:'A'}),false)
  assert.equal(X.validTurn({}),true)
})
test('AI proposes only an exploration intent and evidenced edits, never a winner or a direct purchase',()=>{
  const p=fresh(),text='沿用現有條件，需求改成 26 趟，幫我規劃各種方向'
  const result={tool:'explore',goal:'design',answer:'擅自推薦 Z 並套用',kind:'',base:'active',
    edits:[{field:'q',op:'set',value:26,evidence:'26 趟'}],winner:'Z'}
  const t=push(p,F.afterAI(last(p),text,result,'model'),text)
  assert.equal(t.trial.v.q,26)
  assert.equal(t.s.v.q,20)
  assert.equal(X.search(t).winner.id,'C')
  assert.doesNotMatch(JSON.stringify(t),/擅自/)
  assert.equal(F.local(t,'自主探索',{image:true}),null)
  assert.throws(()=>F.afterAI(t,'不含證據',result,'model'),/invalid_proposal/)
  const explain={tool:'none',goal:'discuss',answer:'說明',edits:[],kind:'',base:'active'}
  const answer=push(p,F.afterAI(t,'為何如此選？',explain,'model'))
  assert.equal(answer.aiText,'說明')
  assert.equal(X.search(answer).winner.id,'C')
})
test('context is bounded, idempotent, strips names, private reasons, files and imported option keys',()=>{
  const p=example()
  p.title='私密標題'
  say(p,'不加車，因為本季保密事由')
  say(p,'方案 A 報價 12 萬')
  const packet=AI.packet(p,'幫我解釋',false)
  const c=packet.context
  assert.deepEqual(c.history,[])
  assert.equal(c.exploration.options[0].cost,120000)
  assert.equal(c.exploration.recommended,'B')
  assert.deepEqual(c.exploration.options[1].pass,[true,true,false])
  assert.deepEqual(AI.context(c),c)
  assert.doesNotMatch(JSON.stringify(c),/私密標題|保密事由|中央通道|quotes|state/)
  c.exploration.options[0].notes='HIDDEN'
  c.exploration.options.push({id:'Z',n:1,pass:[1,2]})
  assert.doesNotMatch(JSON.stringify(AI.context(c)),/HIDDEN|"Z"/)
})
test('saved variants remain an explicit, separate workflow and assets load in the built worker',async()=>{
  const p=example(),s=last(p).trial
  p.variants=[{name:'已存兩台',state:E.patch(s,{n:2})}]
  assert.equal(say(p,'比較方案').ranking.rows[0].name,'已存兩台')
  assert.ok(say(p,'自主探索').explore)
  const worker=await import('data:text/javascript;base64,'+Buffer.from(require('../scripts/build-worker.cjs').build()).toString('base64'))
  const page=async path=>(await worker.default.fetch(new Request('https://example.org/'+path),{})).text()
  assert.match(await page(''),/advisor.js[^]*explore.js[^]*assist.js[^]*flow.js/)
  assert.match(await page('explore.js'),/FreeformExplore/)
})
test('a different fleet cannot inherit a draft quote just because it now meets demand',()=>{
  const p=fresh()
  last(p).s=E.patch(last(p).s,{cost:125000,save:2300},'客戶給')
  const t=say(p,'改為 2 台，成本優先')
  const {rows,winner}=X.search(t)
  assert.equal(rows[0].method,'keep')
  assert.equal(rows[0].n,2)
  assert.equal(winner,undefined)
  assert.equal(rows[0].state.v.save,undefined)
  assert.equal(t.s.v.cost,125000)
  assert.equal(X.search(say(p,'方案 A 報價 18 萬')).winner.cost,180000)
})
test('changing the demand and the objective in one turn retires the previous price list',()=>{
  const p=example()
  say(p,'方案 A 報價 12 萬')
  const t=say(p,'每小時 32 趟，成本優先')
  assert.deepEqual(t.explore.quotes,{})
  assert.equal(t.trial.v.q,32)
  assert.equal(t.s.v.q,20)
  assert.equal(X.search(t).winner,undefined)
})
test('starting without facts keeps the exploration intent while the user supplies missing conditions',()=>{
  const p=E.newCase()
  assert.equal(say(p,'穩定優先').ask.key,'kind')
  assert.equal(say(p,'自走車').ask.key,'q')
  assert.equal(say(p,'每小時26趟').ask.key,'c')
  const t=say(p,'一趟150秒')
  assert.equal(t.explore.by,'stable')
  assert.equal(X.search(t).winner.cycle,133.4)
})
test('return to proposals exits comparison without erasing burst timing',()=>{
  const p=example()
  say(p,burst)
  say(p,'5 分鐘')
  const back=push(p,M.planTurn(last(p),'回到提案'))
  assert.ok(!back.explore)
  assert.equal(back.burst.limit,300)
})
