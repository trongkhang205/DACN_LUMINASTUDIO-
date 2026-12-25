import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {check as checkBook,click,has} from './v41-g01.mjs'
import {measureRoute} from './v41-measure.mjs'

export async function check(args){
  await checkBook(args)
  const {browser,base,cwd}=args
  const ctx=await browser.createBrowserContext()
  const page=await ctx.newPage()
  const errors=[],calls=[],voices=[],stats=[],missMs=[]
  const guest='Dùng sổ khách trên thiết bị'
  const match='[data-testid=approved-match]'
  const book='lumina_reviewed_translations_v2:guest'
  const wait=()=>page.waitForSelector(match,{timeout:3000})
  const choose=async()=>{
    const button=await page.waitForSelector(match+' button',{timeout:3000})
    await button.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    const visible=await button.evaluate(el=>{
      const b=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
    })
    assert.ok(visible,'match button obstructed')
    await button.click()
  }
  const set=text=>page.evaluate(text=>{
    const el=document.querySelector('textarea[placeholder]')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,text)
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },text)
  const output=expected=>page.waitForFunction((m,t)=>document.querySelector(m)?.parentElement.lastElementChild.textContent===t,{timeout:3000},match,expected).catch(async()=>{
    console.log('Output timeout',calls.length,errors.length,await page.$eval(match,node=>({
      children:node.parentElement.children.length,busy:!!node.parentElement.querySelector('[aria-busy]'),
      chosen:node.querySelector('button').innerText.includes('Xem'),length:node.parentElement.lastElementChild.textContent.length
    })))
    throw Error('Output timeout')
  })
  await page.setRequestInterception(true)
  page.on('pageerror',()=>errors.push('JS'))
  page.on('request',async req=>{
    const route=new URL(req.url()).pathname
    if(!['/api/translate/text','/api/translate/tts'].includes(route)) return req.continue()
    const input=JSON.parse(req.postData())
    if(route.endsWith('tts')) voices.push(input)
    else calls.push(input.text)
    if(input.text==='slow') await delay(850)
    await req.respond({contentType:'application/json',body:JSON.stringify({translatedText:'Machine '+input.text,mode:'fast',detectedSourceLang:'en'})}).catch(()=>{})
  })
  try {
    await page.goto(base+'/translate?sl=en',{waitUntil:'networkidle2'})
    const routes=await measureRoute(page)
    for(const n of [0,100,1000]){
      await page.evaluate((key,n)=>{
        const rows=Array.from({length:n},(_,i)=>({language:'en',source:i===0?'slow':'line '+i,answer:'Đáp án '+i,updatedAt:1}))
        localStorage.setItem(key,JSON.stringify({version:2,revision:1,rows}))
      },book,n)
      await page.reload({waitUntil:'networkidle2'})
      await click(page,guest)
      await has(page,n+' mẫu')
      const before=calls.length
      const results=await page.evaluate(async({n,match})=>{
        const el=document.querySelector('textarea[placeholder]')
        const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set
        const stats=[]
        for(let round=0;round<3;round++) for(const arm of round%2?['test','miss']:['miss','test']){
          const times=[]
          const hit=n>0 && arm==='test'
          for(let j=0;j<30;j++){
            const id=n-1-j
            const text=hit?'line '+id:arm+' '+j
            const start=performance.now()
            setter.call(el,text)
            el.dispatchEvent(new Event('input',{bubbles:true}))
            await new Promise(requestAnimationFrame)
            const suggestion=document.querySelector(match)
            if(hit?!suggestion?.innerText.includes('Đáp án '+id):!!suggestion) throw Error('incorrect suggestion')
            times.push(performance.now()-start)
          }
          times.sort((a,b)=>a-b)
          stats.push({n,round,arm,hit,count:times.length,p50:times[14],p95:times[28]})
        }
        return stats
      },{n,match})
      stats.push(...results)
      await set('')
      assert.equal(calls.length,before)
      const start=performance.now()
      await set('unseen')
      await page.waitForFunction(()=>document.body.innerText.includes('Machine unseen'),{timeout:4000})
      missMs.push({n,ms:performance.now()-start})
      assert.equal(calls.length,before+1)
      await set('')
    }
    const before=calls.length
    console.log('G02 measured 0/100/1000 books')
    await set('line 999')
    await wait()
    await choose()
    await output('Đáp án 999')
    await delay(750)
    assert.equal(calls.length,before)
    assert.ok(!await page.evaluate(()=>localStorage.getItem('lumina_translate_history_v1')?.includes('line 999')))
    await page.evaluate(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedQA=text}}})
      speechSynthesis.speak=()=>{}
      for(const b of document.querySelectorAll('button')) if(['Sao chép','Nghe bản dịch'].includes(b.innerText.trim())) b.click()
    })
    await delay(200)
    assert.equal(await page.evaluate(()=>window.copiedQA),'Đáp án 999')
    assert.equal(voices.length,1)
    assert.ok(voices[0].text==='Đáp án 999' && voices[0].lang==='vi')
    await choose()
    await output('Machine line 999')
    await choose()
    await output('Đáp án 999')
    await choose()
    await output('Machine line 999')
    assert.equal(calls.length,before+1)
    console.log('G02 early cancel, machine toggle, clipboard and voice payload passed')
    await set('slow')
    await delay(750)
    await choose()
    await delay(950)
    await output('Đáp án 0')
    assert.equal(calls.at(-1),'slow')
    await click(page,'Sửa')
    await set('different')
    await has(page,'en → vi · slow')
    await click(page,'Hủy')
    await click(page,'Xóa mẫu')
    await has(page,'999 mẫu')
    await page.reload({waitUntil:'networkidle2'})
    await click(page,guest)
    await set('slow')
    await delay(100)
    assert.equal(await page.$(match),null)
    await set('')
    await set('draft test')
    await click(page,'Sửa và lưu câu này')
    await page.type('[data-testid=personal-memory] textarea','Bản lưu thử')
    await set('new text')
    await click(page,'Xác nhận lưu mẫu')
    await has(page,'1000 mẫu')
    assert.equal(await page.$(match),null)
    await set('draft test')
    await wait()
    await choose()
    await output('Bản lưu thử')
    await click(page,'Đóng sổ')
    assert.equal(await page.$(match),null)
    assert.ok(!await page.evaluate(()=>document.body.innerText.includes('Bản lưu thử')))
    await page.evaluate(key=>{
      const rows=['ja','zh-CN','ko','en'].map(language=>({language,source:'手紙',answer:'QA '+language,updatedAt:1}))
      localStorage.setItem(key,JSON.stringify({version:2,revision:10,rows}))
    },book)
    const beforePairs=calls.length
    for(const sl of ['ja','zh-CN','ko','en','auto']){
      await page.goto(base+'/translate?sl='+sl,{waitUntil:'networkidle2'})
      await click(page,guest)
      await has(page,'4 mẫu')
      await set('手紙')
      if(sl==='auto'){
        await delay(100)
        assert.equal(await page.$(match),null)
      }else{
        await wait()
        assert.ok(await page.$eval(match,(node,sl)=>node.innerText.includes('QA '+sl),sl))
        await choose()
        await output('QA '+sl)
      }
      await set('')
    }
    assert.equal(calls.length,beforePairs)
    assert.deepEqual(errors,[])
    const max=Math.max(...stats.filter(s=>s.hit&&s.n===1000).map(s=>s.p95))
    fs.writeFileSync(path.join(cwd,'memory.json'),JSON.stringify({stats,routes,missMs,earlyAvoided:1,missRequests:3,ttsPayloadChecks:1,explicitPairs:4,autoSuppressed:true},null,2))
    console.log('G02 540 UI cases, 3 misses, early cancel, late response, clipboard, TTS payload, delete PASS. p95 max',max)
    assert.ok(max<=50)
  } finally {await ctx.close()}
}
