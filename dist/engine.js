/* All engineering arithmetic and edits are deterministic and independent of the DOM. */
(function (root) {
  'use strict'
  const kinds = ['自走車', '固定手臂', '移動式手臂']
  const dailyNames={A:'單箱自走車',B:'雙層料架自走車',C:'牽引車＋料車'}
  const fields = {
    q: ['每小時需求', '趟', 1, 100000, 1], c: ['單趟總時間', '秒', .1, 86400, .1],
    n: ['設備數量', '台', 1, 1000, 1], reserve: ['預留工時', '%', 0, 99, .1],
    dist: ['單程距離', 'm', .01, 100000, .01], speed: ['平均車速', 'm/s', .01, 100, .01],
    load: ['裝卸合計', '秒', 0, 86400, .1], wait: ['每趟等待', '秒', 0, 86400, .1],
    kg: ['搬運物重量', 'kg', .01, 100000, .01], reach: ['所需臂展', 'mm', 1, 50000, 1],
    cost: ['總投資', '元', 1, 1e12, 1], save: ['每月淨節省', '元', -1e10, 1e10, 1]
  }
  const sources = ['客戶給', '會議說', '你提供', '試算採用', '圖面量測', '實測', '影片計時', '依分段計算', '待核對']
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
    const station=s.dailyPlan?.station?Math.floor(3600/s.dailyPlan.station+1e-9):Infinity
    return {q,n,c,cap,per,use,total,estimated:!v.c && !!derived,
      max:per==null?null:Math.min(per*n,station), limit:q?cap/Math.ceil(q/n):null,
      delta:total==null?null:cap*n-total, min:total&&per&&q<=station?Math.ceil(q/per):null,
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
    function remove(k){
      delete s.v[k];delete s.src[k]
      if(s.included&&s.included.includes(k)){
        s.included=s.included.filter(x=>x!==k)
        if(!s.included.length)delete s.included
      }
      if(k==='c'&&s.included){for(const part of s.included)remove(part);delete s.included}
    }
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
    if(s.included && own(values,'c') && values.c!==s.v.c)remove('c')
    for(const [k,x] of Object.entries(values)) {
      if(!own(fields,k))continue
      if(x===null){remove(k);continue}
      if(!valid(k,x))throw new Error(label(s,k)[0]+' 的數值超出範圍')
      if(['dist','speed','load','wait'].includes(k) && x!==base.v[k] && !own(values,'c') && !changes.included?.includes(k))remove('c')
      const src=typeof source==='string'?source:source[k]
      s.v[k]=x;s.src[k]=sources.includes(src)?src:'你提供'
      if(src==='客戶給')s.customer[k]=x
    }
    if(s.v.c && changes.included?.length)s.included=[...new Set([...(s.included||[]),...changes.included])].filter(k=>s.v[k]!=null)
    // The daily brief only describes the selected hourly case. Never retain
    // its provenance once a new trip count, equipment or route replaces it.
    if(s.dailyPlan&&(base.kind!==s.kind||base.route!==s.route||
      ['q','c','n','kg','reserve'].some(k=>s.v[k]!==base.v[k])))delete s.dailyPlan
    return s
  }
  function normalize(text) {
    const nums='零一二三四五六七八九'
    return String(text).normalize('NFKC').replace(/百分之(\d+(?:\.\d+)?)/g,'$1%').replace(/(\d),(?=\d{3}(?!\d))/g,'$1')
      .replace(/兩/g,'二').replace(/[零一二三四五六七八九十百]+(?=\s*(?:趟|次|件|台|臺|秒|分(?:鐘|半)?|公斤|公尺|米|萬元|萬|%))/g,word=>{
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
  // An offset refers to the open scenario unless the speaker explicitly edits the draft.
  const improvement=/反向設計|分析改善|改善空間|優化方案|怎麼(?:辦|做|改|達標|省|優化|改善|縮短)|如何(?:達到|達標|改善|縮短|做到)|不(?:想|要|能|可|打算)?(?:再|多)?(?:買|加|增購|增加|添購)(?:車|設備|台數|\s*\d+\s*台)|(?:只|最多|限|僅)(?:能|想|要|可以)?(?:用|買|有|留|靠|維持)?\s*\d+\s*台|(?:維持|限制在|固定|堅持)(?:現有台數|\s*\d+\s*台)|不加車|不增車|台數不變|要省幾秒|得省幾秒|縮短多少|省下多少|怎樣才|達標方案/
  function offsetSign(lead){
    const s=lead.replace(/\s/g,'')
    if(/(?:增加|多跑|多做|多送|多搬|追加|增添|加上|再添|多|加|增|延長|調高|提高|拉長|提升|上調|多花|多等|\+)(?:了|約|個|大約)?$/.test(s))return 1
    if(/(?:減少|少跑|少做|少送|少搬|少用|少|減|降|降低|下調|調低|縮短|扣掉|省下|省|少等|少花|減掉|－|−)(?:了|約|個|大約)?$/.test(s))return -1
    return 0
  }
  function phrasing(message){
    const raw=normalize(message).replace(/((?:多|少|加|減|增加|減少)\s*)([零一二三四五六七八九十百]+)(?=\s*(?:呢|的話)?[?。!]*$)/,(_,pre,word)=>pre+normalize(word+'趟').slice(0,-1))
    const design=improvement.test(raw)||/不(?:想|要|能|打算)?(?:再|多)*(?:買|加|增購|增加|添購)\s*(?:第\s*)?\d+\s*台/.test(raw)
    // "不想多買一台" constrains the current fleet, it never requests an extra unit.
    const t=raw.replace(/不(?:想|要|能|可|打算)?(?:再|多)*\s*(?:買|加|增購|增加|添購)\s*(?:第\s*)?\d+\s*台(?:車)?/g,'維持現有台數')
      .replace(/(只|最多|僅)(?:能|想|要|可以)?(?:用|買|有|留|靠|維持)?\s*(\d+)\s*台/g,'限定$2台')
      .replace(/(再|原本|原案|需求|趟數|台數|時間|車速|等待|裝卸|預留|每小時|每趟|^)\s*-\s*(?=\d)/g,(all,p)=>p?p+'減':all)
    const speculative=/如果|若|假如|假設|試算|試試|比較|換成.*呢|改成.*呢|情境|what if|的話|假定|先看|能否/.test(t)
    const edit=!/不確定|不確認|尚未確認|還沒確認/.test(t)&&/確定|確認|客戶|業主|改成|改為|改到|改回|更新|修改|換成|會議|實測|試跑|寫入|修正|直接改|調整為|調整到/.test(t)
    return {t,design,speculative,edit}
  }
  function parse(message,base,pending,lastField){
    let {t,design,speculative,edit}=phrasing(message)
    const values={},src={},errors=[],offsets=[]
    const baseValue=k=>k==='c'?calculate(base).c:base.v[k]
    const kindChange=/換成|改用|應用類型|改成/.test(t)
    const maybeElided=t.match(/^(?:那|如果|若|再|又|請|假如|然後|\s)*(多|少|加|減|增加|減少)\s*(\d+(?:\.\d+)?)\s*(?:呢|呢嗎|的話)?[?。!]*$/)
    if(maybeElided){
      const implied=['q','n','c','dist','speed','load','wait'].includes(lastField)?lastField:''
      if(!implied)errors.push('這次想調整哪個條件？請加上單位，例如「再多 2 趟」。')
      else t=maybeElided[1]+maybeElided[2]+label(base,implied)[1]+(speculative?'呢':'')
    }
    if(/(?:不(?:要|用|能|想|必|再)|別)(?:再)?(?:多|少|增|加|減|改)\S{0,3}\s*\d+\s*(?:趟|台|秒|次|件)/.test(t))errors.push('這句含有否定語氣。請告訴我要保留的數值，草稿暫時不變。')
    if(/(?:早班|晚班|夜班|白班|日班|每個班|尖峰時段總共|每個月|每小時以外|一整天|每\s*\d+\s*(?:小時|分鐘)|(?:一|兩|\d+)\s*天).{0,12}\d+\s*(?:趟|件|次)/.test(t)&&!/(?:早班|晚班|夜班|白班|日班)每小時/.test(t))errors.push('請換成每小時的趟數，或先說明這段時間有幾個作業小時。')
    if(/(?:快|慢)(?:了|約)?\s*\d+\s*(?:秒|分鐘|%)/.test(t))errors.push('請說明要調整整趟時間還是車速，例如「每趟縮短 10 秒」。')
    if(/(?:從|由)\s*\d+(?:\.\d+)?\s*(?:趟|件|次|台|秒)?\s*(?:增加|增加到|提高|降低|調整|減少|改|降|拉|變)?(?:為|成|到|至)\s*\d+/.test(t)){
      t=t.replace(/(?:從|由)\s*\d+(?:\.\d+)?\s*(?:趟|件|次|台|秒)?\s*(?:增加|提高|降低|調整|減少|改|降|拉|變)?(?:為|成|到|至)(?=\s*\d+)/g,'改成')
    }
    const update=(k,x,lead,context,percent=false)=>{
      const sign=offsetSign(lead)
      if(!sign){put(k,x,context);return}
      const v=baseValue(k)
      if(v==null || (kindChange&&detected&&detected!==base.kind&&k!=='q')){
        errors.push('還不知道原本的'+label(base,k)[0]+'，請先提供基準值。');return
      }
      if(x<0){errors.push('請用「多」或「少」搭配正數，避免重複正負號。');return}
      const delta=percent?v*x/100:x, result=Math.round((v+sign*delta)*1e9)/1e9
      if(k==='q'&&!Number.isInteger(result)){
        errors.push('計算後是 '+fmt(result)+' '+unit(base)+'。請指定整數需求，這次先不調整。');return
      }
      put(k,result,context)
      offsets.push({key:k,original:v,delta:sign*delta,value:result})
    }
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
    let owner='',pick=null,drop=null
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
          if(x===1&&!offsetSign(lead)&&!/每小時|每時|尖峰/.test(lead)&&/來回|實測|秒|分鐘|含裝卸|試跑|一趟|總共/.test(part))continue
          if(!offsetSign(lead)&&((x===1 && !/每小時|每時|時需|尖峰/.test(lead) && /(?:含|需|花|要|來回|往返|時間|約|大約|共|合計|只要|\s)*\d+(\.\d+)?\s*(?:秒|分鐘)/.test(rest)) || (x===1&&/速度|時間|裝卸/.test(rest))))continue
          update('q',x,lead,context)
        } else if(u==='台')update('n',x,lead,/夠|可以嗎|行嗎/.test(rest)?part:context)
        else if(u==='秒'||u==='分鐘'){
          if(u==='分鐘')x*=60
          if(u==='秒'&&/每\s*$/.test(lead)&&/^\s*\d+\s*(米|公尺)/.test(rest))continue
          if(/每$/.test(lead)&&u==='分鐘')continue
          const k=/等待|排隊|停等|等候|等了|候車|等\s*$/.test(lead)&&!/含|含等待共/.test(lead)?'wait'
            : /裝卸|上下料|取放|上料|下料/.test(lead)&&!/含|來回|往返|整趟|全程|包含/.test(lead)?'load':/^(?:load|wait)$/.test(pending)&&/^\s*(?:大概|約|共|總共|大約|實測|差不多|合計|應該|要|需要|有|是|就|花|了|\s)*$/.test(lead)?pending:'c'
          if(k==='load'&&!/上下料|裝卸|合計|上料.*下料/.test(lead)&&/上料|下料/.test(lead)){
            if(/上料/.test(lead))pick=x
            else drop=x
          }else update(k,x,lead,context)
        } else if(/m\/s|公尺\/秒|米\/秒|公尺每秒|公里|km\/h/.test(u)||/每秒/.test(lead))update('speed',/公里|km\/h/.test(u)?x/3.6:x,lead,context)
        else if(/公斤|kg/.test(u))put('kg',x,context)
        else if(/mm|毫米|公釐/.test(u)||/臂展|半徑/.test(lead))put('reach',/mm|毫米|公釐/.test(u)?x:x*1000,context)
        else if(/萬|元/.test(u)){
          const k=/省|月效益|節省/.test(lead)?'save':/投資|預算|設備|總價|成本|造價/.test(lead)?'cost':pending
          if(k==='cost'||k==='save')put(k,x*(u.startsWith('萬')?10000:1),context)
          else errors.push('請註明這筆金額是總投資還是每月淨節省。')
        } else if(u==='%'){
          if(/預留|緩衝|保留|餘裕/.test(lead))update('reserve',x,lead,context)
          else if(/需求|趟數|訂單|產量/.test(lead)&&offsetSign(lead))update('q',x,lead,context,true)
          else if(/速度|車速/.test(lead)&&offsetSign(lead))update('speed',x,lead,context,true)
          else if(/時間|節拍/.test(lead)&&offsetSign(lead))update('c',x,lead,context,true)
          else if(/利用率|使用率/.test(lead))put('reserve',100-x,context)
          else errors.push('請說明百分比的用途，例如「預留 15%」。')
        } else if(/公尺|米|^m$/.test(u))update('dist',x/(/來回|往返/.test(lead)?2:1),lead,context)
      }
    }
    if(pick!=null||drop!=null){
      if(pick!=null&&drop!=null)put('load',pick+drop)
      else errors.push('請提供上料和下料的合計秒數，或一次給兩個時間。')
    }
    if(pending && own(fields,pending)&&/^\s*-?\d+(\.\d+)?\s*$/.test(t))put(pending,Number(t))
    if(/速度|車速/.test(t)&&/減半|一半/.test(t)){
      if(base.v.speed)put('speed',base.v.speed/2)
      else errors.push('還不知道原車速。請先提供車速、單程距離和裝卸時間，才能單獨比較減速的影響。')
    }
    if(/趟數|需求/.test(t)&&/加倍|翻倍|減半/.test(t)){
      if(base.v.q)update('q',/減半/.test(t)?50:100,/減半/.test(t)?'減':'增',t,true)
      else errors.push('請先提供每小時需求，再調整比例。')
    }
    const trial=design||speculative||(!edit&&offsets.length>0)||(!!base.kind && /(?:台|趟|次|秒|分鐘).{0,5}(?:夠嗎|夠不夠|行嗎|可以嗎|可行嗎)/.test(t)&&!/確認|確定|客戶|訂單|實測/.test(t)) || /如果|若|假如|假設|試算|試試|比較|換成.*呢|改成.*呢|情境|what if|的話|假定/.test(t)||
      (/呢/.test(t)&&Object.keys(values).length>0&&!/確認|確定|客戶說/.test(t))
    const direct=edit&&!trial
    const block=/(?:中央|中間|中間那條|中線|走道|通道).{0,7}(?:封|不通|不能|別走|禁止|不可|無法|擋|阻)|封閉中央|避開中間|避開中央/.test(t)
    const route=/上側|上方|上面|北側/.test(t)?'上側通道':/下側|下方|下面|南側/.test(t)?'下側通道':/恢復中|走中央|走中間/.test(t)?'中央通道':null
    const tool=/3d|碰撞|模擬影片|立體/.test(t)?'check'
      :block||(!route&&/路線圖|平面圖|看圖|改道|動線|佈局|2d|走道|繞路|調整路線/.test(t))?'layout'
      :money.test(t)?'finance':/列印|報告|摘要|匯出|方案總結/.test(t)?'report'
      :/看資料|查看需求|編輯資料|事實與假設/.test(t)?'data':''
    const intent=/上一步|撤銷|還原上一步|復原/.test(t)?'undo':/重做|下一步/.test(t)?'redo'
      :/保留原案|不套用|取消試算|回到原案|回原案|不要套用|取消情境/.test(t)?'discard'
      :/^(請|先|好[, ]*|就)?(採用|套用|確定用|使用這個|用這個|接受試算|改用這個)/.test(t)&&!Object.keys(values).length?'apply':''
    return {values,src,kind,offsets,design,errors:[...new Set(errors)],trial,direct,block,route,tool,intent}
  }

  // Inverse planning uses the busiest unit's integer trip count. Always round
  // deadlines DOWN, so a displayed threshold can safely be used in a trial.
  function design(s) {
    const a=calculate(s), u=unit(s), v=s.v
    if(!s.kind||!a.q||!a.c)return null
    const target=floor1(a.limit), busy=Math.ceil(a.q/a.n), fits=a.max>=a.q
    const gap=fits?0:Math.ceil((a.c-target)*10-1e-8)/10
    const whole=Math.ceil(a.c-a.limit-1e-9)
    const parts={}
    for(const k of ['load','wait']){
      if(v[k]!=null&&(a.estimated||s.included?.includes(k)))parts[k]=v[k]
    }
    const adjustable=(parts.wait||0)+(parts.load||0)
    const moves=[]
    const add=(id,title,detail,values,kind='')=>{
      if(Object.entries(values).every(([k,x])=>valid(k,x))){
        moves.push({id,title,detail,values,kind})
      }
    }
    const fleet=fmt(a.n)+' 台', mark='每'+u, cycle=fmt(a.c)+' 秒'
    if(!fits){
      const component=['wait','load'].find(k=>parts[k]>=gap)
      const name=component==='wait'?'等待':'裝卸'
      const remain=component?floor1(parts[component]-gap):null
      if(component&&remain>=0){
        const values=a.estimated?{[component]:remain}:{c:target,[component]:remain}
        add('part','只縮短'+name,name+'從 '+fmt(parts[component])+' 秒降到 '+fmt(remain)+' 秒以內，其餘時間相同。',values,component)
      }
      if(!component&&parts.load!=null&&parts.wait!=null&&adjustable>=gap){
        const left=floor1(adjustable-gap)
        add('part','合併改善停站時間','先消除 '+fmt(parts.wait)+' 秒等待，再將裝卸壓到 '+fmt(left)+' 秒以內。',{...(a.estimated?{}:{c:target}),wait:0,load:left},'both')
      }
      add('cycle','維持 '+fleet,mark+'由 '+cycle+'縮至 '+fmt(target)+' 秒以內。這是目標，需重新試跑。',{c:target})
      if(a.min&&a.min>a.n)add('fleet','比較 '+fmt(a.min)+' 台','維持'+mark+' '+cycle+'，每台最多 '+fmt(a.per)+' '+u+'。未計工站互等。',{n:a.min})
      if(a.max>0)add('demand','調整需求','現有 '+fleet+'每小時最多 '+fmt(a.max)+' '+u+'，須先和客戶確認。',{q:a.max})
    }else if(a.min&&a.min<a.n){
      add('fleet','比較 '+fmt(a.min)+' 台','依目前節拍，理論最低需求是 '+fmt(a.min)+' 台。',{n:a.min})
    }
    const balance=fits?Math.max(0,floor1(a.limit-a.c)):0
    let lead=fits?fleet+'可完成每小時 '+fmt(a.q)+' '+u+'，'+(balance?'每'+u+'尚有 '+fmt(balance)+' 秒餘裕。':'已無額外緩衝。')
      :target<fields.c[2]?'目前的可用時間太短，無法設定有效節拍。'
      :'維持 '+fleet+'，每'+u+'要省約 '+fmt(gap)+' 秒。'
    let detail=fits?'工作量最多的設備要跑 '+busy+' '+u+'，每'+u+'上限 '+fmt(target)+' 秒。'
      :'目前'+mark+' '+cycle+'，目標是 '+fmt(target)+' 秒以內。'+(whole>0&&gap!==whole?'若以整秒計，至少省 '+whole+' 秒。':'')
    if(!fits&&parts.load!=null&&parts.wait!=null&&adjustable<gap){
      detail+='裝卸和等待合計只有 '+fmt(adjustable)+' 秒，還需從其他環節找出至少 '+fmt(Math.ceil((gap-adjustable)*10-1e-8)/10)+' 秒。'
    }
    if(moves[0]?.id==='part'){
      const offer=moves[0]
      lead=offer.kind==='both'?'等待和裝卸合計要省 '+fmt(gap)+' 秒。':
        '若只縮短'+(offer.kind==='wait'?'等待':'裝卸')+'，目標是 '+fmt(offer.values[offer.kind])+' 秒以內。'
      detail='維持 '+fleet+'、每小時 '+fmt(a.q)+' '+u+'，每'+u+'要從 '+cycle+'縮到 '+fmt(target)+' 秒。這個目標需在現場試跑確認。'
    }
    if(v.reserve)detail+='已預留 '+fmt(v.reserve)+'% 工時。'
    return {target,whole:Math.max(0,whole),gap,busy,fits,parts,moves,lead,detail,balance}
  }
  function designQuestion(s,skip=[]){
    const d=design(s), a=calculate(s), u=unit(s)
    const skipped=k=>Array.isArray(skip)?skip.includes(k):skip===k
    if(!d){
      if(!s.kind||!a.q||!a.c)return question(s,'capacity',skip)
      return null
    }
    if(d.fits){
      if(a.estimated&&s.v.wait==null&&!skipped('wait')&&d.balance<=10){
        return {key:'wait',text:'每'+u+'還需要等幾秒？',why:'未計入等待。超過 '+fmt(d.balance)+' 秒就可能需要多一台。'}
      }
      return null
    }
    if(d.target<fields.c[2]||d.moves.some(m=>m.id==='part'))return null
    // Ask only about time segments which could, on their own or together,
    // bridge the current gap. Once a sufficient segment is known, stop.
    for(const k of ['load','wait']){
      if(skipped(k)||d.parts[k]!=null)continue
      const name=k==='load'?'上下料':'等待',other=k==='load'?'wait':'load'
      const threshold=Math.ceil((d.gap-(d.parts[other]||0))*10-1e-8)/10
      if(threshold<=0)continue
      return {key:k,text:(a.estimated?'每'+u+'的':fmt(a.c)+' 秒裡，')+name+'合計幾秒？',
        why:a.estimated?'目前尚未計入等待。量到實際等待時間後，才能重算整趟要省的時間。':
        '若'+name+'少於 '+fmt(threshold)+' 秒，即使消除已知停站時間，也得調整其他環節。'}
    }
    return null
  }
  function tryDesign(t,id){
    const current=t.trial||t.s, d=design(current)
    const m=d?.moves.find(x=>x.id===id)
    if(!m)return null
    const included=m.kind?Object.keys(m.values).filter(k=>k!=='c'):[]
    const values={...m.values},sources={}
    if(m.kind&&values.c!=null)for(const k of current.included||[])if(!included.includes(k)){
      values[k]=current.v[k];sources[k]=current.src[k];included.push(k)
    }
    const next=patch(current,values,sources,{included})
    for(const k of Object.keys(m.values))next.src[k]='情境假設'
    return makeTurn(t.s,m.title,{trial:next,tool:'scenario',note:'只試算，尚未修改草稿。'+m.detail})
  }
  function explainOffsets(s,offsets,scope){
    return offsets.map(x=>scope+' · '+label(s,x.key)[0]+' '+fmt(x.original)+(x.delta>=0?' ＋ ':' − ')+fmt(Math.abs(x.delta))+' ＝ '+fmt(x.value)+' '+label(s,x.key)[1]+'。').join(' ')
  }

  // Rank only unanswered questions relevant to the active decision.
  function question(s,goal='capacity',skip=''){
    if(goal==='design')return designQuestion(s,skip)
    const a=calculate(s), v=s.v, arm=s.kind===kinds[1], options=[]
    const add=(k,impact,effort,text,why)=>{
      if(!(Array.isArray(skip)?skip.includes(k):k===skip) && v[k]==null)options.push({key:k,score:impact/effort,text,why})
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
    if(goal==='design'){
      const d=design(s)
      if(d)return [d.lead,d.detail]
    }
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
    if(a.estimated && v.wait==null && a.q<=a.max && a.limit-a.c<10)title='每'+u+'只剩 '+fmt(Math.max(0,floor1(a.limit-a.c)),1)+' 秒可等待，超過就會趕不上。'
    if(s.dailyPlan?.station&&a.q<=a.max){
      const station=s.dailyPlan.station,slots=Math.floor(3600/station+1e-9),free=Math.max(0,3600-a.q*station)
      if(slots<=a.per*a.n){
        const extra=slots-a.q
        const status=free<1e-8?'交接站已滿載，沒有時間緩衝。':extra===0?'交接站剩餘時間不足一趟。':'交接站每小時還能接 '+fmt(extra)+' 趟。'
        return [lead+'可負擔平均需求。'+status,
          '交接站每小時最多 '+fmt(slots)+' 趟，需求 '+fmt(a.q)+' 趟。'+
          '車輛合計還有 '+duration(Math.max(0,a.delta))+'空檔。請另核對尖峰排隊。']
      }
    }
    const need=a.min&&a.min>a.n?'按整'+u+'計算至少需 '+a.min+' 台，或將每'+u+'縮到約 '+fmt(floor1(a.limit))+' 秒內。':
      '每小時最多 '+fmt(a.max)+' '+u+'，若訂單集中仍可能排隊。'
    return [title,(a.estimated?'依距離推算，':'')+fmt(a.q)+' '+u+'共需 '+duration(a.total)+'。'+need]
  }
  function facts(s){
    const a=calculate(s)
    const list=Object.keys(fields).filter(k=>s.v[k]!=null).map(k=>[label(s,k)[0],fmt(s.v[k])+' '+label(s,k)[1],s.src[k]])
    if(s.dailyPlan){
      const d=s.dailyPlan
      list.push(['日搬運方案',d.id+' '+dailyNames[d.id]+' · '+fmt(d.boxes)+' 箱／'+fmt(d.hours)+' 小時','試算採用'],
        ['每趟載量',fmt(d.size)+' 箱','待核對'],['每日趟數',fmt(Math.ceil(d.boxes/d.size))+' 趟','依箱數換算'])
      if(d.station!=null)list.push(['共用站',d.station?fmt(d.station)+' 秒／趟':'無','試算採用'])
      if(d.unit!=null)list.push(['單台估價',fmt(d.unit)+' 元','試算採用'])
      if(d.setup!=null)list.push(['建置費',fmt(d.setup)+' 元','試算採用'])
    }
    if(!s.v.n)list.push(['比較基準','1 台','假設'])
    if(a.estimated)list.push(['往返時間',fmt(a.c)+' 秒','依距離推算'])
    if(s.included?.length)list.push(['已含在總時間內',s.included.map(k=>label(s,k)[0]).join('、'),'分段計時'])
    if(s.v.reserve==null)list.push(['預留工時','未另留工時','假設'])
    if(a.estimated&&s.v.wait==null)list.push(['額外等待','未另計','假設'])
    if(a.estimated)list.push(['往返路線','同距離、同平均速度','假設'])
    for(const [k,x] of Object.entries(s.customer))if(s.v[k]!==x)list.push(['原始'+label(s,k)[0],fmt(x)+' '+label(s,k)[1],'客戶給'])
    return list
  }
  function accept(t){
    const s=clone(t.trial)
    for(const k of Object.keys(s.v))if(s.src[k]==='影片計時')continue;else if(s.v[k]!==t.s.v[k])s.src[k]='試算採用';else s.src[k]=t.s.src[k]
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
    const text=normalize(msg)
    if(/(?:[ab]\s*(?:站|點|區|倉|線)?|機器|設備|站點).{0,9}(?:[左右上下].{0,2}移|移.{0,4}[左右上下]|[往向][左右上下])/.test(text)){
      const move=text.match(/([ab])\s*(?:站|點|區|倉|線)?\s*(?:往|向)?([左右上下])\s*(?:移動|移|挪|平移)?\s*(\d+(?:\.\d+)?)\s*(?:公尺|米|m\b)/)
      return {command:'moveStation',param:move?{station:move[1].toUpperCase(),direction:move[2],meters:+move[3]}:null}
    }
    let p=forced||parse(msg,state,prev?.ask?.key,prev?.lastField)
    const answering=prev?.goal==='design'&&prev.ask&&own(p.values,prev.ask.key)&&!/客戶|業主|草稿|原案|正式/.test(msg)
    const original=/原案|原本的草稿|以草稿/.test(msg)&&!p.intent
    const returnToDraft=!!(open&&(original||p.direct&&!answering))
    if(returnToDraft&&!forced)p=parse(msg,base,prev?.ask?.key,prev?.lastField)
    if(['undo','redo'].includes(p.intent))return {command:p.intent}
    if(p.intent==='discard')return makeTurn(base,msg,{note:open?'已結束試算，草稿沒有變動。':'目前沒有進行中的試算。'})
    if(p.intent==='apply')return open ? makeTurn(accept(prev),msg,{note:'已套用到草稿，原始客戶資料保留。',goal:prev.goal}) : makeTurn(base,msg,{note:'目前沒有可套用的試算。'})
    const follow=prev?.goal==='finance'&&prev.ask && !(p.route||p.block||p.tool)&&Object.keys(p.values).every(k=>['save','cost'].includes(k))
    const designMode=(p.design||prev?.goal==='design'&&!returnToDraft&&!!open)&&!p.route&&!p.block&&!p.tool
    const goal=p.tool==='finance'||follow?'finance':designMode?'design':'capacity'
    const hold=(lead,detail,extras={})=>makeTurn(base,msg,{lead,detail,trial:open||null,ask:null,goal,...extras})
    if(p.errors.length)return hold('需要釐清一個數值。',p.errors[0],{ask:answering?prev.ask:null,lastField:prev?.lastField})
    if(p.tool==='check')return hold('目前沒有通過驗證的現場模型。','輸入「3D 動線模擬」可試算已標定路線的轉彎與等候。現場節拍、碰撞和動作仍需工程驗證。')
    if(p.tool==='data'||p.tool==='report')return {command:p.tool}
    if(p.route==='中央通道'&&state.blocked&&!/開放|解封|解除/.test(msg))return hold('中央走道仍標記為封閉。','確認現場已開放後，可說「中央已解封，走中央」。',{tool:'layout'})
    let isTrial=!!(p.trial || designMode || (open&&!p.direct))
    const start=isTrial&&!returnToDraft?state:base
    const changes={kind:p.kind}
    const central=p.route==='中央通道'
    if(p.block||p.route)Object.assign(changes,{route:p.route||'繞行待選',blocked:central?false:!!(start.blocked||p.block)})
    const provided=Object.keys(p.values)
    if(!p.kind&&!provided.length&&!p.route&&!p.block&&!p.tool&&!p.trial&&!/多少|幾台|夠|能不能|資料|需求|工時|設備|產能|怎麼|速度|下一|不足|上限|試算|跳過|不知|不清楚|不確定|不知道|略過|條件/.test(msg)){
      return hold('這句我還無法判定要改哪個條件。','我會保留原文。可以說「每小時 30 趟」或「如果改用兩台呢？」。',{ask:prev?.ask})
    }
    if(!designMode&&p.trial&&!provided.length&&!p.kind&&!p.tool&&!p.route&&!/試算|比較|調整|滑桿/.test(msg)){
      return hold('這個變化目前無法直接試算。','請指定要比較的趟數、台數或時間。草稿不會變動。')
    }
    const breakdown=provided.filter(k=>k==='load'||k==='wait')
    const editedParts=breakdown.filter(k=>start.included?.includes(k)&&
      (p.offsets?.some(o=>o.key===k)||/調到|縮到|降到|改成|縮短至|改為|變成|縮至|加到/.test(msg)))
    if(editedParts.length&&!own(p.values,'c')&&!p.route&&!p.block){
      const total=Math.round((start.v.c+editedParts.reduce((delta,k)=>delta+p.values[k]-start.v[k],0))*1e6)/1e6
      if(!valid('c',total))return hold('分段調整超出有效範圍。','請確認整趟的秒數。')
      p.values.c=total;p.src.c='依分段計算'
      for(const k of start.included)if(!own(p.values,k)){
        p.values[k]=start.v[k];p.src[k]=start.src[k];breakdown.push(k)
      }
    }
    if(breakdown.length&&(editedParts.length||designMode||/其中|裡面|已含|占了|佔了/.test(msg))&&(start.v.c||p.values.c)&&!provided.some(k=>k==='dist'||k==='speed')&&!p.route&&!p.block){
      const total=p.values.c??start.v.c
      const parts=total===start.v.c?(start.included||[]):[]
      const known=[...new Set([...parts,...breakdown])]
      if(known.reduce((n,k)=>n+(p.values[k]??start.v[k]??0),0)>total+1e-8){
        return hold('分段時間超過整趟時間。','目前整趟是 '+fmt(total)+' 秒，請核對裝卸和等待時間。',{ask:prev?.ask})
      }
      changes.included=breakdown
    }
    const next=patch(start,p.values,isTrial?'試算採用':p.src,changes)
    if(isTrial)for(const k of [...provided,...editedParts.length?['c']:[]])next.src[k]='情境假設'
    if(p.route||p.block)next.plan=next.plan?.image?clone(next.plan):null
    let note=''
    if(p.offsets?.length)note=explainOffsets(next,p.offsets,start===open?'接續試算':isTrial?'從草稿試算':'已更新草稿')
    else if(changes.included)note='分段已包含在 '+fmt(next.v.c)+' 秒內，不重複加總。'
    else if(p.route)note='動線改走'+p.route+'。'
    else if(p.direct&&provided.length)note='已更新'+provided.map(k=>label(next,k)[0]).join('、')+'。'
    if(start.v.c&&!next.v.c)note+='先前的實測時間已停用。'
    const skipped=/跳過|不知|不清楚|不確定|略過|不知道/.test(msg)
    const skip=Array.isArray(prev?.skip)&&prev.goal===goal&&!returnToDraft&&!p.route?prev.skip.filter(k=>!provided.includes(k)):[]
    if(skipped&&prev?.ask)skip.push(prev.ask.key)
    const lastField=provided.length===1?provided[0]:provided.length>1?null:prev?.lastField
    const extras={trial:isTrial?next:null,goal,note,tool:designMode?'design':isTrial?'scenario':'',skip,lastField}
    if(p.tool==='layout'){
      Object.assign(extras,{tool:'layout',lead:p.block?'中央走道已排除，先選繞行方向。':'可以在圖上調整動線。',detail:p.block?'原路線的工時暫停沿用。可點選上側或下側，也能直接回覆。':'拖曳站點與路徑點，或上傳平面圖標定比例。',ask:null,note:''})
    }else if(p.route)extras.tool='map'
    else if(goal==='finance')extras.tool=isTrial?'scenario':'finance'
    if(!isTrial&&p.kind&&start.kind&&start.kind!==p.kind)extras.note='類型已改為'+p.kind+'，舊動線和節拍已移除。'
    return makeTurn(isTrial?base:next,msg,extras)
  }
  // Bring back a frozen scenario as a trial. A branch cannot silently reopen an aisle.
  function recall(t,variant,scope='full'){
    const base=t.s,active=t.trial||base,other=variant.state
    const parts={demand:['q'],fleet:['n','reserve'],finance:['cost','save']}
    let next
    if(scope==='full'){
      if((active.blocked||base.blocked)&&!other.blocked)throw Error('中央走道已封閉。可只帶入需求或設備數量，或先確認解封。')
      next=clone(other)
    }else{
      const fields=parts[scope]
      if(!Array.isArray(fields))throw Error('請選擇要帶入的條件。')
      if(scope!=='finance'&&other.kind!==active.kind)throw Error('設備類型不同，請切換完整方案。')
      const values=Object.fromEntries(fields.filter(k=>other.v[k]!=null).map(k=>[k,other.v[k]]))
      if(!Object.keys(values).length)throw Error('此方案沒有這類數值。')
      next=patch(active,values,'試算採用')
    }
    next.customer=clone(base.customer)
    for(const k of Object.keys(next.v))next.src[k]=next.v[k]===base.v[k]?base.src[k]:'情境假設'
    return makeTurn(base,'帶入方案「'+variant.name+'」',{trial:next,goal:scope==='finance'?'finance':'capacity',tool:'scenario',note:'已放入試算，草稿仍保持原樣。'})
  }

  // Independent, identical units, one optional shared loading station. All times
  // are seconds from the start of the hour. A job cannot straddle a planned stop.
  function queue(s,{first=null,window=600,arrivals=null,station=0,stop=0}={}){
    const {q,n,c,cap}=calculate(s)
    if(!q||!c||q>5000)throw Error('請先提供單趟時間和每小時需求（最多 5,000 筆）。')
    if(!Number.isFinite(station)||station<0||station>c)throw Error('工站占用必須介於零和單趟總時間之間。')
    if(!Number.isFinite(stop)||stop<0||stop>1800)throw Error('同步停機請填 0 到 30 分鐘。')
    if(arrivals!=null){
      if(!Array.isArray(arrivals)||arrivals.length!==q||arrivals.some(x=>!Number.isFinite(x)||x<0||x>=3600))throw Error('請填入 '+q+' 筆到單秒數，每筆需介於 0 到 3,600 秒之間，不包含 3,600。')
      arrivals=[...arrivals].sort((a,b)=>a-b)
    }else{
      if(first!==null&&(!Number.isInteger(first)||first<0||first>q))throw Error('集中到單數需介於 0 和每小時總量之間。')
      if(!Number.isInteger(window)||window<60||window>=3600)throw Error('集中時段需在 1 到 59 分鐘內。')
      arrivals=Array.from({length:q},(_,i)=>first===null?i*3600/q:i<first?i*window/first:window+(i-first)*(3600-window)/(q-first))
    }
    const free=new Array(n).fill(0), waits=[], starts=[]
    let stationFree=0,last=0,completed=0,maxQueue=0,started=0
    for(const [i,at] of arrivals.entries()){
      // Ordered arrivals and identical service durations keep completion
      // times ordered, including a common stop. Reuse the oldest slot.
      const j=i%n
      let begin=Math.max(at,stationFree,free[j])
      if(stop&&begin<1800+stop&&begin+c>1800+1e-7)begin=1800+stop
      starts.push(begin)
      while(started<=i&&starts[started]<=at+1e-7)started++
      maxQueue=Math.max(maxQueue,i+1-started)
      waits.push(begin-at)
      stationFree=begin+station
      last=free[j]=begin+c
      if(last<=cap+1e-7)completed++
    }
    waits.sort((a,b)=>a-b)
    return {completed,pending:q-completed,maxQueue,wait95:waits[Math.ceil(.95*q)-1],last,overrun:Math.max(0,last-cap)}
  }

  // Candidate boundaries for a fixed-camera clip showing one full cycle.
  // Fit a quiet/moving/quiet/moving pattern using mean absolute frame changes.
  // Reject flat or weak signals. These are suggestions, not object recognition.
  function splits(signal){
    const n=signal.length
    if(n<16||n>240||!signal.every(x=>Number.isFinite(x)&&x>=0))return null
    const sum=[0],sq=[0],span=Math.max(2,Math.floor(n*.05))
    // A hard edit or flash can exceed sustained motion by an order of magnitude.
    // Cap isolated spikes for the fit and keep their original locations for timing.
    const cap=[...signal].sort((a,b)=>a-b)[Math.floor(.9*(n-1))]
    for(const raw of signal){
      const x=Math.min(cap,raw)
      sum.push(sum.at(-1)+x);sq.push(sq.at(-1)+x*x)
    }
    const mean=(a,b)=>(sum[b]-sum[a])/(b-a)
    const err=(a,b)=>sq[b]-sq[a]-(sum[b]-sum[a])**2/(b-a)
    const total=err(0,n)
    if(total<1e-6)return null
    let best=total*.72,found=null
    for(let a=span;a<=n-3*span;a++)for(let b=a+span;b<=n-2*span;b++){
      const lo=mean(0,a),hi=mean(a,b)
      if(hi<=lo*1.15+.2)continue
      for(let c=b+span;c<=n-span;c++){
        const x=mean(b,c),y=mean(c,n)
        if(Math.min(hi,y)<=Math.max(lo,x)*1.15+.2)continue
        const cost=err(0,a)+err(a,b)+err(b,c)+err(c,n)
        if(cost<best){
          best=cost
          const onset=i=>(i+(signal[i]>2*cap?1:0))/n
          found=[onset(a),b/n,onset(c)]
        }
      }
    }
    return found
  }
  function videoTurn(t,seconds,duration){
    if(!Array.isArray(seconds)||seconds.length!==5||!Number.isFinite(duration)||seconds.some((x,i)=>!Number.isFinite(x)||x<0||x>duration+.001||(i&&x<=seconds[i-1])))throw Error('請依時間先後標出五個不同的位置。')
    const [start,out,at,back,end]=seconds
    const round=x=>Math.round(x*100)/100
    const c=round(end-start),load=round(out-start+back-at)
    if(!valid('c',c)||!valid('load',load)||load>c)throw Error('片段太短或超出支援的時間。')
    const base=t?.s||blank(),active=t?.trial||base
    if(active.kind===kinds[1])throw Error('影片計時適用於有去程和回程的搬運流程。')
    const next=patch(active,{c,load,wait:null},'影片計時',{included:['load']})
    const note='上料 '+fmt(round(out-start))+' 秒、去程 '+fmt(round(at-out))+' 秒、下料 '+fmt(round(back-at))+' 秒、回程 '+fmt(round(end-back))+' 秒。各段可能包含等待。'
    return makeTurn(base,'影片計時 · 一趟 '+fmt(c)+' 秒',{trial:next,goal:t?.goal==='design'?'design':'capacity',tool:'video',note,video:[...seconds]})
  }

  // Evaluate each saved candidate against the same load & reserve before ranking.
  function rankVariants(active,variants,objective='capacity'){
    const a=calculate(active)
    const score={capacity:x=>-x.max,cost:x=>x.cost,payback:x=>x.payback,units:x=>x.n}
    if(!a.q||!active.kind||!own(score,objective))throw Error('請先確認目前的設備類型與每小時需求。')
    return variants.map(({name,state},index)=>{
      const v=patch(state,{q:a.q,reserve:active.v.reserve??0},'試算採用')
      const calc=calculate(v)
      const metrics={...calc,cost:v.v.cost??null}
      const value=score[objective](metrics)
      const issue=active.kind!==v.kind?'類型不同':active.blocked&&!v.blocked?'走道已封閉':
        v.route==='繞行待選'?'路線待選':!calc.c?'缺單趟時間':calc.max<a.q?'未達需求':
        value==null?(objective==='cost'?'未填總投資':'缺投資或正淨節省'):''
      return {name,index,issue,metrics,value}
    }).sort((a,b)=>Number(!!a.issue)-Number(!!b.issue)||(a.issue?0:a.value-b.value||b.metrics.max-a.metrics.max))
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
  const api={kinds,dailyNames,fields,sources,normalize,clone,valid,fmt,duration,unit,label,blank,calculate,parse,patch,design,tryDesign,recall,rankVariants,queue,splits,videoTurn,question,describe,facts,accept,makeTurn,respond,examples,example,newCase,push}
  if(typeof module==='object'&&module.exports)module.exports=api
  else root.Freeform=api
})(globalThis)
