const {test}=require('node:test')
const assert=require('node:assert/strict')
const {server,config,interpret}=require('../scripts/serve.cjs')
const {build}=require('../scripts/build-worker.cjs')
const AI=require('../dist/assist.js')
const engine=require('../dist/engine.js')
const cloud=config({OPENAI_API_KEY:'cloud-test-only'})
const cfg=config({FREEFORM_CHAT_URL:'http://127.0.0.1:9090/v1/chat/completions',FREEFORM_MODEL:'test-only',FREEFORM_API_KEY:'test-value'})
const plain={answer:'先確認路線。',base:'active',tool:'none',kind:'',goal:'discuss',edits:[]}
const proposal={...plain,goal:'design',edits:[{field:'q',op:'percent',value:30,evidence:'多三成'}]}
const question={text:'想多三成，但不增購'}
const reply=p=>Response.json({status:'completed',output:[
  {type:'reasoning'},{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(p)}]}
]})
const local=p=>Response.json({choices:[{message:{content:JSON.stringify(p)}}]})
const jpg='data:image/jpeg;base64,/9j/AA=='
test('a configured OpenAI key never leaks to a custom provider and hosted URL is fixed',()=>{
  assert.equal(config({}),null)
  assert.throws(()=>config({FREEFORM_CHAT_URL:'http://example.com/',FREEFORM_MODEL:'example'}))
  assert.throws(()=>config({FREEFORM_CHAT_URL:'https://example.com/?key=hello',FREEFORM_MODEL:'example'}))
  assert.throws(()=>config({FREEFORM_CHAT_URL:'https://x:y@example.com',FREEFORM_MODEL:'example'}))
  const env={OPENAI_API_KEY:'secret',FREEFORM_CHAT_URL:'http://localhost:11434/v1/chat/completions',FREEFORM_MODEL:'test'}
  assert.equal(config(env).key,undefined)
  assert.equal(config(env,true).url,'https://api.openai.com/v1/responses')
  assert.equal(config(env,true).key,'secret')
  assert.equal(config({OPENAI_API_KEY:'ok',OPENAI_MODEL:'other'}).model,'other')
})
test('custom chat adapters accept bounded context, never private fields and never automatic application',async()=>{
  const input={...question,context:{kind:'自走車',v:{q:20,c:123,secret:'hide'},plan:{image:'no'},history:['no']}}
  const out=await interpret(cfg,input,async(url,opt)=>{
    const body=JSON.parse(opt.body)
    assert.equal(url,cfg.url)
    assert.equal(body.model,cfg.model)
    const data=JSON.parse(body.messages[1].content)
    assert.deepEqual(data.context.draft.v,{q:20,c:123})
    assert.deepEqual(data.context.history,[])
    assert.doesNotMatch(opt.body,/hide|secret/)
    assert.equal(opt.headers.Authorization,'Bearer test-value')
    return local({...proposal,intent:'apply',source:'客戶給'})
  })
  assert.deepEqual(out,proposal)
})
test('OpenAI Responses API uses strict schema, store false, explicit visuals, timeout and server-issued credentials',async()=>{
  const packet=AI.packet(engine.newCase('secret-title',0),question.text)
  const result=await interpret(cloud,{...packet,image:jpg,endpoint:'https://other.example',model:'unknown',api_key:'not-allowed'},async(url,opt)=>{
    const body=JSON.parse(opt.body)
    assert.equal(url,'https://api.openai.com/v1/responses')
    assert.equal(opt.redirect,'error');assert.ok(opt.signal)
    assert.equal(opt.headers.Authorization,'Bearer cloud-test-only')
    assert.equal(body.store,false);assert.equal(body.model,'gpt-4.1-mini')
    assert.equal(body.text.format.strict,true);assert.equal(body.text.format.type,'json_schema')
    assert.deepEqual(body.text.format.schema,AI.schema)
    assert.doesNotMatch(opt.body,/secret-title|other\.example|not-allowed|cloud-test-only/)
    assert.equal(body.input[0].content[0].type,'input_text')
    assert.deepEqual(body.input[0].content[1],{type:'input_image',image_url:jpg,detail:'auto'})
    assert.equal(JSON.parse(body.input[0].content[0].text).context.draft.v.q,20)
    return reply(proposal)
  })
  const t=AI.turn(engine.example(0),question.text,result,cloud.model,true)
  assert.equal(t.trial.v.q,26);assert.equal(t.s.v.q,20)
  assert.equal(t.aiImage,true)
})
test('bad input, image URLs, unsupported image adapters and a cancelled turn never reach upstream',async()=>{
  let calls=0
  const sink=async()=>{calls++;return reply(plain)}
  for(const data of [null,{text:' '},{text:'a'.repeat(2001)},{...question,image:'https://example.org/private'},{...question,image:'data:text/html;base64,/9j/AA=='}])
    await assert.rejects(interpret(cloud,data,sink))
  await assert.rejects(interpret(cfg,{...question,image:jpg},sink))
  await assert.rejects(interpret(cloud,question,sink,AbortSignal.abort()),/cancelled/)
  assert.equal(calls,0)
})
test('refusal, truncation, invalid numbers, provider errors and malformed responses are distinct and never echo upstream bodies',async()=>{
  for(const [response,code] of [
    [Response.json({status:'incomplete',output:[]}),/incomplete/],
    [Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'refusal',refusal:'secret'}]}]}),/refused/],
    [new Response('private error',{status:401}),/provider_auth/],[new Response('',{status:429}),/rate_limit/],
    [new Response('private error',{status:500}),/unavailable/],
    [new Response('unstructured'),/invalid_response/],[new Response('x'.repeat(128001)),/invalid_response/],
    [reply({...proposal,edits:[{field:'q',op:'set',value:-10,evidence:'多三成'}]}),/invalid_response/],
    [reply(null),/invalid_response/],[reply({...plain,answer:'',tool:'delete'}),/invalid_response/]
  ])await assert.rejects(interpret(cloud,question,async()=>response),code)
})
async function start(t,cfg,request){
  const app=server(cfg,request)
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
  t.after(()=>app.close())
  return 'http://127.0.0.1:'+app.address().port
}
const headers=origin=>({'Content-Type':'application/json','Origin':origin,'X-Freeform-Opt-In':'yes'})
test('loopback gateway checks same-origin, one-shot image opt-in, body bounds and files before model calls',async t=>{
  let calls=0
  const url=await start(t,cloud,async()=>{calls++;return reply(plain)})
  for(const path of ['/','/assist.js','/app.js','/motion.js','/warehouse.js','/playback.js','/api/ai/status']){
    const r=await fetch(url+path)
    assert.equal(r.status,200);assert.ok(!(await r.text()).includes(cloud.key))
  }
  const status=await (await fetch(url+'/api/ai/status')).json()
  assert.deepEqual(status,{status:'ready',origin:cloud.origin,model:cloud.model,vision:true})
  for(const path of ['/scripts/serve.cjs','/.env','/server/index.js','/api/ai/status/extra'])
    assert.equal((await fetch(url+path)).status,404)
  const ask=(overrides={},body=question)=>fetch(url+'/api/assist',{method:'POST',headers:{...headers(url),...overrides},body:JSON.stringify(body)})
  assert.equal((await ask({'X-Freeform-Opt-In':''})).status,403)
  assert.equal((await ask({Origin:'https://example.com'})).status,403)
  assert.equal((await ask({'Content-Type':'text/plain'})).status,403)
  assert.equal((await ask({},{text:'x'.repeat(2450000)})).status,413)
  assert.equal((await ask({},{...question,image:jpg})).status,403)
  assert.equal((await ask({'X-Freeform-Image':'once'},{...question,image:jpg})).status,200)
  assert.equal((await ask()).status,200);assert.equal(calls,2)
})
test('no provider configured is represented honestly, not as a fake AI success',async t=>{
  const url=await start(t,null,()=>assert.fail())
  assert.deepEqual(await (await fetch(url+'/api/ai/status')).json(),{status:'unconfigured'})
  const r=await fetch(url+'/api/assist',{method:'POST',headers:headers(url),body:JSON.stringify(question)})
  assert.equal(r.status,503)
})
test('compiled worker separates public assets from authorized model calls and enforces a burst limit',async t=>{
  const source=build()
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default
  const env={OPENAI_API_KEY:'only-at-runtime',FREEFORM_AI_ALLOWED_EMAILS:'test@example.com'}
  const origin='https://app.example.com'
  const auth={'oai-authenticated-user-id':'site-user','oai-authenticated-user-email':'TEST@example.com'}
  const get=(path,h={},config=env)=>worker.fetch(new Request(origin+path,{headers:h}),config)
  const post=(h={},body=question)=>worker.fetch(new Request(origin+'/api/assist',{method:'POST',headers:{...headers(origin),...h},body:JSON.stringify(body)}),env)
  let calls=0
  t.mock.method(globalThis,'fetch',async(url,opt)=>{
    assert.equal(url,cloud.url);assert.equal(opt.headers.Authorization,'Bearer only-at-runtime')
    assert.doesNotMatch(opt.body,/test@example\.com/i)
    calls++;return reply(proposal)
  })
  assert.equal((await get('/')).status,200)
  for(const path of ['/motion.js','/warehouse.js','/playback.js']){
    const asset=await get(path)
    assert.equal(asset.status,200)
    assert.match(asset.headers.get('Content-Type'),/javascript/)
  }
  assert.equal((await get('/server/index.js',auth)).status,404)
  assert.equal((await (await get('/api/ai/status',auth,{OPENAI_API_KEY:'x'})).json()).status,'unconfigured')
  assert.equal((await (await get('/api/ai/status')).json()).status,'login')
  assert.equal((await post()).status,403)
  assert.equal((await post({...auth,'oai-authenticated-user-email':'other@example.com'},{...question,email:'test@example.com'})).status,403)
  assert.equal((await post({'oai-authenticated-user-email':'test@example.com'})).status,403)
  assert.equal((await post({...auth,Origin:'https://other.example'})).status,403)
  assert.equal(calls,0)
  const r=await get('/api/ai/status',auth)
  assert.equal(r.headers.get('Cache-Control'),'private, no-store')
  assert.deepEqual(await r.json(),{status:'ready',model:cloud.model,origin:cloud.origin,vision:true})
  assert.deepEqual(await (await post(auth)).json(),proposal)
  for(let i=1;i<12;i++)assert.equal((await post(auth)).status,200)
  assert.equal((await post(auth)).status,429);assert.equal(calls,12)
})
