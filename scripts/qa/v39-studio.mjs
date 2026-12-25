import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,5)
  process.argv.push('--studio','--gates')
  void import('./v39-baseline.mjs')
}

export async function measure({page,client,cwd,username,projectId,base},before){
  const {userId}=await client.studioProject.findFirstOrThrow({where:{id:projectId,user:{username}}})
  assert.equal(await client.studioProject.count({where:{userId}}),1)
  const counter=path.join(cwd,'queries.txt')
  const targets=before
    ? [{label:'legacy',url:'/api/studio/projects'}]
    : [{label:'legacy',url:'/api/studio/projects'},{label:'summary',url:'/api/studio/projects?view=summary&page=1&pageSize=20'}]

  let seeded=0
  for(const n of [1,10,100]){
    while(seeded<n){
      const p=seeded?await client.studioProject.create({data:{userId,title:'Fixture '+seeded}}):{id:projectId}
      await client.studioComicPage.create({data:{userId,projectId:p.id,title:'QA',panelsJson:JSON.stringify([{text:'sample'.repeat(1500)}])}})
      seeded++
    }
    for(const t of targets){
      const request=()=>page.evaluate(async url=>{
        const t0=performance.now()
        const response=await fetch(url,{cache:'no-store'})
        const bytes=await response.arrayBuffer()
        const ms=performance.now()-t0
        const json=JSON.parse(new TextDecoder().decode(bytes))
        if(!response.ok||!json.projects)throw Error('HTTP '+response.status)
        return {ms,bytes:bytes.byteLength,total:json.pagination?.totalItems??json.projects.length,count:json.projects.length}
      },t.url)
      await request()
      await delay(80)
      const offset=fs.statSync(counter).size
      const samples=[]
      for(let i=0;i<20;i++)samples.push(await request())
      await delay(80)
      const queries=(fs.statSync(counter).size-offset)/samples.length
      const {ms,bytes,total,count}=samples.sort((a,b)=>a.ms-b.ms)[18]
      assert.equal(total,n)
      assert.equal(count,t.label==='legacy'?n:Math.min(n,20))
      assert.ok(queries>0)
      console.log('Studio measurement',JSON.stringify({mode:t.label,n,queries,p95:Number(ms.toFixed(2)),bytes,count}))
    }
  }

  // 06.2 Chapter delta check
  const chapter=await client.studioComicChapter.create({data:{projectId,userId,chapterNumber:1,title:'QA Delta Chap',status:'RENDERING'}})
  const p1=await client.studioComicPage.create({data:{projectId,userId,chapterId:chapter.id,pageNumber:1,title:'P1',panelsJson:'[]',composedImageUrl:'/u/p1.jpg'}})
  const p2=await client.studioComicPage.create({data:{projectId,userId,chapterId:chapter.id,pageNumber:2,title:'P2',panelsJson:'[]',composedImageUrl:'/u/p2_draft.jpg'}})
  const d1=await page.evaluate(async url=>(await fetch(url,{cache:'no-store'})).json(),`/api/studio/projects/${projectId}/chapters?chapterId=${chapter.id}`)
  assert.equal(d1.pages.length,2)
  await client.studioComicPage.update({where:{id:p2.id},data:{composedImageUrl:'/u/p2_ultra.jpg'}})
  const versions=d1.pages.map(p=>`${p.id}:${p.pageVersion}`).join(',')
  const d2=await page.evaluate(async url=>(await fetch(url,{cache:'no-store'})).json(),`/api/studio/projects/${projectId}/chapters?chapterId=${chapter.id}&versions=${encodeURIComponent(versions)}`)
  assert.equal(d2.pages.length,1)
  assert.equal(d2.pages[0].id,p2.id)
  assert.equal(d2.pageOrder.length,2)
  console.log('Studio delta check',JSON.stringify({firstCount:d1.pages.length,upgradeDeltaCount:d2.pages.length,upgradedId:d2.pages[0].id}))

  // 06.3 & 06.4 UI mode selector + keyboard + 390x844 & 1366x900 Light/Dark check
  for(const [w,h] of [[1366,900],[390,844]]){
    await page.setViewport({width:w,height:h})
    for(const theme of ['light','dark']){
      await page.goto(`${base}/create?tab=prompt-comic`,{waitUntil:'networkidle2'})
      await page.evaluate(t=>{
        document.documentElement.setAttribute('data-theme',t)
        document.documentElement.classList.toggle('dark',t==='dark')
        document.documentElement.classList.toggle('light',t==='light')
      },theme)
      await page.waitForSelector('[data-testid="production-mode-selector"]',{timeout:15000})
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)
      assert.ok(overflow<=2,`Horizontal overflow ${overflow}px at ${w}x${h} ${theme}`)
      const countVisible=(sel)=>page.evaluate(s=>Array.from(document.querySelectorAll(s)).filter(el=>el.offsetParent!==null).length,sel)
      assert.equal(await countVisible('[data-testid="create-time-estimate"]'),1,'Quick page estimate should be visible in quick_page mode')
      // Keyboard ArrowRight switches from quick_page -> chapter_production
      await page.evaluate(()=>{
        const btn=Array.from(document.querySelectorAll('[data-testid="mode-quick-page"]')).find(el=>el.offsetParent!==null)
        if(!btn)throw Error('Visible quick-page button not found')
        btn.focus()
      })
      await page.keyboard.press('ArrowRight')
      await page.waitForSelector('[data-testid="chapter-beats"]',{timeout:8000})
      assert.equal(await countVisible('[data-testid="create-time-estimate"]'),0,'Quick page estimate should be hidden in chapter_production mode')
      // Switch back via ArrowLeft
      await page.evaluate(()=>{
        const btn=Array.from(document.querySelectorAll('[data-testid="mode-chapter-production"]')).find(el=>el.offsetParent!==null)
        if(!btn)throw Error('Visible chapter-production button not found')
        btn.focus()
      })
      await page.keyboard.press('ArrowLeft')
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-testid="create-time-estimate"]')).some(el=>el.offsetParent!==null),{timeout:8000})
    }
  }
  console.log('Studio UI mode/keyboard/responsive check PASS (1366x900 & 390x844, light & dark)')
}
