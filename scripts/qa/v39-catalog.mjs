import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createServer} from 'node:http'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import sharp from 'sharp'

// Always use the baseline's verified DB, isolated web root and authenticated browser.
if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,5)
  process.argv.push('--catalog')
  void import('./v39-baseline.mjs')
}

export async function startRenderer(isReady=()=>true){
  const frame=await sharp({create:{width:768,height:1024,channels:3,background:'#325680'}}).png().toBuffer()
  const gate=Promise.withResolvers()
  let calls=0
  const server=createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req) body+=chunk
    res.setHeader('Content-Type','application/json')
    if(req.url==='/api/tags') return res.end(JSON.stringify({models:[{name:'lumina-story:4b'}]}))
    if(req.url==='/health') return res.end(JSON.stringify({model:'QA',model_ready:isReady(),cuda:true}))
    if(req.url!=='/api/v1/generate') return res.end(JSON.stringify({model:'QA',models:[]}))
    const {width,height,quality}=JSON.parse(body)
    if(quality!=='ultra'||!(width*height>=520000)) return res.writeHead(400).end()
    calls++
    if(calls===1) await gate.promise
    res.end(JSON.stringify({model:'QA',image_base64:frame.toString('base64')}))
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(8099,'127.0.0.1',resolve))
  return {url:'http://127.0.0.1:8099',calls:()=>calls,release:gate.resolve,
    close(){gate.resolve();server.close();server.closeAllConnections()}}
}

