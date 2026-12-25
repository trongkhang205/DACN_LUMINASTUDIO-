import assert from 'node:assert/strict'
import path from 'node:path'

const root='[data-testid=personal-memory]'
export async function click(page,label) {
  await page.bringToFront()
  const handle=await page.waitForFunction((root,label)=>[...document.querySelectorAll(root+' button')].find(b=>b.textContent.trim()===label&&!b.disabled),{timeout:5000},root,label).catch(()=>{throw Error('Expected enabled button '+label)})
  await handle.asElement().focus()
  await page.keyboard.press('Enter')
  await handle.dispose()
}
export async function has(page,label){
  await page.waitForFunction((root,label)=>document.querySelector(root)?.innerText.includes(label),{timeout:5000},root,label)
}
export async function check({browser,base,authorCtx,readerCtx,cwd}){
  const ctx=await browser.createBrowserContext()
  const page=await ctx.newPage()
  const errors=[]
  const leaks=[]
  const unexpected=[]
  page.on('pageerror',()=>errors.push('page'))
  page.on('request',r=>{
    const pathname=new URL(r.url()).pathname
    if(pathname.startsWith('/api/') && r.method()!=='GET') unexpected.push(pathname)
    if(/QA41_PRIVATE|QA41_SKIP/.test(decodeURI(r.url())+' '+(r.postData()??''))) leaks.push(r.method())
  })
  const visit=async()=>{
    await page.goto(base+'/translate',{waitUntil:'networkidle2'})
    await page.waitForSelector(root,{timeout:6000})
  }
  const read=()=>page.$eval(root,el=>el.innerText)
  const legacy='lumina_reviewed_translations_v1'
  const raw=JSON.stringify(['QA41_PRIVATE','QA41_SKIP'].map((source,i)=>({source,language:'ja',answer:'Mẫu '+i})))
  try{
    await visit()
    await page.evaluate((key,raw)=>localStorage.setItem(key,raw),legacy,raw)
    await click(page,'Dùng sổ khách trên thiết bị')
    await has(page,'0 mẫu')
    await click(page,'Chọn mẫu từ sổ cũ')
    await page.click(root+' input')
    await click(page,'Hủy')
    await has(page,'0 mẫu')
    await click(page,'Chọn mẫu từ sổ cũ')
    await page.click(root+' input')
    await click(page,'Xác nhận nhập')
    await has(page,'1 mẫu')
    assert.ok(!(await read()).includes('QA41_SKIP'))
    await click(page,'Xóa mẫu')
    await has(page,'0 mẫu')
    await click(page,'Hoàn tác')
    await has(page,'1 mẫu')
    await click(page,'Sửa')
    await page.type(root+' textarea','QA41_PRIVATE')
    await click(page,'Hủy')
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),legacy),raw)
    for(const width of [390,1366]) for(const theme of ['light','dark']){
      await page.setViewport({width,height:840})
      await page.evaluate(t=>localStorage.setItem('lumina_theme',t),theme)
      await visit()
      await click(page,'Dùng sổ khách trên thiết bị')
      await has(page,'1 mẫu')
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),theme)
      assert.ok(await page.$eval(root,node=>node.scrollWidth<=node.clientWidth+1))
      await page.screenshot({path:path.join(cwd,'memory-'+width+theme+'.png')})
    }
    const other=await ctx.newPage()
    await other.goto(base+'/translate',{waitUntil:'networkidle2'})
    await click(other,'Dùng sổ khách trên thiết bị')
    await click(page,'Sửa')
    await click(other,'Xóa mẫu')
    await has(other,'0 mẫu')
    await page.bringToFront()
    await has(page,'tab khác')
    assert.equal(await page.$(root+' textarea'),null)
    await other.close()
    for(const [index,identity] of [authorCtx,readerCtx,authorCtx].entries()){
      await ctx.deleteCookie(...await ctx.cookies())
      await ctx.setCookie(...await identity.cookies())
      await visit()
      assert.ok(!(await read()).includes('QA41_PRIVATE'))
      await click(page,'Mở sổ của tôi')
      if(identity===readerCtx){
        await has(page,'0 mẫu')
        assert.ok(!(await read()).includes('QA41_PRIVATE'))
      } else if(index===0){
        await has(page,'0 mẫu')
        await click(page,'Chọn mẫu từ sổ cũ')
        await page.click(root+' input')
        await click(page,'Xác nhận nhập')
        await has(page,'1 mẫu')
        await click(page,'Sửa')
        await page.type(root+' textarea','QA41_PRIVATE')
      } else await has(page,'QA41_PRIVATE')
    }
    const books=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('lumina_reviewed_translations_v2:user:')).length)
    assert.equal(books,1)
    assert.deepEqual(errors,[])
    assert.deepEqual(leaks,[])
    assert.deepEqual(unexpected,[])
    console.log('G01 Chromium guest and A/B/A, legacy, cancel, undo, tab conflict, 4 layouts, 0 marker leaks PASS')
  } finally {await ctx.close()}
}
