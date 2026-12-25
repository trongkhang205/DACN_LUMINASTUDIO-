import puppeteer from 'puppeteer'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
if(path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) throw Error('Run v39-baseline.mjs ID --base-url http://127.0.0.1:3098')
import {setTimeout as delay} from 'node:timers/promises'

export async function browserCheck(base,token,cwd,images,client,renderer){
  assert.equal(base,'http://127.0.0.1:3098')
  assert.equal(await fetch(base+'/qa.txt').then(r=>r.text()),token)
  const browser=await puppeteer.launch({headless:true,args:['--disable-gpu']})
  try {
    const page=await browser.newPage()
    await page.setCacheEnabled(false)
    const errors=[]
    await page.setRequestInterception(true)
    page.on('request',r=>r.url().startsWith(base+'/')||r.url().startsWith('data:')||r.url().startsWith('blob:')?r.continue():r.abort())
    page.on('pageerror',e=>errors.push(e.message))
    page.on('response',r=>{if(r.status()>=500) errors.push([r.status(),new URL(r.url()).pathname])})
    await page.goto(base+'/login')
    const username='qa_'+randomBytes(6).toString('hex')
    const password=randomBytes(18).toString('hex')
    const projectId=await page.evaluate(async({username,password})=>{
      const register=await fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username,password,email:username+'@example.invalid'})})
      if(!register.ok) throw Error('Registration '+register.status)
      const {csrfToken}=await (await fetch('/api/auth/csrf')).json()
      await fetch('/api/auth/callback/credentials',{method:'POST',body:new URLSearchParams({username,password,csrfToken,json:'true'})})
      const session=await (await fetch('/api/auth/session')).json()
      if(!session.user) throw Error('QA login failed')
      const p=await fetch('/api/studio/projects',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'QA '+username})})
      if(!p.ok) throw Error('Create project '+p.status)
      return (await p.json()).project.id
    },{username,password})
    assert.ok(await client.studioProject.findFirst({where:{id:projectId,user:{username}}}))
    console.log('QA author and private project verified')
    if(renderer?.studioCheck){
      await renderer.studioCheck({page,base,cwd,client,projectId,username})
    } else if(renderer?.prepareRestart){
      await renderer.prepareRestart({projectId,username,password})
    } else if(renderer?.contentCheck){
      await renderer.contentCheck({page,base,cwd,client,username})
    } else if(renderer?.castCheck){
      await renderer.castCheck({page,base,token,cwd,client,projectId,username})
    } else if(renderer){
      const {catalogCheck}=await import('./v39-catalog.mjs')
      await catalogCheck({page,base,token,cwd,client,projectId,username,renderer,errors})
    }
    for(const src of images){
      assert.ok(await page.evaluate(async src=>{const img=new Image();img.src=src;await img.decode();return img.naturalWidth>0},src))
    }
    for(const [width,height] of [[1366,900],[390,844]]){
      await page.setViewport({width,height})
      for(const route of ['studio','create','my-works','showcase','login']){
        const response=await page.goto(base+'/'+route,{waitUntil:'domcontentloaded'})
        await delay(950)
        const [over,chars]=await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,document.body.innerText.trim().length])
        const expected={studio:/studio|sáng tạo/i,create:/xưởng sáng tạo/i,'my-works':/tác phẩm của tôi/i,showcase:/sáng tạo cộng đồng/i,login:/đăng nhập/i}
        const content=await page.evaluate(()=>document.title+' '+document.body.innerText)
        if(!expected[route].test(content)) errors.push([route,'missing content'])
        console.log(width,route,response.status(),new URL(page.url()).pathname,over,chars)
        await page.screenshot({path:path.join(cwd,route+width+'.png')})
        if(response.status()!==200 || over>1 || chars<10 || new URL(page.url()).pathname!=='/'+route) errors.push([route,width,over,chars])
      }
    }
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
}
