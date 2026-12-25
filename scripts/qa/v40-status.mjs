// Read-only handoff check. All progress lives in the plan and evidence files.
import fs from 'node:fs'
import assert from 'node:assert/strict'

const plan=fs.readFileSync('docs/superpowers/plans/2026-12-24-lumina-v40.md','utf8')
const ledger=fs.readFileSync('docs/qa/v40/HANDOFF.md','utf8')
const packages=[...plan.matchAll(/^### (G\d\d) · (.+)$/gm)]
assert.equal(packages.length,15,'G00–G14 required')
let total=0,completed=0,next=''
for (const [i,match] of packages.entries()){
  const id='G'+String(i).padStart(2,'0')
  assert.equal(match[1],id)
  const body=plan.slice(match.index,packages[i+1]?.index??plan.indexOf('## 5.'))
  const tasks=[...body.matchAll(/^- \[([ x])\] (.+)$/gm)]
  assert.ok(tasks.length,id+' has no tasks')
  const done=tasks.filter(t=>t[1]==='x').length
  const pending=tasks.findIndex(t=>t[1]===' ')
  const row=plan.split(/\r?\n/).find(line=>line.startsWith('| '+id+' · '))
  assert.ok(row,id+' missing status')
  const status=row.split('|')[2].trim()
  if(status==='Hoàn tất'){
    assert.equal(done,tasks.length,id+' still has unchecked work')
    assert.ok(fs.existsSync('docs/qa/v40/'+id.toLowerCase()+'/README.md'),id+' missing evidence')
  }
  if(!next&&status!=='Hoàn tất'&&status!=='Hoãn'){
    next=pending<0?id+' · Kiểm tra cổng mục 6 trước khi đóng gói':
      id+'.'+(pending+1)+' · '+tasks[pending][2]
  }
  total+=tasks.length
  completed+=done
  console.log(id,done+'/'+tasks.length,status)
}
console.log('Đầu việc:',completed+'/'+total)
console.log('Tiếp theo:',next||'Đọc biên bản nghiệm thu')
console.log('Bàn giao:',ledger.trim().split(/\r?\n/).at(-1))
