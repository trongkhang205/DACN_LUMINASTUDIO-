import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import {paragraphs,pages,directions,compareBackground} from './v40-translation-fixtures.mjs'

export async function measureTranslation({call,run,model}){
  const rows={model,paragraphs:[],bubbles:[],directions:[],pages:[]}
  const save=()=>fs.writeFileSync(path.join(run,'translation.json'),JSON.stringify(rows,null,2))
  async function translate(lines,source_lang,target_lang,out){
    const input=lines.map(({id,source,speaker})=>({id,originalText:source,speaker}))
    const {pages_bubbles:[result]}=await call(8099,'/api/v1/translate-batch',{pages_bubbles:[input],source_lang,target_lang})
    for(const b of result)out.push({id:b.id,sourceLang:lines.find(r=>r.id===b.id)?.sourceLang,targetLang:target_lang,text:b.translatedText,speaker:b.speaker,provider:b.provider})
    save()
    console.log(source_lang,target_lang,result.length)
  }
  for(const lang of new Set(paragraphs.map(p=>p.sourceLang))){
    await translate(paragraphs.filter(p=>p.sourceLang===lang),lang,'vi',rows.paragraphs)
  }
  for(const p of pages){
    const bytes=fs.readFileSync(path.join('backups/v40-translation-fixtures',p.id+'.png'))
    const form=new FormData()
    form.set('file',new Blob([bytes],{type:'image/png'}),p.id+'.png')
    form.set('source_lang',p.sourceLang)
    form.set('target_lang','vi')
    const page={id:p.id}
    try{
      const r=await call(8099,'/api/v1/pipeline/process-page',form)
      page.status=r.status
      page.timings=r.timings
      const remaining=new Set(p.bubbles)
      for(const b of r.bubbles??[]){
        const {x,y,width:w,height:h}=b
        const ref=[...remaining].find(({box:[u,v,a,d]})=>x+w/2>=u && x+w/2<=u+a && y+h/2>=v && y+h/2<=v+d)
        remaining.delete(ref)
        rows.bubbles.push({id:ref?.id??p.id+'-extra-'+b.id,detectorId:b.id,box:[x,y,w,h],sourceLang:p.sourceLang,ocr:b.originalText,text:b.translatedText,speaker:b.speaker,provider:b.provider})
      }
      if(r.inpainted_image_base64){
        const bg=Buffer.from(r.inpainted_image_base64.split(',').at(-1),'base64')
        const rgb=b=>sharp(b).removeAlpha().raw().toBuffer()
        page.backgroundChanges=compareBackground(await rgb(bytes),await rgb(bg),p.width,p.height,p.bubbles.map(b=>b.box))
      }
      if(r.final_image_base64)fs.writeFileSync(path.join(run,p.id+'.jpg'),Buffer.from(r.final_image_base64.split(',').at(-1),'base64'))
    }catch(e){page.error=e.message.slice(0,120)}
    rows.pages.push(page)
    save()
    console.log(page.id,page.status,page.error??'')
  }
  for(const target of new Set(directions.map(p=>p.targetLang))){
    await translate(directions.filter(p=>p.targetLang===target),'auto',target,rows.directions)
  }
}
