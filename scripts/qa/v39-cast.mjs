// Run via v39-baseline.mjs ID --base-url http://127.0.0.1:3098 --cast.
// Deterministic text inputs isolate cast binding. Every image comes from the local SDXL process.
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import sharp from 'sharp'
import {verifyPanelPrompt} from './verify-panel-prompt.mjs'

const persons=[
  {name:'An',appearancePromptEn:'adult woman, short copper hair, green eyes, yellow raincoat'},
  {name:'Minh An',appearancePromptEn:'adult man, dark blue hair, brown eyes, navy sailor coat'},
]
const scenes=[
  ['Hải đăng',['An'],'white lighthouse, granite sea cliffs, pink dawn clouds, golden sunlight'],
  ['Gặp gỡ',['Minh An','An'],'wooden pier by a quiet bay, fishing boats, cool morning fog'],
  ['Đối thủ',['Trang'],'stone boathouse, green windows, hanging nets, afternoon light'],
  ['Bến vắng',[],'deserted harbor at sunset, purple sky, calm water, orange reflections'],
]
const shots=[
  [['raising a brass lantern',[0]],['walking up stone steps',[0]],['reading a folded map',[0]],['watching the horizon',[0]]],
  [['passing a brass lantern between two sailors',[1,0]],['holding a compass',[1]],['pointing towards a ship together',[0,1]],['looking over her shoulder',[0]]],
  [['unfolding a secret letter'],['tying a knot'],['opening a green door'],['hiding a compass']],
  [['waves washing over the pier'],['seagulls flying above the water'],['a fishing boat drifting alone'],['the last light fading behind hills']],
]
const fixture=prompt=>{
  const match=prompt.match(/Viết riêng trang (\d+)\/4/)
  if(!match) {
    assert.ok(prompt.includes('Lập kịch bản'))
    return {chapterTitleVi:'Ngọn đèn ven biển',arcTitle:'Bến cảng',colorMood:'warm amber and deep blue',
      scenes:scenes.map(([sceneTitleVi,castNames,locationAnchorEn],i)=>({sceneTitleVi,castNames:i===0?['Thủy thủ']:castNames,
        locationAnchorEn,summaryVi:sceneTitleVi,keyDialogueBeatVi:''}))}
  }
  const n=Number(match[1])-1
  return {summary:scenes[n][0],panels:shots[n].map(([action,ids],i)=>({
    prompt:action+(n===2?', adult woman with long silver hair, purple jacket, wary expression':''),
    dialogue:n===0&&i===0?'**Khung 1 (Góc máy thấp):** An: Hẹn lúc 12:30.':
      n===1&&i===1?'Chỉ còn một cách: chạy ngay!':'',
    shot:['medium shot','close-up','wide shot','low angle'][i],
    characters:ids?ids.map(id=>persons[id].name):scenes[n][1],sceneCategory:n===3?'scenery':'character',
  }))}
}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const gpuInfo=()=>execFileSync('nvidia-smi',['--query-gpu=memory.used,temperature.gpu','--format=csv,noheader,nounits'],
  {encoding:'utf8',windowsHide:true}).trim().split(',').map(Number)

