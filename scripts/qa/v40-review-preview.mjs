import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer'
import {pathToFileURL} from 'node:url'

const [id,web]=process.argv.slice(2)
assert.match(id,/^\d{8}_\d{6}_[a-f0-9]{10}$/)
assert.match(web,/^web-[a-zA-Z0-9]+$/)
const dir=path.resolve('backups',id,web)
const css=fs.readdirSync(path.join(dir,'.next/static'),{recursive:true}).filter(f=>f.endsWith('.css'))
const file='src/components/studio/ChapterProductionQueueBar.tsx'
const original=fs.readFileSync(path.join(dir,file),'utf8')
const editor=original.slice(original.indexOf('function ScriptReview'),original.indexOf('type Job ='))
const bundle=await build({bundle:true,write:false,minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:dir,loader:'tsx',contents:`
  import {useState} from "react"
  import {createRoot} from "react-dom/client"
  import {pageSource,storyInstructions} from "./src/lib/studio/story-review"
  const toast={error:alert}
  ${editor}
  const job={reviewToken:"local",total:2,id:"local",baseCount:15}
  const scriptsByPage={
    1:{summary:"An nhấc tách trà bằng tay trái.",panels:[{cast:["An"],speaker:"An",dialogue:"Để chị tự làm.",prompt:"An lifts a cup with her left hand, close shot."}]},
    2:{summary:"Minh chạy vào phòng.",panels:[{cast:["Minh"],speaker:"Minh",dialogue:"Chị ơi!",prompt:"Minh steps through the doorway, wide shot."}]}
  }
  const review={hasSource:true,mode:"fixed",omitted:[],locks:"An bó bột tay trái.",source:"1. An nâng tách bằng tay phải.\\n2. Minh chạy vào phòng."}
  const fetch=async()=>({ok:true,json:async()=>({job:{result:{reviewToken:"local",scriptsByPage},payloadJson:JSON.stringify({beatSheet:{review}})}})})
  const app=createRoot(document.getElementById("root"))
  app.render(<ScriptReview job={job} approve={({pages})=>app.render(<p role="status">Đã duyệt thử 2 trang. Tóm tắt trang 16 · {pages[0].summary} Tải lại để thử tiếp.</p>)}/>)
  `}})
const filename=path.join(dir,'G04-duyet-thu.html')
const inline=css.map(f=>fs.readFileSync(path.join(dir,'.next/static',f),'utf8')).join('\n')
fs.writeFileSync(filename,`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>G04 · Duyệt thử</title><style>${inline}
body{font:16px/1.6 system-ui;max-width:760px;margin:auto;padding:20px;color:#0b0d17}
h1{color:#a41361;font-size:24px;font-weight:bold}main{margin-top:16px;border:1px solid #e91e8c55;border-radius:12px;padding:16px}
button,select{padding:8px;border:1px solid #a41361;border-radius:6px;cursor:pointer}button{background:#a41361;color:white;display:block}button:disabled{opacity:.5}label{display:block}</style>
<h1>Studio · Duyệt thử kịch bản</h1><p>Thử sửa “tay trái” thành “tay phải” ở trang 16, đổi “left” thành “right”, đánh dấu đã đối chiếu rồi chọn trang 17 và duyệt. Bản ngoại tuyến dùng dữ liệu mẫu. Nút vẽ chỉ hiện kết quả tại chỗ, không gửi dữ liệu.</p>
<main id="root"></main><script>${bundle.outputFiles[0].text.replaceAll('</script','<\\/script')}</script></html>`)
const browser=await puppeteer.launch({headless:true})
try{
  const page=await browser.newPage()
  await page.goto(pathToFileURL(filename).href)
  await page.click('button')
  await page.waitForSelector('select')
  await page.click('input[type=checkbox]')
  await page.select('select','1')
  await page.click('input[type=checkbox]')
  await page.click('button:enabled')
  await page.waitForSelector('[role=status]')
  console.log('Preview OK',filename)
}finally{await browser.close()}
