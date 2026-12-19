// Optional documentation asset, with frames from the same clock as the app.
// Requires Inkscape, ffmpeg, and a font with Traditional Chinese glyphs.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {execFileSync}=require('node:child_process')
const M=require('../dist/motion')
const W=require('../dist/warehouse')
const g=M.run(M.demo(),M.defaults()),s=g.schedule
const world=W.scene(g,{demo:true})
const labels={out:'去程',back:'回程',lane:'等待通道',berth:'等待工位',load:'取貨',unload:'交貨',idle:'完成'}
function frame(t){
  const cars=M.frame(g,t)
  const statuses=cars.map((a,i)=>`<g transform="translate(${22+i*254} 514)">
    <rect width="234" height="46" rx="11" fill="${['lane','berth'].includes(a.kind)?'#ffebcd':'white'}"/>
    <rect x="10" y="7" width="45" height="32" rx="8" fill="${W.colors[i]}"/>
    <text x="20" y="31" font-weight="bold" fill="white">0${i+1}</text>
    <text x="68" y="31">${a.point?(a.bend?'轉彎':labels[a.kind])+'  '+a.speed.toFixed(1)+' m/s':'AB'[a.station]+' 站 · '+labels[a.kind]}</text></g>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="580" viewBox="0 0 960 580" font-family="Noto Sans CJK TC,sans-serif" font-size="21" fill="#173e35">
  <rect width="960" height="580" fill="#eef5f2"/>
  <g transform="translate(0 44)">${world.svg(t).replace(/^<svg[^>]*>/,'').replace('</svg>','')}</g>
  <rect width="960" height="62" fill="#174a40"/>
  <text x="22" y="41" font-size="25" fill="white" font-weight="bold">Freeform　/　3D 動線模擬</text>
  <text x="932" y="40" text-anchor="end" fill="#f3ffff">範例倉庫　·　3 台共用通道　·　預估 ${s.count} 趟／時</text>
  ${statuses}
  <text x="934" y="546" text-anchor="end" font-size="24" font-weight="bold">${t.toFixed(1)} s</text>
  <rect y="573" width="${960*t/s.preview}" height="7" fill="#098663"/>
  </svg>`
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'freeform-frames-'))
try{
  const frames=88
  const delay=s.firstDelay.start
  for(let i=0;i<frames;i++){
    // Linger on the first oncoming reservation to make the two second wait readable.
    const t=i<38?delay*i/38:i<50?delay+(i-38)*.18:delay+2.16+(i-50)*(s.preview-delay-2.16)/(frames-51)
    const name=path.join(tmp,String(i).padStart(3,'0'))
    fs.writeFileSync(name+'.svg',frame(t))
    execFileSync('inkscape',[name+'.svg','-o',name+'.png','--export-width=768'],{stdio:'ignore'})
  }
  execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','10','-i',path.join(tmp,'%03d.png'),
    '-filter_complex','split[x][y];[x]palettegen=max_colors=128[p];[y][p]paletteuse=dither=none:diff_mode=rectangle',
    '-loop','0',path.join(__dirname,'../docs/media/freeform-motion.gif')])
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
