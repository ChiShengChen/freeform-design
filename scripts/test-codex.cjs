// This opt-in test invokes an actual CLI three times (four with --extra) with synthetic, non-customer data.
const {once}=require('node:events')
const {server}=require('./serve.cjs')
const {codexConfig}=require('./codex.cjs')
const E=require('../dist/engine.js')
const AI=require('../dist/assist.js')
const check=(condition,label)=>{if(!condition)throw Error('semantic_check_'+label)}
async function main(){
  const cfg=codexConfig()
  const app=server(cfg)
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  const origin='http://127.0.0.1:'+app.address().port
  const project=E.newCase('A 倉至 B 線搬運',0)
  const ask=async (text,p=project)=>{
    const packet=AI.packet(p,text)
    const start=performance.now()
    const response=await fetch(origin+'/api/assist',{
      method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Freeform-Opt-In':'yes'},
      body:JSON.stringify(packet),signal:AbortSignal.timeout(80000)
    })
    const out=await response.json()
    if(!response.ok)throw Error(out.error)
    const t=AI.turn(p.turns.at(-1),text,out,cfg.model)
    E.push(p,t)
    console.log(JSON.stringify({text,ms:Math.round(performance.now()-start),out,
      draft:t.s.v,trial:t.trial?.v,lead:t.lead,ask:t.ask?.text}))
    check(t.s.v.q===20&&t.s.v.c===150&&t.s.v.n===1,'draft')
    return t
  }
  try{
    const status=await (await fetch(origin+'/api/ai/status')).json()
    check(status.cli&&status.status==='ready','provider')
    console.log(status.model)
    const a=await ask('訂單比原本多三成，可是今年買不了新車。你會先從哪裡下手？')
    check(a.trial?.v.q===26&&a.trial.v.n===1&&a.goal==='design'&&a.ask?.key==='load','increase')
    check(E.design(a.trial).target===138.4,'cycle')
    const b=await ask('上下料 40 秒')
    check(b.trial?.v.q===26&&b.trial.v.c===150&&b.trial.v.load===40&&b.trial.included?.includes('load'),'load')
    check(b.goal==='design'&&E.design(b.trial).moves.some(m=>m.values.load===28.4),'target')
    const c=await ask('如果訂單都擠在剛上班的頭十分鐘，這樣評估會太樂觀嗎？要怎麼驗？')
    check(c.aiTool==='peak'&&JSON.stringify(c.trial)===JSON.stringify(b.trial),'peak')
    console.log('PASS 3 turns · draft=20 trial=26 target=138.4 load=28.4 tool=peak')
    if(process.argv.includes('--extra')){
      const d=await ask('旺季的叫料量會比現在多四分之一，每個小時還得挪出一成給車子充電。我只想用手邊這台，單趟得壓到多久？',E.newCase('旺季',0))
      check(d.trial?.v.q===25&&d.trial.v.n===1&&d.trial.v.reserve===10&&E.design(d.trial).target===129.6,'season')
      console.log('PASS extra · draft=20 trial=25 reserve=10 target=129.6')
    }
  }finally{app.close()}
}
main().catch(e=>{
  const reason=/^(?:semantic_check_\w+|[a-z_]{1,35})$/.test(e.message)?e.message:'configuration_or_runtime'
  console.error('FAIL',reason);process.exitCode=1
})
