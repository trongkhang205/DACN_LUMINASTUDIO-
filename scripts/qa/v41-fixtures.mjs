import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import puppeteer from 'puppeteer'

// Only the aggregate fingerprint is public. No model receives this input during G00.
const dir=path.resolve('backups/v41-holdout')
assert.equal(fs.realpathSync.native(dir),dir)
const rows=fs.readFileSync(path.join(dir,'private.psv'),'utf8').trim().split(/\r?\n/).map(r=>r.split('|'))
assert.equal(rows.length,40)
assert.ok(rows.every(row=>row.length===5 && row.every(t=>t.trim())))
const known=['docs/qa/v40/g06/fixtures.json',...['','dialogue-data/'].flatMap(d=>['train','valid'].map(k=>'backups/v4/'+d+k+'.jsonl'))].map(f=>fs.readFileSync(f,'utf8').normalize('NFC')).join('\n')
const input=[], key=[], pages=[]
const digest=createHash('sha256')
function write(name,bytes){
  digest.update(name).update(bytes)
  fs.writeFileSync(path.join(dir,name),bytes)
}
const browser=await puppeteer.launch({headless:true,args:['--disable-gpu']})
try {
  const page=await browser.newPage()
  await page.setViewport({width:840,height:1200})
  for(const [col,lang] of ['en','zh-CN','ja','ko'].entries()){
    const lines=rows.map(r=>r[col].normalize('NFC'))
    assert.equal(new Set(lines).size,40)
    for(const [i,text] of lines.entries()){
      assert.ok(!known.includes(text) && !known.includes(rows[i][4]),'overlap at '+lang+i)
      const id=lang+'-'+i
      input.push({id,lang,text,group:Math.floor(i/8),story:i%2?'B':'A',chapter:i%4<2?1:2})
      key.push({id,vi:rows[i][4]})
    }
    for(let i=0;i<8;i++){
      const type=['silent','dense','difficult','regular'][i%4]
      const indices=Array.from({length:[0,7,3,4][i%4]},(_,j)=>(i>=4?1:0)+2*((i%4*6+j)%20))
      const name=lang+'-'+i+'.png'
      await page.setContent('<html lang="'+lang+'"><body style="margin:0"></body></html>')
      const boxes=await page.evaluate(({texts,type,font})=>{
        for(let k=0;k<3;k++){
          const panel=document.createElement('div')
          panel.style.cssText='position:absolute;left:12px;width:806px;height:364px;border:5px solid;top:'+(12+k*396)+'px;background:radial-gradient(circle at '+(30+20*k)+'% 60%,#ccc 10%,#333 10% 14%,transparent 14%),repeating-linear-gradient(55deg,#eee 0 4px,#ccc 5px 6px)'
          document.body.append(panel)
        }
        return texts.map((text,j)=>{
          const el=document.createElement('div')
          el.style.cssText='position:absolute;border:3px solid;border-radius:44px;text-align:center;padding:18px;width:315px;left:'+(38+j%2*396)+'px;top:'+(36+Math.min(2,Math.floor(j/2))*396+(j===6?174:0))+'px;background:white;font:24px "'+font+'",sans-serif'
          if(type==='difficult') el.style.cssText+=';transform:rotate(-9deg);font-size:16px;color:#888'
          el.textContent=text
          document.body.append(el)
          const {x,y,width,height}=el.getBoundingClientRect()
          return {x,y,width,height}
        })
      },{texts:indices.map(k=>lines[k]),type,font:['Arial','Microsoft YaHei','Yu Gothic','Malgun Gothic'][col]})
      assert.ok(boxes.every(b=>b.x>=0 && b.y>=0 && b.y+b.height<1200 && b.x+b.width<840))
      pages.push({name,type,boxes,ids:indices.map(k=>lang+'-'+k)})
      write(name,await page.screenshot())
    }
  }
} finally {await browser.close()}
for(const [file,data] of Object.entries({input,key,pages})) write(file+'.json',JSON.stringify(data))
console.log(input.length,pages.length,digest.digest('hex'))
