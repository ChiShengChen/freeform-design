/* Geometry is stored in an 800-unit coordinate system. Floor plans keep their aspect ratio. */
(function(root){
  'use strict'
  const pt=([x,y])=>x+','+y
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
  const length=p=>p.slice(1).reduce((d,x,i)=>d+distance(p[i],x),0)
  function route(r){
    const y=r==='上側通道'?45:r==='下側通道'?315:180
    return y===180?[[103,180],[400,180],[697,180]]:[[103,180],[193,180],[193,y],[607,y],[607,180],[697,180]]
  }
  function fresh(r){return {height:360,points:route(r),scale:null,ref:[],pins:[],image:null}}
  function measured(p){return p.scale?Math.round(length(p.points)*p.scale*100)/100:null}
  function blocked(p){
    if(p.image)return false
    return p.points.slice(1).some((b,i)=>{
      const a=p.points[i]
      let lo=0,hi=1
      for(const [axis,min,max] of [[0,304,496],[1,148,212]]){
        const step=b[axis]-a[axis]
        if(!step){if(a[axis]<min||a[axis]>max)return false;continue}
        const x=(min-a[axis])/step,y=(max-a[axis])/step
        lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y))
      }
      return lo<=hi
    })
  }
  function check(p){
    const point=a=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite)&&a[0]>=0&&a[0]<=800&&a[1]>=0&&a[1]<=p.height
    return p&&Number.isFinite(p.height)&&p.height>=80&&p.height<=3200&&Array.isArray(p.points)&&p.points.length>=2&&p.points.length<=40&&p.points.every(point)
      &&Array.isArray(p.ref)&&p.ref.length<=2&&p.ref.every(point)&&Array.isArray(p.pins)&&p.pins.length<=30&&p.pins.every(a=>point(a.xy)&&typeof a.text==='string'&&a.text.length<=160)
      &&(p.scale===null||Number.isFinite(p.scale)&&p.scale>0&&p.ref.length===2&&distance(...p.ref)>1)
      &&(p.image===null||typeof p.image==='string'&&/^[a-z0-9-]{1,60}$/i.test(p.image))
  }

  // Axonometric sketch for the example. No length is inferred from its perspective.
  function illustration(){
    const svg=[]
    const poly=(points,fill,stroke='#324e5020')=>svg.push(`<polygon points="${points.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width=".8" stroke-linejoin="round"/>`)
    function box(x,y,w,d,h,top,left,right,skew=1){
      const X=w*skew, Y=-d*skew
      const a=[x,y-h],b=[x+X,y+.39*w-h],c=[x+X+Y,y+.39*(w+d)-h],e=[x+Y,y+.39*d-h]
      const down=p=>[p[0],p[1]+h]
      poly([e,c,down(c),down(e)],left)
      poly([b,c,down(c),down(b)],right)
      poly([a,b,c,e],top)
    }
    const crate=(x,y,w=15,d=15,h=14)=>{
      box(x,y,w,d,h,'#ffe4ad','#efbb76','#cb8c4c')
      box(x+w*.42,y+w*.42*.39-h,w*.16,d,.6,'#fff0d2','#ffe5bf','#efc595')
    }
    function rack(x,y){
      box(x,y,84,28,5,'#cad5d2','#6d8586','#547377')
      for(let h=0;h<60;h+=30){
        for(let k=0;k<3;k++)crate(x+26*k+2,y+26*k*.39-h-5,23,22,18)
        box(x,y-h-30,84,28,3,'#96b9b3','#587b77','#496565')
      }
      for(const k of [0,42,83])box(x+k-26,y+.39*(26+k),2.8,2.8,64,'#62a996','#3c8475','#285c53')
    }
    svg.push('<svg class="sketch" viewBox="0 0 800 212" role="img" aria-label="示意圖，A 倉貨架經中央動線連至 B 線輸送設備"><defs><pattern id="iso" width="64" height="24.96" patternUnits="userSpaceOnUse"><path d="M0 0L64 24.96 M0 24.96L64 0" fill="none" stroke="#bccfc9" opacity=".42" stroke-width="1"/></pattern></defs><rect width="800" height="212" fill="#f2f7f5"/><rect width="800" height="212" fill="url(#iso)"/>')
    poly([[37,108],[160,57],[292,108],[163,159]],'#dfece6')
    poly([[515,104],[656,49],[769,95],[626,151]],'#dce9e6')
    for(let k=0;k<3;k++)rack(158-k*39,85+k*15)
    box(214,125,34,29,5,'#b4905b','#dca665','#976338')
    crate(214,120,29,26,21)
    for(let k=0;k<4;k++){
      const x=577+37*k,y=92+.39*37*k
      for(const dx of [-25,1])box(x+dx,y-.39*dx,6,6,25,'#568c88','#49676a','#2f5054')
    }
    box(567,65,139,38,10,'#eef4f5','#7e989c','#526e76')
    for(let k=0;k<18;k++)box(568+k*7.6,55+.39*k*7.6,5,36,2,'#bcd0cf','#95b5af','#8aa09d')
    crate(594,65,24,24,17);crate(673,96,23,26,20)
    box(645,63,34,26,43,'#f5fffc','#c0d8d4','#739993')
    box(641,69,34,3,24,'#1e6561','#315759','#183c41')
    box(634,73,7,6,15,'#eff7f8','#9fafb0','#6a9790')
    box(634,58,7,6,8,'#9efbc3','#32b889','#068d6c')
    svg.push('<path d="M260 139 L343 107 L461 153 L555 116" fill="none" stroke="#c5e9db" stroke-width="17" stroke-linejoin="round" stroke-linecap="round"/><path d="M260 139 L343 107 L461 153 L555 116" fill="none" stroke="#078565" stroke-width="3.4" stroke-dasharray="7 7" stroke-linejoin="round" stroke-linecap="round"/>')
    for(const [x,y] of [[260,139],[555,116]])svg.push(`<circle cx="${x}" cy="${y}" r="8" fill="#087559" stroke="white" stroke-width="3"/>`)
    box(394,120,47,35,6,'#334747','#334748','#172b2d')
    box(394,114,48,36,11,'#ecfff7','#1e987a','#147661')
    box(393,103,45,32,3,'#b8cfc9','#678e85','#406b61')
    crate(392,100,32,27,24)
    svg.push('<g font-size="19" font-weight="650" text-anchor="middle" fill="#2d4943"><text x="142" y="189">A 倉</text><text x="646" y="189">B 線</text></g></svg>')
    return svg.join('')
  }
  function draw(p,images={},closed=false,editable=false,pending=false){
    const h=p.height, points=p.points
    let grid='<rect width="800" height="'+h+'" fill="#f3f7f6"/>'
    if(p.image&&Object.hasOwn(images,p.image))grid+=`<image href="${images[p.image]}" x="0" y="0" width="800" height="${h}"/>`
    else{
      for(let x=0;x<=800;x+=25)grid+=`<path d="M${x} 0v360" stroke="#dfebe7"/>`
      for(let y=0;y<=360;y+=25)grid+=`<path d="M0 ${y}h800" stroke="#dfebe7"/>`
      for(const y of [88,225])for(let k=0;k<6;k++)grid+=`<rect x="${230+k*58}" y="${y}" width="50" height="47" rx="4" fill="#c8dad4" stroke="#a3b8b4"/><path d="M${236+k*58} ${y+23}h38" stroke="#a3b8b4" stroke-width="2"/>`
      if(closed)grid+='<rect x="304" y="148" width="192" height="64" fill="#ffeadc" stroke="#c35b36" rx="8" stroke-dasharray="6 4" stroke-width="2"/><text x="400" y="187" fill="#913819" text-anchor="middle" font-size="21">中央封閉</text>'
    }
    let path=`<polyline points="${points.map(pt).join(' ')}" fill="none" stroke="white" stroke-width="10" stroke-linejoin="round"/><polyline points="${points.map(pt).join(' ')}" fill="none" stroke="#088464" stroke-width="5" stroke-dasharray="11 5" stroke-linejoin="round"/>`
    if(pending){
      path=''
      if(!p.image){
        for(const name of ['上側通道','下側通道']){
          const y=name==='上側通道'?45:315
          path+='<polyline points="'+route(name).map(pt).join(' ')+'" stroke="#078565" stroke-width="5" fill="none" stroke-dasharray="12 6"/><rect x="338" y="'+(y-20)+'" width="124" height="40" fill="#edf9f3" stroke="#078565" stroke-width="2" rx="18"/><text x="400" text-anchor="middle" font-size="21" y="'+(y+7)+'" fill="#075742">'+name+'</text>'
        }
      }
    }
    points.forEach(([x,y],i)=>{
      if(pending&&i!==0&&i!==points.length-1)return
      const end=i===0||i===points.length-1
      path+=`<g data-point="${i}" transform="translate(${x} ${y})" class="grip"><circle r="25" fill="transparent"/><circle r="${end?19:10}" fill="${end?'#057557':'white'}" stroke="${end?'white':'#057557'}" stroke-width="4"/>${end?`<text y="7" font-size="20" font-weight="600" text-anchor="middle" fill="white">${i?'B':'A'}</text>`:''}</g>`
    })
    if(p.ref.length){
      path+=`<polyline points="${p.ref.map(pt).join(' ')}" stroke="#946111" stroke-width="4" stroke-dasharray="7 4"/>`
      for(const [x,y] of p.ref)path+=`<circle cx="${x}" cy="${y}" r="8" stroke="white" stroke-width="3" fill="#b27512"/>`
    }
    p.pins.forEach(({xy:[x,y]},i)=>{path+=`<circle cx="${x}" cy="${y}" r="16" fill="#bb531d" stroke="white" stroke-width="3"/><text x="${x}" y="${y+6}" font-size="18" text-anchor="middle" fill="white">${i+1}</text>`})
    return `<svg class="plan ${editable?'editable':''}" role="img" viewBox="0 0 800 ${h}" aria-label="A 到 B 路線圖">${grid}${path}</svg>`
  }
  const api={distance,length,route,fresh,measured,blocked,check,illustration,draw}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.Plan=api
})(globalThis)
