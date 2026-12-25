import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {pages} from './v40-translation-fixtures.mjs'

const [id,run,candidate]=process.argv.slice(2)
assert.match(id,/^\d{8}_\d{6}_[a-f0-9]{10}$/)
assert.match(run,/^gpu-[a-zA-Z0-9]+$/)
const root=path.resolve('backups',id,run)
const cases=JSON.parse(fs.readFileSync(path.join(root,'translation.json'),'utf8'))
const report={}
assert.match(candidate,/^web-[A-Za-z0-9]+$/)
for(const version of ['web-I6VE0J',candidate]){
  const src=path.resolve('backups',id,version,'src')
  const dir=fs.mkdtempSync(path.join(root,'replay-'))
  const out=path.join(dir,'scan.cjs')
  await build({entryPoints:[path.join(src,'lib/manga-scan-batch-core.ts')],alias:{'@':src},platform:'node',bundle:true,packages:'external',outfile:out})
  const {executeMangaScanBatch}=createRequire(import.meta.url)(out)
  fs.mkdirSync(path.join(dir,'public/demo'),{recursive:true})
  const results=report[version]={}
  const cwd=process.cwd()
  for(const p of pages){
    const file=p.id+'.png'
    fs.copyFileSync(path.resolve('backups/v40-translation-fixtures',file),path.join(dir,'public/demo',file))
    const bubbles=cases.bubbles.filter(b=>b.id.startsWith(p.id+'-')).map(({detectorId:id,box:[x,y,width,height],ocr:originalText,text:translatedText})=>({id,x,y,width,height,originalText,translatedText}))
    const encoded='data:image/jpeg;base64,'+fs.readFileSync(path.join(root,p.id+'.jpg')).toString('base64')
    globalThis.fetch=async()=>Response.json({pages:[{status:'SUCCESS',final_image_base64:encoded,bubbles,
      skipped_reason:bubbles.length?null:'no_dialogue'}]})
    try{
      process.chdir(dir)
      const [r]=(await executeMangaScanBatch({pages:[{pageIdx:0,imageUrl:'/demo/'+file}],sourceLang:p.sourceLang,targetLang:'vi'})).results
      results[p.id]=r.finalUrl?'accepted':r.status??'rejected'
    }finally{process.chdir(cwd)}
  }
  console.log(version,results)
}
fs.writeFileSync(path.join(root,candidate+'-replay.json'),JSON.stringify(report,null,2))
