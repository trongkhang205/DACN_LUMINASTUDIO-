import fs from 'node:fs'
import path from 'node:path'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {PrismaClient} from '@prisma/client'
import {parse} from 'dotenv'

const id=process.argv[2]
assert.match(id??'',/^\d{8}_\d{6}_[a-f0-9]{10}$/)
const dir=path.resolve('backups',id)
for(const p of [dir,path.join(dir,'qa-uploads')]) assert.equal(fs.realpathSync.native(p),p)
const source=new PrismaClient({datasourceUrl:parse(fs.readFileSync('.env')).DATABASE_URL})
try {
  assert.equal((await source.$queryRaw`SELECT DB_NAME() AS db`)[0].db,'LuminaNovel')
  assert.equal(await source.studioRenderJob.count({where:{status:{in:['QUEUED','SCRIPTING','CASTING','RENDERING','COMPOSING']}}}),0)
}finally{await source.$disconnect()}
assert.ok(Number(execFileSync('nvidia-smi',['--query-gpu=memory.used','--format=csv,noheader,nounits']))<1800)
if(process.argv[3]==='--v40-baseline'){
  const done=fs.readdirSync(dir).find(f=>f.startsWith('gpu-')&&fs.existsSync(path.join(dir,f,'g00-complete.json')))
  if(done && !process.argv.includes('--repeat')){
    console.log('Already measured',done)
    process.exit(0)
  }
}
const run=fs.mkdtempSync(path.join(dir,'gpu-'))
console.log('QA',path.basename(run))
const aiPython=path.resolve('ai-service/venv/Scripts/python.exe')
const host=path.resolve('scripts/windows/gpu_host.py')
const secret=randomBytes(32).toString('hex')
const events=path.join(run,'gpu.jsonl')
const env={...process.env,LUMINA_GPU_LOG:events,LUMINA_GPU_DIR:path.join(run,'gate'),LUMINA_OLLAMA_PORT:'11439',LUMINA_RENDERER_PORT:'18092',LUMINA_AI_PORT:'8099',
  OLLAMA_HOST:'127.0.0.1:11439',OLLAMA_MODELS:'D:/MyLocalAIGateway/models/ollama',OLLAMA_NOPRUNE:'1',
  OLLAMA_NO_CLOUD:'1',OLLAMA_NUM_PARALLEL:'1',OLLAMA_MAX_LOADED_MODELS:'1',OLLAMA_MODEL:'lumina-story:4b',OLLAMA_STUDIO_MODEL:'lumina-story:4b',
  OLLAMA_BASE_URL:'http://127.0.0.1:18093',AI_SERVICE_SECRET:secret,AI_LOCAL_ONLY:'1',PYTHONUTF8:'1',
  MANGA_WARMUP_ON_BOOT:'0',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'}
const children=[]
function start(file,args,cwd,name){
  const log=fs.openSync(path.join(run,name+'.log'),'wx')
  const proc=spawn(file,args,{env,cwd,windowsHide:true,stdio:['ignore',log,log]})
  fs.closeSync(log)
  children.push(proc)
}
const url=port=>'http://127.0.0.1:'+port
const call=async(port,endpoint,body)=>{
  const form=body instanceof FormData
  const response=await fetch(url(port)+endpoint,{method:body?'POST':'GET',
    headers:{...(!form?{'content-type':'application/json'}:{}),...(port===8099?{'X-Internal-API-Key':secret}:{})},
    body:form?body:JSON.stringify(body)})
  if(!response.ok) throw Error(endpoint+' '+response.status+' '+(await response.text()).slice(0,130))
  return response.json()
}
const ready=async(port,route)=>{
  for(let n=0;n<240;n++){
    if(children.some(c=>c.exitCode!==null)) throw Error('QA service exited')
    const data=await call(port,route).catch(()=>null)
    if(data) return data
    await delay(1000)
  }
  throw Error('QA service unavailable '+port)
}
const model='lumina-story:4b'
let owned=false
try{
  for(const port of [8099,18092,18093,11439]){
    const net=await import('node:net')
    const probe=net.createServer()
    probe.listen(port,'127.0.0.1')
    await once(probe,'listening')
    await new Promise(resolve=>probe.close(resolve))
  }
  start(path.join(process.env.LOCALAPPDATA,'Programs/Ollama/ollama.exe'),['serve'],run,'ollama')
  start(aiPython,['-B',host,'relay','18093'],run,'relay')
  if(process.argv[3]==='--v40-story'){
    const tags=await ready(18093,'/api/tags')
    assert.ok(tags.models.some(m=>m.name===model))
    owned=true
    const {measureStory}=await import('./v40-g04.mjs')
    await measureStory({run,model,call})
  }else{
  start(aiPython,['-B','-u','-c',`import sys,uvicorn
def offline(event,args):
    if event == 'socket.connect' and args[1][0] not in ('127.0.0.1','::1','localhost'):
        raise PermissionError('Offline QA')
sys.addaudithook(offline)
uvicorn.run('main:app',host='127.0.0.1',port=8099)`],path.resolve('ai-service'),'ai')
  if(process.argv[3]==='--v40-translation'){
    assert.ok((await ready(18093,'/api/tags')).models.some(m=>m.name===model))
    assert.ok((await ready(8099,'/health')).shared_gpu_gate)
    owned=true
    const {measureTranslation}=await import('./v40-translation-benchmark.mjs')
    await measureTranslation({call,run,model})
  }else{
  start('D:/MyLocalAIGateway/venv_comic/Scripts/python.exe',['-B','-u',host,'renderer','18092'],'D:/MyLocalAIGateway/comic_renderer','renderer')
  const tags=await ready(18093,'/api/tags')
  assert.ok(tags.models.some(m=>m.name===model))
  const ai=await ready(8099,'/health')
  const renderer=await ready(18092,'/health')
  assert.ok(ai.shared_gpu_gate && renderer.cuda && renderer.model_ready)
  owned=true
  console.log('Services ready')
  const bytes=await sharp(Buffer.from('<svg width="768" height="1024"><rect width="100%" height="100%" fill="white"/><ellipse cx="384" cy="320" rx="270" ry="145" fill="white" stroke="black" stroke-width="6"/><text x="205" y="335" font-size="52" font-family="Arial">Hello, sailor!</text></svg>')).png().toBuffer()
  const input=()=>{const form=new FormData();form.set('file',new Blob([bytes],{type:'image/png'}),'qa.png');form.set('source_lang','en');form.set('target_lang','vi');return form}
  const page=input()
  page.set('manual_bubbles_json',JSON.stringify([{id:'bubble_1',x:190,y:263,width:380,height:100,originalText:'Hello, sailor!'}]))
  if (process.argv[3] === '--v40-pairs') {
    const { measurePairs } = await import('./v40-g08-pairs.mjs')
    await measurePairs({ run, call, model })
  }
  if (process.argv[3] === '--v40-thermal') {
    const { measureThermal } = await import('./v40-g08-pairs.mjs')
    await measureThermal({ run, call })
  }
  if(process.argv[3]==='--v40-baseline'){
    const {measureFrames}=await import('./v40-frames.mjs')
    await measureFrames({id,run,call})
  }
  const jobs=await Promise.allSettled([
    call(18092,'/api/v1/generate',{prompt:'empty pier, lighthouse, blue sky, anime illustration',width:640,height:832,seed:39205,quality:'draft'}),
    call(8099,'/api/v1/detect-ocr',input()),
    call(8099,'/api/v1/pipeline/process-page',page),
    call(18093,'/api/generate',{model,prompt:'Respond with the word ready.',stream:false,think:false,keep_alive:0,options:{num_predict:8}}),
  ])
  for(const r of jobs) if(r.status==='rejected') console.error(r.reason)
  assert.ok(jobs.every(r=>r.status==='fulfilled'))
  const [frame,ocr,translation,llm]=jobs.map(j=>j.value)
  console.log('Frame',frame.width,frame.height,'OCR',ocr.status,'Pipeline',translation.status,translation.bubbles?.[0]?.provider,'Ollama',llm.done)
  assert.ok(ocr.bubbles.every(b=>!('_segCrop' in b) && !('_segOrigin' in b)))
  assert.ok(!fs.readFileSync(path.join(run,'ai.log'),'utf8').includes('Offline QA'))
  assert.ok(frame.image_base64 && ocr.status==='SUCCESS' && translation.final_image_base64 && llm.done)
  const rows=fs.readFileSync(events,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line))
  const kinds=new Set()
  for(let i=0;i<rows.length;i+=2){
    const [entry,exit]=rows.slice(i,i+2)
    assert.equal(entry.event,'enter')
    assert.equal(exit.event,'exit')
    assert.equal(exit.ticket,entry.ticket)
    kinds.add(entry.kind)
    console.log(entry.kind,'wait',entry.wait_ms,'duration',Math.round((exit.at-entry.at)/1e6),'MiB',entry.memory_mib,'queued',entry.queued)
  }
  for(const name of ['renderer','manga-inference','ollama']) assert.ok(kinds.has(name),name)
  console.log('GPU serialization PASS',rows.length/2)
  if(process.argv[3]==='--v40-baseline'){
    fs.writeFileSync(path.join(run,'g00-complete.json'),JSON.stringify({pairs:rows.length/2,model}))
  }
  }
  }
}finally{
  try { if(owned){
    if(!['--v40-story','--v40-translation'].includes(process.argv[3])) await call(18092,'/api/v1/unload',{}).catch(()=>{})
    await call(8099,'/api/v1/release-gpu',{}).catch(()=>{})
    for(const row of (await call(11439,'/api/ps')).models) {
      await call(18093,'/api/generate',{model:row.name,stream:false,keep_alive:0}).catch(()=>{})
    }
    for(let i=0;i<50 && (await call(11439,'/api/ps')).models.length;i++) await delay(200)
    console.log('QA models remaining',(await call(11439,'/api/ps').catch(()=>({}))).models?.length)
  }
  } finally { for(const child of children.reverse()) if(child.exitCode===null && child.pid){
    const stopped=once(child,'exit')
    child.kill()
    await stopped
  }}
}
