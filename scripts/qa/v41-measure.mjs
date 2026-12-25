import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer'
import {randomUUID} from 'node:crypto'

export async function measure({base,cwd,qa,group,env}) {
  assert.equal(base,'http://127.0.0.1:3098')
  const [db]=await qa.$queryRaw`SELECT DB_NAME() AS name`
  assert.equal(db.name,'LuminaV39_QA_'+path.basename(path.dirname(cwd)))
  assert.equal(fs.realpathSync.native(cwd),cwd)
  const sentinel = new Error('rollback fixture')
  await assert.rejects(qa.$transaction(async tx=>{
    const {id:storyId}=await tx.story.create({data:{title:'V41-'+randomUUID(),status:0}})
    const {id}=await tx.chapter.create({data:{storyId,chapterNumber:1,title:'QA',contentOriginal:'Source'}})
    const revision=async()=> (await tx.$queryRaw`SELECT glossaryRevision AS rev FROM dbo.V39ChapterText WHERE id=${id}`)[0].rev
    const a=await revision()
    const row=await tx.storyGlossary.create({data:{storyId,sourceTerm:'Master',targetTerm:'Thầy'}})
    assert.equal(await revision(),a+1)
    await tx.storyGlossary.update({where:{id:row.id},data:{targetTerm:'Sư phụ'}})
    assert.equal(await revision(),a+2)
    await tx.storyGlossary.delete({where:{id:row.id}})
    assert.equal(await revision(),a+3)
    throw sentinel
  }),err=>err===sentinel)
  console.log('QA glossary +1/+2/+3 rollback OK')
  const browser=await puppeteer.launch({headless:true,args:['--disable-gpu']})
  try {
    const page=await browser.newPage()
    const errors=[]
    page.on('pageerror',err=>errors.push(err.name))
    page.on('response',r=>{if(r.status()>=500) errors.push(r.status())})
    await page.goto(base+'/translate',{waitUntil:'networkidle2'})
    await page.waitForSelector('textarea',{timeout:8000})
    assert.equal(await page.evaluate(()=>Boolean(document.querySelector('[data-testid=personal-memory]'))),false)
    const samples=await measureRoute(page)
    fs.writeFileSync(path.join(cwd,'measure.json'),JSON.stringify({group,samples,flags:Object.keys(env).filter(k=>k.startsWith('V41_'))},null,2))
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
}

export async function measureRoute(page){
    const samples=[]
    for (let round=0;round<3;round++){
      for(const arm of round%2 ? ['B','A']:['A','B']){
        const times=await page.evaluate(async()=>{
          const times=[]
          for(let i=0;i<30;i++){
            const start=performance.now()
            const res=await fetch('/translate',{cache:'no-store'})
            await res.text()
            if(!res.ok) throw Error('translate failed')
            times.push(performance.now()-start)
          }
          return times.sort((a,b)=>a-b)
        })
        samples.push({round,arm,n:times.length,p50:times[14],p95:times[28]})
      }
    }
    console.log('GET /translate ms',samples)
    return samples
}
