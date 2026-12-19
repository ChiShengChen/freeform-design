// Explicit, opt-in smoke test. Sends synthetic planning data only. Never prints credentials.
const {config,interpret}=require('./serve.cjs')
const E=require('../dist/engine.js')
const AI=require('../dist/assist.js')
async function main(){
  const cfg=config(process.env)
  if(!cfg)throw Error('missing_configuration')
  const text='需求如果比原本高三成，現有車隊不增購，請試算要省多少時間。'
  const project=E.newCase('Freeform',0)
  const packet=AI.packet(project,text,false)
  const result=await interpret(cfg,packet)
  const turn=AI.turn(project.turns[0],text,result,cfg.model)
  if(turn.s.v.q!==20||turn.trial?.v.q!==26||turn.trial?.v.n!==1||turn.goal!=='design')throw Error('semantic_check')
  console.log('PASS',cfg.origin,cfg.model,'draft=20 trial=26 fleet=1 target='+E.design(turn.trial).target)
}
main().catch(err=>{
  console.error('FAIL',err.publicCode||(['missing_configuration','semantic_check'].includes(err.message)?err.message:'configuration_or_network'))
  process.exitCode=1
})
