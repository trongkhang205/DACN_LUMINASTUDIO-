import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import sharp from 'sharp'

const exec=promisify(execFile)
const request={prompt:'empty pier, lighthouse, blue sky, anime illustration',width:640,height:832,seed:39205,quality:'draft'}

export async function measureFrames({id,run,call}) {
  const report={id,width:request.width,height:request.height,seed:request.seed,quality:request.quality,
    faceLock:false,frames:[],samples:[]}
  const save=()=>fs.writeFileSync(path.join(run,'frames.json'),JSON.stringify(report,null,2))
  let running=true
  const monitor=async()=>{
    while(running){
      const {stdout}=await exec('nvidia-smi',['--query-gpu=temperature.gpu,memory.used,utilization.gpu','--format=csv,noheader,nounits'],{windowsHide:true})
      const [tempC,vramMiB,gpuPct]=stdout.trim().split(',').map(Number)
      report.samples.push({at:Date.now(),tempC,vramMiB,gpuPct,freeRamMiB:Math.round(os.freemem()/1048576)})
      await delay(1000)
    }
  }
  const monitoring=monitor().catch(error=>{report.monitorError=error.message})
  const measure=async phase=>{
    const started=Date.now()
    const frame=await call(18092,'/api/v1/generate',request)
    const received=Date.now()
    const bytes=Buffer.from(frame.image_base64.split(',').at(-1),'base64')
    const info=await sharp(bytes).metadata()
    assert.ok(info.width*info.height>=520000)
    fs.writeFileSync(path.join(run,phase+'.jpg'),bytes,{flag:'wx'})
    report.frames.push({phase,started,received,renderMs:frame.latency_ms,httpMs:received-started,
      savedMs:Date.now()-started,width:info.width,height:info.height})
    save()
    console.log(phase,report.frames.at(-1))
    await delay(1500)
  }
  try {
    await measure('first')
    await measure('repeat')
    const both=await Promise.allSettled([
      measure('with-readers'),
      exec(process.execPath,['scripts/qa/v39-load.mjs',id,'--base-url','http://127.0.0.1:3098'],{windowsHide:true})
    ])
    for(const result of both)if(result.status==='rejected')throw result.reason
    const line=both[1].value.stdout.split('V39 G09 load summary ').at(-1)
    report.readers=JSON.parse(line)
    assert.equal(report.readers.length,3)
    console.log('Concurrent readers',report.readers)
  } finally {
    running=false
    await monitoring
    save()
  }
  assert.ok(!report.monitorError)
  assert.ok(report.samples.length)
}
