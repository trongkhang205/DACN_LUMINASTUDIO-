import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { parse } from 'dotenv'
import { PrismaClient } from '@prisma/client'
import sharp from 'sharp'
import { browserCheck } from './v39-browser.mjs'

const id = process.argv[2]
assert.match(id ?? '', /^\d{8}_\d{6}_[a-f0-9]{10}$/)
assert.equal(process.argv[3],'--base-url')
const base = process.argv[4]
assert.equal(base,'http://127.0.0.1:3098')
const db = 'LuminaV39_QA_'+id
const dir = path.resolve('backups',id)
const uploads = path.join(dir,'qa-uploads')
for (const p of [dir,uploads]) assert.equal(fs.realpathSync.native(p).toLowerCase(),p.toLowerCase())
const url = parse(fs.readFileSync('.env')).DATABASE_URL
assert.match(url,/;database=LuminaNovel(?=;|$)/i)
const datasourceUrl = url.replace(/;database=LuminaNovel(?=;|$)/i,';database='+db)
const source = new PrismaClient({datasourceUrl:url})
const qa = new PrismaClient({datasourceUrl})
const ids=['348ce9d3-e705-4555-ae68-16de7b09b625','77913623-5454-4f11-a7e6-a581d3ba68a6']
const hash = data => createHash('sha256').update(data).digest('hex')
async function verifyDb(client, expected) {
  const [row]=await client.$queryRawUnsafe('SELECT DB_NAME() AS db')
  assert.equal(row.db,expected)
}
const ordered={orderBy:{id:'asc'}}
async function snapshot(client) {
  const rows=await client.studioProject.findMany({where:{id:{in:ids}},...ordered,
    include:{pages:ordered,comicChapters:ordered,characters:ordered,novelChapters:ordered}})
  assert.equal(rows.length,2)
  return rows.map(({views,likesCount,updatedAt,...item})=>({
    digest:hash(JSON.stringify(item)), chapters:item.comicChapters.length, pages:item.pages.length,
    characters:item.characters.length, images:item.pages.map(p=>p.composedImageUrl)
  }))
}
const catalog = process.argv[5]==='--catalog'
const cast = process.argv[5]==='--cast'
const content = process.argv[5]==='--content'
const restart = process.argv[5]==='--restart'
const studio = ['--studio','--studio-before'].includes(process.argv[5])
let server, renderer
try {
  await verifyDb(source,'LuminaNovel')
  await verifyDb(qa,db)
  const v40 = process.argv[5] === '--v40-g00' ? await import('./v40-g00.mjs') : null
  if (v40) renderer = await v40.setup({qa,id,uploads})
  assert.equal(await qa.studioRenderJob.count({where:{status:{notIn:['COMPLETED','CANCELLED','FAILED']}}}),0)
  assert.equal(await qa.mangaTranslationJob.count({where:{status:{notIn:['COMPLETED','FAILED']}}}),0)
  const before=await snapshot(source)
  assert.deepEqual(await snapshot(qa),before)
  console.log('Demo snapshots',before.map(({images,...m})=>m))
  const {images}=JSON.parse(fs.readFileSync(path.join(dir,'verified.json')))
  for(const [name,sha] of Object.entries(images)){
    const file=path.resolve(uploads,name)
    assert.ok(fs.realpathSync.native(file).toLowerCase().startsWith(uploads.toLowerCase()+path.sep))
    assert.equal(hash(fs.readFileSync(file)),sha)
    await sharp(file,{failOn:'error'}).resize(8,8).raw().toBuffer()
  }
  const pages=before.flatMap(p=>p.images)
  for (const href of pages) assert.ok(images[href?.replace(/^\/(?:api\/)?uploads\//,'')],href?.slice(0,70))
  console.log('Decoded',Object.keys(images).length,'images. Matched',pages.length,'pages')
  const token=randomBytes(12).toString('hex')
  const cwd=fs.mkdtempSync(path.join(dir,'web-'))
  const v41 = process.argv[5] === '--v41' ? await import('./v41-g00.mjs') : null
  if(v41) {
    v41.checkBuild(dir,cwd)
    fs.writeFileSync(path.join(cwd,'baseline.json'),JSON.stringify({demos:before.map(({images,...m})=>m),imageCount:Object.keys(images).length},null,2))
  }
  console.log('QA',path.basename(cwd))
  for(const item of ['src','prisma','package.json','package-lock.json','postcss.config.mjs','tsconfig.json','next.config.ts','next-env.d.ts','public']){
    fs.cpSync(item,path.join(cwd,item),{recursive:true,filter:p=>path.resolve(p)!==path.resolve('public/uploads')})
  }
  fs.cpSync(uploads,path.join(cwd,'public/uploads'),{recursive:true})
  fs.writeFileSync(path.join(cwd,'public/qa.txt'),token)
  const config=path.join(cwd,'next.config.ts')
  fs.writeFileSync(config,fs.readFileSync(config,'utf8').replace('reactStrictMode: true,','reactStrictMode: true, experimental:{cpus:2}, outputFileTracingRoot:process.cwd(),'))
  // Use ancestor node_modules. Never install into a junction or share build output.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|pathext|systemroot|windir|appdata|localappdata|userprofile|comspec|temp|tmp|programfiles|os|homedrive|homepath|number_of_processors)$/i.test(k)))
  Object.assign(env,{DATABASE_URL:datasourceUrl,NEXTAUTH_URL:base,NEXTAUTH_SECRET:randomBytes(36).toString('hex'),AI_LOCAL_ONLY:'true',
    AI_SERVICE_URL:'http://127.0.0.1:1',OLLAMA_BASE_URL:'http://127.0.0.1:1',LOCAL_COMIC_RENDERER_URL:'http://127.0.0.1:1',
    COMIC_RENDERER_WORKERS:'http://127.0.0.1:1',NEXT_TELEMETRY_DISABLED:'1'})
  if (content || restart || process.argv.includes('--gates')) {
    for(const file of ['vitest.config.ts','eslint.config.mjs']) fs.copyFileSync(file,path.join(cwd,file))
    const check=(name,cmd,args=[],shell=false)=>{
      const out=fs.openSync(path.join(cwd,name+'.log'),'w')
      const run=spawnSync(cmd,args,{cwd,shell,env,windowsHide:true,stdio:['ignore',out,out]})
      fs.closeSync(out)
      const lines=fs.readFileSync(path.join(cwd,name+'.log'),'utf8').trim().split(/\r?\n/)
      console.log(name,run.status,lines.slice(-6).join('\n'))
      if(v40 || process.argv.includes('--gates') || name!=='lint'||run.status!==1) assert.equal(run.status,0,'Check '+name+'.log')
    }
    check('tsc','npx.cmd tsc --noEmit',[],true)
    check('vitest','npx.cmd vitest run',[],true)
    env.PYTHONPYCACHEPREFIX=path.join(cwd,'pycache')
    const ai=fs.readdirSync('ai-service').filter(f=>f.endsWith('.py')).map(f=>path.resolve('ai-service',f))
    check('ai-'+ai.length,path.resolve('ai-service/venv/Scripts/python.exe'),['-m','py_compile',...ai])
    if(v40 || process.argv.includes('--gates')) check('ai-unit',path.resolve('ai-service/venv/Scripts/python.exe'),['-m','unittest','discover','-s',path.resolve('ai-service/tests'),'-p','test_*.py'])
    check('renderer','D:/MyLocalAIGateway/venv_comic/Scripts/python.exe',['-m','py_compile',path.resolve('scripts/windows/gpu_host.py'),
      'D:/MyLocalAIGateway/comic_renderer/server.py','D:/MyLocalAIGateway/comic_renderer/face_detector.py'])
    if(v41){
      for(const name of ['train.jsonl','valid.jsonl']){
        fs.cpSync(path.resolve('backups/v4',name),path.join(cwd,'backups/v4',name))
      }
      const python=path.resolve('ai-service/venv/Scripts/python.exe')
      check('v4-compile',python,['-m','py_compile',path.resolve('scripts/v4/train.py'),path.resolve('scripts/v4/reviewed.py')])
      check('v4-unit',python,['-m','unittest','discover','-s',path.resolve('scripts/v4'),'-p','test_*.py'])
    }
    check('lint','npm.cmd run lint',[],true)
  }
  if(studio){
    // Count SQL events only in the disposable QA build. Never record SQL or parameters.
    const file=path.join(cwd,'src/lib/prisma.ts')
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace("log: ['error', 'warn']", "log: ['error', 'warn', { emit:'event', level:'query' }]")
      + "\nimport {appendFileSync} from 'node:fs'\nprisma.$on('query' as never,()=>appendFileSync('queries.txt','1'))\n")
    const {measure}=await import('./v39-studio.mjs')
    renderer={studioCheck:ctx=>measure(ctx,process.argv[5]==='--studio-before'),close:async()=>{}}
  }
  const log=fs.openSync(path.join(cwd,'build.log'),'w')
  const result=spawnSync('npm.cmd run build',{cwd,shell:true,env,stdio:['ignore',log,log]})
  fs.closeSync(log)
  assert.equal(result.status,0,'See '+path.join(cwd,'build.log'))
  console.log('Build',fs.readFileSync(path.join(cwd,'.next/BUILD_ID'),'utf8'))
  if(restart) {
    const {startRestart}=await import('./v39-restart.mjs')
    renderer=await startRestart({cwd,env,base,token,qa,id})
  }
  if(content){
    const {startContent}=await import('./v39-text-browser.mjs')
    renderer=await startContent()
    Object.assign(env,{AI_SERVICE_URL:renderer.url,OLLAMA_BASE_URL:renderer.url,AI_LOCAL_ONLY:'0',OLLAMA_MODEL:'fixture',V39_CONTENT:'1'})
  }
  if(cast){
    assert.equal(await source.studioRenderJob.count({where:{status:{in:['QUEUED','SCRIPTING','CASTING','RENDERING','COMPOSING']}}}),0,'Production is busy')
    const {startCastRenderer}=await import('./v39-cast.mjs')
    renderer=await startCastRenderer(cwd,token)
    Object.assign(env,{AI_SERVICE_URL:renderer.url,LOCAL_COMIC_RENDERER_URL:renderer.url,
      COMIC_RENDERER_WORKERS:renderer.url,OLLAMA_BASE_URL:renderer.url,AI_LOCAL_ONLY:'1',V39_CAST:'1'})
  }
  if(catalog){
    const {startRenderer}=await import('./v39-catalog.mjs')
    renderer=await startRenderer()
    Object.assign(env,{AI_SERVICE_URL:renderer.url,LOCAL_COMIC_RENDERER_URL:renderer.url,
      COMIC_RENDERER_WORKERS:renderer.url,V39_FAULT_URL:'/qa-fault-'+token})
  }
  async function launchWeb(){
    if(server && server.exitCode===null){
      const done=new Promise(resolve=>server.once('exit',resolve))
      server.kill()
      await done
    }
    server=spawn(process.execPath,['--require',path.resolve('scripts/qa/v39-offline.cjs'),path.resolve('node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p','3098'],{cwd,env,stdio:'inherit'})
    for(let i=0;i<60;i++){
      if (server.exitCode!==null) throw Error('Server exited')
      if (await fetch(base+'/qa.txt').then(r=>r.text()).catch(()=>'')===token) break
      await delay(500)
    }
    assert.equal(await fetch(base+'/qa.txt').then(r=>r.text()),token)
  }
  await launchWeb()
  await browserCheck(base,token,cwd,pages,qa,renderer)
  if(v41) await v41.verifyWeb({base,cwd,qa,env,token})
  if(restart) {
    await renderer.afterClose(launchWeb)
    await renderer.close()
    renderer=null
  }
  assert.equal(await qa.studioRenderJob.count({where:{status:{notIn:['COMPLETED','CANCELLED','FAILED']}}}),0)
  assert.deepEqual(await snapshot(qa),before)
  assert.deepEqual(await snapshot(source),before)
  console.log('Source and QA demos unchanged')
  
} finally {
  if(server && server.exitCode===null) server.kill()
  await renderer?.close()
  await Promise.all([source.$disconnect(),qa.$disconnect()])
}
