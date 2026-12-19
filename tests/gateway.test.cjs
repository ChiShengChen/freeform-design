const {test} = require('node:test')
const assert = require('node:assert/strict')
const {server,config,interpret} = require('../scripts/serve.cjs')
const cfg=config({FREEFORM_CHAT_URL:'http://127.0.0.1:9090/v1/chat/completions',FREEFORM_MODEL:'test-only',FREEFORM_API_KEY:'test-value'})
const answer = content=>({ok:true,json:async()=>({choices:[{message:{content}}]})})
test('no model by default, and only local HTTP or HTTPS providers are allowed',()=>{
  assert.equal(config({}),null)
  assert.throws(()=>config({FREEFORM_CHAT_URL:'http://example.com/',FREEFORM_MODEL:'example'}))
})
test('the optional model receives only the current message and whitelisted fields',async()=>{
  const out=await interpret(cfg,{text:'幫我抓個數量',context:{kind:'自走車',v:{q:20,c:123,secret:'hide'},plan:{image:'no'},history:['no']}},async(url,opt)=>{
    const body=JSON.parse(opt.body)
    assert.equal(url,cfg.url)
    assert.deepEqual(JSON.parse(body.messages[1].content),{kind:'自走車',values:{q:20,c:123},message:'幫我抓個數量'})
    assert.equal(opt.headers.Authorization,'Bearer test-value')
    return answer(JSON.stringify({answer:'待核對',kind:'unsupported',values:{q:26,c:-5,n:1.1,ok:4},intent:'apply',goal:'report'}))
  })
  assert.deepEqual(out,{answer:'待核對',values:{q:26},kind:'',goal:'capacity'})
})
test('unusable responses are rejected',async()=>{
  for(const data of ['unstructured','{}','null'])await assert.rejects(interpret(cfg,{text:'a'},async()=>answer(data)))
})
test('gateway serves static app, blocks cross-origin or unconfirmed requests and never serves its own code',async t=>{
  let calls=0
  const app=server(cfg,async()=>{calls++;return answer('{"answer":"建議確認尖峰需求。"}')})
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>app.close())
  const url='http://127.0.0.1:'+app.address().port
  const html=await (await fetch(url)).text()
  assert.match(html,/data-provider=/);assert.ok(!html.includes(cfg.key))
  assert.equal((await fetch(url+'/scripts/serve.cjs')).status,404)
  const headers={'Content-Type':'application/json',Origin:url}
  const ask=()=>fetch(url+'/api/assist',{method:'POST',headers,body:JSON.stringify({text:'下一步'})})
  assert.equal((await ask()).status,403)
  headers['X-Freeform-Opt-In']='yes';headers.Origin='https://example.com'
  assert.equal((await ask()).status,403)
  headers.Origin=url
  assert.equal((await ask()).status,200);assert.equal(calls,1)
})
