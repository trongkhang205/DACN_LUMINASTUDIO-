import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer'
import { pathToFileURL } from 'node:url'

const [id, web] = process.argv.slice(2)
assert.match(id, /^\d{8}_\d{6}_[a-f0-9]{10}$/)
assert.match(web, /^web-[a-zA-Z0-9]+$/)
const dir = path.resolve('backups', id, web)
const filename = path.join(dir, 'G05-Canvas.html')
const bundle = await build({bundle:true, write:false, minify:true, stdin:{resolveDir:dir, contents:`
  import {renderBubblesToDataUrl} from './src/lib/studio/canvas-renderer'
  import {checkCanvas} from './src/lib/studio/canvas-quality'
  const el=id=>document.getElementById(id)
  const base=document.createElement('canvas')
  base.width=860
  base.height=1080
  const ctx=base.getContext('2d')
  ctx.fillStyle='#345174'
  ctx.fillRect(0,0,860,1080)
  ctx.strokeStyle='#ffbd73'
  ctx.lineWidth=4
  ctx.strokeRect(170,130,158,185)
  ctx.font='28px sans-serif'
  ctx.fillStyle='#ffbd73'
  ctx.fillText('Vùng mặt',178,356)
  let version=0
  async function draw(){
    const ticket=++version
    const bubbles=[
      {id:'a',bgOpacity:1,x:10,y:Number(el('pos').value),width:41,height:18,readingOrder:1,originalText:'Nguyễn',translatedText:el('line').value},
      {id:'b',bgOpacity:1,x:69,y:8,width:19,height:36,readingOrder:2,originalText:'駅',translatedText:'駅で待って！',vertical:true}
    ]
    const issues=checkCanvas(bubbles,[{x:20,y:12,width:18,height:17}]).map(i=>i.message)
    const result=await renderBubblesToDataUrl(base.toDataURL(),bubbles,{onOverflow:()=>issues.push('Chữ tràn')})
    if(ticket!==version)return
    el('out').src=result
    el('status').textContent=issues.join(' · ')||'Không có cảnh báo.'
  }
  document.addEventListener('input',draw)
  el('long').onclick=()=>{el('line').value='Nguyễn ơi, dừng lại! '.repeat(80);draw()}
  el('reset').onclick=()=>{el('line').value=el('line').defaultValue;el('pos').value=10;draw()}
  draw()
`}})
fs.writeFileSync(filename,`<!doctype html><html lang="vi"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>G05 · Thử Canvas</title><style>
body{margin:24px auto;padding:0 16px;max-width:800px;background:#0B0D17;color:white;font:16px/1.5 system-ui}
main{display:flex;flex-wrap:wrap;gap:24px}section{flex:1 1 290px}img{width:360px;max-width:100%;align-self:start}
input,button{font:inherit;padding:9px;border-radius:8px;border:0}input{display:block;width:95%;margin:8px 0 20px;accent-color:#E91E8C}
button{cursor:pointer}#status{color:#ffbd73}h1{font-size:24px}</style>
<h1>G05 · Duyệt bản xuất 360 px</h1><main><section>
<p>Bản thử ngoại tuyến dùng dữ liệu mẫu. Kéo bóng thoại xuống dưới ô màu cam rồi thử câu dài. Thay đổi chỉ có hiệu lực ở đây.</p>
<label>Thoại tiếng Việt<input id="line" value="Nguyễn ơi, dừng lại!"></label>
<label>Vị trí bóng thoại<input id="pos" type="range" min="2" max="80" value="10"></label>
<button id="long">Thử câu dài</button> <button id="reset">Đặt lại</button>
<p id="status" role="status"></p></section><img id="out" alt="Trang có thoại Việt và Nhật"></main>
<script>${bundle.outputFiles[0].text.replaceAll('</script','<\\/script')}</script></html>`)
const browser=await puppeteer.launch({headless:true,args:['--disable-gpu']})
try{
  const page=await browser.newPage()
  await page.goto(pathToFileURL(filename).href)
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('che vùng mặt'))
  await page.focus('#pos')
  await page.keyboard.press('End')
  await page.waitForFunction(()=>!document.querySelector('#status').textContent.includes('che vùng mặt'))
  await page.click('#long')
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Chữ tràn'))
  console.log('Canvas preview PASS',filename)
}finally{await browser.close()}
