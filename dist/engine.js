/* All engineering arithmetic and edits are deterministic and independent of the DOM. */
(function (root) {
  'use strict'
  const kinds = ['自走車', '固定手臂', '移動式手臂']
  const fields = {
    q: ['每小時需求', '趟', 1, 100000, 1], c: ['單趟總時間', '秒', .1, 86400, .1],
    n: ['設備數量', '台', 1, 1000, 1], reserve: ['預留工時', '%', 0, 99, .1],
    dist: ['單程距離', 'm', .01, 100000, .01], speed: ['平均車速', 'm/s', .01, 100, .01],
    load: ['裝卸合計', '秒', 0, 86400, .1], wait: ['每趟等待', '秒', 0, 86400, .1],
    kg: ['搬運物重量', 'kg', .01, 100000, .01], reach: ['所需臂展', 'mm', 1, 50000, 1],
    cost: ['總投資', '元', 1, 1e12, 1], save: ['每月淨節省', '元', -1e10, 1e10, 1]
  }
  const sources = ['客戶給', '會議說', '你提供', '試算採用', '圖面量測', '實測', '待核對']
  const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k)
  function valid(k,x) {
    if (!own(fields,k) || !Number.isFinite(x)) return false
    const [,,lo,hi,step] = fields[k]
    return x >= lo && x <= hi && (step !== 1 || Number.isInteger(x))
  }
  const clone = obj => JSON.parse(JSON.stringify(obj))
  const fmt = (x,d=2) => x == null ? '—' : Number(x.toFixed(d)).toLocaleString('zh-TW',{maximumFractionDigits:d})
  const floor1 = x => Math.floor(x*10 + 1e-8)/10
  const duration = s => {
    const whole = Math.round(s*100)/100, m = Math.floor(whole/60), r = whole - m*60
    return [m && fmt(m)+' 分鐘', (r || !m) && fmt(r)+' 秒'].filter(Boolean).join(' ')
  }
  function blank(){
    return {kind:'', v:{},src:{},customer:{},route:'原路線',blocked:false,plan:null}
  }
  function calculate(s) {
    const v=s.v, n=v.n || 1, q=v.q, cap=3600*(1-(v.reserve||0)/100)
    const derived = s.kind!==kinds[1] && v.dist && v.speed && v.load!=null
    const c=v.c ?? (derived ? 2*v.dist/v.speed+v.load+(v.wait||0) : null)
    const total=q&&c ? q*c : null
    const per=c ? Math.floor(cap/c+1e-9) : null
    const use=total ? total/(3600*n)*100 : null
    return {q,n,c,cap,per,use,total,estimated:!v.c && !!derived,
      max:per==null?null:per*n, limit:q?cap/Math.ceil(q/n):null,
      delta:total==null?null:cap*n-total, min:total&&per?Math.ceil(q/per):null,
      payback:v.cost&&v.save>0?v.cost/v.save:null}
  }
  function unit(s){return s.kind===kinds[1]?'次':'趟'}
  function label(s,k){
    const field=fields[k]
    if(k==='q')return [field[0],unit(s)]
    if(k==='c' && s.kind===kinds[1])return ['單次節拍','秒']
    return field
  }
  function patch(base, values, source='你提供', changes={}) {
    const s=clone(base)
    function remove(k){delete s.v[k];delete s.src[k]}
    if(changes.kind && kinds.includes(changes.kind) && changes.kind!==s.kind) {
      if(s.kind) {
        for(const k of ['c','dist','speed','load','wait','reach'])remove(k)
        s.plan=null;s.route='原路線';s.blocked=false
      }
      s.kind=changes.kind
    }
    if(changes.invalidate||changes.route && changes.route!==base.route){
      remove('c');remove('dist')
    }
    if(changes.route)s.route=changes.route
    if(changes.blocked!=null)s.blocked=changes.blocked
    if(own(changes,'plan'))s.plan=changes.plan
    for(const [k,x] of Object.entries(values)) {
      if(!own(fields,k))continue
      if(x===null){remove(k);continue}
      if(!valid(k,x))throw new Error(label(s,k)[0]+' 的數值超出範圍')
      if(['dist','speed','load','wait'].includes(k) && x!==base.v[k] && !own(values,'c'))remove('c')
      const src=typeof source==='string'?source:source[k]
      s.v[k]=x;s.src[k]=sources.includes(src)?src:'你提供'
      if(src==='客戶給')s.customer[k]=x
    }
    return s
  }
  function normalize(text) {
    const nums='零一二三四五六七八九'
    return String(text).normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g,'$1')
      .replace(/兩/g,'二').replace(/[零一二三四五六七八九十百]+(?=\s*(?:趟|次|件|台|臺|秒|分鐘|公斤|公尺|米|萬元|萬|%))/g,word=>{
        let value=0,v=0
        for(const ch of word) {
          if(ch==='十'||ch==='百'){value+=(v||1)*(ch==='百'?100:10);v=0}
          else v=v*10+nums.indexOf(ch)
        }
        return String(v+value)
      }).replaceAll('臺','台').toLowerCase()
      .replace(/(\d+)\s*分(?:鐘)?\s*(\d+(?:\.\d+)?)\s*秒/g,(_,m,s)=>String(+m*60 + +s)+'秒')
      .replace(/(\d+)\s*分半/g,(_,m)=>String(+m*60+30)+'秒')
      .replace(/(\d+)台(?:自走車|車子|車)/g,'$1台車')
  }
  function origin(t) {
    if(/客戶|客人|業主/.test(t))return '客戶給'
    if(/會議|開會|會上/.test(t))return '會議說'
    if(/實測|量到|測得|試跑/.test(t))return '實測'
    return '你提供'
  }
  function classify(t){
    if(/移動式手臂|機械臂上車|複合機器人|車載手臂|手臂上自走車|mobile manipulator|手臂.{0,5}(裝在|搭配|裝上).*車|自走車.{0,4}(裝|加|搭載|帶).*手臂/.test(t))return kinds[2]
    const arm=/手臂|機械臂|夾爪|臂展|抓取/.test(t),drive=/自走車|搬運車|amr|agv|車速|\d+\s*台車|單程|送貨/.test(t)
    if(arm&&drive)return ''
    if(arm)return kinds[1]
    if(drive)return kinds[0]
    return ''
  }
  function parse(message,base,pending) {
    const t=normalize(message), values={},src={},errors=[]
    const detected=classify(t)
    const kind=base.kind===kinds[2]&&detected&&!/改用|類型|改成|應用|換成|^自走車$|^固定手臂$/.test(t)?base.kind:
      (base.kind&&detected&&detected!==base.kind&&!/改用|類型|改成|換成|應用|^自走車$|^固定手臂$|^移動式手臂$/.test(t)?'':detected)
    const money=/(?:投資|預算|設備費|總價|造價|成本|淨省|淨節省|月省|每月省|節省|月效益|回收|roi)/
    const repeating=/(每天|每日|每班|每週|一天|每月|一班|\/天|\/日|每分鐘|每分(?!鐘)).{0,10}\d+\s*(趟|件|次)|\d+\s*(趟|件|次)\s*\/(天|日|班|分鐘|分)/
    if(repeating.test(t))errors.push('請換成每小時的需求量，例如「每小時 20 趟」。')
    const put=(k,x,part=t)=>{
      if(!valid(k,x))errors.push(label(base,k)[0]+' 需在 '+fields[k][2]+' 至 '+fields[k][3]+' '+label(base,k)[1]+' 之間'+(fields[k][4]===1?'，請填整數。':'。'))
      else if(own(values,k)&&values[k]!==x)errors.push('一次收到兩個不同的'+label(base,k)[0]+'，請指定要用哪一個。')
      else{values[k]=x;src[k]=origin(part)}
    }
    let owner=''
    for(const part of t.split(/[,。;！!?\n]/)){
      if(!part.trim())continue
      if(/客戶|會議|開會|業主|實測|試跑|量到|客人/.test(part))owner=''
      let context=part+' '+owner
      if(origin(part)!=='你提供')owner=part.match(/客戶|會議|開會|業主|實測|試跑|量到|客人/)?.[0]||''
      if(/(?:\d|[零一二三四五六七八九十])\s*[-~至到]\s*\d+\s*(?:趟|台|秒|次|公斤|公尺|m\b)/.test(part)){
        errors.push('收到一段範圍。先選一個數值試算，另一端可以再用「如果」比較。');continue
      }
      const tokens=part.matchAll(/(-?\d+(?:\.\d+)?)\s*(公里\/小時|公里每小時|km\/h|m\/s|公尺\/秒|米\/秒|公尺每秒|毫米|公釐|mm|公斤|kg|公尺|分鐘|萬元|萬|元|趟|台|件|次|秒|米|m\b|%)/g)
      let last=0
      for(const m of tokens){
        let x=Number(m[1]);const u=m[2], lead=part.slice(last,m.index), rest=part.slice(m.index+m[0].length)
        last=m.index+m[0].length
        if(u==='趟'||u==='次'||u==='件'){
          if(x===1&&!/每小時|每時|尖峰/.test(lead)&&/來回|實測|秒|分鐘|含裝卸|試跑|一趟|總共/.test(part))continue
          if((x===1 && !/每小時|每時|時需|尖峰/.test(lead) && /(?:含|需|花|要|來回|往返|時間|約|大約|共|合計|只要|\s)*\d+(\.\d+)?\s*(?:秒|分鐘)/.test(rest)) || (x===1&&/速度|時間|裝卸/.test(rest)))continue
          put('q',x,context)
        } else if(u==='台')put('n',x,/夠|可以嗎|行嗎/.test(rest)?part:context)
        else if(u==='秒'||u==='分鐘'){
          if(u==='分鐘')x*=60
          if(u==='秒'&&/每\s*$/.test(lead)&&/^\s*\d+\s*(米|公尺)/.test(rest))continue
          if(/每$/.test(lead)&&u==='分鐘')continue
          const k=/等待|排隊|停等/.test(lead)&&!/含|總共/.test(lead)?'wait'
            : /裝卸|上下料|取放|上料|下料/.test(lead)&&!/含|來回|往返|整趟|全程|包含/.test(lead)?'load':'c'
          put(k,x,context)
        } else if(/m\/s|公尺\/秒|米\/秒|公尺每秒|公里|km\/h/.test(u)||/每秒/.test(lead))put('speed',/公里|km\/h/.test(u)?x/3.6:x,context)
        else if(/公斤|kg/.test(u))put('kg',x,context)
        else if(/mm|毫米|公釐/.test(u)||/臂展|半徑/.test(lead))put('reach',/mm|毫米|公釐/.test(u)?x:x*1000,context)
        else if(/萬|元/.test(u)){
          const k=/省|月效益|節省/.test(lead)?'save':/投資|預算|設備|總價|成本|造價/.test(lead)?'cost':pending
          if(k==='cost'||k==='save')put(k,x*(u.startsWith('萬')?10000:1),context)
          else errors.push('請註明這筆金額是總投資還是每月淨節省。')
        } else if(u==='%'){
          if(/預留|緩衝|保留|餘裕/.test(lead))put('reserve',x,context)
          else if(/利用率|使用率/.test(lead))put('reserve',100-x,context)
          else errors.push('請說明百分比的用途，例如「預留 15%」。')
        } else if(/公尺|米|^m$/.test(u))put('dist',x/(/來回|往返/.test(lead)?2:1),context)
      }
    }
    if(pending && own(fields,pending)&&/^\s*-?\d+(\.\d+)?\s*$/.test(t))put(pending,Number(t))
    if(/速度|車速/.test(t)&&/減半|一半/.test(t)){
      if(base.v.speed)put('speed',base.v.speed/2)
      else errors.push('還不知道原車速。請先提供車速、單程距離和裝卸時間，才能單獨比較減速的影響。')
    }
    if(/趟數|需求/.test(t)&&/加倍|翻倍/.test(t)&&base.v.q)put('q',base.v.q*2)
    const trial=(!!base.kind && /(?:台|趟|次|秒|分鐘).{0,5}(?:夠嗎|夠不夠|行嗎|可以嗎|可行嗎)/.test(t)&&!/確認|確定|客戶|訂單|實測/.test(t)) || /如果|若|假如|假設|試算|試試|比較|換成.*呢|改成.*呢|情境|what if|的話|假定/.test(t)||
      (/呢/.test(t)&&Object.keys(values).length>0&&!/確認|確定|客戶說/.test(t))
    const direct=/確定|客戶|改成|改為|改到|改回|更新|修改|換成|會議|實測|試跑/.test(t)&&!trial
    const block=/(?:中央|中間|中間那條|中線|走道|通道).{0,7}(?:封|不通|不能|別走|禁止|不可|無法|擋|阻)|封閉中央|避開中間|避開中央/.test(t)
    const route=/上側|上方|上面|北側/.test(t)?'上側通道':/下側|下方|下面|南側/.test(t)?'下側通道':/恢復中|走中央|走中間/.test(t)?'中央通道':null
    const tool=/3d|碰撞|模擬影片|立體/.test(t)?'check'
      :block||(!route&&/路線圖|平面圖|看圖|改道|動線|佈局|2d|走道|繞路|調整路線/.test(t))?'layout'
      :money.test(t)?'finance':/列印|報告|摘要|匯出|方案總結/.test(t)?'report'
      :/看資料|查看需求|編輯資料|事實與假設/.test(t)?'data':''
    const intent=/上一步|撤銷|還原上一步|復原/.test(t)?'undo':/重做|下一步/.test(t)?'redo'
      :/保留原案|不套用|取消試算|回到原案|回原案|不要套用|取消情境/.test(t)?'discard'
      :/^(請|先|好[, ]*|就)?(採用|套用|確定用|使用這個|用這個|接受試算|改用這個)/.test(t)&&!Object.keys(values).length?'apply':''
    return {values,src,kind,errors:[...new Set(errors)],trial,direct,block,route,tool,intent}
  }

  // Rank only unanswered questions relevant to the active decision.
  function question(s,goal='capacity',skip=''){
    const a=calculate(s), v=s.v, arm=s.kind===kinds[1], options=[]
    const add=(k,impact,effort,text,why)=>{
      if(k!==skip && v[k]==null)options.push({key:k,score:impact/effort,text,why})
    }
    if(goal==='finance'){
      add('cost',10,1,'這套方案的總投資是多少元？','這會決定回收所需的本金。')
      add('save',10,1.2,'扣掉維護及電費，每月淨節省多少元？','淨節省決定多久能回收。')
    }else{
      if(!s.kind)add('kind',12,1,'你想處理固定工站的取放、跨區搬運，還是兩者都有？','設備類型會改變後續的估算方式。')
      add('q',9,1,arm?'尖峰每小時需要完成幾次取放？':'尖峰每小時需要完成幾趟？','先知道需求，才能反推可用時間。')
      if(!a.c){
        const partial=v.dist||v.speed||v.load!=null
        add('c',10,partial?3:1.4,arm?'完成一次取放實測需要幾秒？':'含裝卸、等待和回程，一趟實測幾秒？','完整實測時間可直接用來估算設備數量。')
        if(!arm&&s.kind){
          add('dist',6,1.3,'單程大約幾公尺？也可以在圖上標定比例。','單程長度會決定來回移動耗時。')
          add('speed',6,1.4,'車速平均每秒幾公尺？','用平均速度估算移動時間。')
          add('load',6,1.5,'每趟裝卸合計需要幾秒？','停站時間也會占用工時。')
        }
      }
      if(arm||s.kind===kinds[2]){
        add('kg',7,1,'單件工件有幾公斤？','夾具與工件的合計重量會影響選型。')
        add('reach',6,1,'最遠取放點離手臂底座幾毫米？','先確認工作半徑的需求。')
      }
    }
    return options.sort((a,b)=>b.score-a.score)[0]||null
  }
  function describe(s,goal='capacity'){
    const a=calculate(s), v=s.v, u=unit(s), arm=s.kind===kinds[1], subject=v.n?fmt(a.n)+' 台':'以單台估算'
    if(goal==='finance'){
      if(v.save!=null&&v.save<=0)return ['目前無法回收投資。','每月淨節省必須大於零。']
      if(a.payback)return ['靜態回收期約 '+fmt(a.payback,1)+' 個月。','總投資 '+fmt(v.cost)+' 元，每月淨節省 '+fmt(v.save)+' 元。未計折現與殘值。']
      return ['回收期按總投資除以每月淨節省估算。','兩筆金額都能直接在對話補上。']
    }
    if(!s.kind&&a.q&&!a.c)return ['以 '+a.n+' 台先估，每次最多約 '+fmt(floor1(a.limit))+' 秒。','要判斷這個節拍是否可行，還需要知道工作內容。']
    if(!s.kind)return ['先確認要自動化的動作。',v.q?'已記下每小時 '+fmt(v.q)+' '+u+' 的需求。':'可以用一句話描述物件怎麼移動。']
    if(!a.q&&!a.c)return [arm?'先從取放任務開始。':'先從搬運需求開始。',arm?'我會用節拍估算產能，另外記錄負載和臂展。':'只知道趟數也能先算出每趟的時間上限。']
    if(!a.q)return ['按目前工時，'+subject+'每小時最多完成 '+a.max+' '+u+'。','每'+u+'需 '+fmt(a.c)+' 秒，待補尖峰需求。']
    if(!a.c)return [subject+'，每'+u+'最多約 '+fmt(floor1(a.limit),1)+' 秒。',arm?'包含取放與回位，尚待實測。':'這個上限含裝卸、等待及回程。']
    const lead=(a.n===1?(arm?'一台手臂':'一台車'):a.n+' 台')
    let title=lead+'可負擔平均需求，合計剩 '+duration(a.delta)+'。'
    if(!a.per)title='單'+u+'超過可用工時，請檢查節拍。'
    else if(a.q>a.max)title=lead+'來不及，'+(a.delta<0?'每小時差 '+duration(-a.delta):'每小時少 '+(a.q-a.max)+' '+u)+'。'
    else if(Math.abs(a.delta)<1e-6)title=lead+'剛好滿載，沒有額外緩衝。'
    else if(a.n===1)title='一台車夠用，每小時還有 '+duration(a.delta)+'餘裕。'
    if(arm)title=title.replace('一台車','一台手臂')
    if(a.estimated && !v.wait && a.q<=a.max && a.delta/a.n/a.q<10)title='每'+u+'只剩 '+fmt(Math.max(0,a.limit-a.c),1)+' 秒可等待，超過就會趕不上。'
    const need=a.min&&a.min>a.n?'按整'+u+'計算至少需 '+a.min+' 台，或將每'+u+'縮到約 '+fmt(floor1(a.limit))+' 秒內。':
      '每小時最多 '+fmt(a.max)+' '+u+'，若訂單集中仍可能排隊。'
    return [title,(a.estimated?'依距離推算，':'')+fmt(a.q)+' '+u+'共需 '+duration(a.total)+'。'+need]
  }
  function facts(s){
    const a=calculate(s)
    const list=Object.keys(fields).filter(k=>s.v[k]!=null).map(k=>[label(s,k)[0],fmt(s.v[k])+' '+label(s,k)[1],s.src[k]])
    if(!s.v.n)list.push(['比較基準','1 台','假設'])
    if(a.estimated)list.push(['往返時間',fmt(a.c)+' 秒','依距離推算'])
    if(!s.v.reserve)list.push(['預留工時','未另留工時','假設'])
    if(a.estimated&&s.v.wait==null)list.push(['額外等待','未另計','假設'])
    if(a.estimated)list.push(['往返路線','同距離、同平均速度','假設'])
    for(const [k,x] of Object.entries(s.customer))if(s.v[k]!==x)list.push(['原始'+label(s,k)[0],fmt(x)+' '+label(s,k)[1],'客戶給'])
    return list
  }
  function accept(t){
    const s=clone(t.trial)
    for(const k of Object.keys(s.v))if(s.v[k]!==t.s.v[k])s.src[k]='試算採用';else s.src[k]=t.s.src[k]
    s.customer=clone(t.s.customer)
    return s
  }
  function makeTurn(s,msg,extras={}){
    const t={s,msg,trial:null,tool:'',note:'',goal:'capacity',...extras}
    const current=t.trial||s
    const [lead,detail]=describe(current,t.goal)
    t.lead=extras.lead??lead;t.detail=extras.detail??detail
    t.ask=own(extras,'ask')?extras.ask:question(current,t.goal,t.skip)
    return t
  }
  function respond(prev,msg,forced=null) {
    const base=prev?.s||blank(), open=prev?.trial, state=open||base
    const p=forced||parse(msg,state,prev?.ask?.key)
    if(['undo','redo'].includes(p.intent))return {command:p.intent}
    if(p.intent==='discard')return makeTurn(base,msg,{note:open?'已結束試算，草稿沒有變動。':'目前沒有進行中的試算。'})
    if(p.intent==='apply')return open ? makeTurn(accept(prev),msg,{note:'已套用到草稿，原始客戶資料保留。',goal:prev.goal}) : makeTurn(base,msg,{note:'目前沒有可套用的試算。'})
    const follow=prev?.goal==='finance'&&prev.ask && !(p.route||p.block||p.tool)&&Object.keys(p.values).every(k=>['save','cost'].includes(k))
    const goal=p.tool==='finance'||follow?'finance':'capacity'
    const hold=(lead,detail,extras={})=>makeTurn(base,msg,{lead,detail,trial:open||null,ask:null,goal,...extras})
    if(p.errors.length)return hold('需要釐清一個數值。',p.errors[0],{ask:prev?.ask})
    if(p.tool==='check')return hold('目前沒有通過驗證的 3D 版本。','路線圖只供規劃。節拍、碰撞和動作都需經過工程驗證，這版不開放播放。')
    if(p.tool==='data'||p.tool==='report')return {command:p.tool}
    if(p.route==='中央通道'&&state.blocked&&!/開放|解封|解除/.test(msg))return hold('中央走道仍標記為封閉。','確認現場已開放後，可說「中央已解封，走中央」。',{tool:'layout'})
    let isTrial=!!(p.trial || (open&&!p.direct))
    const start=isTrial?state:base
    const changes={kind:p.kind}
    const central=p.route==='中央通道'
    if(p.block||p.route)Object.assign(changes,{route:p.route||'繞行待選',blocked:central?false:!!(start.blocked||p.block)})
    const provided=Object.keys(p.values)
    if(!p.kind&&!provided.length&&!p.route&&!p.block&&!p.tool&&!p.trial&&!/多少|幾台|夠|能不能|資料|需求|工時|設備|產能|怎麼|速度|下一|不足|上限|試算|跳過|不知|不清楚|不確定|不知道|略過|條件/.test(msg)){
      return hold('這句我還無法判定要改哪個條件。','我會保留原文。可以說「每小時 30 趟」或「如果改用兩台呢？」。',{ask:prev?.ask})
    }
    if(p.trial&&!provided.length&&!p.kind&&!p.tool&&!p.route&&!/試算|比較|調整|滑桿/.test(msg)){
      return hold('這個變化目前無法直接試算。','請指定要比較的趟數、台數或時間。草稿不會變動。')
    }
    const next=patch(start,p.values,isTrial?'試算採用':p.src,changes)
    if(isTrial)for(const k of provided)next.src[k]='情境假設'
    if(p.route||p.block)next.plan=next.plan?.image?clone(next.plan):null
    let note=''
    if(p.route)note='動線改走'+p.route+'。'
    else if(p.direct&&provided.length)note='已更新'+provided.map(k=>label(next,k)[0]).join('、')+'。'
    if(start.v.c&&!next.v.c)note+='先前的實測時間已停用。'
    const extras={trial:isTrial?next:null,goal,note,tool:isTrial?'scenario':'',skip:/跳過|不知|不清楚|不確定|略過/.test(msg)?prev?.ask?.key:''}
    if(p.tool==='layout'){
      Object.assign(extras,{tool:'layout',lead:p.block?'中央走道已排除，先選繞行方向。':'可以在圖上調整動線。',detail:p.block?'原路線的工時暫停沿用。可點選上側或下側，也能直接回覆。':'拖曳站點與路徑點，或上傳平面圖標定比例。',ask:null,note:''})
    }else if(p.route)extras.tool='map'
    else if(goal==='finance')extras.tool=isTrial?'scenario':'finance'
    if(!isTrial&&p.kind&&start.kind&&start.kind!==p.kind)extras.note='類型已改為'+p.kind+'，舊動線和節拍已移除。'
    return makeTurn(isTrial?base:next,msg,extras)
  }
  const examples=[
    ['A 倉至 B 線搬運','客戶要從 A 倉送到 B 線，每小時 20 趟。會議說來回含裝卸一趟 150 秒，一台自走車夠嗎？'],
    ['機台上下料','固定手臂每小時取放 120 次，工件重 4 公斤，一次 25 秒，夠用嗎？'],
    ['巡迴補料','移動式手臂每小時需搬運 15 趟，單程 60 公尺，車速 1.2 m/s，裝卸合計 45 秒。']
  ]
  function example(i){
    const t=respond(null,examples[i][1])
    t.note='';if(i===0){t.tool='sketch';t.s.route='中央通道';t.note='';t.s.src.n='你提供'}
    return t
  }
  function newCase(title='',seed=-1) {
    return {id:root.crypto.randomUUID(),title:title||examples[seed]?.[0]||'新設計',example:seed>=0,
      turns:seed<0?[]:[example(seed)],cursor:seed<0?-1:0,images:{}}
  }
  function push(project,t){
    project.turns=project.turns.slice(0,project.cursor+1)
    project.turns.push(t);project.cursor=project.turns.length-1
    if(project.title==='新設計')project.title=t.msg.slice(0,20)
  }
  const api={kinds,fields,sources,clone,valid,fmt,duration,unit,label,blank,calculate,parse,patch,question,describe,facts,accept,makeTurn,respond,examples,example,newCase,push}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.Freeform=api
})(globalThis)
