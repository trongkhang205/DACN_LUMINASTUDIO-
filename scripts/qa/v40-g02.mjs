import assert from 'node:assert/strict'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,3)
  process.argv.push('--base-url','http://127.0.0.1:3098','--v40-g00','--gates','--check-labels','--layouts')
  void import('./v39-baseline.mjs')
}

export async function checkLayouts(page,base,cwd){
  const id=name=>'[data-testid="'+name+'"]'
  await page.goto(base+'/create?tab=prompt-comic',{waitUntil:'networkidle2'})
  await page.waitForSelector(id('production-mode-selector'))
  await page.evaluate(()=>{
    const button=[...document.querySelectorAll('[data-testid="mode-chapter-production"]')].find(b=>b.offsetParent)
    button.click()
  })
  await page.waitForSelector(id('chapter-beats'))
  // Deterministic planning response only. Never enqueue an actual GPU job in this browser test.
  await page.evaluate(()=>{
    const original=window.fetch
    window.fetch=async(url,init)=>{
      if(url!=='/api/studio/chapter-beats')return original(url,init)
      const {formatPreset:f,totalPlannedPages:n}=JSON.parse(init.body)
      const count=f==='manga_weekly'?5:4
      const scenes=Array.from({length:count},(_,i)=>({sceneIndex:i+1,sceneTitleVi:'Bến tàu',
        pageStart:Math.floor(i*n/count)+1,pageEnd:Math.floor((i+1)*n/count),
        castNames:[],locationAnchorEn:'harbor',pacingGoal:'setup',summaryVi:'Tìm tàu',keyDialogueBeatVi:'',heroSplashPage:null}))
      return Response.json({success:true,roster:[],beatSheet:{chapterTitleVi:'Đêm',arcTitle:'Ga',colorMood:'Xanh',
        scenes,totalPlannedPages:n,estimatedPanels:n*(f==='cinematic'?1:f==='manga_weekly'?5:2)}})
    }
  })
  const fill=async(selector,value)=>page.$eval(selector,(el,value)=>{
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,value)
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },value)
  await fill('textarea[rows="4"]','Đi tìm chuyến tàu biến mất trong đêm lũ.')
  const expectCount=async count=>page.waitForFunction(count=>document.querySelector('[data-testid="chapter-time-estimate"] strong')?.textContent===count+' khung',{timeout:7000},count)
  for(const [format,total] of [['cinematic',15],['manga_weekly',75],['webtoon_standard',30]]){
    await page.click(id('format-'+format))
    await fill(id('chapter-beats')+' input[type="number"]','15')
    await page.waitForSelector(id('generate-beats')+':enabled',{timeout:6000})
    await page.click(id('generate-beats'))
    await expectCount(total)
    const counter='select[aria-label="Số khung trang đang xem"]'
    if(format==='manga_weekly'){
      await page.select('select[aria-label="Hướng đọc"]','rtl')
      await page.select(counter,'6')
      await expectCount(76)
    }
    if(format==='webtoon_standard'){
      await page.select(counter,'1')
      await expectCount(29)
      await page.select('select[aria-label="Trang xem trước"]','1')
      await page.select(counter,'3')
      await expectCount(30)
    }
    for(const width of [360,768,1440]){
      await page.setViewport({width,height:900})
      await page.$eval(id('chapter-beats'),el=>el.scrollIntoView({block:'start'}))
      const over=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
      assert.ok(over<=2,format+' overflow '+over+'px at '+width)
      await page.screenshot({path:path.join(cwd,format+'-'+width+'.png')})
    }
    console.log('G02 layout',format,total,'360/768/1440 OK')
  }
}
