// Local loopback server. All model credentials stay here, never in the app or build.
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const gateway=require('./gateway.cjs')(require('../dist/assist.js'))
const readAsset=name=>fs.readFileSync(path.join(__dirname,'../dist',name),'utf8')
function server(cfg=null,request=fetch) {
  return http.createServer(async(req,res)=>{
    const {host}=req.headers
    if(!['127.0.0.1:'+req.socket.localPort,'localhost:'+req.socket.localPort].includes(host)||
       !req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')){
      return res.writeHead(403).end()
    }
    const abort=new AbortController()
    res.on('close',()=>{if(!res.writableEnded)abort.abort()})
    try{
      // Drain rejected or oversized loopback bodies before reusing the HTTP socket.
      const parts=[]
      let bytes=0
      if(req.method==='POST')for await(const chunk of req){
        bytes+=chunk.length
        if(bytes<=gateway.maxBody)parts.push(chunk)
      }
      if(bytes>gateway.maxBody){
        res.writeHead(413,{'Content-Type':'application/json','Cache-Control':'no-store'})
        return res.end(JSON.stringify({error:'too_large'}))
      }
      const web=new Request('http://'+host+req.url,{method:req.method,headers:req.headers,signal:abort.signal,
        ...(req.method==='POST'?{body:Buffer.concat(parts)}:{})})
      // Reject invalid requests before switching the response to streamed CLI progress.
      const stream=cfg?.mode==='codex'&&req.headers.accept==='application/x-ndjson'
      const write=value=>res.write(JSON.stringify(value)+'\n')
      const onStage=stream?phase=>{
        if(res.destroyed||!['started','thinking','checking'].includes(phase))return
        if(!res.headersSent)res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8',
          'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
        write({phase})
      }:undefined
      const result=await gateway.handle(web,{cfg,request,readAsset,onStage})
      if(res.destroyed)return
      if(res.headersSent){
        const body=await result.json()
        write(result.ok?{result:body}:{error:body.error})
        return res.end()
      }
      res.writeHead(result.status,Object.fromEntries(result.headers))
      res.end(Buffer.from(await result.arrayBuffer()))
    }catch{
      if(!res.headersSent)res.writeHead(400).end()
      else if(!res.writableEnded)res.end('{"error":"unavailable"}\n')
    }
  })
}
if(require.main===module){
  const port=Number(process.argv.includes('--port')?process.argv[process.argv.indexOf('--port')+1]:process.env.PORT||8080)
  const cfg=process.argv.includes('--codex')?require('./codex.cjs').codexConfig():gateway.config(process.env)
  server(cfg).listen(port,'127.0.0.1',()=>console.log('Freeform http://127.0.0.1:'+port))
}
module.exports={server,...gateway}
