// Run in a fresh process with synthetic inputs only. No SQL writes or cloud provider.
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'

const relay='http://127.0.0.1:18093'
const model='lumina-story:4b'
const root=path.resolve('backups/v4/consistency')
export function guardRequest(url,init={}) {
  const parsed=new URL(url)
  assert.equal(parsed.origin,relay)
  assert.ok(['/api/tags','/api/ps','/api/chat','/api/generate'].includes(parsed.pathname))
  if(['/api/chat','/api/generate'].includes(parsed.pathname)){
    const payload=JSON.parse(init.body)
    assert.equal(payload.model,model)
    if(parsed.pathname==='/api/generate') assert.equal(payload.keep_alive,0)
  }
}

export async function runCase(c,prompts,post,ask) {
  const start=performance.now()
  let provider='',text='',status=200
  if (c.group==='translation') {
    const response=await post(new Request('http://127.0.0.1:3098/api/translate/text',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text:c.input,sourceLang:c.lang,targetLang:'vi',mode:'ai'})
    }))
    status=response.status
    const result=await response.json()
    text=result.translatedText??''
    provider=result.provider??''
  } else {
    const systemPrompt=prompts[c.task]+(c.context.length?'\nNgữ cảnh tham khảo, không chép lại: '+c.context.join('\n'):'')
    text=await ask(c.input,[],{forceLocalOnly:true,preferredLocalModel:model,
      onProvider:name=>{provider=name},systemPrompt,maxOutputTokens:256})
  }
  return {caseId:c.id,group:c.group,provider,status,text,wall_ms:Math.round(performance.now()-start)}
}

async function main(){
  const id=process.argv[2]
  assert.match(id??'',/^l01-app-\d+$/)
  const dir=path.join(root,id)
  assert.equal(fs.realpathSync.native(root).toLowerCase(),root.toLowerCase())
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'l01-dev-01/manifest.json')))
  const input=JSON.parse(execFileSync(path.resolve('ai-service/venv/Scripts/python.exe'),
    ['-B','-X','utf8','-c',
     'from development import select_cases; import json; print(json.dumps(select_cases("screen")))'],
    {cwd:path.resolve('scripts/v4/consistency'),encoding:'utf8'}))
  assert.equal(input.length,120)
  Object.assign(process.env,{AI_LOCAL_ONLY:'1',OLLAMA_BASE_URL:relay,
    OLLAMA_MODEL:model,OLLAMA_MANGAKA_MODEL:model,AI_PRIORITY_MODE:'local_first'})
  const original=globalThis.fetch
  let blocked=0,attempts=0,pending=false
  globalThis.fetch=async(url,init)=>{
    try{guardRequest(url,init)}catch(e){blocked++;throw e}
    if(new URL(url).pathname==='/api/chat'){
      assert.equal(pending,false)
      pending=true
      attempts++
      const response=await original(url,{...init,redirect:'error'})
      const result=await response.clone().json()
      assert.equal(result.done,true)
      assert.equal(result.model,model)
      pending=false
      return response
    }
    return original(url,{...init,redirect:'error'})
  }
  const load=createJiti(import.meta.url,{fsCache:false,alias:{'@':path.resolve('src')}})
  const {POST}=load(path.resolve('src/app/api/translate/text/route.ts'))
  const {askGemini}=load(path.resolve('src/lib/gemini.ts'))
  const ps=async()=> (await (await fetch(relay+'/api/ps')).json()).models
  assert.equal((await ps()).length,0)
  const tags=await (await fetch(relay+'/api/tags')).json()
  assert.equal(tags.models.find(x=>x.name===model)?.digest,manifest.models[model])
  fs.mkdirSync(dir)
  console.log=()=>{}
  try{
    for(const c of input){
      if(fs.existsSync(path.join(dir,'STOP')))break
      const before=attempts
      let r
      try{r=await runCase(c,manifest.prompts,POST,askGemini)}
      catch(e){r={caseId:c.id,status:0,error:e.name}}
      fs.appendFileSync(path.join(dir,'attempts.jsonl'),JSON.stringify({...r,calls:attempts-before})+'\n')
      if(pending)throw Error('Unconfirmed request')
    }
    console.error({attempts,blocked})
  }finally{
    if(attempts && !pending && (await ps()).map(r=>r.name).join(',')===model){
      const result=await fetch(relay+'/api/generate',{method:'POST',body:JSON.stringify({model,keep_alive:0,stream:false})})
      assert.ok(result.ok)
      for(let i=0;i<30 && (await ps()).length;i++)await delay(500)
      assert.equal((await ps()).length,0)
    }
  }
}
if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main()
