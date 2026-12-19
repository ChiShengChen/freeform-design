// Recreate the README diagram from recorded model output, with no model call.
const fs=require('node:fs')
const V=require('../dist/vision')
const L=require('../dist/layout')
const P=require('../dist/plan')
const sample=require('../docs/vision-examples.json').plan.result
const s=L.edit(L.create(sample,'synthetic',480,'ai'),{type:'scale',ref:[[40,432],[200,432]],meters:10})
const {rows}=L.solve(s)
const [a,b]=rows
const line=(row,color,dash)=>`<polyline points="${row.points.map(pt=>pt.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="6" stroke-dasharray="${dash}" stroke-linejoin="round"/>`
const icon=k=>{const [x,y]=L.position(s,k);return `<circle cx="${x}" cy="${y}" r="19" fill="#056550" stroke="white" stroke-width="3"/><text x="${x}" y="${y+7}" fill="white" text-anchor="middle" font-weight="bold" font-size="20">${k}</text>`}
const map=V.sample().replace('<svg ','<svg x="0" y="0" ').replace('width="1000" height="600"','width="800" height="480"')
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1060" height="464" viewBox="0 0 1060 464">
  <rect x="1" y="1" width="1058" height="462" rx="22" fill="white" stroke="#dce6e2" stroke-width="2"/>
  <g font-family="Noto Sans CJK TC,Microsoft JhengHei,sans-serif" fill="#17382f">
    <g transform="translate(23,28) scale(.85)">${map}${P.boxes(L.zones(s))}${line(b,'#506da5','12 8')}${line(a,'#07845f','none')}${icon('A')}${icon('B')}</g>
    <text x="735" y="59" font-size="15" letter-spacing="2" fill="#087458">FREEFORM   /   0.8</text>
    <text x="734" y="102" font-size="29" font-weight="bold">繞過中央貨架</text>
    <text x="734" y="134" font-size="17" fill="#526761">AI 標註 · 依 10 m 標尺校正</text>
    <rect x="730" y="163" width="303" height="99" rx="12" fill="#eaf8f1"/>
    ${rows.map((r,i)=>`<g transform="translate(750,${198+i*110})" fill="${i?'#425b89':'#086448'}">
      <path d="M0 -6 h37" stroke="currentColor" color="${i?'#506da5':'#07845f'}" stroke-width="4" stroke-dasharray="${i?'9 4':'none'}"/>
      <text x="51" font-size="20" font-weight="bold">${r.side}通道</text>
      <text x="0" y="44" font-size="32" font-weight="bold">${r.meters} m</text>
      <text x="181" y="43" font-size="16">${r.turns} 個轉折</text></g>`).join('')}
    <path d="M732 377h300" stroke="#dce6e2"/>
    <text x="734" y="411" font-size="18">單程少 ${(b.meters-a.meters).toFixed(2)} 公尺 · 淨寬待核對</text>
  </g></svg>`
fs.writeFileSync(require('node:path').join(__dirname,'../docs/media/freeform-vision.svg'),svg+'\n')
