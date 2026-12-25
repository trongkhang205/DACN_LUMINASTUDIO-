import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {verifyFixture} from './v40-context.mjs'

if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.argv.splice(3,0,'--base-url','http://127.0.0.1:3098','--g05')
  void import('./v39-acceptance.mjs')
}

export async function checkCanvas({qa,id,author,reader,projectId,dir,cwd,base}){
  await verifyFixture(qa,id,path.join(dir,'qa-uploads'),projectId)
  const {page}=author,userId=author.user.id,owner={projectId,userId}
  const folder=path.join(cwd,'public/uploads/studio',userId)
  fs.mkdirSync(folder,{recursive:true})
  const file=path.join(folder,'canvas.png')
  await sharp({create:{width:860,height:1680,channels:3,background:'#345174'}}).png().toFile(file)
  const url='/api/uploads/studio/'+userId+'/canvas.png'
  const ch=await qa.studioComicChapter.create({data:{...owner,chapterNumber:1,title:'Canvas QA',plannedPages:1,status:'DRAFT'}})
  const bubbles=[
    {id:'a',bgOpacity:1,x:10,y:14,width:36,height:15,readingOrder:1,speaker:'An',speakerSide:'left',tail:'bottom-left',originalText:'Nguyễn',translatedText:'Nguyễn ơi, dừng lại!'},
    {id:'b',bgOpacity:1,x:68,y:8,width:20,height:29,readingOrder:2,speaker:'Minh',originalText:'駅',translatedText:'駅で待って！',vertical:true},
  ]
  const pg=await qa.studioComicPage.create({data:{...owner,chapterId:ch.id,chapterNumber:1,pageNumber:1,title:'Canvas QA',
    layoutTemplate:'single',panelsJson:JSON.stringify({version:3,panels:[],canvasBubbles:bubbles,rawComposedUrl:url}),
    composedImageUrl:url,status:'RENDERED'}})
  const key='lumina_canvas_v2:'+userId
  const job={id:'job_comic_'+projectId,chapterId:'standalone',studioProjectId:projectId,status:'COMPLETED',totalPages:1,donePages:1,
    sourceLang:'vi',targetLang:'vi',pageResults:[{id:'comic_saved_'+pg.id,jobId:'job_comic_'+projectId,pageIndex:0,studioPageId:pg.id,
      studioProjectId:projectId,studioPageVersion:pg.updatedAt.toISOString(),originalUrl:url,inpaintedUrl:url,
      bubbles,isDirty:true,status:'COMPLETED',faceBoxes:[{x:14,y:17,width:10,height:10}]}]}
  const seed=(target,value)=>target.evaluate((k,j)=>sessionStorage.setItem(k,JSON.stringify(j)),key,value)
  const open=async j=>{
    await seed(page,j)
    await page.goto(base+'/studio',{waitUntil:'networkidle2'})
  }
  const first='[aria-label^="Khung thoại 1"]'
  const drag=async(target,dx,dy)=>{
    await target.scrollIntoView()
    const r=await target.boundingBox()
    const x=r.x+r.width/2,y=r.y+r.height/2
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+dx,y+dy,{steps:5})
    await page.mouse.up()
  }
  const state=()=>page.evaluate(k=>JSON.parse(sessionStorage.getItem(k)).pageResults[0],key)
  const preview=async()=>{
    await page.click('[data-testid="canvas-save"]')
    await page.waitForSelector('dialog[open] [data-testid="confirm-canvas-save"]',{timeout:8000})
  }
  try{
    await page.setViewport({width:1440,height:960})
    const sample=b=>({...job,pageResults:[{...job.pageResults[0],bubbles:b}]})
    await open(sample([]))
    await preview()
    assert.equal(await page.$eval('[data-testid="confirm-canvas-save"]',el=>el.disabled),false)
    await open(sample([{...bubbles[0],x:95,width:7,height:3,translatedText:'Nghiêng'.repeat(80)}]))
    await preview()
    assert.equal(await page.$eval('[data-testid="confirm-canvas-save"]',el=>el.disabled),true)
    assert.match(await page.$eval('dialog',el=>el.innerText),/Chữ tràn/)
    console.log('G05 silent page and long word at edge PASS')
    await open(job)
    const second=await page.browserContext().newPage()
    await second.goto(base+'/studio',{waitUntil:'networkidle2'})
    await seed(second,job)
    await second.reload({waitUntil:'networkidle2'})
    await second.waitForSelector(first,{timeout:7000})
    await page.bringToFront()
    await page.setOfflineMode(true)
    await drag(await page.waitForSelector(first,{timeout:7000}),12,12)
    await page.setOfflineMode(false)
    const moved=await state()
    assert.ok(moved.bubbles[0].x>10)
    const corners=await page.$$(first+' [role=presentation]')
    await drag(corners.at(-1),10,9)
    const resized=await state()
    assert.ok(resized.bubbles[0].width>36)
    for(const [shortcut,expected] of [['z',moved],['y',resized]]){
      await page.keyboard.down('Control')
      await page.keyboard.press(shortcut)
      await page.keyboard.up('Control')
      assert.deepEqual((await state()).bubbles,expected.bubbles)
    }
    await page.reload({waitUntil:'networkidle2'})
    assert.deepEqual((await state()).bubbles,resized.bubbles)
    await preview()
    assert.match(await page.$eval('dialog',el=>el.innerText),/che vùng mặt/)
    const encoded=await page.$eval('dialog img[alt="Bản xem thử"]',img=>img.src)
    const image=Buffer.from(encoded.split(',')[1],'base64')
    const {width,height}=await sharp(image).metadata()
    assert.deepEqual([width,height],[860,1680])
    fs.writeFileSync(path.join(cwd,'g05-export.jpg'),image)
    await page.screenshot({path:path.join(cwd,'g05-compare.png')})
    const saved=page.waitForResponse(r=>r.url().endsWith('/api/studio/pages') && r.request().method()==='PATCH')
    await page.click('[data-testid="confirm-canvas-save"]')
    assert.equal((await saved).status(),200)
    const read=()=>qa.studioComicPage.findUniqueOrThrow({where:{id:pg.id}})
    const result=await read(),payload=JSON.parse(result.panelsJson)
    assert.deepEqual(payload.canvasBubbles,resized.bubbles)
    assert.equal(payload.previousSnapshot.composedImageUrl,url)
    const request=(tab,method,endpoint,body)=>tab.evaluate(async(method,endpoint,body)=>{
      const response=await fetch(endpoint,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      return response.status
    },method,endpoint,body)
    const patch=(tab,row)=>request(tab,'PATCH','/api/studio/pages',{pageId:row.id,projectId,expectedUpdatedAt:row.updatedAt,
      rawImageUrl:url,renderedImageDataUrl:encoded,bubbles})
    assert.equal(await patch(second,pg),409)
    await second.close()
    await open(job)
    await preview()
    assert.ok(await page.$eval('[data-testid="confirm-canvas-save"]',el=>el.disabled))
    assert.match(await page.$eval('dialog',el=>el.innerText),/đã thay đổi/)
    assert.deepEqual(await read(),result)
    const restore=row=>request(page,'PUT','/api/studio/pages',{pageId:row.id,expectedUpdatedAt:row.updatedAt})
    assert.equal(await restore(result),200)
    const restored=await read()
    assert.equal(restored.composedImageUrl,url)
    assert.deepEqual(JSON.parse(restored.panelsJson).canvasBubbles,bubbles)
    assert.equal(await restore(restored),200)
    assert.equal((await read()).composedImageUrl,result.composedImageUrl)
    console.log('G05 two tabs 409, offline drag, undo and redo SQL PASS')
    await seed(reader.page,job)
    await reader.page.goto(base+'/studio',{waitUntil:'networkidle2'})
    assert.equal(await reader.page.$(first),null)
    console.log('G05 drag, resize, undo, redo, reload, export, face, SQL snapshot, stale tab and account isolation PASS')
    const endpoint='/api/studio/projects/'+projectId+'/publish-catalog'
    const publish=(tab=page)=>request(tab,'POST',endpoint)
    const project=()=>qa.studioProject.findUniqueOrThrow({where:{id:projectId,userId}})
    assert.equal((await project()).publishedStoryId,null)
    assert.equal(await publish(reader.page),403)
    await qa.studioComicChapter.update({where:{id:ch.id},data:{status:'COMPLETED'}})
    const replace=composedImageUrl=>qa.studioComicPage.update({where:{id:pg.id,...owner},data:{composedImageUrl}})
    await replace(url+'.missing')
    assert.equal(await publish(),422)
    await replace(result.composedImageUrl)
    assert.equal(await publish(),200)
    const storyId=(await project()).publishedStoryId
    assert.ok(storyId)
    const listing=()=>qa.chapter.findMany({where:{storyId},select:{id:true,chapterNumber:true,images:{orderBy:{order:'asc'}}}})
    await qa.story.update({where:{id:storyId,title:(await project()).title},data:{isApproved:true}})
    const expectedBytes=new Map([
      [result.composedImageUrl,fs.readFileSync(path.join(folder,path.basename(result.composedImageUrl)))],
      [url,fs.readFileSync(file)],
    ])
    await reader.page.setCacheEnabled(false)
    const verifyReader=async entry=>{
      await reader.page.goto(base+'/read/'+storyId+'/'+entry.id,{waitUntil:'networkidle2'})
      await reader.page.waitForSelector('[data-manga-page-idx] img',{timeout:8000})
      const urls=await reader.page.evaluate(async()=>Promise.all([...document.querySelectorAll('[data-manga-page-idx] img')]
        .filter(i=>i.checkVisibility()).map(async i=>{await i.decode();return new URL(i.src).pathname})))
      assert.deepEqual(urls,entry.images.map(i=>i.url))
      for(const src of urls){
        const response=await reader.page.evaluate(async src=>{
          const res=await fetch(src,{cache:'no-store'})
          if(!res.ok) throw Error('Reader HTTP '+res.status)
          return Array.from(new Uint8Array(await res.arrayBuffer()))
        },src)
        assert.ok(Buffer.from(response).equals(expectedBytes.get(src)), 'Reader image differs from approved file')
      }
    }
    const before=await listing()
    assert.equal(before.length,1)
    assert.equal(before[0].images[0].url,result.composedImageUrl)
    assert.equal(await publish(),200)
    assert.deepEqual(await listing(),before)
    assert.equal(await patch(page,await read()),409)
    await replace(url)
    assert.equal(await publish(),409)
    assert.deepEqual(await listing(),before)
    await replace(result.composedImageUrl)
    await verifyReader(before[0])
    const ch2=await qa.studioComicChapter.create({data:{...owner,chapterNumber:2,title:'Rollback',plannedPages:2,status:'COMPLETED'}})
    fs.copyFileSync(file,path.join(folder,'g05-fault.png'))
    const draft=await qa.studioComicPage.create({data:{...owner,chapterId:ch2.id,chapterNumber:2,pageNumber:2,title:'Rollback',
      layoutTemplate:'single',panelsJson:'{}',composedImageUrl:url.replace('canvas.png','g05-fault.png'),status:'RENDERED'}})
    await qa.studioComicPage.create({data:{...owner,chapterId:ch2.id,chapterNumber:2,pageNumber:3,title:'Second page',
      layoutTemplate:'single',panelsJson:'{}',composedImageUrl:url,status:'RENDERED'}})
    const writeCount=path.join(cwd,'g05-write-count.txt')
    fs.writeFileSync(writeCount,'pending')
    assert.equal(await publish(),500)
    assert.equal(author.serverErrors.pop(),'500 '+endpoint)
    assert.equal(fs.readFileSync(writeCount,'utf8'),'2')
    assert.deepEqual(await listing(),before)
    await verifyReader(before[0])
    assert.equal((await qa.studioComicChapter.findUniqueOrThrow({where:{id:ch2.id}})).publishedChapterId,null)
    await qa.studioComicChapter.update({where:{id:ch2.id},data:{status:'DRAFT'}})
    const privatePage=()=>qa.studioComicPage.findUniqueOrThrow({where:{id:draft.id}})
    await qa.studioComicPage.update({where:{id:draft.id},data:{composedImageUrl:result.composedImageUrl,panelsJson:JSON.stringify({rawComposedUrl:url,panels:[]})}})
    const publicFile=path.join(folder,path.basename(result.composedImageUrl))
    const bytes=fs.readFileSync(publicFile)
    for(let i=0;i<2;i++) assert.equal(await patch(page,await privatePage()),200)
    assert.deepEqual(fs.readFileSync(publicFile),bytes)
    assert.deepEqual(await listing(),before)
    await qa.studioComicChapter.update({where:{id:ch2.id},data:{status:'COMPLETED'}})
    assert.equal(await publish(),200)
    const after=(await listing()).sort((a,b)=>a.chapterNumber-b.chapterNumber)
    assert.equal(after.length,2)
    assert.deepEqual(after[0],before[0])
    const approved=(await privatePage()).composedImageUrl
    assert.deepEqual(after[1].images.map(i=>i.url),[approved,url])
    expectedBytes.set(approved,fs.readFileSync(path.join(folder,path.basename(approved))))
    for(const entry of after) await verifyReader(entry)
    console.log('G05 rollback after 2 writes, reader decode and file bytes before/after rollback and after retry PASS')
    console.log('G05 missing file, owner, repeated publish, rollback, immutable image IDs and private edits PASS')
    await page.evaluate(async()=>{
      const {csrfToken}=await (await fetch('/api/auth/csrf')).json()
      await fetch('/api/auth/signout',{method:'POST',body:new URLSearchParams({csrfToken,json:'true'})})
    })
    await page.reload({waitUntil:'networkidle2'})
    assert.equal(await page.$(first),null)
    assert.equal(await page.evaluate(async()=>Boolean((await (await fetch('/api/auth/session')).json())?.user)),false)
    console.log('G05 logout PASS')
  }finally{
    const own=await qa.studioProject.findUniqueOrThrow({where:{id:projectId,userId}})
    if(own.publishedStoryId && own.title.startsWith('QA Acceptance ')){
      await qa.studioProject.update({where:{id:projectId,userId},data:{publishedStoryId:null}})
      await qa.story.deleteMany({where:{id:own.publishedStoryId,title:own.title}})
    }
    await qa.studioComicPage.deleteMany({where:owner})
  }
}
