import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import {execFileSync, spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {parse} from 'dotenv'
import {PrismaClient} from '@prisma/client'
import {assertQaContext} from '../../src/__tests__/support/v40-context.mjs'

const base='http://127.0.0.1:3098'
export function checkBuild(dir,cwd) {
  assert.equal(path.dirname(cwd),dir)
  assert.match(path.basename(cwd),/^web-[a-z0-9]{6}$/i)
  assert.equal(fs.realpathSync.native(cwd),cwd)
  assert.ok(!fs.existsSync(path.join(cwd,'.next')))
}
function verifyIdentity(id,db,uploads) {
  assertQaContext({id,db,uploads,projectId:'00000000-0000-4000-8000-000000000001'})
}
async function freePort() {
  const server=net.createServer()
  await new Promise((resolve,reject)=>server.once('error',reject).listen(3098,'127.0.0.1',resolve))
  await new Promise(resolve=>server.close(resolve))
}
export async function verifyWeb({base,cwd,qa,env,token}) {
  assert.equal(await fetch(base+'/qa.txt').then(r=>r.text()),token)
  assert.equal((await fetch(base+'/api/health')).status,200)
  const group=process.argv[7]
  const {measure}=await import('./v41-measure.mjs')
  await measure({base,cwd,qa,group,env})
}
export async function preflight(id) {
  assert.match(id??'',/^\d{8}_\d{6}_[a-f0-9]{10}$/)
  const dir=path.resolve('backups',id)
  const uploads=fs.realpathSync.native(path.join(dir,'qa-uploads'))
  const name='LuminaV39_QA_'+id
  assert.throws(()=>verifyIdentity(id,'LuminaNovel',uploads))
  assert.throws(()=>verifyIdentity(id,name,path.resolve('public/uploads')))
  assert.throws(()=>checkBuild(dir,process.cwd()))
  verifyIdentity(id,name,uploads)
  const config=parse(fs.readFileSync('.env'))
  const url=config.DATABASE_URL
  assert.match(url,/;database=LuminaNovel(?=;|$)/i)
  assert.equal(url.match(/;database=/gi)?.length,1)
  const qa=new PrismaClient({datasourceUrl:url.replace(/;database=LuminaNovel(?=;|$)/i,';database='+name)})
  try{
    const [row]=await qa.$queryRaw`SELECT DB_NAME() AS db,
      OBJECT_ID('dbo.V39ChapterText','V') AS viewId, OBJECT_ID('dbo.V39GlossaryRevision','TR') AS triggerId,
      OBJECTPROPERTY(OBJECT_ID('dbo.V39GlossaryRevision'),'ExecIsTriggerDisabled') AS disabled`
    verifyIdentity(id,row.db,uploads)
    assert.ok(row.triggerId && row.viewId && row.disabled===0)
    console.log('QA identity',row,'rows',await qa.story.count(),await qa.chapter.count(),await qa.storyGlossary.count())
  } finally {await qa.$disconnect()}
  await freePort()
  const probe="import sys;sys.path.insert(0,'ai-service');import gpu_gate as g; p=g.state_dir();assert not g.unconfirmed_backend() and not list(p.glob('*.waiting')); f=open(p/'single-flight.lock','a+b');g._try_lock(f);f.close()"
  execFileSync(path.resolve('ai-service/venv/Scripts/python.exe'),['-c',probe])
  console.log('GPU lock free, QA port free, memory MiB',Math.round(os.freemem()/2**20),Math.round(os.totalmem()/2**20))
  console.log('Models configured',config.OLLAMA_MODEL,config.OLLAMA_STUDIO_MODEL)
  console.log(execFileSync('nvidia-smi',['--query-compute-apps=pid,process_name','--format=csv'],{encoding:'utf8'}))
}
if (path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [, ,id,group='g00']=process.argv
  assert.match(group,/^g0[012]$/)
  await preflight(id)
  const dir=path.resolve('backups',id)
  const existing=new Set(fs.readdirSync(dir))
  for (const args of [['v39-baseline','--v41','--gates',group],['v39-acceptance','--v41',group]]){
    if(args[0]==='v39-acceptance'){
      const builds=fs.readdirSync(dir).filter(n=>!existing.has(n)&&/^web-[a-z0-9]{6}$/i.test(n))
      assert.equal(builds.length,1)
      args.push(builds[0])
    }
    await freePort()
    const run=spawnSync(process.execPath,['scripts/qa/'+args[0]+'.mjs',id,'--base-url',base,...args.slice(1)],{stdio:'inherit',windowsHide:true})
    assert.equal(run.status,0,args[0])
  }
  await freePort()
}
