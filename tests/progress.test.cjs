const {test}=require('node:test')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {server}=require('../scripts/serve.cjs')
const F=require('../dist/flow.js')
const E=require('../dist/engine.js')
const AI=require('../dist/assist.js')
const packet=AI.packet(E.newCase('',0),'如果 26 趟呢？')
const event={answer:'正在比較。',kind:'',base:'active',goal:'capacity',tool:'none',
  edits:[{field:'q',op:'set',value:26,evidence:'26 趟'}]}
async function setup(t,invoke) {
  const app=server({mode:'codex',model:'fixture',origin:'mock',vision:false,invoke})
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>{app.closeAllConnections();app.close()})
  const origin='http://127.0.0.1:'+app.address().port
  return (headers={},signal)=>fetch(origin+'/api/assist',{
    method:'POST',signal,body:JSON.stringify(packet),
    headers:{Origin:origin,Accept:'application/x-ndjson','Content-Type':'application/json',
      'X-Freeform-Opt-In':'yes',...headers}
  })
}
test('a real HTTP reader gets stage names before a validated response, never CLI diagnostics',async t=>{
  let release,started
  const wait=new Promise(r=>{release=r})
  const first=new Promise(r=>{started=r})
  const send=await setup(t,async(body,signal,stage)=>{
    stage('started');stage('arbitrary-private-text');stage('thinking')
    await wait
    return JSON.stringify({...event,metadata:'private'})
  })
  const res=await send()
  assert.match(res.headers.get('content-type'),/ndjson/)
  const phases=[]
  const promise=F.readResponse(res,s=>{phases.push(s);started()})
  await first
  assert.equal(phases[0],'started')
  release()
  assert.deepEqual(await promise,event)
  assert.deepEqual(phases,['started','thinking','checking'])
})
test('invalid edits after streaming and missing consent cannot be delivered as successful proposals',async t=>{
  let starts=0
  const send=await setup(t,async(body,signal,stage)=>{
    starts++;stage('started')
    return JSON.stringify({...event,edits:[{...event.edits[0],value:83}]})
  })
  const denied=await send({'X-Freeform-Opt-In':'no'})
  assert.equal(denied.status,403)
  assert.equal(starts,0)
  await assert.rejects(F.readResponse(denied),/forbidden/)
  await assert.rejects(F.readResponse(await send()),/invalid_response/)
  assert.equal(starts,1)
})
test('stopping the reader aborts inference and releases the single CLI slot', {timeout:5000}, async t=>{
  let notify
  const stopped=new Promise(r=>{notify=r})
  let first=true
  const send=await setup(t,async(body,signal,stage)=>{
    if(!first)return JSON.stringify(event)
    first=false;stage('started')
    return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{
      notify();reject(Error('stopped'))
    },{once:true}))
  })
  const cancel=new AbortController()
  const res=await send({},cancel.signal)
  const read=F.readResponse(res)
  assert.equal((await send()).status,429)
  cancel.abort()
  await assert.rejects(read,/abort/i)
  await stopped
  const plain=await send({Accept:'application/json'})
  assert.match(plain.headers.get('content-type'),/application\/json/)
  assert.deepEqual(await F.readResponse(plain),event)
})
test('incremental decoding supports split UTF-8 and fails closed on incomplete or repeated records',async()=>{
  const stream=s=>new Response(new ReadableStream({start(c){
    for(const b of new TextEncoder().encode(s))c.enqueue(Uint8Array.of(b))
    c.close()
  }}),{headers:{'Content-Type':'application/x-ndjson'}})
  const line=JSON.stringify({result:event})+'\n'
  assert.deepEqual(await F.readResponse(stream(line)),event)
  for(const s of ['{"phase":"started"}\n',line+line,line.slice(0,-4),line+'{"phase":"unknown"}\n']){
    await assert.rejects(F.readResponse(stream(s)),/invalid_response/)
  }
})
test('the new client module is served in worker, loopback and bundled offline assets',async t=>{
  const app=server();app.listen(0,'127.0.0.1');await once(app,'listening')
  t.after(()=>app.close())
  const url='http://127.0.0.1:'+app.address().port
  const worker=await import('data:text/javascript;base64,'+Buffer.from(require('../scripts/build-worker.cjs').build()).toString('base64'))
  for(const get of [p=>fetch(url+p),p=>worker.default.fetch(new Request(url+p),{})]){
    const html=await (await get('/')).text()
    assert.match(html,/assist.js[\s\S]+flow.js[\s\S]+app.js/)
    const file=await get('/flow.js')
    assert.equal(file.status,200)
    assert.match(await file.text(),/FreeformFlow/)
  }
  const fs=require('node:fs'),path=require('node:path')
  const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'freeform-offline-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const target=path.join(folder,'offline.html')
  require('node:child_process').execFileSync(process.execPath,[require.resolve('../scripts/offline.cjs'),target])
  const html=fs.readFileSync(target,'utf8')
  assert.match(html,/FreeformFlow/)
  assert.doesNotMatch(html,/<script src=/)
})
