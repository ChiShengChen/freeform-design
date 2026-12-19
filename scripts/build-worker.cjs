// Bundle the allowlisted UI and the same gateway used by npm start into one Worker ES module.
// This build reads source files only. Secrets are injected at request time by the host.
const fs=require('node:fs')
const path=require('node:path')
const root=path.join(__dirname,'..')
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
const factory=require('./gateway.cjs')
const {files}=factory(require('../dist/assist.js'))
function build(){
  const assets=Object.fromEntries(files.map(name=>[name,read('dist/'+name)]))
  return [
    'const assets='+JSON.stringify(assets),
    'const ai=(()=>{const module=undefined, globalThis={};',
    assets['engine.js']+';',assets['advisor.js']+';',assets['explore.js']+';',assets['vision.js']+';',assets['daily.js']+';',assets['assist.js']+';',
    'return globalThis.FreeformAI})()',
    'const gateway=('+factory.toString()+')(ai)',
    'export default { fetch(request,env){return gateway.handle(request,{env,hosted:true,readAsset:name=>assets[name]})} }'
  ].join('\n')
}
if(require.main===module){
  const dest=path.join(root,'dist/server')
  fs.mkdirSync(dest,{recursive:true})
  fs.writeFileSync(path.join(dest,'index.js'),build())
  const manifest=path.join(root,'.openai/hosting.json')
  if(fs.existsSync(manifest)){
    if(JSON.parse(fs.readFileSync(manifest,'utf8')).static)throw Error('Remove static configuration before a Worker build')
    fs.mkdirSync(path.join(root,'dist/.openai'),{recursive:true})
    fs.copyFileSync(manifest,path.join(root,'dist/.openai/hosting.json'))
  }
}
module.exports={build}
