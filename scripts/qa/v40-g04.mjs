import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

export async function measureStory({run,model,call}){
  const cases=fs.readFileSync('backups/v4/consistency/suite01/dev.jsonl','utf8')
    .trim().split(/\r?\n/).map(JSON.parse).filter(c=>/^pilot-(16|17|18|19|20)$/.test(c.id))
  assert.equal(cases.length,5)
  for(const c of cases){
    const start=performance.now()
    const result=await call(18093,'/api/generate',{model,stream:false,keep_alive:'2m',think:false,
      prompt:['Giữ dữ kiện tác giả khóa.',...c.context,c.input].join('\n'),
      options:{temperature:0.4,seed:17,num_ctx:6144,num_predict:256}})
    assert.ok(result.done && result.response.trim())
    const row={id:c.id,model,ms:Math.round(performance.now()-start),reason:result.done_reason,output:result.response}
    fs.appendFileSync(path.join(run,'story-dev.jsonl'),JSON.stringify(row)+'\n')
    console.log(row.id,row.ms,row.reason)
  }
}

if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,3)
  process.argv.push('--base-url','http://127.0.0.1:3098','--v40-g00','--gates','--check-labels','--layouts','--story')
  void import('./v39-baseline.mjs')
}

export async function checkStory(page,cwd){
  const source=JSON.parse(fs.readFileSync('src/__tests__/fixtures/v40-story.json','utf8')).numberedBeats.map(b=>b.text).join('\n\n')
  const root='[data-testid="chapter-beats"]'
  const details='[data-testid="story-coverage"]'
  await page.$eval('textarea[rows="4"]',(el,value)=>{
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value)
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },source)
  await page.$eval(root+' fieldset input[type=checkbox]',el=>{if(!el.checked)el.click()})
  await page.waitForFunction(s=>document.querySelector(s)?.textContent.includes('25 tình tiết'),{},details)
  await page.click(details+' summary')
  assert.equal(await page.$$eval(details+' input',nodes=>nodes.length),25)
  await page.click(details+' input')
  await page.waitForFunction(s=>document.querySelector(s)?.textContent.includes('24 chờ kể'),{},details)
  const mode='select[aria-label="Độ dài truyện"]'
  await page.select(mode,'flexible')
  await page.waitForFunction(s=>document.querySelector(s).textContent.includes('Có thể ngắt'),{},root)
  await page.select(mode,'open')
  await page.waitForSelector(root+' textarea[maxlength="800"]')
  for(const width of [360,768,1440]){
    await page.setViewport({width,height:900})
    await page.$eval(details,el=>el.scrollIntoView({block:'center'}))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=2))
    await page.screenshot({path:path.join(cwd,'story-'+width+'.png')})
  }
  console.log('G04 Chromium 25 beats, 1 omission, 3 modes, 360/768/1440 OK')
}
