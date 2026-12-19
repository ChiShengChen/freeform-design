// The browser and both servers use this contract. No storage, credentials or I/O here.
;(function (root, E, M, X, vision, daily) {
  'use strict'
  const keys = Object.keys(E.fields)
  const goals = ['capacity','design','finance','discuss']
  const tools = ['none','map','peak','video','variants','explore','space','data']
  const bases = ['active','draft']
  const ops = ['set','add','percent']
  const limit = (str,n) => typeof str==='string' ? str.trim().slice(0,n) : ''
  const object = v => !!v && typeof v==='object' && !Array.isArray(v)
  const has = (list,key) => list.includes(key)
  const enumOf = list => ({type:'string',enum:list})
  const shape = properties => ({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
  const schema = shape({
    answer:{type:'string'}, goal:enumOf(goals), base:enumOf(bases),
    kind:enumOf(['',...E.kinds]), tool:enumOf(tools),
    edits:{type:'array',items:shape({
      field:enumOf(keys), op:enumOf(ops), value:{type:'number'}, evidence:{type:'string'}
    })}
  })

  function snapshot(s) {
    const v={}
    for(const k of keys)if(E.valid(k,s?.v?.[k]))v[k]=s.v[k]
    const kind=has(E.kinds,s?.kind)?s.kind:''
    const included=['load','wait'].filter(k=>Array.isArray(s?.included)&&s.included.includes(k)&&v.c&&v[k]!=null)
    const a=E.calculate({kind,v})
    const metrics={perHour:a.max,minUnits:a.min,cycleSeconds:a.c,fromDistance:a.estimated,
      usePercent:a.use==null?null:Math.round(a.use*100)/100,
      maxCycleSeconds:a.limit==null?null:Math.floor(a.limit*10+1e-8)/10,
      paybackMonths:a.payback==null?null:Math.round(a.payback*100)/100}
    return {kind,v,included,blocked:s?.blocked===true,metrics}
  }
  // A bounded numeric snapshot supports follow-up questions with history off.
  // No option titles, user notes, files, layouts or executable actions.
  function exploration(x){
    if(!object(x)||typeof x.by!=='string'||!Object.hasOwn(X.titles,x.by)||!Array.isArray(x.options))return {}
    const options=x.options.slice(0,6).filter(o=>object(o)&&typeof o.id==='string'&&/^[A-F]$/.test(o.id)&&
      E.valid('n',o.n)&&Number.isFinite(o.cycle)&&o.cycle>0&&Number.isSafeInteger(o.max)&&o.max>0&&
      Array.isArray(o.pass)&&o.pass.length===3&&o.pass.every(p=>typeof p==='boolean')).map(o=>({
        id:o.id,n:o.n,cycle:o.cycle,max:o.max,cost:E.valid('cost',o.cost)?o.cost:null,
        pass:o.pass.slice(),level:o.level===true,wait95:Number.isFinite(o.wait95)&&o.wait95>=0?o.wait95:null
      }))
    return options.length?{exploration:{by:x.by,recommended:options.some(o=>o.id===x.recommended)?x.recommended:null,options}}:{}
  }
  function context(input={}) {
    const c=object(input)?input:{}
    // Only the effective numerical/boolean guardrails cross the model boundary.
    // Decisions, private notes, their reasons, dates and case names stay local.
    const memory={}
    for(const k of ['load','wait','cycle','level','flex'])if(c.memory?.[k]===true)memory[k]=true
    if(c.memory?.fleet===0||E.valid('n',c.memory?.fleet))memory.fleet=c.memory.fleet
    if(memory.level)delete memory.flex
    if(E.valid('wait',c.memory?.buffer))memory.buffer=c.memory.buffer
    if(E.valid('load',c.memory?.minLoad))memory.minLoad=c.memory.minLoad
    return {
      ...exploration(c.exploration),
      ...(Object.keys(memory).length?{memory}:{}),
      draft:snapshot(c.draft || c), trial:c.trial?snapshot(c.trial):null,
      goal:has(goals,c.goal)?c.goal:'capacity',
      pending:has([...keys,'kind','first','limit','canLevel','buffer'],c.pending)?c.pending:'',
      ...(Number.isInteger(c.burst?.window)&&c.burst.window>=60&&c.burst.window<3600?{
        burst:{window:c.burst.window,
          first:Number.isInteger(c.burst.first)&&c.burst.first>=0&&c.burst.first<=5000?c.burst.first:null,
          even:c.burst.even===true,
          limit:Number.isFinite(c.burst.limit)&&c.burst.limit>=0&&c.burst.limit<=86400?c.burst.limit:null}
      }:{}),
      lastField:has(keys,c.lastField)?c.lastField:'',
      history:(Array.isArray(c.history)?c.history:[]).slice(-4).map(t=>({
        user:limit(t?.user,300),reply:limit(t?.reply,360)
      })).filter(t=>t.user)
    }
  }
  function packet(project,text,withHistory=true) {
    const index=project.cursor,last=project.turns[index]
    const history=withHistory?project.turns.slice(Math.max(0,index-3),index+1).filter(t=>!t.decisions?.length&&!t.scene&&!t.daily).map(t=>({
      user:t.msg,reply:[t.aiText,t.lead,t.detail,t.ask?.text].filter(Boolean).join(' ')
    })):[]
    const memory=M.scope(M.recall(project).rules,last||{})
    const choices=last?.explore&&X.search({...last,guard:memory})
    const exploration=choices?{by:choices.by,recommended:choices.winner?.id,options:choices.rows.map(o=>({
      id:o.id,n:o.n,cycle:o.cycle,max:o.max,cost:o.cost,pass:o.probes.map(p=>p.pass),level:o.even,wait95:o.queue?.wait95
    }))}:null
    return {text,context:context({exploration,memory,draft:last?.s,trial:last?.trial,goal:last?.goal,burst:last?.burst,
      pending:last?.ask?.key||last?.pendingField,lastField:last?.lastField,history})}
  }
  function contradicts(field,op,value,quote) {
    // Check common literal quantities exactly. Unit conversions and ambiguous language
    // still need the user's review. A matching substring is not proof of meaning.
    const words=quote.normalize('NFKC').replace(/(?<=\d),(?=\d{3}\b)/g,'')
    const numbers=words.match(/\d+(?:\.\d+)?/g)||[]
    const close=n=>Math.abs(Math.abs(value)-Math.abs(n))<1e-6
    if(numbers.length===1&&!/[半倍雙分萬億千百十兩一二三四五六七八九零]/.test(words)){
      const n=Number(numbers[0])
      if(op==='percent'&&/成/.test(words))return !close(n*10)
      if(field==='speed'&&/公里|km\/h/i.test(words))return !close(n/3.6)
      if(field==='reach'&&!/mm|毫米|公釐/i.test(words)&&/公尺|米|m\b/i.test(words))return !close(n*1000)
      if(field==='dist'&&/來回|往返/.test(words))return !close(n/2)
      if(field==='reserve'&&/利用率|使用率/.test(words))return !close(100-n)
      return !close(n)
    }
    const digits='零一二三四五六七八九'
    const fraction=words.match(/([二三四五六七八九])分之([一二三四五六七八九])/)
    if(op==='percent'&&fraction){
      const expected=100*digits.indexOf(fraction[2])/digits.indexOf(fraction[1])
      return Math.abs(Math.abs(value)-expected)>0.005
    }
    const tenths=words.match(/([一二三四五六七八九])成(?![一二三四五六七八九\d])/)
    return !!(tenths&&(op==='percent'||field==='reserve')&&!close(digits.indexOf(tenths[1])*10))
  }
  // Never turn free-form model output into a command. A complete patch must validate
  // as a unit, including its evidence in THIS request. No silent partial application.
  const quantity=/[0-9０-９一二三四五六七八九零十百千萬億兩半倍雙¼½¾]/u
  function proposal(raw,text,context) {
    const bad=()=>{throw Error('invalid_proposal')}
    if(!object(raw)||!limit(raw.answer,900)||!has(goals,raw.goal)||!has(bases,raw.base)||
        !has(['',...E.kinds],raw.kind)||!has(tools,raw.tool)||
        !Array.isArray(raw.edits)||raw.edits.length>keys.length)bad()
    const seen=new Set()
    const source=raw.base==='draft'||/原案|原本的草稿|以草稿/.test(text)
      ?context?.draft:context?.trial||context?.draft
    const edits=[]
    for(const row of raw.edits){
      const {field,op,value,evidence}=row||{}
      if(!has(keys,field)||seen.has(field)||!has(ops,op)||!Number.isFinite(value)||
        (op==='set'&&!E.valid(field,value))||Math.abs(value)>1e12||
        typeof evidence!=='string'||!evidence.trim()||evidence.length>140||!text.includes(evidence))bad()
      seen.add(field)
      // Some models restate an existing fleet constraint as an edit. Ignore only
      // a literal, nonnumeric reference to an explicitly known, unchanged fleet.
      // Missing counts, real changes and contradictory numbers must still fail.
      if(field==='n'&&op==='set'&&value===source?.v?.n&&raw.goal!=='discuss'&&
        (!raw.kind||raw.kind===source.kind)&&!quantity.test(evidence)&&
        (/現有車隊|現有台數|原本的車隊|維持車數|不增購/.test(evidence)||
          value===1&&/這台|這臺|現有的車/.test(evidence)))continue
      if(!quantity.test(evidence)||contradicts(field,op,value,evidence))bad()
      edits.push({field,op,value,evidence})
    }
    if(raw.goal==='discuss'&&(edits.length||raw.kind))bad()
    return {answer:limit(raw.answer,900),goal:raw.goal,base:raw.base,kind:raw.kind,tool:raw.tool,edits}
  }
  // Direct commands retain their ordinary, local semantics. A model cannot create one.
  function localAction(text) {
    if(/^(?:請|先)?(?:套用到草稿|套用|採用|使用這個|接受試算|用這個|取消試算|不套用|不要套用|保留原案|回到原案|回原案|撤銷|復原|還原上一步|上一步|重做|先跳過|跳過|另存方案|儲存方案|比較方案|查看方案|方案比較|挑選方案|最佳方案|推薦方案|優化方案|方案排序|自動最佳化|試算尖峰|尖峰模擬|尖峰回放|看看尖峰|模擬排隊|上傳影片|影片計時|分析影片|我有影片|上傳現場影片|上傳搬運影片|匯出|編輯資料|查看需求|方案摘要|事實與假設|看資料)[。！？!?]?$/u.test(text))return true
    if(/^(?:看|開啟|顯示|查看)?(?:立體草圖|3D 草圖|3D 佈局|3D 配置|3D|立體配置圖|平面圖|動線圖|路線圖)[？?]?$/i.test(text))return true
    if(/^(?:把|請把|將)?\s*[ab]\s*(?:站|點|區|倉|線)?\s*(?:往|向)?[左右上下].{0,3}(?:移動|移|挪|平移)/i.test(text))return true
    return /^(?:走|改走|改成|避開)?(?:上側|下側|北側|南側|中央|中間)(?:走道|通道|那條)?(?:不能走|封閉|不通|禁止通行|被封了)?[。！!]?$/u.test(text)
  }
  function turn(prev,text,raw,model,hasImage=false) {
    const p=proposal(raw,text,{draft:prev?.s,trial:prev?.trial})
    const draft=prev?.s||E.blank()
    const previous=prev?.trial||null
    const start=p.base==='draft'||/原案|原本的草稿|以草稿/.test(text)?draft:previous||draft
    const tag={aiModel:limit(model,80),aiTool:p.tool,aiImage:!!hasImage}
    const hold=(lead,detail)=>E.makeTurn(draft,text,{...tag,lead,detail,trial:previous,
      goal:prev?.goal||'capacity',lastField:prev?.lastField,ask:prev?.ask||null})
    if(p.goal==='discuss'){
      const answer=hold('','')
      answer.aiText=p.answer
      answer.ask=null
      // A free-form explanation must not erase the last pending field.
      answer.pendingField=prev?.ask?.key||prev?.pendingField||''
      return answer
    }
    const values={}, offsets=[]
    const switching=p.kind&&start.kind&&p.kind!==start.kind
    for(const {field:k,op,value} of p.edits) {
      const old=start.v[k]??(k==='n'?1:undefined)
      if(op!=='set'&&(old==null||(switching&&['c','speed','load','dist','wait','reach'].includes(k)))){
        return hold('需要先確認基準。','請先提供原本的'+E.label(start,k)[0]+'，再調整增減量。這次沒有套用變更。')
      }
      const x=op==='set'?value:Number((old+(op==='add'?value:old*value/100)).toFixed(8))
      if(!E.valid(k,x))return hold('這個調整超出可試算的範圍。','請重新確認'+E.label(start,k)[0]+'的數值與單位。先前的條件都保留。')
      values[k]=x
      if(op!=='set')offsets.push({key:k,original:old,value:x,delta:x-old})
    }
    const editing=p.edits.length||p.kind&&p.kind!==start.kind
    if(!editing&&p.goal!=='design'){
      const view=start
      const [lead,detail]=E.describe(view,p.goal)
      return E.makeTurn(draft,text,{...tag,trial:previous,goal:p.goal,aiText:p.answer,lead,detail,
        ask:E.question(view,p.goal),lastField:prev?.lastField,
        note:previous&&view===draft?'以下依草稿計算，另有一份未套用的試算。':''})
    }
    const spec={values,offsets,src:{},kind:p.kind,errors:[],intent:'',route:null,block:false,
      trial:true,direct:false,design:p.goal==='design',tool:p.goal==='finance'?'finance':''}
    // Supply the selected base exactly once. The deterministic engine owns invalidation,
    // sub-cycle consistency, constraint checks, arithmetic and the follow-up question.
    const seed={...prev,s:draft,trial:start===draft?null:start,goal:p.goal}
    const t=E.respond(seed,text,spec)
    if(!t.trial||t.s!==draft||t.command||t.tool==='')return hold(t.lead||'請核對變更。',t.detail||'')
    for(const k of Object.keys(t.trial.v))if(t.trial.v[k]!==start.v[k])t.trial.src[k]='待核對'
    const names=p.edits.map(({field:k})=>{
      const [label,u]=E.label(t.trial,k)
      return label+' '+E.fmt(values[k])+' '+u
    })
    if(p.kind&&p.kind!==start.kind)names.unshift(p.kind)
    const changes=names.length?'待核對 · '+names.join('、'):''
    t.note=[changes,t.note].filter(Boolean).join('　')
    if(switching)t.note+='　設備類型改變，舊節拍與動線已停用。'
    const aiEvidence=p.edits.map(({field,evidence,op,value})=>({
      field,evidence,result:values[field],change:op==='percent'?(value>0?'+':'')+E.fmt(value)+'%':''
    }))
    return Object.assign(t,tag,{aiText:p.answer,aiEvidence})
  }
  const api={schema,context,packet,proposal,turn,localAction,vision,daily}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.FreeformAI=api
})(globalThis,typeof module==='object'&&module.exports?require('./engine.js'):globalThis.Freeform,
  typeof module==='object'&&module.exports?require('./advisor.js'):globalThis.FreeformAdvisor,
  typeof module==='object'&&module.exports?require('./explore.js'):globalThis.FreeformExplore,
  typeof module==='object'&&module.exports?require('./vision.js'):globalThis.FreeformVision,
  typeof module==='object'&&module.exports?require('./daily.js'):globalThis.FreeformDaily)
