// Optional local model gateway. No package installation, access tokens or server required for the static version.
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const engine = require('../dist/engine')
const files = ['index.html','style.css','app.js','engine.js','plan.js','icons.js']
const system = [
  '你是繁體中文工廠自動化需求助理。客戶正在討論一個設計草稿。只輸出一個 JSON 物件。',
  '格式 {"answer":"簡短回應或一個釐清問題","kind":"","values":{},"goal":"capacity"}。',
  'kind 只在明確指定設備時填自走車、固定手臂或移動式手臂。未指定則空字串。',
  'values 只取使用者最新一句明確說出的數字。不可把舊數值、猜測或建議當作新輸入。金額使用元，時間用秒。缺少的欄位省略。',
  'q 每小時需求，n 台數，c 整趟秒數，reserve 預留百分比，dist 單程公尺，speed 公尺每秒，load 裝卸合計秒，wait 等待秒，kg 負載公斤，reach 臂展毫米，cost 總投資，save 每月淨節省。',
  'goal 只有在估回收期時是 finance，其餘 capacity。不要自行計算或宣稱通過現場驗證，數值由另一個模組計算。勿提供安全認證、設備操作指令。'
].join('\n')
function config(env){
  if(!env.FREEFORM_CHAT_URL||!env.FREEFORM_MODEL)return null
  const u=new URL(env.FREEFORM_CHAT_URL)
  if(u.username||u.password||u.search||u.hash||!(
    u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)
  ))throw Error('Use an HTTPS endpoint or loopback HTTP endpoint without embedded credentials or query parameters.')
  return {url:u.href,origin:u.origin,model:env.FREEFORM_MODEL,key:env.FREEFORM_API_KEY}
}
function fields(obj){
  const out={}
  for(const [k,v] of Object.entries(obj||{}))if(engine.valid(k,v))out[k]=v
  return out
}
async function interpret(cfg,{text,context},request=fetch){
  if(typeof text!=='string'||!text.trim()||text.length>2000)throw Error('Bad message')
  const safe={kind:engine.kinds.includes(context?.kind)?context.kind:'',values:fields(context?.v),message:text}
  const res=await request(cfg.url,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(18000),
    headers:{'Content-Type':'application/json',...(cfg.key?{Authorization:'Bearer '+cfg.key}:{})},
    body:JSON.stringify({model:cfg.model,messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(safe)}]})
  })
  if(!res.ok)throw Error('Model unavailable')
  const data=await res.json()
  const raw=data.choices?.[0]?.message?.content
  if(typeof raw!=='string'||raw.length>12000)throw Error('Unexpected response')
  const result=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,''))
  if(typeof result.answer!=='string'||!result.answer.trim())throw Error('No answer')
  return {answer:result.answer.trim().slice(0,600),values:fields(result.values),
    kind:engine.kinds.includes(result.kind)?result.kind:'',goal:result.goal==='finance'?'finance':'capacity'}
}
function server(cfg=null,request=fetch){
  return http.createServer(async(req,res)=>{
    const reply=(code,body='',type='text/plain')=>{
      res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"})
      res.end(body)
    }
    if(!['127.0.0.1:'+req.socket.localPort,'localhost:'+req.socket.localPort].includes(req.headers.host))return reply(403)
    if(req.method==='POST'&&req.url==='/api/assist'&&cfg){
      if(req.headers.origin!=='http://'+req.headers.host||req.headers['x-freeform-opt-in']!=='yes'||req.headers['content-type']!=='application/json')return reply(403)
      try{
        let raw=''
        req.setEncoding('utf8')
        for await (const chunk of req){raw+=chunk;if(raw.length>12000)return reply(413)}
        const result=await interpret(cfg,JSON.parse(raw),request)
        return reply(200,JSON.stringify(result),'application/json')
      }catch{return reply(502,'Unable to obtain a validated response.')}
    }
    const name=req.url==='/'?'index.html':req.url.slice(1)
    if(req.method!=='GET'||!files.includes(name))return reply(404)
    let body=fs.readFileSync(path.join(__dirname,'../dist',name),'utf8')
    if(cfg&&name==='index.html')body=body.replace('id="mode"','id="mode" data-provider="'+cfg.origin+'"')
    return reply(200,body,name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript')
  })
}
if(require.main===module){
  const port=Number(process.env.PORT||8080)
  server(config(process.env)).listen(port,'127.0.0.1',()=>console.log('Freeform http://127.0.0.1:'+port))
}
module.exports={server,config,interpret}
