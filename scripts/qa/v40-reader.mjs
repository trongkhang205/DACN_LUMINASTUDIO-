import assert from 'node:assert/strict'
import path from 'node:path'

export async function measureReader(page,base,cwd,urls) {
  const traces=[]
  for(const [width,height] of [[1366,900],[390,844]]){
    await page.setViewport({width,height})
    await page.goto(base+'/my-works',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.innerText.includes('Đọc (16)')))
    const result=await page.evaluate(async()=>{
      const read=Array.from(document.querySelectorAll('button')).find(b=>b.innerText.includes('Đọc (16)'))
      const start=performance.now()
      read.click()
      const wait=async selector=>{
        while(!document.querySelector(selector)){
          if(performance.now()-start>15000)throw Error('Missing '+selector)
          await new Promise(requestAnimationFrame)
        }
        return document.querySelector(selector)
      }
      const first=await wait('#studio-reader-sec-0 img')
      const domMs=performance.now()-start
      await first.decode()
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      const visibleMs=performance.now()-start
      const pages=Array.from(document.querySelectorAll('[id^=studio-reader-sec-] img'))
      const rect=first.getBoundingClientRect()
      return {domMs,visibleMs,urls:pages.map(img=>img.getAttribute('src')),height:rect.height,width:rect.width,
        visible:rect.top<innerHeight&&rect.bottom>0&&rect.width>0}
    })
    assert.deepEqual(result.urls,urls.slice(0,15))
    assert.ok(result.visible)
    assert.ok(result.width<=width+1)
    if(process.argv.includes('--check-labels')){
      await page.waitForFunction(()=>document.body.innerText.includes('Trang 1/15 · 2 khung'))
      await page.evaluate(async()=>{
        const last=document.getElementById('studio-reader-sec-14')
        last.scrollIntoView()
        await last.querySelector('img').decode()
      })
      await page.waitForFunction(()=>document.body.innerText.includes('Trang 15/15 · 2 khung'),{timeout:8000})
      await page.evaluate(()=>document.getElementById('studio-reader-sec-0').scrollIntoView())
      await page.waitForFunction(()=>document.body.innerText.includes('Trang 1/15 · 2 khung'),{timeout:8000})
    }
    const {urls:assets,...metrics}=result
    traces.push({viewport:width,pages:assets.length,...metrics})
    await page.screenshot({path:path.join(cwd,'reader-'+width+'.png')})
    await page.click('[aria-label="Đóng trình đọc"]')
  }
  return traces
}
