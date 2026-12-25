import assert from 'node:assert/strict'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {verifyFixture} from './v40-context.mjs'

if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const before=process.argv[3]==='--before'
  process.argv.splice(3,Infinity,'--base-url','http://127.0.0.1:3098','--g01',...(before?['--before']:[]))
  void import('./v39-acceptance.mjs')
}

export async function checkTargets({qa,id,author,projectId,dir}){
  const uploads=path.join(dir,'qa-uploads')
  const userId=author.user.id
  const otherId=randomUUID()
  for(const target of [projectId,otherId])await verifyFixture(qa,id,uploads,target)
  const owner={projectId,userId}
  const renderedImageDataUrl='data:image/png;base64,'+(await sharp({create:{width:860,height:1360,channels:3,background:'#101120'}}).png().toBuffer()).toString('base64')
  const other=await qa.studioProject.create({data:{id:otherId,userId,title:'QA other'}})
  const chapter=(n,extra={})=>qa.studioComicChapter.create({data:{...owner,chapterNumber:n,title:'QA '+n,...extra}})
  await chapter(1)
  const fraction=await chapter(1.5)
  const published=await chapter(2,{status:'PUBLISHED',publishedChapterId:randomUUID()})
  const foreign=await chapter(3,{projectId:other.id})
  const deleted=await chapter(4)
  await qa.studioComicChapter.delete({where:{id:deleted.id}})
  const outcomes=[]
  const counts=async()=>JSON.stringify(await qa.studioComicChapter.findMany({where:{userId},orderBy:{id:'asc'},select:{id:true,_count:{select:{pages:true}}}}))
  for(const method of ['POST','PATCH']){
    for(const [name,target] of Object.entries({deleted,foreign,published,fraction})){
      const before=await counts()
      const body={projectId,chapterId:target.id,title:method+' '+name,
        ...(method==='POST'?{panels:[{panelNumber:1}],composeNow:false}:{renderedImageDataUrl})}
      const status=await author.page.evaluate(async({body,method})=>(await fetch('/api/studio/pages',{
        method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).status,{body,method})
      const row=await qa.studioComicPage.findFirst({where:{...owner,title:body.title}})
      const changed=before!==await counts()
      const ok=name==='fraction'?status<300&&changed&&row?.chapterId===fraction.id&&row.chapterNumber===1.5:
        [404,409].includes(status)&&!changed&&!row
      outcomes.push({method,name,status,changed,number:row?.chapterNumber,ok})
    }
  }
  console.table(outcomes)
  if(process.argv.includes('--before'))assert.ok(outcomes.some(o=>!o.ok))
  else {
    assert.ok(outcomes.every(o=>o.ok),'G01 chapter targets')
    const page=await qa.studioComicPage.findFirstOrThrow({where:{...owner,title:'PATCH fraction'}})
    const stale=await author.page.evaluate(async({projectId,pageId,renderedImageDataUrl})=>{
      const expectedUpdatedAt='2001-01-01T00:00:00.000Z'
      const responses=[]
      for(const method of ['POST','PATCH','PUT','DELETE']){
        const url='/api/studio/pages'+(method==='DELETE'?'?'+new URLSearchParams({pageId,expectedUpdatedAt}):'')
        const res=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:method==='DELETE'?undefined:
          JSON.stringify({projectId,pageId,title:'stale',expectedUpdatedAt,renderedImageDataUrl,panels:[{}],composeNow:false})})
        responses.push(res.status)
      }
      return responses
    },{projectId,pageId:page.id,renderedImageDataUrl})
    assert.deepEqual(stale,[409,409,409,409])
    assert.deepEqual(await qa.studioComicPage.findUnique({where:{id:page.id}}),page)
    console.log('G01 stale writes',stale)
    const job=await qa.studioRenderJob.create({data:{...owner,jobType:'chapter_production',status:'PAUSED',payloadJson:'{}'}})
    try {
      const statuses=await author.page.evaluate(async({projectId,pageId,chapterId})=>{
        const post=async(url,data)=> (await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})).status
        const base='/api/studio/projects/'+projectId
        return [
          await post('/api/studio/pages',{projectId,chapterId,title:'busy',panels:[{}],composeNow:false}),
          await post(base+'/chapters',{action:'reorder_pages',pageOrders:[{pageId,pageNumber:1}]}),
          await post(base+'/publish-catalog',{})
        ]
      },{projectId,pageId:page.id,chapterId:fraction.id})
      assert.deepEqual(statuses,[409,409,409])
      assert.deepEqual(await qa.studioComicPage.findUnique({where:{id:page.id}}),page)
      console.log('G01 busy project',statuses)
    } finally {
      await qa.studioRenderJob.delete({where:{id:job.id}})
    }
    const versions=await author.page.evaluate(async({projectId,pageId,expectedUpdatedAt,renderedImageDataUrl})=>{
      const write=async(title)=>fetch('/api/studio/pages',{method:'PATCH',headers:{'content-type':'application/json'},
        body:JSON.stringify({projectId,pageId,title,expectedUpdatedAt,renderedImageDataUrl})})
      const pair=await Promise.all([write('tab one'),write('tab two')])
      const success=pair.find(r=>r.ok)
      const statuses=pair.map(r=>r.status).sort()
      if(!success)return {statuses}
      const current=(await success.json()).page
      const restore=await fetch('/api/studio/pages',{method:'PUT',headers:{'content-type':'application/json'},
        body:JSON.stringify({pageId,expectedUpdatedAt:current.updatedAt,action:'restore_previous'})})
      return {statuses,restore:restore.status}
    },{projectId,pageId:page.id,expectedUpdatedAt:page.updatedAt.toISOString(),renderedImageDataUrl})
    assert.deepEqual(versions,{statuses:[200,409],restore:200})
    const restored=await qa.studioComicPage.findUniqueOrThrow({where:{id:page.id}})
    assert.equal(restored.composedImageUrl,page.composedImageUrl)
    assert.equal(restored.chapterId,page.chapterId)
    console.log('G01 concurrent edits',versions)
  }
}
