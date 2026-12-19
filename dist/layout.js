// A visual review is separate from the active draft and financial scenarios.
// Only a selected, checked plan can cross the boundary into a trial.
;(function(root,E,P,V){
  'use strict'
  const sides=['上側','下側','左側','右側','直連','繞行']
  const point=(s,x,y)=>[x*.8,y*s.height/1000]
  const dock=(s,k)=>s.docks.find(d=>d.station===k)
  const position=(s,k)=>{const d=dock(s,k);return d?point(s,d.x,d.y):null}
  const zones=s=>s.objects.map(o=>({x:o.x*.8,y:o.y*s.height/1000,w:o.w*.8,h:o.h*s.height/1000,
    label:o.label,restricted:o.kind==='restricted'}))
  function create(raw,image,height,source){
    const scene={...V.parse(raw),image,height,source,ref:[],scale:null,choice:'auto',avoid:[]}
    if(!valid(scene))throw Error('invalid_vision')
    return scene
  }
  function valid(s){
    if(!s||!Number.isInteger(s.height)||s.height<80||s.height>3200||typeof s.image!=='string'||
       !/^[\w-]{1,60}$/.test(s.image)||!['sample','local','ai'].includes(s.source)||
       !['auto',...sides].includes(s.choice)||!Array.isArray(s.avoid)||s.avoid.length>6||
       !s.avoid.every(x=>sides.includes(x))||!Array.isArray(s.ref))return false
    try{V.parse(s)}catch{return false}
    if(s.view!=='plan'&&(s.docks.length||s.ref.length||s.scale!=null))return false
    if(!s.ref.length)return s.scale===null
    return s.ref.length===2&&s.ref.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&
      p[0]>=0&&p[0]<=800&&p[1]>=0&&p[1]<=s.height)&&P.distance(...s.ref)>1&&
      Number.isFinite(s.scale)&&s.scale>0&&E.valid('dist',Math.round(P.distance(...s.ref)*s.scale*1e6)/1e6)
  }
  const inside=(p,boxes)=>boxes.some(b=>P.hits(p,p,b))
  const clear=(a,b,boxes)=>!boxes.some(box=>P.hits(a,b,box))
  // A rectilinear visibility graph through docks and offset box edges.
  // The offset is purely graphical, never interpreted as a vehicle clearance.
  function path(A,B,height,boxes,side){
    const delta=Math.min(12,height*.025)
    const coords=(i,end,k,size)=>[...new Set([A[i],B[i],0,end,...boxes.flatMap(o=>[o[k]-delta,o[k]+o[size]+delta])])]
      .filter(v=>v>=0&&v<=end).sort((a,b)=>a-b)
    const xs=coords(0,800,'x','w'),ys=coords(1,height,'y','h')
    const width=xs.length,n=width*ys.length
    const allowed=([x,y])=>{
      if(side==='上側'&&y>Math.max(A[1],B[1])||side==='下側'&&y<Math.min(A[1],B[1])||
         side==='左側'&&x>Math.max(A[0],B[0])||side==='右側'&&x<Math.min(A[0],B[0]))return false
      return !inside([x,y],boxes)
    }
    const nodes=ys.flatMap(y=>xs.map(x=>allowed([x,y])?[x,y]:null))
    const index=p=>ys.indexOf(p[1])*width+xs.indexOf(p[0])
    const start=index(A),target=index(B)
    const dist=new Float64Array(n).fill(Infinity),prev=new Int32Array(n).fill(-1),done=new Uint8Array(n)
    dist[start]=0
    for(;;){
      let u=-1,best=Infinity
      for(let i=0;i<n;i++)if(!done[i]&&dist[i]<best){u=i;best=dist[i]}
      if(u<0)return null
      if(u===target)break
      done[u]=1
      const neighbors=[u-width,u+width]
      if(u%width)neighbors.push(u-1)
      if(u%width<width-1)neighbors.push(u+1)
      for(const v of neighbors){
        if(!nodes[v]||done[v]||!clear(nodes[u],nodes[v],boxes))continue
        const d=best+P.distance(nodes[u],nodes[v])
        if(d<dist[v]-1e-8){dist[v]=d;prev[v]=u}
      }
    }
    const pts=[]
    for(let i=target;i!==-1;i=prev[i]){
      const p=nodes[i],q=pts.at(-1),r=pts.at(-2)
      if(r&&[0,1].some(k=>r[k]===q[k]&&q[k]===p[k]))pts.pop()
      pts.push(p)
    }
    // Remove unnecessary doglegs with a clear, no-longer Manhattan elbow.
    pts.reverse()
    for(let i=0;i+3<pts.length;){
      const a=pts[i],b=pts[i+3]
      const elbow=[[a[0],b[1]],[b[0],a[1]]].find(p=>clear(a,p,boxes)&&clear(p,b,boxes))
      if(elbow){pts.splice(i+1,2,...(P.distance(a,elbow)&&P.distance(elbow,b)?[elbow]:[]))}
      else i++
    }
    return pts
  }
  function solve(s){
    const rows=[],boxes=zones(s),A=position(s,'A'),B=position(s,'B')
    const result=why=>({rows,why,best:rows[0],selected:s.choice==='auto'?rows[0]:rows.find(r=>r.side===s.choice)})
    if(s.view!=='plan')return result('照片只能核對相對位置。需要等比例俯視圖才能畫路徑或量距。')
    if(!A||!B)return result('請在圖上標出取貨 A 和交貨 B，或指定設備旁的停靠位置。')
    if(P.distance(A,B)<1)return result('兩個站點重疊，請重新定位。')
    if(inside(A,boxes)||inside(B,boxes))return result('停靠點落在標註框內，請移到旁邊的空地。')
    const add=(points,side)=>{
      if(!points||points.length>40||rows.some(r=>JSON.stringify(r.points)===JSON.stringify(points)))return
      const plan={height:s.height,image:s.image,zones:boxes,points,scale:s.scale,ref:s.ref,pins:[]}
      if(P.check(plan)&&!P.blocked(plan))rows.push({side,points,plan,length:P.length(points),meters:P.measured(plan),turns:points.length-2})
    }
    const horizontal=Math.abs(A[0]-B[0])>=Math.abs(A[1]-B[1])
    const options=horizontal?['上側','下側']:['左側','右側']
    if(clear(A,B,boxes))add([A,B],'直連')
    for(const side of options){
      const pts=path(A,B,s.height,boxes,side)
      if(pts){
        const axis=horizontal?1:0
        const above=pts.some(p=>p[axis]<Math.min(A[axis],B[axis]))
        const below=pts.some(p=>p[axis]>Math.max(A[axis],B[axis]))
        if(!above&&!below&&pts.length>2&&rows.some(r=>r.side==='直連'))continue
        add(pts,!above&&!below?'直連':side)
      }
    }
    if(!rows.length)add(path(A,B,s.height,boxes,''),'繞行')
    if(!rows.length)return result('找不到可繞開所有框的路徑。請核對站點及阻擋區域。')
    for(let i=rows.length-1;i>=0;i--)if(s.avoid.includes(rows[i].side))rows.splice(i,1)
    rows.sort((a,b)=>a.length-b.length||a.turns-b.turns)
    if(!rows.length)return result('可選方向都已排除。可以說「恢復上側」或調整配置。')
    return result(s.choice!=='auto'&&!rows.some(r=>r.side===s.choice)?'原來的方向目前無法通行，請重新選擇。':'')
  }
  function edit(s,action){
    const next=E.clone(s),{type}=action
    const index=action.index
    const item=Number.isInteger(index)&&index>=0?next.objects[index]:null
    if(['rename','remove','assign'].includes(type)&&!item)throw Error('找不到這個編號，請核對圖上的數字。')
    if(s.view!=='plan'&&!['rename','remove','box'].includes(type))throw Error('這張圖只能核對標註。請提供等比例平面圖再規劃路徑。')
    if(type==='rename'){
      item.label=action.label
      item.kind=/禁行|禁止|封閉|不能走/.test(item.label)?'restricted':/貨架/.test(item.label)?'rack':/站|取貨|出貨/.test(item.label)?'station':/柱/.test(item.label)?'column':/牆/.test(item.label)?'wall':'unknown'
      item.confidence='clear'
    }else if(type==='remove'){
      next.objects.splice(index,1)
    }else if(type==='assign'||type==='locate'||type==='move'){
      const k=action.station
      let d
      if(type==='assign')d=V.dockAt(next.objects,index,k,action.side)
      if(type==='locate')d={station:k,x:action.x,y:action.y}
      if(type==='move'){
        if(!s.scale)throw Error('先點兩點定比例，才能按公尺移動。')
        const original=position(s,k)
        if(!original||!E.valid('dist',action.meters)||!['左','右','上','下'].includes(action.side))throw Error('請核對站點、方向和距離。')
        original['左右'.includes(action.side)?0:1]+=('左上'.includes(action.side)?-1:1)*action.meters/s.scale
        d={station:k,x:Math.round(original[0]/.8),y:Math.round(original[1]*1000/s.height)}
      }
      if(!d||inside(point(next,d.x,d.y),zones(next)))throw Error('這裡沒有可用的停靠位置，請換到設備另一側。')
      next.docks=next.docks.filter(o=>o.station!==k).concat(d)
      next.choice='auto'
    }else if(type==='box'){
      if(next.objects.length>=12)throw Error('目前最多 12 個框，請先移除不需要的框。')
      const {x,y,w,h}=action
      next.objects.push({kind:s.view==='plan'?'restricted':'unknown',label:s.view==='plan'?'禁行區':'待核對',confidence:'clear',x,y,w,h})
    }else if(type==='scale'){
      next.ref=action.ref
      next.scale=action.meters/P.distance(...action.ref)
    }else if(type==='choose'){
      if(action.side!=='auto'&&!solve(s).rows.some(x=>x.side===action.side))throw Error('目前沒有這條候選路線，請核對封閉方向與圖框。')
      next.choice=action.side
    }else if(type==='avoid'||type==='restore'){
      next.avoid=next.avoid.filter(x=>x!==action.side)
      if(type==='avoid')next.avoid.push(action.side)
      next.choice='auto'
    }else throw Error('請核對標註動作。')
    if(!valid(next))throw Error('位置超出圖面或數值無效，已保留原設定。')
    return next
  }
  function turn(prev,msg,scene,note=''){
    if(!valid(scene))throw Error('invalid_vision')
    const {rows,selected,why}=solve(scene)
    const info=scene.view!=='plan'?'影像':scene.source==='local'?'本機圖框':'平面圖'
    let lead=info+' · '+scene.objects.length+' 個待核對標註',detail=why
    if(selected){
      lead=(scene.choice==='auto'?'建議先看':'已選擇')+selected.side+'路線。'
      const diff=rows.find(r=>r!==selected)
      const prefix=selected.meters!=null?'單程約 '+E.fmt(selected.meters)+' 公尺':'未定比例，先比較圖上長度'
      const ratio=diff?Math.abs(selected.length-diff.length)/diff.length*100:0
      detail=prefix+'，共 '+selected.turns+' 個轉折。'+(diff?(ratio<.05?'與'+diff.side+'長度相近。':'比'+diff.side+(selected.length<diff.length?'短':'長')+'約 '+E.fmt(ratio,1)+'%。'):'')
    }
    const t=E.makeTurn(prev?.s||E.blank(),msg,{trial:prev?.trial||null,tool:'vision',scene,goal:'capacity',ask:null,decisions:[],lead,detail,note})
    if(prev?.burst)t.burst=E.clone(prev.burst)
    if(prev?.peak)t.peak=E.clone(prev.peak)
    return t
  }
  function change(prev,msg,action){
    try{return turn(prev,msg,edit(prev.scene,action))}
    catch(e){return turn(prev,msg,prev.scene,e.message)}
  }
  function stage(t){
    const s=t.trial||t.s,scene=t.scene
    const row=solve(scene).selected
    if(!row)return turn(t,'試算這條路線',scene,'請先確認平面圖和站點。')
    if(s.kind===E.kinds[1])return turn(t,'試算這條路線',scene,'固定手臂不使用搬運距離。若為跨站搬運，請先確認設備類型。')
    if(s.blocked&&!scene.objects.some(o=>o.kind==='restricted'))return turn(t,'試算這條路線',scene,'案件已記錄封路。請先把封閉範圍標成禁行區。')
    if(row.meters!=null&&!E.valid('dist',row.meters))return turn(t,'試算這條路線',scene,'路徑超出可用量距範圍，請重新定比例。')
    const trial=E.patch(s,{cost:null,save:null,...(row.meters==null?{}:{dist:row.meters})},'圖面量測',{route:'自訂路線',plan:E.clone(row.plan),invalidate:true})
    const next=E.makeTurn(t.s,'試算'+row.side+'路線',{trial,tool:'map',layoutTrial:true,
      note:'僅放入試算，舊路線工時已停用。'+(s.v.cost!=null||s.v.save!=null?'原投資與月淨省需重新核對。':'')+(row.meters==null?'未定比例，先保留圖形。':'按圖面量得單程 '+E.fmt(row.meters)+' 公尺。')})
    if(t.burst)next.burst=E.clone(t.burst)
    if(t.peak)next.peak=E.clone(t.peak)
    return next
  }
  function command(t,msg){
    if(!t?.scene)return null
    const text=E.normalize(msg).replace(/\s+/g,'').replace(/[。!?]+$/,'')
      .replace(/[一二三四五六七八九十]+(?=號)/g,n=>E.normalize(n+'趟').slice(0,-1))
      .replace(/^(上|下|左|右)(?:面|方|邊)(?=不能走|不通|封閉)/,'$1側')
    const apply=action=>change(t,msg,action)
    if(t.scene.source==='sample'&&/^(?:套用|用|依)?(?:範例|圖上|圖中)?10(?:米|公尺|m)(?:定比例|標尺|標定)?$/.test(text))
      return apply({type:'scale',ref:[[40,432],[200,432]],meters:10})
    if(/^(?:為什麼|為何|怎麼)(?:選|推薦|走|建議)(?:上側|下側|左側|右側|這條)?(?:路線|動線)?$/.test(text))
      return turn(t,msg,t.scene,'先排除碰到標註框或已排除方向的候選，再比圖上總長，相同時選轉折較少的路。')
    if(/^(?:用|依|套用|按照)?(?:這張圖|圖上|圖中)?(?:的)?(?:標尺|比例尺)?(?:\d+(?:\.\d+)?(?:公尺|米|m))?(?:定比例|標定|校正)$/.test(text))return {command:'annotate'}
    let m=text.match(/^(?:請|幫我)?(?:把)?(?:第|編號)?(\d+)號(?:框)?(?:改成|改為|是|其實是|標成|叫做|叫)(.{1,40})$/)
    if(m)return apply({type:'rename',index:+m[1]-1,label:m[2]})
    m=text.match(/^(?:移除|忽略|刪掉|刪除)(?:第|編號)?(\d+)號(?:框)?$/)
    if(m)return apply({type:'remove',index:+m[1]-1})
    m=text.match(/^(?:請|幫我)?(?:把)?([ab])站?(?:移到|改在|放在|放到|改到|設在|用|在)(?:第|編號)?(\d+)號(?:框)?(?:的)?([左右上下])(?:側|邊|方)?$/)
    if(m)return apply({type:'assign',station:m[1].toUpperCase(),index:+m[2]-1,side:m[3]})
    m=text.match(/^(?:請|幫我)?(?:把)?([ab])站?(?:往|向)([左右上下])(?:移動|移|挪)?(\d+(?:\.\d+)?)(?:公尺|米|m)$/)
    if(m)return apply({type:'move',station:m[1].toUpperCase(),side:m[2],meters:+m[3]})
    m=text.match(/^(?:走|改走|選|選擇|我要走|用)?(上側|下側|左側|右側|直連|繞行)(?:通道|走道|路線)?$/)
    if(m)return apply({type:'choose',side:m[1]})
    m=text.match(/^(不要走|不走|避開|封閉|恢復)?(上側|下側|左側|右側)(?:通道|走道|路線)?(不能走|封閉|不通)?$/)
    if(m&&(m[1]||m[3]))return apply({type:m[1]==='恢復'?'restore':'avoid',side:m[2]})
    if(/^(?:用|選|改走)?(?:最短|推薦)(?:路線|動線|的)?$/.test(text))return apply({type:'choose',side:'auto'})
    if(/^(?:試算|採用|使用|帶入)(?:這條|目前|選定的)?(?:路線|動線|佈局)$/.test(text))return stage(t)
    if(/^(?:套用到草稿|套用|採用|用這個|接受試算|使用這個)$/.test(text))return stage(t)
    if(/^(?:這張圖|圖上)?(?:定比例|標站點|設定站點|校正比例|標註禁行區)$/.test(text))return {command:'annotate'}
    return null
  }
  function resume(project,index=project.cursor){
    if(!Number.isInteger(index)||index<0||index>project.cursor)return null
    const record=project.turns.slice(0,index+1).findLast(t=>t.scene)
    if(!record)return null
    return turn(project.turns[project.cursor],'回到看圖設計',E.clone(record.scene))
  }
  const api={create,valid,edit,zones,position,solve,turn,stage,change,command,resume}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.FreeformLayout=api
})(globalThis,typeof module==='object'&&module.exports?require('./engine.js'):globalThis.Freeform,
  typeof module==='object'&&module.exports?require('./plan.js'):globalThis.Plan,
  typeof module==='object'&&module.exports?require('./vision.js'):globalThis.FreeformVision)
