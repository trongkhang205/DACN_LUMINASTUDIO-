import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const sample = () => {
  const [temp, vram] = execFileSync('nvidia-smi', ['--query-gpu=temperature.gpu,memory.used',
    '--format=csv,noheader,nounits'], { windowsHide:true }).toString().trim().split(',').map(Number)
  assert.ok(temp > 0 && Number.isFinite(vram))
  return {temp, vram, free: Math.round(os.freemem()/1048576)}
}

export async function measureThermal({run, call}) {
  const log = path.join(run,'thermal.jsonl')
  const started = Date.now()
  let peak = 0, failed = false, count = 0
  const read = () => {
    try {
      const s = sample()
      peak = Math.max(peak,s.temp)
      fs.appendFileSync(log,JSON.stringify({...s,at:Date.now(),count})+'\n')
      return s
    } catch {
      failed = true
      return null
    }
  }
  const timer = setInterval(read, 2000)
  async function draw(rest, pair) {
    let s = read()
    if (s?.temp >= 82) {
      for (let n=0;n<60 && s?.temp>76;n++) { await delay(2000); s=read() }
      assert.ok(s && s.temp<=76)
    }
    assert.ok(!failed && s && s.free>1024, 'Thermal QA stopped for sensor or RAM')
    const t=performance.now()
    const r=await call(18092,'/api/v1/generate',{prompt:'empty pier, lighthouse, blue sky, anime illustration',
      width:640,height:832,seed:39205,quality:'draft'})
    const ms=performance.now()-t
    const raw=await sharp(Buffer.from(r.image_base64.split(',').at(-1),'base64')).raw().toBuffer({resolveWithObject:true})
    assert.ok(raw.info.width*raw.info.height>=520000)
    count++
    fs.appendFileSync(path.join(run,'thermal-frames.jsonl'), JSON.stringify({count,ms,rest,pair,hash:hash(raw.data)})+'\n')
    await delay(rest)
  }
  try {
    while ((Date.now()-started<180000 || count<15) && count<45) await draw(1500,null)
    console.log('Thermal baseline', {count,peak,seconds:(Date.now()-started)/1000})
    if (failed || peak>=80 || Date.now()-started<180000) return
    for (let pair=0;pair<3;pair++) {
      for (const rest of pair%2 ? [1000,1500] : [1500,1000]) {
        if (peak>=80 || failed) return
        await draw(rest,pair)
      }
    }
  } finally {
    clearInterval(timer)
    console.log('Thermal QA', {count,peak,failed})
  }
}

export async function measurePairs({run, call, model}) {
  const record = row => {
    fs.appendFileSync(path.join(run,'pairs.jsonl'), JSON.stringify(row)+'\n')
    console.log(row.phase, row.ms)
  }
  const story = await call(18093, '/api/generate', {model, stream:false, think:false, keep_alive:0,
    prompt:'Viết một cảnh ngắn về ngọn hải đăng và bến tàu lúc bình minh.', options:{seed:17,num_predict:128}})
  assert.ok(story.done && story.response.trim())
  record({phase:'script', ms:story.total_duration/1e6, loadMs:story.load_duration/1e6, reason:story.done_reason})
  const start = performance.now()
  const translated = await call(8099,'/api/v1/translate-batch',{source_lang:'en',target_lang:'vi',
    pages_bubbles:[[{id:'qa',originalText:'The ship arrives at dawn.'}]]})
  const line = translated.pages_bubbles[0][0]
  assert.ok(line.translatedText)
  record({phase:'translate',ms:performance.now()-start,provider:line.provider,text:line.translatedText})
  for (let pair=0;pair<3;pair++) {
    for (const overlap of pair%2 ? [true,false] : [false,true]) {
      let before = sample()
      if (before.temp >= 82) {
        for(let i=0;i<60 && before.temp>76;i++){await delay(2000);before=sample()}
        assert.ok(before.temp<=76)
      }
      assert.ok(before.free>1024)
      const t = performance.now()
      const frame = call(18092,'/api/v1/generate',{prompt:'empty pier, lighthouse, blue sky, anime illustration',
        width:640,height:832,seed:39205,quality:'draft'})
      // One bounded CPU-only operation: prepare a caption for the next page.
      const prepare = () => sharp(Buffer.from('<svg width="640" height="96"><text x="30" y="56" font-size="24">Bến tàu lúc bình minh</text></svg>')).png().toBuffer()
      const caption = overlap ? prepare() : null
      const result = await frame
      const received = performance.now()
      const overlay = await (caption ?? prepare())
      const image = Buffer.from(result.image_base64.split(',').at(-1),'base64')
      const composing = performance.now()
      const page = await sharp(image).composite([{input:overlay,top:0,left:0}]).png().toBuffer()
      const writing = performance.now()
      const phase = pair + (overlap ? '-parallel' : '-serial')
      fs.writeFileSync(path.join(run,phase+'.png'),page,{flag:'wx'})
      const end = performance.now()
      const pixels = await sharp(page).raw().toBuffer({resolveWithObject:true})
      assert.ok(pixels.info.width*pixels.info.height>=520000)
      record({phase,ms:end-t,httpMs:received-t,renderMs:result.latency_ms,composeMs:writing-composing,
        writeMs:end-writing,hash:hash(pixels.data),caption:hash(overlay),before,after:sample()})
      await delay(1500)
    }
  }
}
