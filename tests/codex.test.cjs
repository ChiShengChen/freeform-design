const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const {codexConfig}=require('../scripts/codex.cjs')
const {interpret,config,handle}=require('../scripts/serve.cjs')
const {build}=require('../scripts/build-worker.cjs')
const AI=require('../dist/assist.js')
const E=require('../dist/engine.js')
const sample='--model anything\n多三成；不要增購'
const input={text:sample,context:{draft:{kind:'自走車',v:{q:20,n:1,c:150,other:'private'}},images:['private']}}
const answer={answer:'按現有車數試算。',base:'active',kind:'',tool:'none',goal:'design',
  edits:[{field:'q',op:'percent',value:30,evidence:'多三成'}]}
const write=(args,content)=>fs.writeFile(args[args.indexOf('--output-last-message')+1],content)
const origin='http://127.0.0.1:8080'
const post=(data,headers={})=>new Request(origin+'/api/assist',{method:'POST',body:JSON.stringify(data),
  headers:{'Content-Type':'application/json',Origin:origin,'X-Freeform-Opt-In':'yes',...headers}})

test('Codex runs only by explicit local selection. It cannot be enabled by website settings or a submitted field',async()=>{
  const env={FREEFORM_CODEX_MODEL:'trial-model'}
  assert.equal(config(env),null)
  assert.equal(config(env,true),null)
  assert.equal(config({...env,OPENAI_API_KEY:'test'},true).mode,'responses')
  assert.throws(()=>codexConfig({FREEFORM_CODEX_MODEL:'-v'}))
  assert.throws(()=>codexConfig({FREEFORM_CODEX_MODEL:'one --two'}))
  assert.equal((await handle(post({...input,mode:'codex'}),{hosted:true,env})).status,503)
  assert.doesNotMatch(build(),/node:child_process|--output-last-message|--skip-git-repo-check/)
})
test('only the sanitized packet enters stdin. The app controls flags, schema, model, and temporary files',async()=>{
  let folder
  const source={PATH:'/usr/bin',HOME:'/home/test',FREEFORM_CODEX_MODEL:'my-model',OPENAI_API_KEY:'private',
    FREEFORM_API_KEY:'private',CUSTOMER_KEY:'private',NODE_OPTIONS:'private'}
  const cfg=codexConfig(source,async({cwd,args,env,prompt})=>{
    folder=cwd
    assert.equal(args.at(-1),'-')
    assert.ok(args.includes('--ephemeral')&&args.includes('--ignore-user-config'))
    assert.equal(args[args.indexOf('--sandbox')+1],'read-only')
    assert.equal(args[args.indexOf('--model')+1],'my-model')
    assert.equal(args[args.indexOf('shell_tool')-1],'--disable')
    assert.ok(!args.join(' ').includes('anything'))
    assert.deepEqual(env,{PATH:source.PATH,HOME:source.HOME})
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(cwd,'schema.json'),'utf8')),AI.schema)
    assert.doesNotMatch(prompt,/private/)
    const data=JSON.parse(prompt.split('\n').at(-1))
    assert.equal(data.message,sample)
    assert.deepEqual(data.context.draft.v,{q:20,c:150,n:1})
    await write(args,JSON.stringify({...answer,command:'apply'}))
  })
  const out=await interpret(cfg,{...input,model:'anything',args:['--help']},()=>assert.fail())
  assert.deepEqual(out,answer)
  const t=AI.turn(E.example(0),sample,out,cfg.model)
  assert.equal(t.s.v.q,20);assert.equal(t.trial.v.q,26)
  await assert.rejects(fs.stat(folder),{code:'ENOENT'})
})
test('errors, empty or fabricated edits and oversized output do not apply and leave no turn files',async()=>{
  for(const raw of ['', 'not JSON', JSON.stringify({...answer,edits:[{field:'q',op:'set',value:99,evidence:'99趟'}]}),'x'.repeat(48001)]){
    let folder
    const cfg=codexConfig({},async({cwd,args})=>{folder=cwd;await write(args,raw)})
    await assert.rejects(interpret(cfg,input),/invalid_response/)
    await assert.rejects(fs.stat(folder),{code:'ENOENT'})
  }
  const cfg=codexConfig({},async()=>{throw Error('private provider text')})
  await assert.rejects(interpret(cfg,input),{message:'unavailable'})
})
test('the CLI rejects malformed JPEGs and a cancelled turn never runs or updates the project',async()=>{
  let calls=0
  const controller=new AbortController()
  const cfg=codexConfig({},async({args})=>{calls++;controller.abort();await write(args,JSON.stringify(answer))})
  await assert.rejects(interpret(cfg,{...input,image:'data:image/jpeg;base64,/9j/AA=='}),/invalid_image/)
  await assert.rejects(interpret(cfg,input,fetch,AbortSignal.abort()),/cancelled/)
  assert.equal(calls,0)
  await assert.rejects(interpret(cfg,input,fetch,controller.signal),/cancelled/)
  assert.equal(calls,1)
})
test('the loopback API exposes CLI consent details and starts only one request at a time',async()=>{
  const pending=Promise.withResolvers(), started=Promise.withResolvers()
  let calls=0
  const cfg=codexConfig({},async({args})=>{
    calls++;started.resolve()
    await pending.promise
    await write(args,JSON.stringify(answer))
  })
  const info=await (await handle(new Request(origin+'/api/ai/status'),{cfg})).json()
  assert.equal(info.cli,true);assert.equal(info.vision,true)
  assert.equal((await handle(post(input,{'X-Freeform-Opt-In':'no'}),{cfg})).status,403)
  assert.equal((await handle(post(input,{Origin:'https://example.com'}),{cfg})).status,403)
  assert.equal(calls,0)
  const first=handle(post(input),{cfg})
  await started.promise
  try{assert.equal((await handle(post(input),{cfg})).status,429)}
  finally{pending.resolve()}
  assert.equal((await first).status,200);assert.equal(calls,1)
})
test('a missing executable produces a bounded, non-sensitive failure instead of a fallback',async()=>{
  const folder=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'freeform-no-cli-'))
  try{
    const cfg=codexConfig({PATH:folder})
    const r=await handle(post(input),{cfg})
    assert.deepEqual(await r.json(),{error:'cli_missing'})
  }finally{await fs.rm(folder,{recursive:true,force:true})}
})

