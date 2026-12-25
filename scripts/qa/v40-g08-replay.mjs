import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Compare dispatch order only. Holding times stay fixed, including recorded model switches.
const [id, run] = process.argv.slice(2)
assert.match(id, /^\d{8}_\d{6}_[a-f0-9]{10}$/)
assert.match(run, /^gpu-[a-zA-Z0-9]{6}$/)
const events = fs.readFileSync(path.join('backups', id, run, 'gpu.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse)
const jobs = []
for (let i=0; i<events.length; i+=2) {
  const [entry, exit] = events.slice(i,i+2)
  assert.equal(entry.event, 'enter')
  assert.equal(exit.event, 'exit')
  assert.equal(entry.ticket, exit.ticket)
  const start = (entry.at-events[0].at)/1e6
  jobs.push({id:i/2, kind:entry.kind.split('-')[0], ready:start-entry.wait_ms,
    duration:(exit.at-entry.at)/1e6, direct:entry.kind === 'manga-inference'})
}
function replay(tasks, group) {
  const queue = [...tasks]
  let now = 0
  let last = ''
  let switches = 0
  const result = []
  while (queue.length) {
    now = Math.max(now, Math.min(...queue.map(t=>t.ready)))
    const score = t => t.ready - (group ? (t.direct ? 2000 : t.kind===last ? 250 : 0) : 0)
    const next = queue.filter(t=>t.ready<=now).sort((a,b)=>score(a)-score(b)||a.id-b.id)[0]
    queue.splice(queue.indexOf(next),1)
    if (last && last!==next.kind) switches++
    last=next.kind
    result.push({id:next.id,wait:Math.round(now-next.ready)})
    now+=next.duration
  }
  assert.equal(new Set(result.map(t=>t.id)).size,tasks.length)
  return {switches,result}
}
const pressure = Array.from({length:40},(_,id)=>({id,ready:id*100,duration:300,
  kind:id%2?'renderer':'manga',direct:id!==0 && id%3!==0}))
const warm = {id:-1,ready:-100,duration:500,kind:'renderer',direct:false}
const trial = replay([warm,...pressure],true)
assert.equal(trial.result[1].id,1)
assert.ok(trial.result.findIndex(t=>t.id===0)<22)
console.log(JSON.stringify({fifo:replay(jobs,false),trial:replay(jobs,true),pressure:trial.result.length}))
