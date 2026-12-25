import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {verifyFixture} from './v40-context.mjs'
import {measureReader} from './v40-reader.mjs'

if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  assert.ok(process.argv.length===3 || process.argv[3]==='--check-labels','Usage: node scripts/qa/v40-g00.mjs ID [--check-labels]')
  process.argv.splice(3,0,'--base-url','http://127.0.0.1:3098','--v40-g00','--gates')
  // Avoid awaiting a circular dynamic import in the baseline runner.
  void import('./v39-baseline.mjs')
}

function sample(){
  return {freeRamMiB:Math.round(os.freemem()/1048576),gpu:execFileSync('nvidia-smi',
    ['--query-gpu=name,temperature.gpu,memory.used,utilization.gpu','--format=csv,noheader'],
    {encoding:'utf8',windowsHide:true}).trim()}
}

export async function setup({qa,id,uploads}) {
  const blankId=randomUUID()
  await verifyFixture(qa,id,uploads,blankId)
  const start=sample()
  return {close:async()=>{},studioCheck:async({page,cwd,username,projectId,base})=>{
    await verifyFixture(qa,id,uploads,projectId)
    const {userId}=await qa.studioProject.findFirstOrThrow({where:{id:projectId,user:{username}}})
    const folder=path.join(cwd,'public/uploads',blankId)
    assert.equal(fs.realpathSync.native(path.dirname(folder)),path.dirname(folder))
    fs.mkdirSync(folder)
    const urls=[]
    for(let i=1;i<=16;i++){
      const file=i+'.png'
      await sharp({create:{width:860,height:i===16?1360:1680,channels:3,background:{r:30+i*10,g:60,b:120}}})
        .png().toFile(path.join(folder,file))
      urls.push('/api/uploads/'+blankId+'/'+file)
    }
    const owner={projectId,userId}
    const longText='An không lên tàu. Minh đợi đúng 17 phút.\n'.repeat(1000)
    await qa.$transaction(async tx=>{
      const username='qa_'+blankId.slice(0,8)
      const other=await tx.user.create({data:{username,email:username+'@example.invalid',provider:0}})
      await tx.studioProject.create({data:{id:blankId,userId:other.id,title:'QA empty'}})
      await tx.story.create({data:{title:'QA public '+blankId,status:0,isApproved:true,
        chapters:{create:{chapterNumber:1,title:'QA',contentOriginal:longText}}}})
      for(const alias of ['A','B']) await tx.studioCharacter.create({data:{...owner,
        name:'An',alias,userPromptVi:'QA '+alias,appearancePromptEn:'QA '+alias}})
      for(const chapterNumber of [0,1,1.5,2]){
        const chapter=await tx.studioComicChapter.create({data:{...owner,chapterNumber,
          title:'QA '+chapterNumber,plannedPages:chapterNumber===1?15:1,readingMode:'webtoon_scroll'}})
        if(chapterNumber!==1 && chapterNumber!==1.5) continue
        for(const i of chapterNumber===1?Array.from({length:15},(_,n)=>n):[15]){
          const single=i===15
          await tx.studioComicPage.create({data:{...owner,chapterId:chapter.id,chapterNumber,
            pageNumber:i+1,title:'QA '+(i+1),layoutTemplate:single?'single':'webtoon_duo_breath',
            composedImageUrl:urls[i],status:'RENDERED',panelsJson:JSON.stringify(single?[]:
              [1,2].map(panelNumber=>({panelNumber,imageUrl:urls[i]})))}})
        }
      }
    },{timeout:20000})
    const rows=await qa.studioComicPage.findMany({where:owner,orderBy:{pageNumber:'asc'}})
    assert.deepEqual(rows.map(p=>p.composedImageUrl),urls)
    const results=await page.evaluate(async projectId=>{
      const start=performance.now()
      const res=await fetch('/api/studio/projects')
      const headers=performance.now()
      const data=await res.json()
      const project=data.projects.find(p=>p.id===projectId)
      const images=project.pages.map(p=>{const img=new Image(); img.src=p.composedImageUrl; return img})
      await images[0].decode()
      const first=performance.now()
      await Promise.all(images.map(img=>img.decode()))
      return {apiHeadersMs:headers-start,firstDecodeMs:first-start,totalDecodeMs:performance.now()-start,
        pages:images.length,chapters:project.comicChapters.length,authorsProjects:data.projects.length,
        panels:project.pages.reduce((n,p)=>n+JSON.parse(p.panelsJson).length,0)}
    },projectId)
    assert.deepEqual([results.pages,results.chapters,results.authorsProjects,results.panels],[16,4,1,30])
    const reader=await measureReader(page,base,cwd,urls)
    if(process.argv.includes('--layouts')){
      const {checkLayouts}=await import('./v40-g02.mjs')
      await checkLayouts(page,base,cwd)
      if(process.argv.includes('--story')) await (await import('./v40-g04.mjs')).checkStory(page,cwd)
    }
    const report={id,reader,build:fs.readFileSync(path.join(cwd,'.next/BUILD_ID'),'utf8').trim(),
      model:null,mode:'offline synthetic images',faceLock:false,readers:1,cache:'browser disabled',
      start,end:sample(),results}
    fs.writeFileSync(path.join(cwd,'g00.json'),JSON.stringify(report,null,2))
    console.log('G00',report)
  }}
}