export async function catalogCheck({page,base,token,cwd,client,projectId,username,renderer,errors}){
  const [row]=await client.$queryRawUnsafe('SELECT DB_NAME() AS db')
  assert.equal(row.db,'LuminaV39_QA_'+path.basename(path.dirname(cwd)))
  assert.match(row.db,/^LuminaV39_QA_\d{8}_\d{6}_[a-f0-9]{10}$/)
  assert.equal(base,'http://127.0.0.1:3098')
  assert.equal(await fetch(base+'/qa.txt').then(r=>r.text()),token)
  const project=()=>client.studioProject.findFirstOrThrow({where:{id:projectId,user:{username}}})
  const {userId,publishedStoryId}=await project()
  assert.equal(publishedStoryId,null)
  const folder=path.join(cwd,'public/uploads/studio',userId)
  fs.mkdirSync(folder,{recursive:true})
  const api=(route,body={},method='POST')=>page.evaluate(async(route,body,method)=>{
    const r=await fetch('/api/studio/'+route,{method,headers:{'content-type':'application/json'},body:method==='DELETE'?undefined:JSON.stringify(body)})
    return {...await r.json(),http:r.status}
  },route,body,method)
  const root='projects/'+projectId+'/'
  const publish=()=>api(root+'publish-catalog')
  const chapters=(body,method)=>api(root+'chapters',body,method)
  const ok=r=>{assert.equal(r.success,true,JSON.stringify(r));return r}
  let number=0
  const add=async(title,chapterNumber,n=1,chapterKind='MAIN',status='COMPLETED')=>{
    const ch=ok(await chapters({title,chapterNumber,chapterKind,plannedPages:n,status})).chapter
    const pages=[]
    for(let i=0;i<n;i++){
      const file=title+i+'.png'
      const color=['#bf3644','#5453ac','#17a381','#95509d','#305697','#df9235'][number%6]
      await sharp({create:{width:768,height:1024,channels:3,background:color}}).png().toFile(path.join(folder,file))
      pages.push(await client.studioComicPage.create({data:{title,projectId,userId,chapterId:ch.id,chapterNumber,
        pageNumber:++number,panelsJson:'{}',status:'RENDERED',composedImageUrl:'/api/uploads/studio/'+userId+'/'+file}}))
    }
    return {...ch,pages,urls:pages.map(p=>p.composedImageUrl)}
  }
  const a=await add('A',1,2,'MAIN','DRAFT')
  const empty=await publish()
  assert.equal(empty.http,422)
  assert.equal(empty.code,'NO_PUBLISHABLE_CHAPTERS')
  assert.equal((await project()).isPublic,false)
  assert.equal((await project()).publishedStoryId,null)
  ok(await chapters({chapterId:a.id,status:'COMPLETED'},'PATCH'))
  const b=await add('B',2)
  const {storyId,syncedChapters}=ok(await publish())
  assert.equal(syncedChapters,2)
  assert.equal((await project()).publishedStoryId,storyId)
  const listing=async()=> (await client.chapter.findMany({where:{storyId},orderBy:{chapterNumber:'asc'},
    include:{images:{orderBy:{order:'asc'}}}})).map(c=>({id:c.id,no:c.chapterNumber,title:c.title,images:c.images.map(i=>i.url)}))
  const before=await listing()
  assert.deepEqual(before.map(c=>c.images),[a.urls,b.urls])
  const x=await add('X',1.5)
  const parallel=await Promise.all([publish(),publish()])
  assert.ok(parallel.some(r=>r.success))
  for(const r of parallel) {
    if(r.http===409) assert.equal(r.code,'CATALOG_MAPPING_CONFLICT')
    else assert.equal(ok(r).syncedChapters,3)
  }
  const after=await listing()
  assert.equal(new Set(after.map(c=>c.id)).size,3)
  assert.deepEqual(after.map(c=>c.id),[before[0].id,after[1].id,before[1].id])
  assert.deepEqual(after.map(c=>c.images),[a.urls,x.urls,b.urls])
  assert.deepEqual(after.map(c=>c.no),[1,2,3])
  assert.equal((await client.studioComicChapter.findUniqueOrThrow({where:{id:x.id}})).chapterNumber,1.5)
  for(let i=0;i<2;i++){
    assert.equal(ok(await publish()).syncedChapters,3)
    assert.deepEqual(await listing(),after)
  }
  console.log('A/X/B concurrent',parallel.map(r=>r.http),'two retries, 3 stable IDs')
  const merge=(src,dst)=>chapters({action:'merge',sourceChapterId:src.id,targetChapterId:dst.id})
  assert.equal((await merge(b,a)).code,'CATALOG_MAPPING_CONFLICT')
  const split=ok(await chapters({action:'split',chapterId:a.id,splitAtPageNumber:2,newChapterNumber:1.25,newChapterTitle:'Part'}))
  assert.equal(split.movedPages,1)
  const blocked=await api(root+'chapters?chapterId='+split.chapter.id,{},'DELETE')
  assert.equal(blocked.code,'CATALOG_MAPPING_CONFLICT')
  ok(await merge(split.chapter,a))
  ok(await publish())
  assert.deepEqual(await listing(),after)
  const intro=await add('Intro',0,1,'PROLOGUE')
  const extra=await add('Extra',3,1,'EXTRA')
  ok(await chapters({chapterId:x.id,chapterNumber:2.5},'PATCH'))
  assert.equal(ok(await publish()).syncedChapters,5)
  const final=await listing()
  assert.deepEqual(final.map(c=>c.images),[intro.urls,a.urls,b.urls,x.urls,extra.urls])
  assert.deepEqual(final.slice(1,4).map(c=>c.id),[before[0].id,before[1].id,after[1].id])
  const replace=url=>client.studioComicPage.update({where:{id:a.pages[1].id,projectId,userId},data:{composedImageUrl:url}})
  await replace('/qa-fault-'+token)
  const failure=await publish()
  assert.equal(failure.http,409)
  assert.deepEqual(await listing(),final)
  await replace(a.urls[1])
  await client.story.update({where:{id:storyId},data:{isApproved:true}})
  ok(await publish())
  console.log('Split/merge, linked guard, reorder, prologue, extra, published image replacement blocked')
  for(const c of final){
    await page.goto(base+'/read/'+storyId+'/'+c.id,{waitUntil:'networkidle2'})
    await page.waitForSelector('[data-manga-page-idx] img',{timeout:10000})
    const imgs=await page.evaluate(()=>Array.from(document.querySelectorAll('[data-manga-page-idx] img'),
      i=>[i.parentElement.dataset.mangaPageIdx,i.clientWidth,i.naturalWidth,i.checkVisibility()]))
    console.log('Reader',c.no,imgs)
    const images=await page.evaluate(async()=>Promise.all(Array.from(document.querySelectorAll('[data-manga-page-idx] img')).filter(i=>i.checkVisibility()).map(async i=>{
      i.loading='eager';await i.decode();return new URL(i.src).pathname
    })))
    await page.screenshot({path:path.join(cwd,'reader-'+c.no+'.png')})
    assert.deepEqual(images,c.images)
  }
  console.log('Reader verified',final.length,'chapters')
  const ultra=await add('Ultra',4,2)
  await checkJobs({page,base,client,projectId,userId,ultra,api,ok,renderer})
}

