/* Conversation policy. Model output may propose edits or a tool name, never an executable action.
 * All queue inputs come from the visible text, explicit controls and the current case.
 */
(function(root,E,AI,M,R,X,L,D){
  'use strict'
  const current=t=>t?.trial||t?.s||E.blank()
  const prompt=(key,text,why)=>({key,text,why})
  const normalize=text=>E.normalize(text).replace(/\s+/g,'')
    .replace(/[零一二三四五六七八九十百]+(?=筆|單|成)/g,x=>E.normalize(x+'趟').slice(0,-1))
  const serviceLimit=/(?:等候上限|等待上限|最多等|最多能等|最多可以等|最多可等|可以等|只能等|不能等超過|等待不能超過|等待不超過|等候不超過|等車不超過|p95(?:等待)?(?:小於|不超過|限|低於|最多)?)(\d+(?:\.\d+)?)(分鐘|分|秒)/
  const delivery=/(?:\d+(?:\.\d+)?(?:分鐘|分|秒)(?:之?內|以前|前|以內)?(?:要|得|必須|就要|需要)?(?:送到|送達|交貨|到貨))|(?:送達|交貨|到貨)(?:期限|時限|時間|要在|限時|必須在|不能超過|不可超過)\d+(?:\.\d+)?(?:分鐘|分|秒)/
  const hourly=/每(?:個)?小時(?:一共|共|要|有|需求)?(\d+)(?:筆|單)/
  const windowTrips=/((?:前|頭|開始|開工|上班)\d+分鐘(?:內|就|有|來了|來|收到|到了|到|會有|大約|共|約)*)(\d+)(?:趟|件|次)/
  const signal=/(?:前|頭|開始|開工|上班)\d+分鐘|集中到單|集中(?:在|於)|訂單.{0,12}(?:集中|擠|同時)|到單分布|會塞車|尖峰(?:排隊|試算|模擬)|排隊多久|全小時均勻/
  const decline=/(?:別|不用|先不|不想|不要|不必|無需).{0,8}(?:模擬|試算|排隊|尖峰|比較|排名)/
  const compare=/(?:比較|挑選|排(?:名|序)|評估).{0,10}(?:已存|存下|另存|方案)|(?:這些|已存|之前的|哪個)方案.{0,10}(?:好|比較|省|低|快|優|排名)/
  const keepFleet=/(?:不想|不能|不打算|不再|不多|不要|不).{0,4}(?:買新車|添車|加車|增購|買車|多買)|買不了新車|維持(?:原有|現有)?車數/
  const exact=/^(?:請|那|如果|若|試算|假如|再|把|用|改成|改為|換成|比較|增加|減少|加|減|多|少|變成|每小時|需求|平均|目前|每趟|每次|一次|單趟|整趟|1趟|預留|等待|上下料|裝卸|合計|單程|車速|總投資|每月淨省|縮短|降到|調到|秒數|調整為)*\d+(?:\.\d+)?(?:台車?|趟|次|件|分鐘|秒|公尺|m\/s|公尺\/秒|%|萬元?|元)(?:呢|的話|可以嗎|夠嗎)?[?。!]*$/
  const pending=t=>t?.ask?.key||t?.pendingField
  const simpleDesign=/^(?:不加車怎麼辦|維持現有台數,?分析改善空間|不加車|不加設備怎麼辦|反向設計)[?。!]*$/
  const plain=text=>text.replace(/[。!?,]/g,'')
  function fast(prev,msg){
    const text=normalize(msg)
    const key=pending(prev)
    if(!simpleDesign.test(text)&&!exact.test(text)&&
      !(Object.hasOwn(E.fields,key)&&/^\d+(?:\.\d+)?$/.test(text)))return null
    const s=current(prev)
    const p=E.parse(msg,s,key,prev?.lastField)
    if(p.errors.length||p.route||p.intent||p.block||p.tool&&p.tool!=='finance'||
       p.kind&&p.kind!==s.kind&&s.kind||!p.design&&Object.keys(p.values).length!==1)return null
    // Keep AI-enabled typed edits pending even if a local grammar matched them.
    const turn=E.respond(prev,msg,{...p,trial:true,direct:false})
    if(turn.command||!turn.trial||turn.trial===prev?.trial)return null
    turn.fast=true
    return turn
  }
  function hold(prev,msg){
    return E.makeTurn(prev?.s||E.blank(),msg,{trial:prev?.trial||null,goal:prev?.goal||'capacity',
      lastField:prev?.lastField,lead:'',detail:'',ask:null})
  }
  // Hourly throughput, the arrival window and acceptable queue delay are different quantities.
  function arrivalInput(msg,prev,q){
    const text=normalize(msg)
    const prior=prev?.burst
    const b={window:prior?.window||600,first:prior?.first??null,all:prior?.all===true,
      limit:prior?.limit??null,mode:prior?.mode||'improve',skipped:prior?.skipped===true}
    const window=text.match(/(?:前|頭|開始|開工|上班)(\d+(?:\.\d+)?)分鐘/)
    const explicit=text.replace(hourly,'').replace(windowTrips,'$1$2筆').match(/(\d+(?:\.\d+)?)(?:筆|單)(?!位)/)
    const percentage=text.match(/(\d+(?:\.\d+)?)(%|成)/)||(/一半|半數/.test(text)?['','50','%']:null)
    const split=pending(prev)==='first'
    const count=split&&plain(text).match(/^(\d+)(?:趟|件|次)?$/)
    const duration=plain(text).match(/^(?:希望|最多|不能超過|不超過|可以等|可接受|等|大概|約|只能等|控制在)*(\d+(?:\.\d+)?)(分鐘|分|秒)(?:內|以內|左右)?$/)
    const limit=text.match(serviceLimit)||((pending(prev)==='limit'||prior?.limit!=null)&&duration)
    if(limit){b.limit=Number(limit[1])*(limit[2]==='秒'?1:60);b.skipped=false}
    if(window)b.window=Number(window[1])*60
    const even=/全小時均勻|整個小時均勻|平均分布一小時|一小時均勻/.test(text)
    const all=!/(?:沒有|不會|並非|不是|並不|不一定|未必|並沒有)(?:全部|都|全)/.test(text)&&
      /全都|全部|全數|所有|全擠|全在|全來|都.{0,6}(?:擠|來|到|集中|下單|落在|發生|叫料|在)|同時到/.test(text)
    if(/(?:不是|並非|未必|不一定)(?:都|全)|(?:筆|單)(?:至|到|[-~])\d+|\d+(?:至|到|[-~])\d+(?:筆|單)/.test(text)){
      b.first=null;b.all=false
    }else if(even){b.even=true;b.first=null;b.all=false}
    else if(explicit||count){b.first=Number((explicit||count)[1]);b.all=false}
    else if(percentage&&!/預留|充電|需求增加|訂單增加/.test(text)&&q){
      b.first=Number((q*Number(percentage[1])/(percentage[2]==='成'?10:100)).toFixed(6));b.all=false
    }else if((all||split&&/^都(?:是|有)?[?。!]*$/.test(text))&&(window||split||prior?.window)){
      b.first=q??null;b.all=true
    }else if(window||signal.test(text)&&!limit&&!prior){b.first=null;b.all=false}
    else if(prior?.even){b.even=true;if(prior.original)b.original={...prior.original}}
    if(b.all)b.first=q??null
    if(/(?:想看|比較|試|用|多|加|改成)(?:再)?(?:1|2)台|加車/.test(text)&&!keepFleet.test(text))b.mode='extra'
    if(keepFleet.test(text))b.mode='improve'
    return b
  }
  function validBurst(b){
    if(b?.original!==undefined){
      const old=b.original
      if(!b.even||!old||!Number.isInteger(old.first)||old.first<0||old.first>5000||typeof old.all!=='boolean'||
        !Number.isInteger(old.window)||old.window<60||old.window>3540||old.window%60!==0)return false
    }
    return !!b&&[b.first,b.limit].every(n=>n===null||Number.isFinite(n)&&n>=0)&&
      Number.isInteger(b.window)&&b.window>=60&&b.window<=3540&&b.window%60===0&&
      (b.first===null||Number.isInteger(b.first))&&['extra','improve'].includes(b.mode)&&
      (b.limit===null||b.limit<=86400)&&['even','skipped','all'].every(k=>b[k]===undefined||typeof b[k]==='boolean')
  }
  function options(t){
    const s=current(t),a=E.calculate(s),d=E.design(s)
    const move=d?.moves.find(m=>m.id==='part')||d?.moves.find(m=>m.id==='cycle')
    let improve=move&&E.tryDesign(t,move.id)?.trial
    if(t.guard?.buffer||!M.allowed(s,improve,t.guard)||move?.id==='cycle'&&(t.guard?.load||t.guard?.wait))improve=null
    const extra=a.n<1000&&(t.guard?.fleet==null||a.n<t.guard.fleet)?E.patch(s,{n:a.n+1},'試算採用'):null
    if(extra)extra.src.n='情境假設'
    return {improve,extra,move}
  }
  function metrics(t){
    const b=t.burst,s=current(t),a=E.calculate(s)
    if(!validBurst(b)||!a.q||!a.c||a.q>5000||b.first>a.q||(!b.even&&b.first==null))return null
    const {improve,extra,move}=options(t)
    const mode=improve&&(!extra||b.mode==='improve')?'improve':'extra'
    const other=mode==='improve'?improve:extra
    const row=(state,title)=>{
      const metric=M.evaluate(t,state),r=metric.queue
      return {...r,cycle:metric.cycle,effective:metric.effective,n:metric.n,title,state,passes:b.limit==null?null:r.wait95<=b.limit+1e-7}
    }
    const left=row(s,'目前條件')
    const right=other?row(other,mode==='improve'?(move.id==='part'?move.title:'節拍目標'):E.fmt(a.n+1)+' 台') : null
    return {left,right,mode,toggle:!!improve&&!!extra,q:a.q,detail:mode==='improve'?move.detail:''}
  }

  function summarize(t){
    const b=t.burst,s=current(t),a=E.calculate(s)
    const ask=(key,text,why)=>{t.ask=prompt(key,text,why);return t}
    t.aiTool='none';t.tool='burst';t.detail='';t.ask=null
    t.lead='先確認尖峰到單條件。'
    if(!Number.isInteger(b.window/60)||b.window<60||b.window>=3600){
      delete t.burst
      t.lead='請用 1 到 59 之間的整數分鐘指定集中時段。'
      return t
    }
    if(!a.q)return ask('q','每小時一共要處理幾筆？','集中到單數需要和整個小時的需求分開計算。')
    if(!a.c)return ask('c','完成一'+E.unit(s)+'需要幾秒？','請排除訂單排隊時間，避免重複計算。')
    if(a.q>5000){t.lead='目前尖峰試算每小時最多支援 5,000 筆。';delete t.burst;return t}
    if(!b.even&&(b.first===null||b.first>a.q||!Number.isInteger(b.first)||b.first<0)){
      t.lead=b.first==null?'一小時的總量相同，到單時間仍會影響排隊。':'集中到單數必須是 0 到 '+E.fmt(a.q)+' 之間的整數。'
      b.first=null;b.all=false
      return ask('first','這 '+E.fmt(a.q)+' 筆裡，前 '+b.window/60+' 分鐘有幾筆？','其餘訂單會平均分布在後面的時間。可回覆筆數或「全部」。')
    }
    if(b.limit!=null&&(!Number.isFinite(b.limit)||b.limit<0||b.limit>86400)){
      b.limit=null;t.lead='請把等待上限設在 0 到 1,440 分鐘之間。'
      return ask('limit','可接受的排隊時間是幾分鐘？','從叫車到開始服務，不含搬運時間。')
    }
    const data=metrics(t)
    if(!data){t.lead='請核對到單資料。';delete t.burst;return t}
    const {left:l,right:r,mode}=data
    const mins=x=>E.fmt(x/60,1)+' 分鐘'
    const count=x=>x.completed+'／'+a.q+' 筆'
    const label=r?(mode==='improve'?'若每'+E.unit(s)+'縮至 '+E.fmt(r.cycle)+' 秒':'改用 '+r.n+' 台'):''
    t.lead=l.pending?'目前 '+a.n+' 台一小時能完成 '+count(l)+'。':'目前 '+a.n+' 台能完成全部 '+a.q+' 筆。'
    if(b.limit!=null){
      const result=x=>!x.passes?'等待超標':x.pending?'等待達標，完成量不足':'等待與完成量都達標'
      t.lead='目前'+result(l)+'。'
      t.detail='P95 等待上限 '+E.duration(b.limit)+'。'+(r?label+'，'+result(r)+'。':'')
    }else if(r){
      t.detail=label+'，能完成 '+count(r)+'，P95 等待'+(r.wait95>60?'仍有 ':' ')+mins(r.wait95)+'。'
    }else t.detail='P95 等待 '+mins(l.wait95)+'。'
    if(t.guard?.buffer)t.detail='每'+E.unit(s)+'另加 '+E.fmt(t.guard.buffer)+' 秒，以 '+E.fmt(l.effective)+' 秒試算。'+t.detail
    if(!b.skipped&&b.limit==null&&Math.max(l.wait95,r?.wait95||0)>0){
      return ask('limit','現場希望 95% 的訂單在幾分鐘內開始服務？','總量達標仍可能久候。這個上限用來判斷排隊能否接受，不會加進每趟工時。')
    }
    return t
  }
  function attach(prev,t,b){
    // Keep a single, recomputable answer and a single question. The model does
    // not know the simulation results, so its prose must not be treated as one.
    t.aiText='';t.burst=b||arrivalInput(t.msg,prev,current(t).v.q)
    return summarize(t)
  }
  function tweak(t,patch){
    const b={...t.burst,...patch}
    if(Object.hasOwn(patch,'first')){b.all=patch.first===current(t).v.q;b.even=false;delete b.original}
    return summarize({...t,burst:b})
  }
  function select(t){
    const result=metrics(t)
    if(!result?.right)return null
    const other=result.right
    const next=E.makeTurn(t.s,'試算'+other.title,{trial:other.state,note:'已放入試算，草稿仍保留原值。'})
    return attach(t,next,{...t.burst,mode:'improve'})
  }
  function objective(msg){
    if(/回收/.test(msg))return 'payback'
    if(/最少台|台數|最少車|車最少/.test(msg))return 'units'
    if(/成本|便宜|最省|投資|預算|省錢/.test(msg))return 'cost'
    return 'capacity'
  }
  const titles={capacity:'最高產能',units:'最少台數',cost:'最低投資',payback:'最短回收期'}
  function ranking(t,variants,by=objective(t.msg)){
    if(!Object.hasOwn(titles,by))return null
    const s=current(t)
    t.ask=null;t.detail='';t.aiTool='none';t.aiText='';t.tool='ranking'
    if(!variants?.length){
      t.lead='還沒有已存方案。';t.detail='先把想比較的情境各按一次「另存方案」。'
      return t
    }
    if(!s.kind||!s.v.q){
      t.lead='先確認各方案的共同需求。';t.ask=E.question(s)
      return t
    }
    const rows=M.rank(s,variants,by,t.guard).map(({name,metrics:m,issue})=>({
      name,max:m.max,n:m.n,payback:m.payback,cost:m.cost,issue
    }))
    const winner=rows.find(x=>!x.issue)
    t.ranking={rows,by}
    t.lead=winner?'以'+titles[by]+'排序，「'+winner.name+'」排在第一。':'目前沒有條件完整且達標的方案。'
    t.detail='統一以每小時 '+E.fmt(s.v.q)+' '+E.unit(s)+'、預留 '+E.fmt(s.v.reserve??0)+'% 比較。'+(t.guard?.buffer?'每'+E.unit(s)+'另計 '+E.fmt(t.guard.buffer)+' 秒緩衝。':'')
    return t
  }
  // A timed arrival clause must never turn into a 600-second trip.
  const timeWindow=/(?:前|頭|開始|開工|上班)\d+(?:\.\d+)?分鐘/g
  function offlineBurst(prev,msg){
    const text=normalize(msg)
    const s=current(prev)
    const remainder=text.replace(windowTrips,'').replace(hourly,'每小時$1趟').replace(timeWindow,'').replace(/\d+(?:\.\d+)?(?:筆|單|成)/g,'')
      .replace(serviceLimit,'').replace(/\d+(?:\.\d+)?%/g,match=>/預留|充電|需求增加|訂單增加/.test(text)?match:'')
    const p=E.parse(remainder,s,pending(prev),prev?.lastField)
    if(keepFleet.test(text))p.design=true
    if(!Object.keys(p.values).length&&!p.errors.length&&!p.kind)return attach(prev,hold(prev,msg))
    const t=E.respond(prev,msg,{...p,trial:true,direct:false})
    if(t.command||p.errors.length||!t.trial||t.trial===prev?.trial)return t
    return attach(prev,t)
  }
  function continuation(prev,msg){
    if(!prev?.burst)return null
    const text=plain(normalize(msg))
    const key=pending(prev)
    const b=prev.burst
    const isSkip=/^(?:先)?(?:跳過|不知道|不確定|略過)$/.test(text)
    if(isSkip&&['first','limit'].includes(key)){
      const t=hold(prev,msg)
      if(key==='first'){
        t.lead='先保留目前工時。';t.detail='知道集中到單數後，可以再說「前 '+b.window/60+' 分鐘有 12 筆」。'
        return t
      }
      return attach(prev,t,{...b,skipped:true})
    }
    if(serviceLimit.test(text)&&!signal.test(text)&&!/\d/.test(text.replace(serviceLimit,''))){
      return attach(prev,hold(prev,msg))
    }
    if(key==='limit'&&/^\d+(\.\d+)?$/.test(text)){
      const t=hold(prev,msg)
      return attach(prev,t,{...b,limit:Number(text)*60})
    }
    if(key==='first'&&/^(?:\d+(?:筆|單|趟|件|次|%|成)?|全部|全都|全數|都是|都有|所有|一半|半數)$/.test(text)||
       /^(?:前|頭)\d+分鐘(?:有|到|到單|接到|收到|改成)?(?:\d+(?:單|筆|%|成)|全部|都來|全到)$/.test(text)||
       (key==='limit'||b.limit!=null)&&/^(?:最多等|希望|最多|不能超過|不超過|可以等|可接受|等|只能等|控制在)*\d+(\.\d+)?(?:分鐘|分|秒)(?:以內|內|左右)?$/.test(text)||
       /^(?:如果|那)?(?:全小時均勻到單|改成全小時均勻到單|比較多1台|多1台會怎樣|比較2台|改用2台|不加車|全部|全都)(?:呢)?$/.test(text)){
      const t=hold(prev,msg)
      const next=arrivalInput(msg,prev,current(t).v.q)
      if(/^(全部|全都)$/.test(text)){next.first=current(t).v.q;next.all=true;next.even=false}
      if(b.limit!=null&&/^\d+(\.\d+)?(?:分鐘|分|秒)$/.test(text))next.limit=Number.parseFloat(text)*(text.endsWith('秒')?1:60)
      return attach(prev,t,next)
    }
    return null
  }

  // Null means "use the existing model/local dispatcher". Only closed forms
  // bypass the model, and image-bearing messages always go through the gateway.
  function route(prev,msg,{ai=false,image=false,variants=[]}={}){
    if(image)return null
    const review=R.answer(prev,msg)
    if(review)return review
    const text=normalize(msg)
    if(delivery.test(text)&&(prev?.burst||signal.test(text))){
      const t=hold(prev,msg)
      t.lead='送達期限包含搬運時間，不能直接當成排隊上限。'
      t.detail='目前只知道整趟工時，還包含回程。請先扣掉開始服務到交貨所需的時間。'
      if(prev?.burst){
        t.burst={...prev.burst};t.tool='burst'
        t.ask=prompt('limit','扣掉搬運後，最多能等幾分鐘才開始服務？','尖峰試算的等待只計到開始服務。')
      }
      return t
    }
    if(decline.test(text)){
      if(ai)return null
      const t=hold(prev,msg);t.lead='先保留現有條件。';return t
    }
    const reply=continuation(prev,msg)
    if(reply){reply.fast=ai;return reply}
    if(variants.length&&/^(?:比較方案|方案比較|挑選方案|方案排序|最佳方案|推薦方案)[?。!]*$/.test(text))
      return ranking(hold(prev,msg),variants)
    if(AI.localAction(msg))return null
    if(compare.test(text)&&(!ai||!/\d/.test(text))){
      const t=hold(prev,msg);t.fast=ai;return ranking(t,variants)
    }
    if(!ai&&(signal.test(text)||serviceLimit.test(text)))return offlineBurst(prev,msg)
    if(!ai&&keepFleet.test(text)){
      const fixed=text.replace(/(訂單|叫料量|需求|趟數)(?:比原本|比現在|再)?(增加|減少|多|少)(\d)成/,(_,subject,direction,amount)=>'需求'+direction+Number(amount)*10+'%')
      const p=E.parse(fixed,current(prev),pending(prev),prev?.lastField)
      return E.respond(prev,msg,{...p,design:true,trial:true,direct:false})
    }
    if(ai||prev?.burst||prev?.explore){
      const t=fast(prev,msg)
      if(t){
        if(prev?.burst&&t.goal!=='finance'&&t.trial.kind===current(prev).kind)return attach(prev,t)
        if(ai||prev?.explore)return t
      }
    }
    return null
  }
  function afterAI(prev,msg,raw,model,image=false,variants=[]){
    const checked=AI.proposal(raw,msg,{draft:prev?.s,trial:prev?.trial})
    const text=normalize(msg)
    const runPeak=!decline.test(text)&&(checked.tool==='peak'||signal.test(text))
    if(runPeak||serviceLimit.test(text)){
      // Never accept a proposed duration extracted from an arrival interval.
      for(const row of checked.edits){
        const evidence=normalize(row.evidence)
        const bound=text.match(serviceLimit)?.[0]
        const timed=text.match(windowTrips)
        if(row.field==='q'&&timed&&timed[0].includes(evidence)&&!text.replace(timed[0],'').includes(evidence))
          throw Error('invalid_proposal')
        if(bound&&['c','load','wait'].includes(row.field)&&(bound.includes(evidence)||evidence.includes(bound)))
          throw Error('invalid_proposal')
        if(['c','load','wait'].includes(row.field)&&/分鐘/.test(evidence)&&
            (text.match(timeWindow)||[]).some(w=>w.includes(evidence)||evidence.includes(w)))throw Error('invalid_proposal')
        if(row.field==='q'&&/(?:筆|單)$/.test(evidence)&&!/(每小時|總共|總量|需求)/.test(evidence)&&
           !(row.op==='set'&&Number(text.match(hourly)?.[1])===row.value))throw Error('invalid_proposal')
      }
    }
    const t=AI.turn(prev,msg,checked,model,image)
    if(decline.test(text)){t.aiTool='none';return t}
    if(checked.edits.length&&(!t.trial||t.trial===prev?.trial))return t
    if(runPeak)return attach(prev,t)
    if(checked.tool==='variants')return ranking(t,variants)
    if(checked.tool==='explore'){
      // Numeric edits still require evidence and stay in the trial. The model
      // cannot set a quote, select a candidate, or change a user's priorities.
      const onDraft=checked.base==='draft'||/原案|原本的草稿|以草稿/.test(msg)
      const changed=checked.edits.length||checked.kind&&checked.kind!==current(prev).kind
      if(!changed&&onDraft)t.trial=null
      const seed={...prev,s:t.s,trial:t.trial}
      if(changed||onDraft)delete seed.explore
      if(onDraft||current(prev).kind!==current(seed).kind){delete seed.burst;delete seed.peak}
      if(seed.burst?.all)seed.burst={...seed.burst,first:current(seed).v.q??null}
      const x=X.start(seed,X.objective(msg),msg)
      x.decisions=M.extract(msg,prev)
      return Object.assign(x,{aiModel:t.aiModel,aiImage:t.aiImage,aiEvidence:t.aiEvidence,note:t.note})
    }
    if(prev?.explore&&checked.goal==='discuss'&&checked.tool==='none'){
      t.explore=E.clone(prev.explore)
      if(prev.burst)t.burst=E.clone(prev.burst)
      if(prev.peak)t.peak=E.clone(prev.peak)
      t.explanation=t.aiText
    }
    if(prev?.burst&&t.trial&&checked.edits.length&&checked.goal!=='finance'&&!checked.kind&&checked.base==='active')
      return attach(prev,t)
    return t
  }

  async function readResponse(response,onStage=()=>{}){
    if(!response.headers.get('content-type')?.startsWith('application/x-ndjson')){
      const body=await response.json()
      if(!response.ok)throw Error(body.error)
      return body
    }
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
    let pending='',out=null
    try{
      for(;;){
        const {done,value}=await reader.read()
        if(done)break
        pending+=value
        if(pending.length>64000)throw Error('invalid_response')
        const lines=pending.split('\n');pending=lines.pop()
        for(const line of lines){
          const item=JSON.parse(line)
          if(item.error)throw Error(item.error)
          if(out)throw Error('invalid_response')
          if(item.result)out=item.result
          else if(['started','thinking','checking'].includes(item.phase))onStage(item.phase)
          else throw Error('invalid_response')
        }
      }
      if(!out||pending.trim())throw Error('invalid_response')
      return out
    }finally{reader.releaseLock()}
  }
  // Apply decisions once, after either local parsing or model validation.
  // Then recompute any derived comparison with the new constraints in force.
  function local(prev,msg,options={}){
    if(options.image)return null
    const daily=D.command(prev,msg,options.project)
    if(daily)return daily
    const layout=L.command(prev,msg)
    if(layout)return layout
    // A request and one simple condition may be spoken together. Treat the
    // condition as a preview, leaving ambiguous messages to the usual parser.
    const parts=msg.trim().split(/[，,。；;]/).map(x=>x.trim()).filter(Boolean)
    if(parts.length===2&&!/報價|成本[為是]|總投資|套用|不要|不用|先別/.test(msg)){
      const goal=X.command(prev,parts[1])
      if(goal?.explore){
        const value=fast(prev,parts[0])
        const limit=M.command(prev,parts[0])
        if(value||limit?.decisions?.length){
          const t=goal
          t.explore.quotes={}
          if(value){
            t.trial=value.trial;t.lastField=value.lastField
            if(t.burst?.all)t.burst.first=current(t).v.q??null
          }
          if(limit?.decisions?.length)t.decisions=limit.decisions
          t.msg=msg
          return t
        }
      }
    }
    if(!options.variants?.length&&/^(?:比較方案|方案比較|挑選方案|推薦方案|最佳方案)[。！？!?]?$/.test(msg.trim()))return X.start(prev,'balanced',msg)
    return R.answer(prev,msg)||X.command(prev,msg)||M.command(prev,msg)||route(prev,msg,options)
  }
  function finalize(project,turn,input=''){
    const prev=project.turns[project.cursor]
    if(turn.daily)return D.finish(project,turn)
    if(turn.dailyTrial){turn.guard=M.recall(project).rules;return turn}
    if(prev?.daily&&turn.decisions?.length&&turn.requested!=null&&turn.s===prev.s&&turn.trial===prev.trial){
      const next=D.turn(prev,turn.msg,E.clone(prev.daily),turn.note)
      next.decisions=turn.decisions
      return D.finish(project,next)
    }
    if(turn.motion||turn.scene||turn.layoutTrial){
      turn.guard=M.recall(project).rules
      return turn
    }
    // Keep comparing after changing a constraint or trial input. Retire all
    // old quotes when the conditions change, even if a letter is reused.
    const key=prev?.ask?.key
    const supplied=key==='kind'?!!current(turn).kind:['c','n','q'].includes(key)&&current(turn).v[key]!=null
    const revise=prev?.explore&&!turn.explore&&!turn.ranking&&!turn.applied&&!turn.fromOption&&
      (supplied&&turn.goal!=='finance'||turn.requested&&turn.decisions?.some(e=>e.key!=='note')||
        turn.tool==='burst'&&turn.burst&&turn.s===prev.s&&turn.requested==null&&turn.stress==null&&!turn.reviewSkip||
        turn.trial&&turn.trial!==prev.trial&&turn.goal!=='finance'&&
          ['scenario','design','burst'].includes(turn.tool)&&turn.trial.kind===current(prev).kind)
    if(revise){
      const hold=prev.explore.hold&&!turn.decisions?.some(e=>e.key==='fleet')
      turn.explore={by:prev.explore.by,quotes:{},hold}
      if(!turn.burst&&!turn.peak&&prev.peak)turn.peak=E.clone(prev.peak)
      if(!turn.burst&&!turn.peak&&prev.burst)turn.burst={...prev.burst,first:prev.burst.all?current(turn).v.q:prev.burst.first}
      if(Object.keys(prev.explore.quotes).length)turn.note=[turn.note,'條件改變，請重新核對報價。'].filter(Boolean).join(' ')
    }
    const t=M.prepare(project,turn,input)
    if(t.explore)return X.refresh(t)
    if(t.ranking)return ranking(t,project.variants,t.ranking.by)
    const outcome=t.burst&&!delivery.test(normalize(t.msg))?tweak(t,{}):t
    return R.refresh(outcome,project.turns[project.cursor])
  }
  const api={local,finalize,route,afterAI,readResponse,metrics,validBurst,tweak,select,ranking,titles}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.FreeformFlow=api
})(globalThis,typeof module==='object'&&module.exports?require('./engine.js'):globalThis.Freeform,
  typeof module==='object'&&module.exports?require('./assist.js'):globalThis.FreeformAI,
  typeof module==='object'&&module.exports?require('./advisor.js'):globalThis.FreeformAdvisor,
  typeof module==='object'&&module.exports?require('./review.js'):globalThis.FreeformReview,
  typeof module==='object'&&module.exports?require('./explore.js'):globalThis.FreeformExplore,
  typeof module==='object'&&module.exports?require('./layout.js'):globalThis.FreeformLayout,
  typeof module==='object'&&module.exports?require('./daily.js'):globalThis.FreeformDaily)
