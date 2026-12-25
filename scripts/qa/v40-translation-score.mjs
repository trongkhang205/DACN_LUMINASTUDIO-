import {report} from './v40-translation-fixtures.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
const [id,folder]=process.argv.slice(2)
assert.match(id,/^\d{8}_\d{6}_[a-f0-9]{10}$/)
assert.match(folder,/^gpu-[a-zA-Z0-9]+$/)
const dir=path.resolve('backups',id,folder)
const input=JSON.parse(fs.readFileSync(path.join(dir,'translation.json'),'utf8'))
assert.deepEqual([input.paragraphs.length,input.pages.length,input.directions.length],[40,20,110])
const events=fs.readFileSync(path.join(dir,'gpu.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
assert.ok(events.length)
for(let i=0;i<events.length;i+=2){
  assert.equal(events[i].event,'enter')
  assert.equal(events[i+1].event,'exit')
  assert.equal(events[i+1].ticket,events[i].ticket)
}
console.log('GPU pairs',events.length/2)
const results=await report({...input,pages:input.pages.map(p=>({
  id:p.id,status:p.status!=='SUCCESS'||p.error?'failed':input.bubbles.some(b=>b.id.startsWith(p.id+'-'))?'complete':'no_text'
}))})
for(const lang of ['en','zh-CN','ja','ko']){
  const {pages,comic,text}=results[lang]
  pages.changedPixels=input.pages.filter(p=>p.id.startsWith(lang+'-')).reduce((sum,p)=>{
    assert.ok(p.backgroundChanges)
    return sum.map((n,i)=>n+p.backgroundChanges[i])
  },[0,0])
  console.log(lang,text.exact,comic.detected,comic.cer,comic.missing,comic.extra,comic.exact,pages.changedPixels)
}
console.log('UI exact',results.directions.exact)
fs.writeFileSync(path.join(dir,'scores.json'),JSON.stringify(results,null,2))
