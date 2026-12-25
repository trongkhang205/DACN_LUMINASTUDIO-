import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {verifyFixture} from './v40-context.mjs'

export async function checkTranslationReader({qa,id,dir,cwd,projectId,reader,base}){
  await verifyFixture(qa,id,path.join(dir,'qa-uploads'),projectId)
  const root=path.join(cwd,'public','uploads')
  assert.equal(fs.realpathSync.native(root),root)
  const title='QA G06 '+projectId
  const {id:storyId}=await qa.story.create({data:{title,type:1,status:1,isApproved:true}})
  const {page}=reader
  try{
    const images=[1,2].map(order=>{
      const file=projectId+'-'+order+'.png'
      fs.copyFileSync('backups/v40-translation-fixtures/en-p'+(order===1?1:3)+'.png',path.join(root,file))
      return {order,url:'/api/uploads/'+file}
    })
    const chapter=await qa.chapter.create({data:{chapterNumber:1,title,storyId,contentOriginal:'',images:{create:images}}})
    if(process.argv.includes('--g08-scroll')) {
      await qa.chapter.create({data:{chapterNumber:2,title,storyId,contentOriginal:'',images:{create:images}}})
    }
    await page.goto(base+'/read/'+storyId+'/'+chapter.id,{waitUntil:'networkidle2'})
    await page.evaluate(()=>{
      const request=window.fetch.bind(window)
      window.scans=[]
      window.prefetchEvents=[]
      window.fetch=async(url,opts)=>{
        if(String(url).endsWith('/api/translation/prefetch-window')) {
          window.prefetchEvents.push({method:opts.method,...JSON.parse(opts.body)})
        }
        if(!String(url).endsWith('/api/manga/translate/scan-batch'))return request(url,opts)
        const {pages}=JSON.parse(opts.body)
        window.scans.push(pages.map(p=>p.pageIdx))
        return Response.json({results:pages.map(({pageIdx,imageUrl})=>pageIdx===1?
          {pageIdx,status:'NO_DIALOGUE',finalUrl:imageUrl}:window.scans.length===1?
          {pageIdx,status:'PARTIAL',finalUrl:null,failedBubbleIds:['b1']}:
          {pageIdx,status:'COMPLETE',finalUrl:imageUrl,bubbles:[]})})
      }
    })
    await page.click('button[title^="Tự động quét"]')
    await page.waitForFunction(()=>document.body.innerText.includes('Thiếu 1 vùng thoại') && document.body.innerText.includes('Không có thoại'),{timeout:8000})
    await page.screenshot({path:path.join(cwd,'g06-partial.png')})
    await page.click('button[aria-label="Dịch lại Trang 1"]')
    await page.waitForFunction(()=>document.querySelector('[data-manga-page-idx="0"]').textContent.includes('Đã dịch'),{timeout:8000})
    assert.deepEqual(await page.evaluate(()=>window.scans),[[0,1],[0]])
    console.log('G06 browser partial + silent page + retry only page 1 PASS')
    if(process.argv.includes('--g08-scroll')) {
      await page.waitForFunction(()=>window.prefetchEvents.some(e=>e.method==='POST'), {timeout:9000})
      const started=performance.now()
      await page.evaluate(async()=>{
        window.scrollTo(0,document.documentElement.scrollHeight)
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
        window.scrollTo(0,0)
      })
      await page.waitForFunction(()=>window.prefetchEvents.some(e=>e.method==='DELETE'),{timeout:3000})
      const events=await page.evaluate(()=>window.prefetchEvents)
      const post=events.find(e=>e.method==='POST')
      assert.equal(post.currentChapterId,chapter.id)
      assert.equal(post.windowSize,1)
      assert.ok(events.some(e=>e.method==='DELETE'&&e.requestId===post.requestId))
      console.log('G08 prefetch reversal ms',performance.now()-started)
    }
  }finally{
    await page.goto('about:blank')
    await qa.story.deleteMany({where:{id:storyId,title}})
  }
}
