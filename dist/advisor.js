// Decisions are scoped to the visible prefix of one case. Never infer them
// from imported prose, an assistant answer, a proposal, or a what-if.
;(function(root,E){
  'use strict'
  const current=t=>t?.trial||t?.s||E.blank()
  const labels={fleet:'不增購設備',load:'不縮短裝卸',wait:'不縮短等待',level:'不調整到單分布',
    cycle:'不縮短整趟工時',minLoad:'裝卸下限',note:'現場備註',flex:'可均勻分批叫料',buffer:'每次工時緩衝'}
  const label=e=>e.key==='buffer'&&e.value!=null?(e.value?'工時緩衝 ＋'+E.fmt(e.value)+' 秒':'採用原工時，不加緩衝'):
    e.key==='fleet'&&e.value!=null?'最多 '+e.value+' 台':
    e.key==='minLoad'&&e.value!=null?'裝卸至少 '+E.fmt(e.value)+' 秒':labels[e.key]
  const event=(key,value=null,reason='',off=false)=>({key,value,reason:reason.trim().slice(0,240),off})
  function validEvent(e){
    if(!e||!Object.hasOwn(labels,e.key)||typeof e.off!=='boolean'||typeof e.reason!=='string'||e.reason.length>240||
      Object.keys(e).some(k=>!['key','value','off','reason'].includes(k)))return false
    if(e.off)return e.value===null
    if(e.key==='buffer')return E.valid('wait',e.value)
    if(e.key==='minLoad')return E.valid('load',e.value)
    if(e.key==='fleet')return e.value===null||E.valid('n',e.value)
    return e.value===null&&(e.key!=='note'||!!e.reason.trim())
  }
  function validTurn(t){
    if(Object.hasOwn(t,'stress')&&!E.valid('wait',t.stress))return false
    if(Object.hasOwn(t,'reviewSkip')&&typeof t.reviewSkip!=='boolean')return false
    return (!Object.hasOwn(t,'decisions')||Array.isArray(t.decisions)&&t.decisions.length<=7&&t.decisions.every(validEvent))&&
      ['applied','requested'].every(k=>!Object.hasOwn(t,k)||typeof t[k]==='boolean')
  }
  function recall(p,extra=[]){
    const active={},log=[],rules={}
    function add(e,i){
      if(!validEvent(e))return
      if(e.off){delete active[e.key];delete rules[e.key]}
      else{
        // A rejection supersedes permission to reschedule, and vice versa.
        if(e.key==='flex'||e.key==='level'){
          const other=e.key==='flex'?'level':'flex'
          delete active[other];delete rules[other]
        }
        active[e.key]={...e,index:i}
        if(e.key!=='note')rules[e.key]=e.value??(e.key==='fleet'?0:true)
      }
      log.push({...e,index:i})
    }
    for(let i=0;i<=p.cursor;i++){
      const t=p.turns[i]
      for(const e of t.decisions||[])add(e,i)
      if(t.applied)log.push({key:'applied',index:i})
      // "No additional vehicles" without a known count binds to the first
      // confirmed count, never to an engine default or a hypothetical count.
      if(rules.fleet===0&&t.s.v.n){rules.fleet=t.s.v.n;active.fleet.value=t.s.v.n}
    }
    for(const e of extra)add(e,p.cursor+1)
    return {active,log,rules}
  }
  const capPattern=/(?:最多(?:只能用|只能|用|有)?|台數上限(?:是|為)?)(\d+)台/
  const minPattern=/(?:裝卸|上下料)(?:時間)?(?:至少|最低|不能低於|不能少於|下限)(?:要|為|是)?(\d+(?:\.\d+)?)秒/
  function withoutBounds(text){
    return text.replace(capPattern,'').replace(minPattern,'')
  }
  function extract(input,prev){
    const raw=input.trim(),text=E.normalize(raw).replace(/\s+/g,'')
    const note=raw.match(/^(?:請)?(?:幫我)?(?:記住|記下|備註)[：:，,\s]*(.+)$/s)
    const result=new Map()
    const reason=(raw.match(/(?:因為|理由[是為]?|原因[是為]?)[：:\s]*([^。！？\n]+)/)?.[1]||
      raw.match(/(?:^|，|,|。)([^，,。\n]{0,24}(?:太貴|沒(?:有)?預算|預算(?:不足|不夠|用完)|人力固定|不能停線)[^，,。\n]*)/)?.[1]||'').trim()
    const fixed=prev?.s?.v.n??null
    const put=(k,v=null,off=false)=>result.set(k,event(k,v,reason,off))
    for(let part of text.split(/[。!?,;、\n]|但是|但|不過/)){
      part=part.replace(/^(?:請)?(?:幫我)?(?:記住|記下)[：:]?/,'')
      if(!part||/為什麼|為何|怎麼會|是不是|會不會|如果|假如|假設|要是|能否|可否|是否|能不能|可以不|可不可以|不確定|^考慮|不是|可能|暫時試|試算|^若|^因為|嗎$|呢$|怎麼辦/.test(part))continue
      const cap=part.match(capPattern)
      const floor=part.match(minPattern)
      if(cap&&E.valid('n',+cap[1]))put('fleet',+cap[1])
      else if(/^(?:現在|已經|預算核准了|我們|請|可以)*?(?:解除(?:不加車|加車|車數|台數|增購)(?:的?限制)?|恢復(?:考慮)?加車|重新納入加車|可以(?:加車|買新車|增購)(?:了)?|加車可以了|允許加車)$/.test(part))put('fleet',null,true)
      else if(/(?:不想|不能|不可|禁止|不打算|不再|不要|別|不准|不允許|不)(?:再|建議|推薦|考慮|提|多|另外)*(?:買新車|添車|加車|增購|買車|加設備|增加台數|加台數|增加車輛|多買)|買不了新車|加車太貴|維持(?:原有|現有)?車數/.test(part))put('fleet',fixed)
      if(floor&&E.valid('load',+floor[1]))put('minLoad',+floor[1])
      else if(/解除(?:裝卸|上下料)下限/.test(part))put('minLoad',null,true)
      for(const [key,subject] of [['load','(?:裝卸|上下料)'],['wait','等待'],['cycle','(?:節拍|整趟工時|整趟時間)'],['level','(?:分批(?:叫料|到單)?|錯峰|均勻到單|調整到單分布|改變到單分布)']]){
        const verb='(?:縮短|改善|改|調整|動|壓縮|減少)'
        if(new RegExp('^(?:現在|請)?(?:恢復|允許|可以|重新納入|解除)(?:'+verb+')?'+subject+'(?:限制|了)?$').test(part))put(key,null,true)
        else if(new RegExp('(?:不能|不可|不要|不想|無法|別|禁止|不准|不)(?:再|建議|推薦|提|考慮)*(?:'+verb+(key==='level'?'?':'')+')'+subject+'|'+subject+'(?:時間)?(?:固定|不能改|不能縮短|不能動|無法縮短|不可調整)').test(part))put(key)
      }
    }
    if(!result.size&&note)put('note')
    if(result.has('note'))result.set('note',event('note',null,note[1]))
    return [...result.values()].filter(validEvent)
  }
  function planTurn(prev,msg,decisions=[],requested=true){
    const t=E.makeTurn(prev?.s||E.blank(),msg,{trial:prev?.trial||null,goal:'design',requested,
      lastField:prev?.lastField,decisions,note:decisions.map(e=>e.key==='note'?(e.off?'已移除現場備註':'已記下現場備註'):
        (e.off?'已解除「':'已記住「')+label(e)+'」').join('、')})
    if(prev?.burst){t.burst={...prev.burst};t.tool='burst'}
    if(prev?.peak){t.peak=E.clone(prev.peak);t.tool='peak'}
    return t
  }
  function command(prev,msg){
    const text=E.normalize(msg).replace(/[\s!?。]/g,'')
    if(/^(?:請|幫我)?(?:看看|看|查看|顯示|打開)?(?:案件記憶|你記得什麼|記住了什麼|設計限制|之前排除了什麼|(?:為何|為什麼)(?:之前)?不(?:能)?加車)$/.test(text))return {command:'memory'}
    const events=extract(msg,prev)
    // Leave messages with numerical edits to the ordinary dispatcher.
    const rest=withoutBounds(text.replace(/(?:因為|理由|原因).*/,'')).replace(/多買1台車/,'多買車')
    if(/^(?:如果|假設|若)?不加(?:車|設備)(?:呢|怎麼辦|可以嗎|行嗎)?$/.test(text)&&!events.length)
      return planTurn(prev,msg)
    if(events.length&&(events[0].key==='note'||!/\d|[一二三四五六七八九十半](?:成|倍)|自走車|固定手臂|移動式手臂|走道|平面圖|通道/.test(rest)))
      return planTurn(prev,msg,events,events[0].key!=='note')
    if(events.length&&rest!==text&&(capPattern.test(text)||minPattern.test(text))){
      // "最多 2 台，每小時 26 趟" is a limit and a demand, not an order to buy.
      const p=E.parse(rest,current(prev),prev?.ask?.key,prev?.lastField)
      if(!p.errors.length&&Object.keys(p.values).length&&!/到單|集中|前\d+分鐘/.test(rest)){
        const t=E.respond(prev,msg,{...p,design:true,trial:true,direct:false})
        if(!t.command){t.decisions=events;return t}
      }
    }
    if(/^(?:那|請|再|幫我|做|給我|我要|想看|重新|主動|自動|來|提供|推薦|設計|提出|出|想|找|個|幾|多|套|[123二三])*?(?:方案|設計方案|主動設計|設計建議|其他做法|還有什麼做法|怎麼改善|有哪些方案|還有什麼方案)$/.test(text))return planTurn(prev,msg)
    return null
  }
  function violations(s,rules={},prior){
    const out=[],a=E.calculate(s),old=prior&&E.calculate(prior)
    if(rules.fleet>0&&a.n>rules.fleet)out.push('超過 '+rules.fleet+' 台上限')
    if(rules.minLoad!=null&&(s.v.load<rules.minLoad||a.c&&a.c<rules.minLoad))out.push('低於裝卸下限 '+E.fmt(rules.minLoad)+' 秒')
    if(prior&&prior.kind===s.kind){
      for(const k of ['load','wait'])if(rules[k]&&s.v[k]!=null&&s.v[k]<prior.v[k])out.push(labels[k])
      if(rules.cycle&&a.c&&a.c<old.c)out.push(labels.cycle)
    }
    return out
  }
  function allowed(from,to,r){
    if(!to)return false
    if(r?.fleet===0&&E.calculate(to).n>E.calculate(from).n)return false
    if((r?.load||r?.wait||r?.minLoad!=null)&&from.included?.some(k=>to.v[k]==null))return false
    return !violations(to,r,from).length
  }
  function rank(s,variants,by,rules){
    const timed=rules?.buffer?variants.map(v=>({...v,state:buffered(v.state,rules.buffer)})):variants
    return E.rankVariants(s,timed,by).map(row=>({...row,issue:row.issue||
      violations(variants[row.index].state,rules,s)[0]||''})).sort((x,y)=>Number(!!x.issue)-Number(!!y.issue))
  }
  // For an explicit total, preserve every other included component and its
  // provenance. For derived cycles change only the chosen component(s).
  function patch(s,change){
    const values={...change},included=s.included||[]
    if(values.c!=null)for(const k of included)values[k]??=s.v[k]
    const next=E.patch(s,values,'試算採用',{included})
    for(const k of Object.keys(values))next.src[k]=change[k]!=null?'情境假設':s.src[k]
    return next
  }
  const floor=x=>Math.floor(x*10+1e-8)/10
  // Apply a fixed extra time to each trip only in the evaluation. The
  // nominal measurements, component provenance and hourly reserve stay intact.
  function buffered(s,seconds=0){
    const c=E.calculate(s).c
    return !c||!seconds?s:{...s,v:{...s.v,c:c+seconds}}
  }
  function evaluate(t,state,even=false,seconds=t?.guard?.buffer??0){
    if(!E.valid('wait',seconds))return null
    const b=t?.burst
    const slow=buffered(state,seconds),c=E.calculate(slow)
    if(!c.q||!c.c)return null
    if(b&&!b.even&&b.first==null)return null
    const opts=b?{first:b.even?null:b.first,window:b.window}:t?.peak
    let queue=null
    if(opts){
      try{queue=E.queue(slow,even?{...opts,first:null,arrivals:null}:opts)}catch{return null}
    }
    const pass=c.max>=c.q&&(!queue||!queue.pending&&(b?.limit==null||queue.wait95<=b.limit+1e-7))
    return {pass,queue,n:c.n,cycle:E.calculate(state).c,effective:c.c,seconds,max:c.max,slack:Math.max(0,c.delta)}
  }
  function propose(t,r=t?.guard||{}){
    const s=current(t),a=E.calculate(s),d=E.design(s),b=t?.burst,peak=t?.peak
    const buffer=r.buffer||0
    const timed=E.calculate(buffered(s,buffer))
    if(d&&buffer){
      d.fits=timed.max>=a.q
      d.target=floor(a.limit-buffer)
    }
    const rows=[],issues=violations(s,r,t?.s)
    const result={rows,issues,show:!!t?.requested,why:'',failed:[],baseline:null}
    if(!d||t?.goal==='finance'||t?.ranking)return result
    if(s.route==='繞行待選'){result.why='先確定可通行的路線，再比較工時。';return result}
    if(issues.length){result.show=true;result.why='這組條件和案件限制衝突。請調整試算，或到案件記憶解除限制。';return result}
    if(b&&(!b.even&&b.first==null||a.q>5000||b.first>a.q)){result.why='還需要尖峰到單筆數，才能核對排隊時間。';return result}
    const opts=b?{first:b.even?null:b.first,window:b.window}:peak||null
    const test=(state,even=false)=>evaluate(t,state,even,buffer)
    const baseline=test(s)
    if(!baseline){result.why='到單資料與這組工時不符，請重新設定尖峰。';return result}
    result.baseline=baseline
    result.show||=!baseline.pass||t?.stress!=null
    if(!result.show)return result
    const add=(id,title,detail,change,keys,even=false)=>{
      if(!Object.entries(change).every(([k,x])=>E.valid(k,x)))return
      const state=patch(s,change)
      if(!allowed(s,state,r))return
      const metric=test(state,even)
      if(!metric)return
      const row={id:id+(even?'-even':''),title:title+(even&&id!=='level'?'＋分批叫料':''),detail,
        keys:even&&!keys.includes('level')?[...keys,'level']:keys,even,state,...metric}
      if(metric.pass)rows.push(row)
      else if(!even)result.failed.push(row)
    }
    const canLevel=b&&!b.even&&!r.level&&b.first!==null&&Math.abs(b.first*3600-a.q*b.window)>1e-6
    if(baseline.pass){
      result.why='目前條件已達標，可以維持原案。'
      if(timed.min&&timed.min<a.n)add('less','改用 '+timed.min+' 台','保留原有工時，需核對備援需求。',{n:timed.min},[])
      const need=baseline.queue?.last??Math.ceil(a.q/a.n)*timed.c
      const reserve=Math.min(99,floor(100*(1-need/3600)))
      if(reserve>(s.v.reserve||0))add('reserve','最多預留 '+E.fmt(reserve)+'% 工時','保留台數和需求，測試工時餘裕的上限。',{reserve},[])
      return result
    }
    const parts=d.parts
    const improve=(target,even)=>{
      if(r.cycle||target<.1||target>=a.c-1e-8)return
      const gap=a.c-target
      const before=rows.length
      for(const k of ['wait','load']){
        const remain=floor(parts[k]-gap)
        if(r[k]||!Number.isFinite(remain)||remain<(k==='load'?r.minLoad||0:0))continue
        const name=k==='load'?'裝卸':'每趟等待'
        const values={[k]:remain}
        if(!a.estimated)values.c=floor(a.c-parts[k]+remain)
        add(k,name+'降至 '+E.fmt(remain)+' 秒',name+'原為 '+E.fmt(parts[k])+' 秒，其餘工時不變。',values,[k],even)
      }
      if(rows.length===before&&!r.load&&!r.wait&&parts.wait>0&&parts.load>0&&parts.wait<gap&&parts.load-(r.minLoad||0)<gap){
        const left=floor(parts.wait+parts.load-gap)
        if(left>=(r.minLoad||0))add('both','消除等待，裝卸降至 '+E.fmt(left)+' 秒','兩段都需現場試跑。',
          {wait:0,load:left,...(a.estimated?{}:{c:floor(a.c-parts.load-parts.wait+left)})},['wait','load'],even)
      }
      // A total-only target is conditional and never overrides a known route
      // calculation or silently removes a locked/included component.
      const minimum=Math.max(parts.load||0,r.minLoad||0)+(parts.wait||0)
      if(rows.length===before&&!a.estimated&&target>=minimum&&(!r.load||parts.load!=null)&&(!r.wait||parts.wait!=null)&&
        !(parts.load!=null&&parts.wait!=null&&a.c<=minimum+1e-8)){
        add('cycle','每'+E.unit(s)+'縮至 '+E.fmt(target)+' 秒',minimum?'保留已知停站時間，需實測其他環節。':'只知道總工時，需分段量測確認能否縮短。',{c:target},['cycle'],even)
      }
    }
    if(canLevel&&d.fits)add('level','分批叫料','改成整小時均勻叫料，需確認產線可配合。',{},['level'],true)
    if(!d.fits)improve(d.target,false)
    if(canLevel&&!d.fits&&!rows.length)improve(d.target,true)
    // With a fixed arrival schedule and no stop, finishing and P95 are
    // monotone in the cycle length. Check tenths of a second, then re-run
    // the real queue on the actual edited state before displaying it.
    if(b&&!r.cycle&&!rows.some(x=>!x.even)&&(!d.fits||!baseline.pass)){
      let lo=0,hi=Math.floor(Math.min(d.target,a.c)*10+1e-8)
      while(lo<hi){
        const mid=Math.ceil((lo+hi)/2)
        if(test({...s,v:{...s.v,c:mid/10}})?.pass)lo=mid
        else hi=mid-1
      }
      if(lo>0&&lo/10<d.target&&lo/10<a.c)improve(lo/10,false)
    }
    const maxUnits=Math.min(r.fleet??1000,a.q)
    if(timed.min&&maxUnits>a.n){
      let lo=Math.max(a.n+1,timed.min),hi=maxUnits
      // Identical servers, same service time and fixed arrival order.
      if(opts&&!opts.stop&&!opts.station)while(lo<hi){
        const mid=Math.floor((lo+hi)/2)
        if(test({...s,v:{...s.v,n:mid}})?.pass)hi=mid
        else lo=mid+1
      }
      if(lo<=maxUnits)add('fleet','改用 '+lo+' 台','保留每'+E.unit(s)+' '+E.fmt(a.c)+' 秒，增購與交會成本待核對。',{n:lo},['fleet'])
    }
    if(!rows.length)result.why='依目前限制，還找不到同時達標的做法。'+(r.fleet===0?'請先確認現有設備數量。':b?.limit!=null?'可核對到單分布和等待上限。':'請補充分段實測，或檢視要放寬的限制。')
    return result
  }
  function pick(t,id){
    const row=propose(t).rows.find(x=>x.id===id)
    return stage(t,row)
  }
  function stage(t,row){
    if(!row)return null
    const next=E.makeTurn(t.s,'試算「'+row.title+'」',{trial:row.state,goal:'design',
      note:'只放入試算。'+row.detail+(row.even?'假設整小時均勻到單。':'')})
    if(t.burst){
      const b=t.burst
      next.burst=row.even?{...b,even:true,first:null,all:false,original:{first:b.first,all:!!b.all,window:b.window}}:{...b}
      next.tool='burst'
    }
    if(t.peak){next.peak=E.clone(t.peak);next.tool='peak'}
    return next
  }
  function scope(r,t){
    // A hypothetical question constrains this comparison, never future turns.
    if(t.explore?.hold===true||!t.decisions?.length&&t.goal==='design'&&/(?:不加車|不加設備|維持現有台數|不增購)/.test(t.msg)){
      return {...r,fleet:Math.min(r.fleet??1000,t.s.v.n??0)}
    }
    return r
  }
  function prepare(p,t,input=''){
    const prev=p.turns[p.cursor]
    if(!t.decisions&&input){
      const events=extract(input,prev)
      if(events.length)t.decisions=events
    }
    if(input&&t.decisions?.length){
      const {active}=recall(p)
      for(const e of t.decisions){
        const earlier=active[e.key]
        if(earlier&&!e.off&&!e.reason&&earlier.value===e.value)e.reason=earlier.reason
      }
    }
    const r=scope(recall(p,t.decisions).rules,t)
    if(r.fleet===0&&t.s.v.n)r.fleet=t.s.v.n
    t.guard=r
    const apply=!!prev?.trial&&!t.trial&&/^(?:請|先)?(?:套用到草稿|套用|採用|使用這個|接受試算|用這個)[。！？!?]?$/.test(t.msg)
    if(prev&&(apply||t.s!==prev.s&&JSON.stringify(t.s.v)!==JSON.stringify(prev.s.v))&&violations(t.s,r,prev.s).length){
      t.trial=t.s;t.s=prev.s;t.goal='design';t.note='這次修改和案件限制衝突，草稿已保留。'
      if(apply&&prev.burst)t.burst={...prev.burst}
      ;[t.lead,t.detail]=E.describe(t.trial,'design')
    }else if(apply){
      t.applied=true
      if(prev.burst){t.burst={...prev.burst};t.tool='burst'}
      if(prev.peak){t.peak=E.clone(prev.peak);t.tool='peak'}
    }
    const s=current(t),d=E.design(s)
    if(r.level&&t.burst?.even&&t.burst.original){
      const {original,...b}=t.burst
      t.burst={...b,even:false,window:original.window,first:original.all?s.v.q??null:original.first,all:original.all}
      t.note+=' 已恢復分批前的到單分布。'
    }
    if(d&&r.buffer){
      d.fits=E.calculate(buffered(s,r.buffer)).max>=s.v.q
      d.target=floor(E.calculate(s).limit-r.buffer)
      d.gap=Math.max(0,Math.ceil((E.calculate(s).c-d.target)*10-1e-8)/10)
    }
    if(!t.burst&&d&&!d.fits&&Object.keys(r).length&&!t.ranking&&t.goal!=='finance'&&!t.aiText&&
       (t.goal==='design'||t.detail.includes('按整'))){
      t.lead='每小時需要 '+E.fmt(s.v.q)+' '+E.unit(s)+'，目前上限 '+E.fmt(E.calculate(s).max)+' '+E.unit(s)+'。'
      t.detail=r.cycle?'依案件限制保留目前工時。':'維持 '+E.calculate(s).n+' 台，每'+E.unit(s)+'需縮短 '+E.fmt(d.gap)+' 秒。'
      const skip=Array.isArray(t.skip)?t.skip:[]
      t.ask=r.cycle?null:E.question(s,'design',[...skip,...['wait','load'].filter(k=>r[k])])
      if(!t.ask&&!r.cycle&&!r.wait&&!skip.includes('wait')&&d.parts.wait==null&&d.parts.load!=null&&
        (r.load||d.parts.load-(r.minLoad||0)<d.gap)){
        const gap=d.gap-(r.load?0:Math.max(0,d.parts.load-(r.minLoad||0)))
        t.ask={key:'wait',text:'每'+E.unit(s)+'有幾秒在等待？',why:'若只調整停站，至少還要省 '+E.fmt(gap)+' 秒。'}
      }
    }
    if(!t.burst&&d&&r.buffer&&!t.ranking&&!t.aiText&&t.goal!=='finance'&&!t.peak&&
      (t.goal==='design'||t.trial!==prev?.trial||t.s!==prev?.s||t.applied||t.detail.includes('按整'))){
      const x=E.calculate(buffered(s,r.buffer)),u=E.unit(s)
      t.lead='每'+u+'多留 '+E.fmt(r.buffer)+' 秒，'+(d.fits?'仍可完成 '+x.q+' '+u+'。':'每小時最多完成 '+x.max+'／'+x.q+' '+u+'。')
      t.detail='原工時 '+E.fmt(E.calculate(s).c)+' 秒，按 '+E.fmt(x.c)+' 秒試算。'+
        (!d.fits&&d.target>=.1&&!r.cycle?'若維持 '+x.n+' 台，原工時需降到 '+E.fmt(d.target)+' 秒以內。':'')
    }
    if(t.decisions?.length&&!t.note.includes('已記')&&!t.note.includes('已解除')&&!t.note.includes('已移除')){
      t.note=[t.note,t.decisions.filter(e=>e.key!=='note').map(e=>(e.off?'已解除':'已記住')+'「'+label(e)+'」').join('、')].filter(Boolean).join(' ')
    }
    if(!t.burst&&r.fleet===0&&!s.v.n)t.ask={key:'n',text:'現場目前有幾台設備？',why:'先確認現有台數，才能判斷不增購時的產能。'}
    return t
  }
  const api={labels,label,event,scope,buffered,evaluate,validEvent,validTurn,extract,recall,planTurn,command,prepare,violations,allowed,rank,propose,pick,stage}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.FreeformAdvisor=api
})(globalThis,typeof module==='object'&&module.exports?require('./engine.js'):globalThis.Freeform)
