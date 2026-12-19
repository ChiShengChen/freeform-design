// Optional text and single-image provider for a single trusted user's loopback server.
// Never import this module in a hosted worker. Login stays with the installed Codex CLI.
const {spawn}=require('node:child_process')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')

const issue=code=>Object.assign(new Error(code),{publicCode:code,status:502})
function environment(env) {
  // Pass only the runtime / login location / network options the CLI needs.
  const allowed=/^(?:PATH|HOME|USER|LOGNAME|SHELL|TMP|TEMP|TMPDIR|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|PATHEXT|LANG|LC_ALL|TZ|CODEX_HOME|XDG_CONFIG_HOME|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|CODEX_PROXY_CERT)$/i
  return Object.fromEntries(Object.entries(env).filter(([name])=>allowed.test(name)))
}

function run({cwd,args,env,prompt,signal,onStage}) {
  return new Promise((resolve,reject)=>{
    if(signal.aborted)return reject(issue('cancelled'))
    const child=spawn('codex',args,{cwd,env,shell:false,windowsHide:true,stdio:['pipe',onStage?'pipe':'ignore','pipe']})
    let timer,diagnostic='',failure=null
    // Wait for close before deleting the per-turn directory, even during cancellation.
    const stop=()=>{
      child.kill('SIGTERM')
      timer=setTimeout(()=>child.kill('SIGKILL'),1500)
      timer.unref()
    }
    signal.addEventListener('abort',stop,{once:true})
    // Only forward lifecycle names. CLI events may contain private text or tool output.
    if(onStage){
      child.once('spawn',()=>onStage('started'))
      let pending='',seen=false
      child.stdout.setEncoding('utf8')
      child.stdout.on('data',chunk=>{
        const lines=(pending+chunk).split('\n')
        pending=lines.pop().slice(-8192)
        for(const line of lines){
          if(seen||line.length>8192)continue
          try{
            if(JSON.parse(line).type==='turn.started'){seen=true;onStage('thinking')}
          }catch{}
        }
      })
    }
    child.stderr.setEncoding('utf8')
    child.stderr.on('data',s=>{diagnostic=(diagnostic+s).slice(-4096)})
    child.on('error',e=>{failure=e.code==='ENOENT'?'cli_missing':'cli_failed'})
    child.stdin.on('error',()=>{failure||='cli_failed'})
    child.once('close',code=>{
      signal.removeEventListener('abort',stop)
      clearTimeout(timer)
      if(signal.aborted)return reject(issue('cancelled'))
      if(code===0&&!failure)return resolve()
      if(!failure&&/read-only file system|os error 30/i.test(diagnostic))failure='cli_readonly'
      if(!failure&&/not logged in|codex login|unauthorized|sign in required/i.test(diagnostic))failure='cli_login'
      if(!failure&&/rate limit|usage limit|quota exceeded/i.test(diagnostic))failure='rate_limit'
      reject(issue(failure||'cli_failed'))
    })
    child.stdin.end(prompt,'utf8')
  })
}
function codexConfig(env=process.env,execute=run) {
  const model=env.FREEFORM_CODEX_MODEL||''
  if(model&&!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(model))throw Error('Invalid FREEFORM_CODEX_MODEL')
  const childEnv=environment(env)
  return {
    mode:'codex',origin:'Codex CLI · OpenAI 雲端',model:model||'Codex CLI 預設模型',vision:true,
    async invoke({instructions,input,schema,image},signal,onStage) {
      if(signal.aborted)throw issue('cancelled')
      const cwd=await fs.mkdtemp(path.join(os.tmpdir(),'freeform-codex-'))
      try{
        const contract=path.join(cwd,'schema.json'),output=path.join(cwd,'response.json')
        await fs.writeFile(contract,JSON.stringify(schema),{flag:'wx',mode:0o600})
        const attachment=path.join(cwd,'frame.jpg')
        if(image){
          const bytes=Buffer.from(image.slice('data:image/jpeg;base64,'.length),'base64')
          if(bytes.length<64||bytes.length>1800000||bytes.readUInt16BE(0)!==0xffd8||
             bytes.readUInt16BE(bytes.length-2)!==0xffd9)throw Object.assign(issue('invalid_image'),{status:400})
          await fs.writeFile(attachment,bytes,{flag:'wx',mode:0o600})
        }
        // Isolated working directory, no project instructions or shell, no user-defined
        // connectors. The prompt is data on stdin, never a command or option.
        const args=['--no-daemon','exec',...(onStage?['--json']:[]),'--ephemeral','--skip-git-repo-check','--sandbox','read-only','--ignore-user-config',
          ...['shell_tool','multi_agent','apps','hooks','plugins','browser_use','computer_use','image_generation'].flatMap(k=>['--disable',k]),
          // Store temporary database and log files in the short-lived turn directory.
          '-c','sqlite_home='+JSON.stringify(cwd),'-c','log_dir='+JSON.stringify(cwd),
          '-c','web_search="disabled"','-c','project_doc_max_bytes=0','--color','never',
          ...(model?['--model',model]:[]),...(image?['--image',attachment]:[]),'--output-schema',contract,'--output-last-message',output,'-']
        const prompt=[
          'This is a standalone inference request. Use no tools or external context. Answer strictly in the specified JSON schema.',
          instructions,input
        ].join('\n')
        await execute({cwd,args,env:childEnv,prompt,signal,onStage})
        if(signal.aborted)throw issue('cancelled')
        const file=await fs.lstat(output).catch(()=>null)
        if(!file?.isFile()||file.size>48000||!file.size)throw issue('invalid_response')
        return await fs.readFile(output,'utf8')
      }finally{await fs.rm(cwd,{force:true,recursive:true})}
    }
  }
}
module.exports={codexConfig}
