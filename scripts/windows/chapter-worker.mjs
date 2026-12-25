import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {createJiti} from 'jiti'
import {config} from 'dotenv'

if(process.env.LUMINA_MANAGED_WORKER!=='1'||!process.env.LUMINA_STOP_FILE) throw Error('Use the Lumina launcher')
config({quiet:true})
const load=createJiti(import.meta.url,{fsCache:false,alias:{'@':path.resolve('src')}})
const {prisma}=load(path.resolve('src/lib/prisma.ts'))
const {drainChapters}=load(path.resolve('src/lib/studio/chapter-worker.ts'))
const stopping=()=>fs.existsSync(process.env.LUMINA_STOP_FILE)
const base=process.env.LUMINA_WEB_URL || 'http://127.0.0.1:3000'
async function ready(){
  if(stopping()) return false
  const res=await fetch(base+'/api/health',{signal:AbortSignal.timeout(4500)})
  const caps=(await res.json()).capabilities
  return !stopping() && res.ok && caps?.read && caps.render && caps.localAI
}
try {
  const [row]=await prisma.$queryRaw`SELECT DB_NAME() AS db`
  if(process.env.LUMINA_QA_ID){
    if(row.db!=='LuminaV39_QA_'+process.env.LUMINA_QA_ID ||
      fs.realpathSync('public/uploads')!==path.resolve('public/uploads') ||
      path.basename(path.dirname(process.cwd()))!==process.env.LUMINA_QA_ID ||
      (await fetch(base+'/qa.txt').then(r=>r.text()))!==process.env.LUMINA_QA_TOKEN) throw Error('Wrong QA target')
  } else if(row.db!=='LuminaNovel') throw Error('Unexpected database')
  while(!stopping()){
    try { await drainChapters(ready) }
    catch(e){ console.error('Worker retry',e.message) }
    await delay(3000)
  }
} finally { await prisma.$disconnect() }
