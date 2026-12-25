import fs from 'node:fs'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
const translation='Dịch sang tiếng Việt. Giữ nguyên nghĩa, quan hệ nhân vật và phủ định. Chỉ trả bản dịch.'
const cases=[
  ['en',translation,'The rain stopped at midnight, but the old lighthouse was still dark.'],
  ['zh',translation,'师父，您说过，天亮之前不要打开这扇门。'],
  ['ja',translation,'「待って！」彼女は叫んだ。「まだ一人、橋の向こうにいる！」'],
  ['ko',translation,'동생은 아직 집에 돌아오지 않았어요.'],
  ['time',translation,'The last train leaves at 9:15, not 9:50.'],
  ['quantity',translation,'三把钥匙中，只有两把能打开这扇门。'],
  ['manga','Translate the dialogue bubbles into Vietnamese. Return only a JSON array matching input IDs.',JSON.stringify([{id:'b7',ocr_hint:'Do not ring the bell!'}, {id:'b9',ocr_hint:'Why not?'}])],
  ['voice','Chia lời đọc thành JSON segments gồm speaker, emotion, speed, pause_ms, breath_cue, text. Giữ nguyên văn bản.','Mai | Đừng đi, trời vẫn đang mưa!\nLâm | Anh sẽ trở lại trước bữa tối.'],
  ['tags','Tạo JSON prompt_en, negative_extra, scene_category cho Animagine XL từ cảnh đã cho. Dùng tag tiếng Anh.','Cô gái tóc tím cầm ô đỏ giữa quảng trường ngập tuyết, góc rộng.']
]
function check(id,input,text){
  if(!['manga','voice','tags'].includes(id)) return !/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]|\b(the|and|was|lighthouse|train)\b/iu.test(text)&&text.trim().length>2
  try{
    const data=JSON.parse(text)
    if(id==='manga') return data.length===2 && JSON.parse(input).every((b,i)=>data[i].id===b.id && data[i].original===b.ocr_hint && data[i].translated?.trim() && data[i].translated!==b.ocr_hint)
    if(id==='voice') return data.segments.map(s=>s.speaker+' | '+s.text).join('\n')===input && data.segments.every(s=>s.speed>=0.84&&s.speed<=1.16&&s.pause_ms>=150&&s.pause_ms<=800&&s.emotion&&s.breath_cue)
    return data.scene_category==='character' && !!data.negative_extra && ['purple hair','red umbrella','snow'].every(t=>data.prompt_en.toLowerCase().includes(t))
  } catch{return false}
}
const dialogue = process.argv[2] === '--dialogue'
const folder = dialogue ? 'backups/v4/dialogue-rc2' : 'backups/v4'
if (dialogue) {
  const rows = fs.readFileSync('backups/v4/dialogue-data/valid.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l))
  const translations = rows.filter(r=>r.task==='translate')
  for (const index of [0,5,10,15]) {
    const [system,input] = translations[index].messages
    cases.push(['held-'+index,system.content,input.content])
  }
  const [system,input] = rows.at(-1).messages
  cases.push(['voice-ja',system.content,input.content])
}
async function api(method,body){
  const r=await fetch('http://127.0.0.1:'+(dialogue?11439:11434)+'/api/'+method,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(120000)})
  if(!r.ok) throw Error(method+' HTTP '+r.status+' '+(await r.text()).slice(0,150))
  return r.json()
}
const models=process.argv.slice(dialogue?3:2)
assert.ok(models.length)
const installed=(await api('tags')).models
const train=fs.readFileSync('backups/v4/train.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l).messages[1].content)
if(dialogue) train.push(...fs.readFileSync('backups/v4/dialogue-data/train.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l).messages[1].content))
for(const [, ,input] of cases) assert.ok(!train.includes(input))
for(const model of models){
  assert.match(model,/^lumina-story:4b(?:-v3|-v4-rc\d+)?$/)
  const info=installed.find(m=>m.name===model)
  assert.ok(info,model)
  assert.equal((await api('ps')).models.length,0,'GPU already occupied by Ollama')
  const results=[]
  try {
    for(const [id,system,input] of cases){
      const out=await api('chat',{model,stream:false,think:false,keep_alive:'60s',messages:[{role:'system',content:system},{role:'user',content:input}],options:{temperature:0,seed:42,num_ctx:4096,num_predict:200}})
      const text=out.message.content
      const row={id,system,input,text,check:check(id==='voice-ja'?'voice':id,input,text),ms:Math.round(out.total_duration/1e6),done:out.done_reason}
      results.push(row)
      console.log(model,id,row.check,text.slice(0,310))
    }
  } finally {
    fs.writeFileSync(folder+'/'+model.split(':')[1]+'-eval.json',JSON.stringify({model,digest:info.digest,results},null,2))
    await api('generate',{model,keep_alive:0,stream:false})
    for(let i=0;i<30 && (await api('ps')).models.length;i++) await delay(500)
  }
}
