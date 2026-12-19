// Counterfactual checks. All examples vary one operating condition at a time.
// Never write a preview into an engineering field or an accepted decision.
;(function(root,E,M){
  'use strict'
  const state=t=>t?.trial||t?.s||E.blank()
  const reviewKey=k=>k==='canLevel'||k==='buffer'
  const samples=[0,1,3,5]
  const subject=(t,plan)=>plan.baseline?.pass||!plan.rows.length?
    {title:t.trial?'目前試算':'目前草稿',state:state(t),even:false}:plan.rows[0]
  const condition=t=>JSON.stringify([state(t).kind,state(t).v,t.burst,t.peak,t.guard])
  function table(t,plan=M.propose(t)){
    if(!plan.baseline)return null
    const focus=subject(t,plan)
    const values=[...new Set([...samples,t.guard?.buffer,t.stress].filter(x=>E.valid('wait',x)))].sort((a,b)=>a-b)
    const rows=values.map(seconds=>M.evaluate(t,focus.state,focus.even,seconds))
    if(rows.some(x=>!x))return null
    return {title:focus.title,rows,focus,custom:t.stress!=null?rows.find(x=>x.seconds===t.stress):null}
  }
  function counts(t,x){
    const s=state(t),q=s.v.q
    return (x.queue?'完成 '+x.queue.completed+'／'+q+' 筆，P95 等待 '+E.fmt(x.queue.wait95/60,1)+' 分鐘':
      '每小時上限 '+x.max+' '+E.unit(s))+'，'+(x.pass?'達標':'未達標')
  }
  // Rank questions by the number of currently passing choices that would
  // be eliminated. Resolve ties in favor of an operational prerequisite.
  // This is a sensitivity heuristic, without a probability distribution.
  function questions(t,plan=M.propose(t)){
    if(!plan.baseline||t.reviewSkip||t.stress!=null||t.aiText||t.applied||t.ranking||
      t.goal==='finance'||t.tool==='layout'||t.tool==='map'||t.ask&&!reviewKey(t.ask.key))return []
    const s=state(t),r=t.guard||{}
    if(!s.v.n||!s.kind||!s.v.q||t.burst&&!t.burst.skipped&&t.burst.limit==null&&plan.baseline.queue?.wait95>0)return []
    const rows=plan.baseline.pass?[{state:s,even:false}]:plan.rows
    if(!rows.length)return []
    const checks=[]
    const reschedule=rows.filter(x=>x.even).length
    if(reschedule&&!r.flex&&!r.level){
      const remain=rows.length-reschedule
      checks.push({key:'canLevel',impact:reschedule,text:'產線能把這 '+s.v.q+' 筆分散到整個小時，均勻叫料嗎？',
        why:'達標的 '+rows.length+' 個做法中，有 '+reschedule+' 個需要分批。'+
          (remain?'如果不能分批，還有 '+remain+' 個可比較。':'如果不能分批，目前列出的做法都需要重算。')})
    }
    if(r.buffer==null){
      const changed=rows.filter(x=>M.evaluate(t,x.state,x.even,1)?.pass===false)
      if(changed.length){
        const u=E.unit(s)
        checks.push({key:'buffer',impact:changed.length,text:'每'+u+'要額外留幾秒給工時波動？',
          why:'以每'+u+'都多花 1 秒測試，'+rows.length+' 個達標做法中有 '+changed.length+' 個會失去餘裕而未達標。回覆秒數後會重新計算工時目標。'})
      }
    }
    return checks.sort((a,b)=>b.impact-a.impact)
  }
  function refresh(t,prev=null){
    if(!t||t.explore||t.motion||t.scene||t.layoutTrial||t.daily||t.dailyTrial)return t
    if(reviewKey(t.ask?.key))t.ask=null
    if(t.stress!=null){
      const data=table(t)
      if(data){
        const {custom:x}=data,s=state(t)
        t.lead='每'+E.unit(s)+'多花 '+E.fmt(x.seconds)+' 秒，'+counts(t,x)+'。'
        t.detail='用「'+data.title+'」測試，工時從 '+E.fmt(x.cycle)+' 秒變為 '+E.fmt(x.effective)+' 秒。'
        t.ask=null
      }else if(!t.ask){
        t.lead='需要先補齊可比較的方案。'
        t.detail='請核對設備、每小時需求、單次時間和到單條件。'
      }
      return t
    }
    if(prev?.reviewSkip&&condition(t)===condition(prev)&&!t.requested)t.reviewSkip=true
    if(t.ask||t.reviewSkip||t.aiText||t.applied||t.goal==='finance'||t.ranking)return t
    t.ask=questions(t)[0]||null
    return t
  }
  function skip(prev,msg){
    const t=M.planTurn(prev,msg,[],false)
    t.reviewSkip=true;t.ask=null
    t.note='這題先跳過，沿用目前試算。'
    return t
  }
  function stress(prev,seconds,msg='檢查工時波動'){
    if(!E.valid('wait',seconds))return invalid(prev,msg)
    const t=M.planTurn(prev,msg,[],false)
    t.stress=seconds
    t.note='只比較工時波動，不修改緩衝、草稿或試算數值。'
    t.ask=null
    if(prev?.ask&&!reviewKey(prev.ask.key))t.ask=prev.ask
    return t
  }
  function invalid(prev,msg){
    const t=M.planTurn(prev,msg,[],false)
    t.note='請輸入 0 到 86,400 秒之間的工時緩衝。原條件已保留。'
    return t
  }
  function commit(prev,seconds,msg){
    if(!E.valid('wait',seconds))return invalid(prev,msg)
    return M.planTurn(prev,msg,[M.event('buffer',seconds)])
  }
  function answer(prev,msg){
    if(!prev)return null
    const text=E.normalize(msg).trim().replace(/\s+/g,'').replace(/[。!?]+$/,'')
    const key=prev.ask?.key
    if(reviewKey(key)&&/^(?:先)?(?:跳過|略過|還不知道|不知道|不確定|之後再說|晚點再說)$/.test(text))return skip(prev,msg)
    if(key==='canLevel'&&/^(?:不能|不行|不可以|沒辦法|無法|否|不)$/.test(text))
      return M.planTurn(prev,msg,[M.event('level')])
    if(key==='canLevel'&&!/[?？]/.test(msg)&&/^(?:能|可以|可以的|行|好|沒問題|沒問題的|是|可配合|可以配合)$/.test(text)||
       /^(?:產線|我們|現場)?(?:能|可以|確認能|確認可以|允許)(?:整小時|整個小時)?(?:均勻)?(?:分批叫料|分批|均勻叫料|平均叫料)(?:了)?$/.test(text)&&!/[?？]/.test(msg))
      return M.planTurn(prev,msg,[M.event('flex')])
    if(/^(?:清除|移除|取消|解除)(?:每(?:趟|次))?(?:工時)?(?:預留秒數|緩衝|波動緩衝)$/.test(text))
      return M.planTurn(prev,msg,[M.event('buffer',null,'',true)])
    if(/^(?:檢查|看看|試算|驗證|測試|幫我檢查)?(?:工時波動|壓力測試|方案穩健度|方案餘裕|穩健度|工時餘裕)$/.test(text))
      return stress(prev,1,msg)
    // A naked duration only answers the currently displayed buffer question.
    // "5 分鐘" remains available for the queue's P95 target.
    if(key==='buffer'){
      if(/^(?:不加緩衝|不用預留|不預留|照原工時|不用|維持原工時)$/.test(text))return commit(prev,0,msg)
      const raw=text.match(/^(?:約|大約|抓|多留|多抓)?(-?\d+(?:\.\d+)?)(?:秒鐘?|s)?(?:左右)?$/)
      if(raw&&!/[?？]/.test(msg))return commit(prev,+raw[1],msg)
    }
    const m=text.match(/^(如果|若|假設|試試|試算|看看|測試|請|確認|幫我|改成)?(?:每(?:趟|次)|單趟|每筆|單次)?(?:都|再|額外)?(多花|多用|多出|多慢|多耗|多|慢|多留|多預留|預留|工時緩衝|緩衝|波動)(?:抓|留|設為|改為|改成|增加|為|加|有)?(-?\d+(?:\.\d+)?)秒(?:鐘)?(呢|會怎樣|還夠嗎|夠嗎|還行嗎|可以嗎|會如何|試試|再重算|重算)?$/)
    if(!m)return null
    const preview=/^(如果|若|假設|試試|試算|看看|測試)$/.test(m[1])||
      /^(多花|多用|多出|多慢|多耗|多|慢)$/.test(m[2])||/呢|嗎|怎樣|如何|試試|[?？]/.test(msg)
    return preview?stress(prev,+m[3],msg):commit(prev,+m[3],msg)
  }
  const api={table,counts,questions,refresh,answer,stress,commit,reviewKey}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.FreeformReview=api
})(globalThis,typeof module==='object'&&module.exports?require('./engine.js'):globalThis.Freeform,
  typeof module==='object'&&module.exports?require('./advisor.js'):globalThis.FreeformAdvisor)
