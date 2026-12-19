// Rebuild a small set of alternatives from the visible case, never from a model score.
// Only objective, temporary fleet scope and explicit quotes are persisted.
;(function(root,E,M){
  'use strict'
  const titles={balanced:'均衡',cost:'成本優先',capacity:'產能優先',stable:'穩定優先'}
  const tests=[1,3,5]
  const current=t=>t.trial||t.s
  const letters='ABCDEF'
  const code=id=>typeof id==='string'&&id.length===1&&letters.includes(id)
  const quoteOK=n=>E.valid('cost',n)
  const object=x=>x&&typeof x==='object'&&!Array.isArray(x)
  function validTurn(t){
    if(Object.hasOwn(t,'fromOption')&&(!code(t.fromOption)||!t.trial||t.explore))return false
    if(!Object.hasOwn(t,'explore'))return true
    const x=t.explore
    return !!(object(x)&&Object.keys(x).every(k=>['by','quotes','hold'].includes(k))&&
      typeof x.by==='string'&&Object.hasOwn(titles,x.by)&&typeof x.hold==='boolean'&&
      object(x.quotes)&&Object.entries(x.quotes).every(([id,q])=>code(id)&&object(q)&&
        Object.keys(q).length===2&&quoteOK(q.amount)&&typeof q.key==='string'&&q.key.length<=600)&&
      !t.ranking&&t.stress==null&&!(t.burst&&t.peak))
  }
  function identity(s,even){
    const {v}=s
    return JSON.stringify([s.kind,s.route,v.q,v.n,v.c,v.dist,v.speed,v.wait,v.load,v.reserve,even])
  }
  // A probe with a stricter cycle budget can suggest a design. It never changes
  // the true service target, hourly reserve, arrival stream or remembered buffer.
  function generate(t){
    const s=current(t),a=E.calculate(s),r=t.guard||{},buffer=r.buffer||0
    const seed={...t,goal:'design',requested:true},plan=M.propose(seed,r)
    const rows=[],seen=new Set()
    const result={rows,baseline:plan.baseline,why:plan.why,issues:plan.issues}
    if(!plan.baseline||plan.issues.length)return result
    if(!s.v.n&&r.fleet===0){result.why='有不增購限制，需先確認現場台數。';return result}
    const add=row=>{
      if(rows.length>=letters.length||row.id==='reserve')return
      const {state:proposed,even}=row
      if(proposed.v.q!==a.q||(proposed.v.reserve||0)!==(s.v.reserve||0)||
        even&&r.level||!M.allowed(s,proposed,r)||!M.allowed(t.s,proposed,r))return
      const key=identity(proposed,even)
      if(seen.has(key))return
      const base=M.evaluate(t,proposed,even,buffer)
      if(!base?.pass)return
      const id=letters[rows.length],quote=t.explore?.quotes?.[id]
      const unchanged=row.id==='keep'
      const differs=unchanged&&t.trial&&identity(s,false)!==identity(t.s,false)
      // Prices for a different design are unknown. Retain original customer
      // evidence separately, but do not give a changed design the old ROI.
      const state=E.clone(proposed)
      for(const k of ['cost','save']){
        if(!unchanged||differs&&state.v[k]===t.s.v[k]&&state.src[k]===t.s.src[k]){
          delete state.v[k];delete state.src[k]
        }
      }
      const inherited=state.v.cost??null
      if(quote?.key===key&&quoteOK(quote.amount)){
        state.v.cost=quote.amount;state.src.cost='你提供'
      }
      const probes=tests.map(extra=>{
        const m=M.evaluate(t,state,even,buffer+extra)
        if(!m)return null
        return {extra,pass:m.pass,done:m.queue?.completed??Math.min(a.q,m.max),wait95:m.queue?.wait95??null}
      })
      if(probes.some(x=>!x))return
      const score=probes.filter(x=>x.pass).length
      const needsLevel=even&&!r.flex
      rows.push({...row,...base,id,method:row.id,key,state,inherited,cost:state.v.cost??null,probes,score,needsLevel,
        gain:Math.max(0,a.c-base.cycle),added:Math.max(0,base.n-a.n)})
      seen.add(key)
    }
    if(plan.baseline.pass)add({id:'keep',title:'維持目前條件',detail:'不改設備、工時或到單方式。',state:s,keys:[],even:false})
    plan.rows.forEach(add)
    // If already meeting demand, also test a single extra unit. Do not increase
    // the purchase count merely to win the theoretical throughput comparison.
    if(plan.baseline.pass&&a.n<Math.min(1000,a.q,r.fleet??1000)){
      const state=E.patch(s,{n:a.n+1},'試算採用')
      state.src.n='情境假設'
      add({id:'fleet',title:'改用 '+(a.n+1)+' 台',detail:'維持原工時，需要核對增購與交會空間。',state,keys:['fleet'],even:false})
    }
    if(!r.cycle&&rows.length<letters.length){
      for(const extra of [3,5]){
        if(!E.valid('wait',buffer+extra)||rows.length>=letters.length)continue
        const harder=M.propose(seed,{...r,buffer:buffer+extra})
        harder.rows.filter(x=>!['reserve','less'].includes(x.id)).forEach(add)
      }
      // When the current design has ample slack, try a throughput improvement
      // on the same fleet. Never manufacture extra orders for a queue trace.
      if(plan.baseline.pass&&!t.burst&&!t.peak&&E.valid('q',plan.baseline.max+1)&&!rows.some(x=>x.gain>0)){
        const trial=E.patch(s,{q:plan.baseline.max+1},'試算採用')
        for(const x of M.propose({...seed,trial},r).rows){
          if(x.n!==a.n||x.cycle>=a.c)continue
          x.state.v.q=s.v.q;x.state.src.q=s.src.q
          add(x)
        }
      }
    }
    if(!rows.length&&!result.why)result.why='這組限制下未找到達標方案，請核對工時及到單條件。'
    return result
  }
  const pass3=x=>x.probes.slice(0,2).every(p=>p.pass)
  const criteria={
    balanced:'優先選可多花 3 秒且不需另確認分批的做法，再比較增購台數與工時改動。',
    cost:'只比較有報價的總投資。同價時優先選通過較多工時測試的做法。',
    capacity:'先比每小時理論上限，再看工時測試。尖峰完成量另按原到單資料核對。',
    stable:'先比多花 1、3、5 秒時達標的次數，再看分批可行性、增購台數與工時改動。'
  }
  function rank(rows,by){
    const complete=rows.every(x=>x.cost!=null)
    function values(x){
      const tie=[+x.needsLevel,x.added,x.gain,complete?x.cost:0,x.n,-x.max]
      if(by==='capacity')return [-x.max,-x.score,...tie]
      if(by==='stable')return [-x.score,...tie]
      if(by==='cost')return [x.cost,-x.score,...tie]
      return [+!pass3(x),+x.needsLevel,x.added,...(!pass3(x)?[-x.score]:[]),x.gain,complete?x.cost:0,x.n,-x.max]
    }
    return rows.filter(x=>by!=='cost'||x.cost!=null).sort((a,b)=>{
      const left=values(a),right=values(b)
      for(let i=0;i<left.length;i++)if(left[i]!==right[i])return left[i]-right[i]
      return a.id.localeCompare(b.id)
    })
  }
  function search(t){
    const s=current(t),a=E.calculate(s),u=E.unit(s)
    const by=t.explore?.by||'balanced'
    const out=generate(t),{rows}=out
    const ordered=rank(rows,by),winner=ordered[0],missing=rows.filter(x=>x.cost==null).length
    const data={...out,by,winner,missing,criteria:criteria[by]}
    const pending=t.burst&&!t.burst.skipped&&t.burst.limit==null&&
      (out.baseline?.queue?.wait95>0||rows.some(o=>o.queue?.wait95>0))?
      {key:'limit',text:'現場希望 95% 的訂單在幾分鐘內開始服務？',why:'未指定上限時只檢查完成量，排隊時間可能改變選擇。'}:
      winner?.needsLevel?{key:'canLevel',text:'產線可以分批叫料嗎？',why:'這個方案需要整小時均勻到單。'}:null
    const done=(lead,detail,ask=pending)=>({...data,lead,detail,ask})
    if(s.route==='繞行待選')return done('請先確認可通行的路線。','選好繞行方向再比較工時。')
    if(!s.kind||!a.q||!a.c)return done('先補一個條件，再比較設計。','',E.question(s))
    if(t.guard?.fleet===0&&!s.v.n)return done('現有台數還不確定。','',{key:'n',text:'現場目前有幾台設備？',why:'不增購時需以現有台數比較。'})
    if(!rows.length)return done('目前沒有可推薦的方案。',out.issues.length?out.issues.join('、')+'。'+out.why:out.why,
      t.burst&&!t.burst.even&&t.burst.first==null?{key:'first',text:'前 '+t.burst.window/60+' 分鐘有幾筆到單？',why:'先保留原到單條件。'}:null)
    if(!winner)return done('找到 '+rows.length+' 種達標做法，還缺總投資。','可說「方案 A 報價 12 萬」或按「補報價」。報價齊全後才能判斷哪個最省。')
    const w=winner
    const lead=rows.length===1?'只有 '+w.id+' 符合條件。':by==='cost'&&missing?'已報價中先看 '+w.id+'。':'建議先試 '+w.id+'，'+w.title+'。'
    const cost=x=>'NT$ '+E.fmt(x.cost)
    const stress=w.score===3?'每'+u+'再多 5 秒仍達標':w.score?'額外工時測試通過 '+w.score+'／3 組':'每'+u+'再多 1 秒就未達標'
    const reasons=[]
    if(by==='cost'){
      reasons.push('總投資 '+cost(w)+(ordered[1]?(ordered[1].cost>w.cost?'，比 '+ordered[1].id+' 少 '+cost({cost:ordered[1].cost-w.cost}):'，與 '+ordered[1].id+' 同價'):''))
      if(missing)reasons.push('還有 '+missing+' 案缺報價，最低成本未定')
    }else if(by==='capacity'){
      const diff=w.max-ordered[1]?.max
      reasons.push('每小時上限 '+E.fmt(w.max)+' '+u+(diff?'，比 '+ordered[1].id+' 多 '+E.fmt(diff)+' '+u:''))
    }
    reasons.push((w.added?'需多 '+w.added+' 台':'不用增購')+'，'+stress)
    const faster=rank(rows,'capacity')[0]
    if(faster.max>w.max)reasons.push(faster.id+' 的每小時上限多 '+E.fmt(faster.max-w.max)+' '+u+(faster.n>w.n?'，但要多 '+(faster.n-w.n)+' 台':''))
    if(w.needsLevel)reasons.push('須先確認能均勻分批叫料')
    if(w.gain>0)reasons.push('需實測能否縮短 '+E.fmt(w.gain)+' 秒')
    return done(lead,reasons.join('。')+'。')
  }
  function refresh(t){
    const result=search(t)
    return Object.assign(t,{lead:result.lead,detail:result.detail,ask:result.ask,tool:'explore',aiText:t.explanation||'',aiTool:'none'})
  }
  function start(prev,by='balanced',msg='自主探索方案'){
    if(!Object.hasOwn(titles,by))return null
    const t=M.planTurn(prev,msg,[],true)
    const hold=prev?.explore?.hold??(prev?.goal==='design'&&!prev.decisions?.length&&/(?:不加車|不加設備|維持現有台數|不增購)/.test(prev.msg))
    t.explore={by,hold:!!hold,quotes:{...prev?.explore?.quotes}}
    return t
  }
  function setQuotes(t,changes){
    if(!t?.explore||!object(changes)||!Object.keys(changes).length)return null
    const {rows}=search(t),next=start(t,t.explore.by,'更新方案報價')
    for(const [id,amount] of Object.entries(changes)){
      const row=rows.find(x=>x.id===id)
      if(!row||amount!==null&&!quoteOK(amount))return null
      if(amount===null)delete next.explore.quotes[id]
      else next.explore.quotes[id]={key:row.key,amount}
    }
    return next
  }
  const quote=(t,id,amount)=>setQuotes(t,{[id]:amount})
  function pick(t,id){
    if(!t?.explore)return null
    const row=search(t).rows.find(x=>x.id===id)
    if(!row)return null
    const next=M.stage(t,row)
    next.fromOption=id
    next.msg='試算方案 '+id+' · '+row.title
    if(row.method!=='keep'&&(current(t).v.save!=null||current(t).v.cost!=null))next.note+=' 已移除舊方案的財務估值。'
    if(row.cost!=null)next.note+=' 總投資 NT$ '+E.fmt(row.cost)+'。'
    return next
  }
  function objective(text){
    if(/均衡|平衡|綜合|兼顧/.test(text)||/成本/.test(text)&&/產能/.test(text)&&/穩定/.test(text))return 'balanced'
    if(/最穩|穩定|穩健|波動/.test(text))return 'stable'
    if(/最省|省錢|便宜|成本|投資|預算/.test(text))return 'cost'
    if(/產能|產量|吞吐|最高|最多趟/.test(text))return 'capacity'
    return 'balanced'
  }
  function command(prev,msg){
    const text=msg.normalize('NFKC').replace(/\s+/g,'').replace(/[。!?]+$/,'')
    if(/已存|另存|存下|不要|不用|不想|先別|取消/.test(text))return null
    if(prev?.explore){
      const match=text.match(/^(?:請)?(?:先)?(?:試算|試試|選|選擇|套用|採用)(?:方案)?([a-z]|推薦(?:方案)?)$/i)
      if(match||/^(?:請|先)?(?:套用到草稿|套用|採用|使用這個|接受試算|用這個)$/.test(text)){
        const id=match&&(match[1].startsWith('推薦')?search(prev).winner?.id:match[1].toUpperCase())
        const choice=id&&pick(prev,id)
        if(choice)return choice
        const t=start(prev,prev.explore.by,msg)
        t.note='請先選這輪的方案試算，再決定是否套用到草稿。'
        return t
      }
    }
    if(/^(?:更新|調整|清除|移除)?(?:方案)?[a-z](?:的)?(?:報價|總投資|成本)/i.test(text)){
      const m=text.replace(/(?<=\d),(?=\d{3}(?:,|元|$))/g,'').match(/^(?:更新|調整)?(?:方案)?([a-f])的?(?:報價|總投資|成本)(?:為|是|改成|[:])?(?:nt\$)?(\d+(?:\.\d+)?)(萬)?元?$/i)
      const del=text.match(/^(?:清除|移除)(?:方案)?([a-f])的?報價$/i)
      const next=m?quote(prev,m[1].toUpperCase(),Number((+m[2]*(m[3]?10000:1)).toFixed(6))):del?quote(prev,del[1].toUpperCase(),null):null
      if(next)return next
      const t=start(prev,prev?.explore?.by,msg)
      t.note='尚未寫入報價。請核對這輪的方案代號與正整數金額，例如「方案 A 報價 12 萬」。'
      return t
    }
    if(/^(?:請|幫我|先|改成|這次|以|看|我要|想要|換成|那|再)*(?:成本|投資|產能|產量|穩定性?|穩健)(?:為主|優先|第一|最好|最高|最低)$/.test(text)||
       /^(?:均衡|平衡)(?:優先)?$/.test(text)||prev?.explore&&/^(?:改看|那|看)?(?:穩定性?|成本|產能|產量)(?:呢)?$/.test(text)||
       /^(?:哪個|哪一個|哪種|哪套|哪個方案|哪一案|怎樣)(?:最穩定?|最省錢?|最便宜|產能最高|最能抗波動)$/.test(text)||
       /^(?:請|幫我|給我|重新|主動|自主|自動|我想|想|再|來|看看|試試)*(?:方案探索|探索(?:新|替代|不同|其他)?方案|自主探索|探索|(?:找|設計|比較|產生|提出|想|給|做|規劃)(?:出)?(?:幾|多|不同|其他|兩|三|2|3)(?:個|條|種|套)?(?:不同的?)?(?:方案|做法|設計方向|設計方案|替代方案)|比較成本[、,和與]?產能[、,和與]?穩定性?)$/.test(text)||
       prev?.explore&&/^(?:你)?(?:最)?推薦哪個(?:方案)?$/.test(text))
      return start(prev,prev?.explore&&/推薦/.test(text)?prev.explore.by:objective(text),msg)
    return null
  }
  const api={titles,tests,validTurn,search,start,refresh,command,setQuotes,quote,pick,objective}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.FreeformExplore=api
})(globalThis,typeof module==='object'&&module.exports?require('./engine.js'):globalThis.Freeform,
  typeof module==='object'&&module.exports?require('./advisor.js'):globalThis.FreeformAdvisor)
