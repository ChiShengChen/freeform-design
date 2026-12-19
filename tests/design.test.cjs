const {test}=require('node:test')
const assert=require('node:assert/strict')
const E=require('../dist/engine')
const P=require('../dist/plan')
const original=()=>E.example(0)
function talk(...messages){return messages.reduce((t,m)=>E.respond(t,m),original())}
const ask='如果每小時多 6 趟呢？但我不想多買一台車。'

test('offsets are anchored to the scenario unless an explicit edit names the draft',()=>{
  const a=talk('如果每小時多 6 趟呢？')
  assert.equal(a.s.v.q,20);assert.equal(a.trial.v.q,26)
  assert.match(a.note,/20 ＋ 6 ＝ 26/)
  const b=E.respond(a,'那再少二')
  assert.equal(b.trial.v.q,24)
  assert.equal(E.respond(b,'如果原案再多一趟呢').trial.v.q,21)
  const draft=E.respond(b,'客戶確認再多兩趟')
  assert.equal(draft.s.v.q,22);assert.equal(draft.s.src.q,'客戶給')
  assert.equal(draft.trial,null)
  assert.equal(a.s.customer.q,20)
  assert.equal(E.respond(a,'保留原案').s.v.q,20)
})
test('differentiate absolute quantities, relative units, and percentages',()=>{
  for(const msg of ['如果多六趟呢？','每小時增加 ６ 趟','如果需求增加30%','再多 6 趟','如果從20趟增加到26趟呢？']){
    const a=talk(msg)
    assert.equal(a.trial.v.q,26,msg)
  }
  assert.equal(talk('改成 6 趟').s.v.q,6)
  assert.equal(talk('如果每趟少 12 秒').trial.v.c,138)
  assert.equal(talk('如果再多一台車呢？').trial.v.n,2)
  assert.equal(talk('如果多六趟','那再加 2 呢').trial.v.q,28)
  assert.equal(talk('再多六趟','每趟要縮短12秒').trial.v.c,138)
  assert.equal(talk('客戶說再加 6 趟').s.v.q,26)
})
test('reject negative outcome, ambiguous scope, incompatible periods and missing baseline atomically',()=>{
  for(const m of ['再少20趟，車速 1 m/s','每天多 6 趟','晚班多 6 趟','再少 2','如果車速提高 10%','再快10秒','如果需求增加 3%','不要多6趟']){
    const t=talk(m)
    assert.match(t.lead,/釐清/,m);assert.deepEqual(t.s,original().s);assert.equal(t.trial,null)
  }
  assert.match(E.respond(null,'如果再加 6 趟呢？').detail,/基準/)
})
test('reverse design computes a real per-unit deadline and preserves negated fleet intent',()=>{
  const a=talk(ask)
  assert.equal(a.goal,'design');assert.equal(a.ask.key,'load')
  assert.equal(a.trial.v.n,1);assert.equal(a.trial.v.q,26)
  const d=E.design(a.trial)
  assert.equal(d.target,138.4);assert.equal(d.whole,12);assert.equal(d.gap,11.6)
  assert.deepEqual(d.moves.map(m=>m.id),['cycle','fleet','demand'])
  assert.match(a.ask.why,/11.6/)
  assert.equal(talk('如果26趟呢','我只想買一台車，怎麼辦？').trial.v.q,26)
  assert.equal(talk('如果26趟呢','不想再多買一台車').trial.v.n,1)
  for(const id of ['cycle','fleet','demand']){
    const t=E.tryDesign(a,id),v=E.calculate(t.trial)
    assert.ok(v.q<=v.max);assert.deepEqual(t.s,original().s)
  }
  assert.equal(E.tryDesign(a,'arbitrary'),null)
})
test('one targeted follow-up accepts short answers, stops on enough evidence, and avoids counting twice',()=>{
  for(const m of ['40','40 秒','上下料 40 秒','上料 15 秒，下料 25 秒']){
    const t=talk(ask,m)
    assert.equal(t.trial.v.c,150);assert.equal(t.trial.v.load,40);assert.equal(t.ask,null)
    const p=E.tryDesign(t,'part')
    assert.equal(p.trial.v.c,138.4);assert.equal(p.trial.v.load,28.4)
    assert.equal(E.calculate(p.trial).max,26);assert.equal(p.s.v.load,undefined)
    assert.equal(E.respond(p,'套用到草稿').s.customer.q,20)
  }
  const small=talk(ask,'5 秒')
  assert.equal(small.ask.key,'wait')
  const both=E.respond(small,'10 秒')
  assert.equal(both.ask,null)
  assert.equal(E.tryDesign(both,'part').trial.v.load,3.4)
  const notEnough=E.respond(small,'等待 2 秒')
  assert.match(notEnough.detail,/4.6 秒/)
  assert.equal(E.design(notEnough.trial).moves.some(m=>m.id==='part'),false)
  assert.equal(E.respond(small,'等待 148 秒').trial.v.wait,undefined)
  assert.equal(talk(ask,'40 秒','裝卸少12秒').trial.v.c,138)
})
test('defer a question without discarding the trial or repeating skipped details',()=>{
  const t=talk(ask,'不確定')
  assert.equal(t.ask.key,'wait');assert.equal(t.trial.v.q,26)
  assert.equal(E.respond(t,'先跳過').ask,null)
  assert.equal(E.respond(t,'保留原案').s.v.q,20)
})
test('reserve, multi-unit integer limits, missing inputs, oversized cycles and fixed robots',()=>{
  const a=talk('如果 26 趟，預留 10%，不加車呢？')
  assert.equal(E.design(a.trial).target,124.6)
  const b=talk('如果每小時 3 趟，只有 2 台車，每趟 2200 秒')
  assert.equal(E.design(b.trial).target,1800)
  assert.equal(E.design(b.trial).busy,2)
  const c=talk('如果每趟 4000 秒，不加車呢？')
  assert.ok(!E.design(c.trial).moves.some(m=>m.id==='fleet'))
  const d=E.respond(null,'自走車每小時 26 趟，只用一台車')
  assert.equal(d.ask.key,'c');assert.equal(E.design(d.trial),null)
  const e=E.respond(E.example(1),'如果每小時多 40 次，不加設備怎麼辦？')
  assert.equal(E.design(e.trial).target,22.5);assert.match(e.lead,/每次/)
})
test('inverse target always meets the requested integer production on a demand grid',()=>{
  for(const n of [1,2,3,7])for(const reserve of [0,15,58.5])for(const q of [1,7,13,24,26,27,51,200]){
    const s=E.patch(original().s,{q,c:480,n,reserve})
    const d=E.design(s)
    for(const m of d.moves){
      const t=E.tryDesign(E.makeTurn(s,'test'),m.id)
      const a=E.calculate(t.trial)
      assert.ok(a.max>=a.q,JSON.stringify([s.v,m]))
    }
    if(!d.fits)assert.ok(E.calculate(E.patch(s,{c:d.target+.1})).max<q)
  }
})
test('branch recall can mix fleet or demand only and never reopens a closed route',()=>{
  const s=original().s
  const variant={name:'兩台',state:E.patch(s,{n:2,q:30,c:130})}
  const active=talk('如果多六趟呢？')
  assert.deepEqual(E.recall(active,variant,'fleet').trial.v,{q:26,c:150,n:2})
  assert.deepEqual(E.recall(active,variant,'demand').trial.v,{q:30,c:150,n:1})
  const b=E.recall(active,variant)
  assert.equal(b.s.v.q,20);assert.equal(b.trial.v.c,130)
  b.trial.v.c=99;assert.equal(variant.state.v.c,130)
  assert.throws(()=>E.recall(talk('中間走道不能走'),variant),/封閉/)
  assert.throws(()=>E.recall(active,variant,'finance'))
})
test('rank only feasible saved alternatives, under common demand, reserves and specified economics',()=>{
  const s=E.patch(original().s,{q:26,reserve:10})
  const variants=[{n:1,c:150,cost:10},{n:2,c:150,cost:6000,save:200},{n:3,c:180,cost:8000,save:400},{n:5,c:120}]
    .map((v,i)=>({name:String(i),state:E.patch(original().s,v)}))
  for(const [goal,index] of [['capacity',3],['units',1],['cost',1],['payback',2]]){
    const ranked=E.rankVariants(s,variants,goal)
    assert.equal(ranked[0].index,index);assert.equal(ranked[0].issue,'')
    assert.equal(ranked.find(x=>x.index===0).issue,'未達需求')
    assert.equal(ranked[0].metrics.cap,3240)
  }
  assert.ok(E.rankVariants(s,variants,'cost').find(x=>x.index===3).issue)
})
test('event simulation handles bursts, queue percentiles, shared occupied station, and missed deadlines',()=>{
  const s=original().s
  assert.equal(E.queue(s).wait95,0)
  const p=E.queue(s,{first:10})
  assert.equal(p.wait95,810);assert.equal(p.maxQueue,6);assert.equal(p.completed,20)
  const two=E.patch(s,{q:2,n:2})
  assert.equal(E.queue(two,{arrivals:[0,0]}).maxQueue,0)
  assert.equal(E.queue(two,{arrivals:[0,0],station:30}).wait95,30)
  assert.equal(E.queue(two,{arrivals:[3599,0]}).pending,1)
  assert.equal(E.queue(two,{arrivals:[1790,0],stop:600}).wait95,610)
  assert.equal(E.queue(E.patch(two,{reserve:20}),{arrivals:[2800,100]}).pending,1)
  assert.throws(()=>E.queue(two,{arrivals:[0,3600]}))
  assert.throws(()=>E.queue(two,{station:151}))
  assert.throws(()=>E.queue(s,{first:21}))
})
test('motion suggestions require two distinct movement stages and a human-checked timeline',()=>{
  const signal=[1,10,1,12].flatMap(x=>Array(10).fill(x))
  assert.deepEqual(E.splits(signal),[.25,.5,.75])
  assert.equal(E.splits(signal.map(()=>1)),null)
  assert.equal(E.splits(signal.map((_,i)=>i)),null)
  const t=E.videoTurn(talk(ask),[1,16,76,101,151],155)
  assert.equal(t.s.v.q,20);assert.equal(t.trial.v.q,26)
  assert.equal(t.trial.v.c,150);assert.equal(t.trial.v.load,40)
  assert.equal(t.trial.src.c,'影片計時');assert.equal(t.ask,null)
  assert.equal(E.respond(t,'套用到草稿').s.src.c,'影片計時')
  const reroute=E.respond(E.respond(t,'套用到草稿'),'走上側')
  assert.equal(reroute.s.v.c,undefined);assert.equal(reroute.s.v.load,undefined)
  assert.throws(()=>E.videoTurn(t,[0,1,3,2,4],6))
  assert.throws(()=>E.videoTurn(t,[0,1,2,3,8],6))
  assert.throws(()=>E.videoTurn(E.example(1),[0,1,2,3,4],6))
})
test('spatial edits require calibration, stay in bounds and keep the input unchanged',()=>{
  const p=P.fresh('中央通道')
  assert.throws(()=>P.moveStation(p,'B','左',2),/比例/)
  p.ref=[[0,0],[100,0]];p.scale=.1
  const cmd=E.respond(original(),'把 B 站往左移兩公尺')
  assert.equal(cmd.command,'moveStation')
  assert.deepEqual(cmd.param,{station:'B',direction:'左',meters:2})
  const copy=P.moveStation(p,'B','左',2)
  assert.equal(P.measured(p),59.4);assert.equal(P.measured(copy),57.4)
  assert.throws(()=>P.moveStation(p,'A','左',40))
  assert.throws(()=>P.moveStation(p,'B','左',2,true))
  assert.notEqual(P.space(copy),P.space(copy,{},false,50,70))
  assert.doesNotMatch(P.space(copy),/NaN|undefined|Infinity/)
})


test('ignore isolated shot-change outliers without inventing motion in a static clip',()=>{
  const signal=Array.from({length:36},(_,i)=>[5,17,23].includes(i)?112:i<5||i>=18&&i<23?0:16+i%7)
  assert.deepEqual(E.splits(signal).map(f=>f*12),[2,6,8])
  assert.equal(E.splits(signal.map(x=>x>100?x:0)),null)
})