export async function startCastRenderer(cwd,token){
  assert.equal(gpuInfo()[0]<1800,true,'GPU in use, do not interrupt another model')
  const url='http://127.0.0.1:8099',backend='http://127.0.0.1:18092'
  const references=new Map(), samples=[], records=[]
  const log=fs.openSync(path.join(cwd,'renderer.log'),'wx')
  const child=spawn('D:/MyLocalAIGateway/venv_comic/Scripts/python.exe',[
    '-B','-u','-c',[
      'import sys, faulthandler, time, uvicorn',
      'start=time.monotonic()',
      'faulthandler.dump_traceback_later(60,repeat=True)',
      'import server',
      'faulthandler.cancel_dump_traceback_later()',
      'print("QA renderer import seconds",time.monotonic()-start)',
      'uvicorn.run(server.app,host="127.0.0.1",port=18092,headers=[("X-QA",sys.argv[1])])',
    ].join('\n'),token],
    {cwd:'D:/MyLocalAIGateway/comic_renderer',env:{...process.env,OLLAMA_BASE_URL:url,HF_HUB_OFFLINE:'1',
      TRANSFORMERS_OFFLINE:'1',COMIC_IDLE_UNLOAD_SEC:'90'},windowsHide:true,stdio:['ignore',log,log]})
  fs.closeSync(log)
  async function call(route,body){
    const r=await fetch(backend+route,{method:body?'POST':'GET',headers:{'content-type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(175000)})
    assert.equal(r.headers.get('x-qa'),token)
    if(!r.ok) throw Error(route+' HTTP '+r.status+' '+(await r.text()).slice(0,300))
    return r.json()
  }
  let ready=false,scriptCalls=0
  const proxy=createServer(async(req,res)=>{
    try {
      const route=req.url
      let data=''
      for await(const chunk of req) data+=chunk
      const input=data?JSON.parse(data):undefined
      res.setHeader('content-type','application/json')
      if(route==='/api/generate'){
        if(input?.prompt?.includes('Viết riêng trang')) scriptCalls++
        return res.end(JSON.stringify({response:input?.prompt?JSON.stringify(fixture(input.prompt)):''}))
      }
      if(route==='/api/ps'||route==='/api/v1/release-gpu') return res.end('{"models":[]}')
      assert.ok(['/health','/api/v1/unload','/api/v1/preencode-batch','/api/v1/generate'].includes(route))
      if(route==='/api/v1/generate') assert.ok(input.width*input.height>=520000)
      // The unload endpoint uses a POST without a body.
      const output=await call(route,req.method==='POST' ? input ?? {} : undefined)
      if(route==='/api/v1/generate'){
        const refs=input.reference_images_base64 || (input.reference_image_base64?[input.reference_image_base64]:[])
        const ids=refs.map(b=>references.get(digest(Buffer.from(b,'base64'))))
        const record={prompt:input.prompt,ids,ip:output.used_ip_adapter,regional:output.used_regional_mask,
          seed:input.seed,ms:output.latency_ms,width:output.width,height:output.height,temp:output.gpu_temp_c}
        records.push(record)
        fs.appendFileSync(path.join(cwd,'requests.jsonl'),JSON.stringify(record)+'\n')
        console.log('Panel',records.length,'refs',ids.length,'IP',record.ip,'ms',record.ms,'C',record.temp)
      }
      res.end(JSON.stringify(output))
    } catch(e){console.error(String(e));res.writeHead(500).end('QA renderer error')}
  })
  let timer
  async function close(){
    clearInterval(timer)
    if(ready && child.exitCode===null) await call('/api/v1/unload',{}).catch(()=>{})
    proxy.close()
    proxy.closeAllConnections()
    if(child.exitCode===null && child.pid){
      const ended=once(child,'exit')
      child.kill()
      await ended
    }
    if(samples.length) console.log('Peak sampled GPU MiB / C',Math.max(...samples.map(s=>s[0])),Math.max(...samples.map(s=>s[1])))
  }
  try{
    await new Promise((resolve,reject)=>proxy.once('error',reject).listen(8099,'127.0.0.1',resolve))
    for(let i=0;i<300;i++){
      assert.equal(child.exitCode,null,'QA renderer exited. See renderer.log')
      const health=await call('/health').catch(()=>null)
      if(health){
        assert.ok(health.cuda && health.model_ready && health.ip_adapter_available)
        ready=true
        break
      }
      await delay(1000)
    }
    assert.ok(ready,'Renderer not ready')
    timer=setInterval(()=>samples.push(gpuInfo()),3000)
    return {url,close,castCheck:ctx=>check({...ctx,call,references,records,scriptCalls:()=>scriptCalls})}
  } catch(e){await close();throw e}
}

async function check({page,base,token,cwd,client,projectId,username,call,references,records,scriptCalls}){
  const [row]=await client.$queryRawUnsafe('SELECT DB_NAME() AS db')
  assert.equal(row.db,'LuminaV39_QA_'+path.basename(path.dirname(cwd)))
  assert.match(row.db,/^LuminaV39_QA_\d{8}_\d{6}_[a-f0-9]{10}$/)
  assert.equal(base,'http://127.0.0.1:3098')
  assert.equal(await fetch(base+'/qa.txt').then(r=>r.text()),token)
  const {userId}=await client.studioProject.findFirstOrThrow({where:{id:projectId,user:{username}}})
  const owned={userId,projectId}
  const folder=path.join(cwd,'public/uploads/studio',userId)
  fs.mkdirSync(folder,{recursive:true})
  const cast=[]
  for(const [i,person] of persons.entries()){
    const result=await call('/api/v1/generate',{prompt:(i?'1boy':'1girl')+', solo, portrait, '+person.appearancePromptEn+
      ', white background, detailed anime art, masterpiece, best quality',width:640,height:832,quality:'draft',seed:42000+i})
    const bytes=Buffer.from(result.image_base64.split(',').at(-1),'base64')
    const filename='ref'+i+'.jpg'
    fs.writeFileSync(path.join(folder,filename),bytes)
    const entry=await client.studioCharacter.create({data:{...owned,...person,alias:'Thủy thủ',
      userPromptVi:person.name,avatarUrl:'/api/uploads/studio/'+userId+'/'+filename}})
    references.set(digest(bytes),entry.id)
    cast.push(entry)
    console.log('Generated new QA portrait',i,result.width,result.height)
  }
  assert.equal(references.size,2)
  const chapter=await client.studioComicChapter.create({data:{...owned,chapterNumber:1,plannedPages:4,title:'Bến cảng'}})
  const testId=id=>'[data-testid="'+id+'"]'
  const fill=(selector,value)=>page.$eval(selector,(el,v)=>{
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,v)
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },value)
  await page.setViewport({width:1366,height:900})
  await page.goto(base+'/create',{waitUntil:'networkidle2'})
  const form=testId('chapter-beats')
  await page.waitForSelector(form)
  await page.select(testId('create-target-chapter-select'),chapter.id)
  await fill('textarea[rows="4"]','An gặp Minh An ở cầu tàu. Trang đang giữ bí mật của hải đăng.')
  await page.select(form+' select','quick_demo')
  const planning=page.waitForResponse(r=>r.url().endsWith('/chapter-beats'),{timeout:60000})
  await page.click(testId('generate-beats'))
  const planned=await (await planning).json()
  assert.ok(planned.success,planned.message)
  assert.equal(planned.roster.length,2)
  const approve=testId('approve-beats')
  await page.waitForSelector(approve)
  assert.equal(await page.$eval(approve,e=>e.disabled),true)
  await page.waitForSelector(testId('scene-cast')+' [role=alert]')
  await page.select(testId('scene-cast')+' select',cast[0].id)
  await page.waitForSelector(approve+':enabled')
  await page.click(approve)
  await fill('[aria-label="Cảnh 3, nhân vật 1"]','Trang mới')
  assert.equal(await page.$eval(approve,e=>e.checked),false)
  await fill('[aria-label="Cảnh 3, nhân vật 1"]','Trang')
  await page.select('select[aria-label="Chế độ vẽ"]','draft_all')
  await page.click(approve)
  await page.screenshot({path:path.join(cwd,'cast.png')})
  const queued=page.waitForResponse(r=>r.url().endsWith('/jobs')&&r.request().method()==='POST')
  await page.click(testId('queue-chapter'))
  const result=await (await queued).json()
  assert.ok(result.success,result.message)
  const where={...owned,id:result.job.id}
  console.log('4-page QA chapter queued')
  try {
    let job
    for(let i=0;i<900;i++){
      job=await client.studioRenderJob.findUniqueOrThrow({where})
      if(!['QUEUED','SCRIPTING','RENDERING'].includes(job.status)) break
      await delay(1000)
    }
    assert.equal(job.status,'COMPLETED',job.status+' '+job.stageMessage+' '+job.errorMessage)
    const cp=JSON.parse(job.resultJson)
    const pages=await client.studioComicPage.findMany({where:{...owned,chapterId:chapter.id},orderBy:{pageNumber:'asc'}})
    assert.equal(pages.length,4)
    assert.equal(records.length,16)
    assert.equal(scriptCalls(),4)
    const table=[]
    for(const [n,p] of pages.entries()){
      const {panels}=JSON.parse(p.panelsJson)
      assert.equal(panels.length,4)
      for(const [i,panel] of panels.entries()){
        const [action,requested=[]]=shots[n][i]
        const refIds=requested.map(k=>cast[k].id)
        const r=records[4*n+i]
        const expected=requested.length?requested.map(k=>persons[k].name):scenes[n][1]
        assert.deepEqual(panel.charactersInPanel,expected)
        assert.deepEqual(r.ids,refIds)
        assert.equal(r.ip,refIds.length>0)
        assert.equal(r.prompt,panel.imagePromptEn)
        if(n===2) assert.ok(r.prompt.startsWith('1girl, solo'))
        verifyPanelPrompt(r.prompt,{locationAnchorEn:scenes[n][2]},{prompt:action})
        const file=path.resolve(cwd,'public',panel.imageUrl.replace(/^\/(api\/)?/,''))
        assert.ok(file.startsWith(folder+path.sep))
        const {width,height}=await sharp(file).metadata()
        assert.ok(width*height>=520000)
        assert.equal(cp.scriptsByPage[n+1].panels[i].seed,r.seed)
        table.push({page:n+1,panel:i+1,requested:expected,refIds,received:r.ids,ip:r.ip,regional:r.regional,
          file:path.basename(file),width,height,ms:r.ms})
      }
    }
    fs.writeFileSync(path.join(cwd,'cast-table.json'),JSON.stringify(table,null,2))
    console.log('Passed all 16 panel checks',scriptCalls(),'page scripts')
  } finally {
    await client.studioRenderJob.updateMany({where:{...where,status:{in:['QUEUED','SCRIPTING','RENDERING','PAUSED']}},data:{status:'CANCELLED'}})
  }
}