test('a redundant fleet reference can be dropped only for an explicitly unchanged fleet',async()=>{
  const text='旺季多四分之一，挪出一成給充電。我只想用手邊這台。'
  const q={field:'q',op:'percent',value:25,evidence:'多四分之一'}
  const reserve={field:'reserve',op:'set',value:10,evidence:'挪出一成'}
  const n={field:'n',op:'set',value:1,evidence:'我只想用手邊這台'}
  const raw={...answer,edits:[q,reserve,n]}
  const cfg=codexConfig({},async({args})=>write(args,JSON.stringify(raw)))
  const p=E.newCase('case',0)
  const packet=AI.packet(p,text)
  const out=await interpret(cfg,packet)
  assert.deepEqual(out.edits,[q,reserve])
  const t=AI.turn(p.turns[0],text,out,cfg.model)
  assert.deepEqual(t.trial.v,{q:25,n:1,c:150,reserve:10})
  assert.equal(t.trial.src.n,t.s.src.n)
  assert.equal(E.design(t.trial).target,129.6)
  for(const count of [undefined,2]){
    const wrong=structuredClone(packet)
    wrong.context.draft.v.n=count
    await assert.rejects(interpret(cfg,wrong),/invalid_response/)
  }
  assert.throws(()=>AI.proposal({...raw,edits:[q,reserve,{...n,value:2}]},text,packet.context))
  assert.throws(()=>AI.proposal({...raw,edits:[{...q,value:30},reserve,n]},text,packet.context))
  assert.throws(()=>AI.proposal({...raw,edits:[q,{...reserve,value:1},n]},text,packet.context))
  assert.throws(()=>AI.proposal({...raw,edits:[q,reserve,{...n,evidence:'原本的車隊'}]},text,packet.context))
  const context={...packet.context,trial:{kind:'自走車',v:{n:2}}}
  assert.throws(()=>AI.proposal(raw,text,context))
  assert.deepEqual(AI.proposal({...raw,base:'draft'},text,context).edits,[q,reserve])
})

test('a single opted-in CLI attachment is private, temporary and absent from stdin and subsequent turns',async()=>{
  const bytes=await fs.readFile(require.resolve('../docs/media/freeform-layout.jpg'))
  const image='data:image/jpeg;base64,'+bytes.toString('base64')
  const vision={view:'unknown',observation:'請確認設備。',objects:[],docks:[]}
  const dirs=[]
  let calls=0
  const cfg=codexConfig({},async({args,cwd,prompt})=>{
    dirs.push(cwd)
    calls++
    assert.doesNotMatch(prompt,/base64|private/)
    assert.equal(args[args.indexOf('--sandbox')+1],'read-only')
    if(calls===1){
      const file=args[args.indexOf('--image')+1]
      assert.equal(file,path.join(cwd,'frame.jpg'))
      assert.deepEqual(await fs.readFile(file),bytes)
      if(process.platform!=='win32')assert.equal((await fs.stat(file)).mode&0o777,0o600)
      assert.deepEqual(JSON.parse(await fs.readFile(path.join(cwd,'schema.json'),'utf8')),AI.vision.schema)
      assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)),{message:'看圖'})
      await write(args,JSON.stringify(vision))
    }else{
      assert.ok(!args.includes('--image'))
      await write(args,JSON.stringify(answer))
    }
  })
  const data={...input,text:'看圖',task:'layout',image}
  assert.equal((await handle(post(data),{cfg})).status,403)
  assert.equal(calls,0)
  const res=await handle(post(data,{'X-Freeform-Image':'once'}),{cfg})
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),vision)
  await interpret(cfg,input)
  assert.equal(calls,2)
  for(const dir of dirs)await assert.rejects(fs.access(dir))
})
test('an image provider failure still cleans up the per-turn attachment',async()=>{
  const data=await fs.readFile(require.resolve('../docs/media/freeform-perspective.jpg'))
  let dir
  const cfg=codexConfig({},async({cwd})=>{dir=cwd;throw Error('private diagnostic')})
  await assert.rejects(interpret(cfg,{text:'這是什麼',task:'layout',image:'data:image/jpeg;base64,'+data.toString('base64')}),/unavailable/)
  await assert.rejects(fs.access(path.join(dir,'frame.jpg')))
})
