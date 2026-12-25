import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer'
import sharp from 'sharp'
import {startRenderer} from './v39-catalog.mjs'

if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,5)
  process.argv.push('--restart')
  void import('./v39-baseline.mjs')
}

export async function startRestart({cwd,env,base,token,qa,id}){
  assert.equal(base,'http://127.0.0.1:3098')
  assert.equal((await qa.$queryRaw`SELECT DB_NAME() AS db`)[0].db,'LuminaV39_QA_'+id)
  let ready=false,account,worker,owned
  const renderer=await startRenderer(()=>ready)
  const stop=path.join(cwd,'stop-worker')
  Object.assign(env,{LUMINA_WEB_URL:base,LUMINA_MANAGED_WORKER:'1',LUMINA_STOP_FILE:stop,
    LUMINA_QA_ID:id,LUMINA_QA_TOKEN:token,V39_CONTENT:'1',AI_SERVICE_URL:renderer.url,
    LOCAL_COMIC_RENDERER_URL:renderer.url,COMIC_RENDERER_WORKERS:renderer.url,OLLAMA_BASE_URL:renderer.url})
  const jobs=qa.studioRenderJob
  const ids=[]
  const read=jobId=>jobs.findUniqueOrThrow({where:{id:jobId}})
  async function until(fn){
    for(let i=0;i<120;i++){
      if(worker && worker.exitCode!==null) throw Error('Worker exited. See worker.log')
      if(await fn()) return
      await delay(250)
    }
    throw Error('Timeout '+JSON.stringify(await jobs.findMany({where:owned,select:{status:true,errorMessage:true}})))
  }
  async function afterClose(launchWeb){
    const {username,password,projectId}=account
    const {userId}=await qa.studioProject.findFirstOrThrow({where:{id:projectId,user:{username}}})
    owned={userId,projectId}
    const chapter=await qa.studioComicChapter.create({data:{...owned,chapterNumber:1,title:'Restart',status:'COMPLETED',plannedPages:2}})
    const chapterId=chapter.id
    const dir=path.join(cwd,'public/uploads/studio',userId)
    fs.mkdirSync(dir,{recursive:true})
    const pages=[]
    for(const n of [1,2]){
      await sharp({create:{width:768,height:1024,channels:3,background:'#325680'}}).png().toFile(path.join(dir,n+'.png'))
      pages.push(await qa.studioComicPage.create({data:{...owned,chapterId,chapterNumber:1,pageNumber:n,
        title:'Page '+n,panelsJson:'{}',status:'RENDERED',composedImageUrl:'/api/uploads/studio/'+userId+'/'+n+'.png'}}))
    }
    const script={summary:'Bến cảng',layout:'single',panels:[{prompt:'empty harbor',dialogue:'',shot:'wide',cast:[],seed:424242,scene:3,sceneCategory:'scenery'}]}
    const scenes=Array.from({length:4},(_,i)=>({sceneIndex:i+1,sceneTitleVi:'Harbor',pageStart:1+(i>>1),
      pageEnd:1+(i>>1),locationAnchorEn:'empty harbor',castNames:[],pacingGoal:'setup',summaryVi:'Bến cảng',keyDialogueBeatVi:'',heroSplashPage:null}))
    const payload={projectId,chapterId,approved:true,formatPreset:'quick_demo',renderMode:'draft_all',
      adaptiveResolution:true,artStyle:'manhwa_color',lockedCharacterIds:[],localOnly:true,
      beatSheet:{chapterTitleVi:'QA Restart',arcTitle:'QA',colorMood:'blue',totalPlannedPages:2,estimatedPanels:8,scenes}}
    const cp={lease:'old',completedPageNumbers:[1,2],pageIds:pages.map(p=>p.id),pendingUpgrades:[2],upgradedHeroPages:[1],
      pageVersions:{1:pages[0].updatedAt.toISOString(),2:pages[1].updatedAt.toISOString()},scriptsByPage:{1:script,2:script}}
    for(const status of ['RENDERING','PAUSED','BROKEN','QUEUED']){
      const row=await jobs.create({data:{...owned,jobType:'chapter_production',status:status==='BROKEN'?'QUEUED':status,
        payloadJson:status==='BROKEN'?'{':JSON.stringify(payload),resultJson:JSON.stringify(cp),
        updatedAt:status==='RENDERING'?new Date(Date.now()-91000):new Date()}})
      ids.push(row.id)
    }
    const [lost,paused,bad,queued]=ids
    console.log('Chromium closed. Restarting web with 4 QA jobs')
    await launchWeb()
    const caps=async()=> (await fetch(base+'/api/health').then(r=>r.json())).capabilities
    assert.deepEqual(await caps(),{read:true,render:false,translate:true,localAI:true})
    const log=fs.openSync(path.join(cwd,'worker.log'),'wx')
    worker=spawn(process.execPath,['--require',path.resolve('scripts/qa/v39-offline.cjs'),path.resolve('scripts/windows/chapter-worker.mjs')],
      {env,cwd,windowsHide:true,stdio:['ignore',log,log]})
    fs.closeSync(log)
    await until(async()=>(await read(lost)).status==='PAUSED')
    assert.equal((await read(queued)).status,'QUEUED')
    ready=true
    await until(()=>renderer.calls()===1)
    const heartbeat=JSON.parse((await read(queued)).resultJson).lastHeartbeatAt
    await until(async()=>JSON.parse((await read(queued)).resultJson).lastHeartbeatAt!==heartbeat)
    const delta=Date.parse(JSON.parse((await read(queued)).resultJson).lastHeartbeatAt)-Date.parse(heartbeat)
    assert.ok(delta>=14000)
    renderer.release()
    await until(async()=>(await read(queued)).status==='COMPLETED')
    for(const job of [paused,bad,lost]) assert.equal((await read(job)).status,'PAUSED')
    assert.equal(renderer.calls(),1)
    const saved=await qa.studioComicPage.findMany({where:{...owned,chapterId},orderBy:{pageNumber:'asc'}})
    assert.deepEqual(saved.map(p=>p.id),cp.pageIds)
    assert.deepEqual(saved[0],pages[0])
    assert.notEqual(saved[1].composedImageUrl,pages[1].composedImageUrl)
    const browser=await puppeteer.launch({headless:true,args:['--disable-gpu']})
    try {
      const page=await browser.newPage()
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message))
      page.on('response',r=>{if(r.status()>=500) errors.push(r.status())})
      await page.setCacheEnabled(false)
      await page.setRequestInterception(true)
      page.on('request',r=>r.url().startsWith(base+'/')||/^(blob|data):/.test(r.url())?r.continue():r.abort())
      await page.goto(base+'/login',{waitUntil:'networkidle2'})
      await page.evaluate(async({username,password})=>{
        const {csrfToken}=await (await fetch('/api/auth/csrf')).json()
        await fetch('/api/auth/callback/credentials',{method:'POST',body:new URLSearchParams({username,password,csrfToken,json:'true'})})
        const session=await (await fetch('/api/auth/session')).json()
        if(!session.user) throw Error('Reopening login failed')
      },{username,password})
      await page.goto(base+'/my-works')
      const queue=await page.evaluate(async()=> (await fetch('/api/studio/jobs?chapters=1')).json())
      console.log('Reopened',queue.jobs?.map(j=>[j.title,j.status,j.operation]))
      await page.waitForFunction(()=>document.querySelector('[data-testid="chapter-queue"]')?.textContent.includes('xác minh'),{timeout:12000})
        .catch(async err=>{
          console.log('UI',errors,await page.evaluate(()=>document.body.innerText.slice(0,600)))
          throw err
        })
      await page.click('[data-testid="live-read"]')
      await page.waitForFunction(url=>Array.from(document.images).some(i=>i.src.includes(url)&&i.naturalWidth>0),{},pages[0].composedImageUrl)
      await page.screenshot({path:path.join(cwd,'restart.png')})
      assert.deepEqual(errors,[])
    } finally {await browser.close()}
    console.log('Restart PASS, lost lease, paused, malformed, slow renderer, 1 upgrade, original page, heartbeat ms',delta)
  }
  return {prepareRestart:data=>{account=data},afterClose,async close(){
    renderer.release()
    fs.writeFileSync(stop,'stop')
    if(worker && worker.exitCode===null) await once(worker,'exit')
    renderer.close()
    if(owned && ids.length) await jobs.updateMany({where:{...owned,id:{in:ids},status:{in:['PAUSED','QUEUED','RENDERING','SCRIPTING']}},data:{status:'CANCELLED'}})
  }}
}