async function checkJobs({page,base,client,projectId,userId,ultra,api,ok,renderer}){
  const chapterId=ultra.id
  const scenes=Array.from({length:4},(_,i)=>({
    sceneIndex:i+1,sceneTitleVi:'Harbor',pageStart:1+(i>>1),pageEnd:1+(i>>1),
    locationAnchorEn:'empty harbor',castNames:[],pacingGoal:'setup',summaryVi:'Bến cảng',keyDialogueBeatVi:'',heroSplashPage:null,
  }))
  const payload={projectId,chapterId,approved:true,formatPreset:'quick_demo',renderMode:'draft_all',
    adaptiveResolution:true,artStyle:'manhwa_color',lockedCharacterIds:[],localOnly:true,
    beatSheet:{chapterTitleVi:'QA Ultra',arcTitle:'QA',colorMood:'blue',totalPlannedPages:2,estimatedPanels:8,scenes}}
  const script={summary:'Bến cảng',layout:'single',panels:[{prompt:'empty harbor',dialogue:'',shot:'wide',cast:[],
    seed:424242,scene:3,sceneCategory:'scenery'}]}
  const cp={lease:'',completedPageNumbers:[1,2],pageIds:ultra.pages.map(p=>p.id),pendingUpgrades:[2],upgradedHeroPages:[1],
    pageVersions:{1:ultra.pages[0].updatedAt.toISOString(),2:ultra.pages[1].updatedAt.toISOString()},scriptsByPage:{1:script,2:script}}
  const {id}=await client.studioRenderJob.create({data:{projectId,userId,jobType:'chapter_production',status:'QUEUED',
    payloadJson:JSON.stringify(payload),resultJson:JSON.stringify(cp)}})
  const where={id,userId,projectId}
  const job=()=>client.studioRenderJob.findUniqueOrThrow({where})
  const chapter=()=>client.studioComicChapter.findUniqueOrThrow({where:{id:chapterId,userId,projectId},
    include:{pages:{orderBy:{pageNumber:'asc'}}}})
  const patch=action=>api('jobs/'+id,{action,...(action==='upgrade_hero_pages'?{pageNumbers:[2]}:{})},'PATCH')
  const unchanged=async()=>{
    const saved=await chapter()
    assert.equal(saved.status,'COMPLETED')
    assert.deepEqual(saved.pages,ultra.pages)
    const row=await job()
    assert.equal(row.status,'COMPLETED')
    const state=JSON.parse(row.resultJson)
    assert.equal(state.lease,'')
    assert.deepEqual(state.pendingUpgrades,[])
    assert.deepEqual(state.upgradedHeroPages,[1])
    assert.deepEqual(state.pageIds,cp.pageIds)
  }
  const until=async condition=>{
    for(let i=0;i<150;i++){
      if(await condition()) return
      await delay(100)
    }
    const row=await job()
    throw Error('Timed out '+row.status+' '+row.stageMessage+' '+row.errorMessage)
  }
  try {
    ok(await patch('cancel'))
    await unchanged()
    assert.equal(renderer.calls(),0)
    ok(await patch('upgrade_hero_pages'))
    await until(()=>renderer.calls()===1)
    const active=await job()
    assert.equal(active.status,'RENDERING')
    assert.equal(JSON.parse(active.resultJson).operation,'upgrade')
    await page.goto(base+'/my-works')
    await page.waitForFunction(()=>document.querySelector('[data-testid="chapter-queue"]')?.textContent.includes('Hủy'))
    let confirmation=''
    page.once('dialog',async d=>{confirmation=d.message();await d.accept()})
    const response=page.waitForResponse(r=>r.url()===base+'/api/studio/jobs/'+id && r.request().method()==='PATCH')
    await page.$eval('[data-testid="chapter-queue"]',q=>[...q.querySelectorAll('button')].find(b=>b.textContent==='Hủy').click())
    assert.equal((await response).status(),200)
    assert.match(confirmation,/Ultra.*giữ/)
    await unchanged()
    renderer.release()
    await delay(3000)
    await unchanged()
    ok(await patch('upgrade_hero_pages'))
    await until(async()=>renderer.calls()===2 && (await job()).status==='COMPLETED')
    const saved=await chapter()
    assert.equal(saved.status,'COMPLETED')
    assert.deepEqual(saved.pages.map(p=>p.id),cp.pageIds)
    assert.deepEqual(saved.pages[0],ultra.pages[0])
    assert.notEqual(saved.pages[1].composedImageUrl,ultra.urls[1])
    assert.equal(JSON.parse(saved.pages[1].panelsJson).previousSnapshot.composedImageUrl,ultra.urls[1])
    console.log('Ultra QUEUED + RENDERING UI cancellation, late reply and successful retry, 2 stable page IDs')
  } finally {
    renderer.release()
    // Retire only this run's fixture if an assertion interrupted it.
    await client.studioRenderJob.updateMany({where:{...where,status:{in:['QUEUED','RENDERING','SCRIPTING','PAUSED']}},data:{status:'CANCELLED'}})
  }
}
