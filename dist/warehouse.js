// Orthographic warehouse renderer. Build the floor and fixtures once per view.
// Moving meshes and labels share the same metre-based camera as the floor plan.
;(function(root,M){
  'use strict'
  const colors=['#007761','#475abc','#bb550c','#99479e','#00769b','#b12d50','#536d24','#40536a']
  const n=x=>+x.toFixed(2)
  const plate=(pts,fill,extra='')=>`<polygon points="${pts.map(p=>p.map(n).join(',')).join(' ')}" fill="${fill}" ${extra}/>`
  const steel=['#80a59e','#40625f','#2e484b'],paper=['#ffe5b6','#e3b77b','#be874e']
  function scene(g,{yaw=-14,pitch=49,image='',demo=false}={}){
    const {W,H,boxes}=g
    const rad=Math.PI/180,cs=Math.cos(yaw*rad),sn=Math.sin(yaw*rad)
    const sy=Math.sin(pitch*rad),sz=Math.cos(pitch*rad),height=Math.min(H/5,W/5,2.35)
    const w=Math.abs(cs)*W+Math.abs(sn)*H,d=Math.abs(sn)*W+Math.abs(cs)*H
    const k=Math.min(880/w,386/(d*sy+height*sz))
    const depth=([x,y])=>sn*x+cs*y
    function project([x,y],z=0){
      x-=W/2;y-=H/2
      return [480+k*(cs*x-sn*y),234+k*((sn*x+cs*y)*sy+(.5*height-z)*sz)]
    }
    // Cuboids use an arbitrary heading about their vertical axis.
    function mesh(x,y,z,l,b,h,palette,angle=0){
      const c=Math.cos(angle),s=Math.sin(angle)
      const verts=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>[x+(i*l*c-j*b*s)/2,y+(i*l*s+j*b*c)/2])
      const top=verts.map(p=>project(p,z+h)),btm=verts.map(p=>project(p,z))
      let out=''
      if(sz>1e-6)for(let i=0;i<4;i++){
        const j=(i+1)%4
        if(depth(verts[i])+depth(verts[j])>2*depth([x,y])+1e-9){
          out+=plate([btm[i],btm[j],top[j],top[i]],palette[1+i%2])
        }
      }
      return out+plate(top,palette[0])
    }
    const [dx,dy]=project([0,0])
    const matrix=`matrix(${k*cs} ${k*sn*sy} ${-k*sn} ${k*cs*sy} ${dx} ${dy})`
    const floor=items=>`<g transform="${matrix}">${items}</g>`
    const size=10**Math.floor(Math.log10(Math.max(W,H)/12))
    const grid=size*(Math.max(W,H)/size>55?5:Math.max(W,H)/size>24?2:1)
    const img=/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(image)?`<image href="${image}" width="${W}" height="${H}" opacity=".75" preserveAspectRatio="none"/>`:''
    const route=g.path||g.points,pts=route.map(p=>p.join(',')).join(' ')
    const line=(color,width,more='')=>`<polyline points="${pts}" stroke="${color}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${more}/>`
    const tint=g.ok?'#088262':'#be4127'
    const ground=floor(`<rect width="${W}" height="${H}" fill="#f8fbfa" stroke="#9db8b1" stroke-width="${1.25/k}"/>${img}
      <rect width="${W}" height="${H}" fill="url(#mGrid)"/>
      ${line(tint,2*g.sweep,'opacity=".16"')}${line('#fff',7/k)}${line(tint,4/k)}
      ${line('#fff',1.5/k,'stroke-dasharray="'+9/k+' '+9/k+'"') }`)
    function rack(z){
      const {x,y,w:l,h:b}=z,c=x+l/2,f=y+b/2
      const footprint=`x="${x}" y="${y}" width="${l}" height="${b}"`
      if(z.restricted)return floor(`<rect ${footprint} fill="#ffebd7"/><rect ${footprint} fill="url(#mWarn)" stroke="#cb7040" stroke-width="${1.5/k}"/>`)
      if(!demo)return mesh(c,f,0,l,b,height*.45,['#bccfdb','#809bad','#668394'])
      let out=floor(`<rect ${footprint} transform="translate(.18 .22)" fill="#223a33" opacity=".11"/>`)
      const bins=Math.round(l/1.5),span=l/bins
      for(let level=0;level<2;level++){
        const base=height*.47*level
        out+=mesh(c,f,base,l,b,.11,steel)
        for(let i=0;i<bins;i++){
          const u=x+span*(i+.5),v=f,h=height*(.30+.05*((i+level)%2))
          out+=mesh(u,v,base+.115,span*.83,b*.79,h,paper)
          out+=mesh(u,v,base+.115+h,span*.15,b*.79,.012,['#ffefcc','#eed4a3','#eed4a3'])
        }
      }
      for(const dy of [-1,1])for(let i=0;i<=bins;i++){
        out+=mesh(x+.055+(l-.11)*i/bins,f+dy*(b-.11)/2,0,.11,.11,height,steel)
      }
      return out
    }
    function badge(p,z,label,fill,r=15){
      const [x,y]=project(p,z).map(n)
      return `<g transform="translate(${x} ${y})"><circle r="${r}" fill="${fill}" stroke="white" stroke-width="2.5"/><text text-anchor="middle" font-size="${r+1}" font-weight="700" y="${r*.357}" fill="white">${label}</text></g>`
    }
    const fixtures=[...boxes].sort((a,b)=>depth([a.x+a.w/2,a.y+a.h/2])-depth([b.x+b.w/2,b.y+b.h/2])).map(rack).join('')
    const stations=[route[0],route.at(-1)].map((p,i)=>badge(p,0,'AB'[i],'#203d41',17)).join('')
    function car(a){
      const [x,y]=a.point,t=a.angle,color=colors[a.id],{length:l,width:b}=g.settings,h=Math.min(l,b)*.48
      const draw=(u,v,z,L,B,H,fill)=>mesh(x+u*Math.cos(t)-v*Math.sin(t),y+u*Math.sin(t)+v*Math.cos(t),z,L,B,H,fill,t)
      let body=floor(`<circle cx="${x}" cy="${y}" r="${g.sweep}" fill="${color}" fill-opacity=".14" stroke="${color}" stroke-width="${1.35/k}" stroke-opacity=".75"/>`)
      body+=draw(0,0,0,l*.94,b*.97,h*.3,['#4e6262','#2b393b','#1c2c2e'])
      body+=draw(0,0,h*.3,l,b,h*.68,[color,color,'#253e45'])
      body+=draw(l*.39,0,h*.98,l*.09,b*.8,h*.04,['#fff','#fff','#fff'])
      if(!a.station){
        body+=draw(-.05*l,0,h,l*.65,b*.82,h*1.35,paper)
        body+=draw(-.05*l,0,h*2.35,l*.12,b*.82,h*.05,['#fffae5','#fff','#fff'])
      }
      const [u,v]=project([x,y],h*2.4).map(n)
      const label=`<g transform="translate(${u} ${v})"><path d="M0 0v-18" stroke="${color}" stroke-width="2.4"/>
        <rect x="-18" y="-39" width="36" height="24" rx="8" fill="${color}" stroke="white" stroke-width="2"/>
        <text text-anchor="middle" font-weight="700" font-size="15" y="-21" fill="white">0${a.id+1}</text></g>`
      return {body,label}
    }
    function moving(time){
      if(!g.ok)return ''
      const cars=M.frame(g,time).filter(a=>a.point).sort((a,b)=>depth(a.point)-depth(b.point)).map(car)
      return cars.map(a=>a.body).join('')+cars.map(a=>a.label).join('')
    }
    const alert=g.focus?badge(g.focus,.1,'!','#bb3d20',18):''
    const svg=time=>`<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A 至 B 立體動線與車輛位置" viewBox="0 0 960 462" font-family="system-ui, sans-serif">
      <defs>
        <pattern id="mGrid" width="${grid}" height="${grid}" patternUnits="userSpaceOnUse"><path d="M0 ${grid}V0H${grid}" fill="none" stroke="#cfdedb" stroke-width="${1.6/k}"/></pattern>
        <pattern id="mWarn" width="${14/k}" height="${14/k}" patternUnits="userSpaceOnUse"><path d="M0 ${14/k}L${14/k} 0" stroke="#e4aa77" stroke-width="${4/k}"/></pattern>
      </defs>
      <rect width="960" height="462" fill="#eef5f2"/>
      ${mesh(W/2,H/2,-7/k,W,H,7/k,['#eef6f3','#c6dad4','#b4cbc6'])}${ground}${fixtures}${stations}
      <g id="simMoving">${moving(time)}</g>${alert}
      <g transform="translate(20 441)" fill="#4c6660" font-size="16"><path d="M0 -5v5h${k*grid}v-5" stroke="#526961" stroke-width="2" fill="none"/><text x="${k*grid+8}" y="4">${+grid.toPrecision(4)} m</text></g>
    </svg>`
    return {svg,moving}
  }
  const api={scene,colors}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.Warehouse=api
})(globalThis,typeof module==='object'&&module.exports?require('./motion.js'):globalThis.Motion)
