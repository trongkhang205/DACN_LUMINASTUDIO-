import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import puppeteer from 'puppeteer'

const raw=JSON.parse(fs.readFileSync(new URL('../../docs/qa/v40/g06/fixtures.json',import.meta.url),'utf8'))
const langs=['en','zh-CN','ja','ko']
const width=800, height=1080
const dir=path.resolve('backups/v40-translation-fixtures')
export const paragraphs=langs.flatMap(sourceLang=>raw.lines.map((line,i)=>({
  id:sourceLang+'-t'+(i+1), sourceLang, targetLang:'vi', source:line[sourceLang],
  expected:line.vi, speaker:line.speaker, checks:line.checks,
})))

export const directions=Object.entries(raw.directions).flatMap(([sourceLang,source])=>
  Object.entries(raw.directions).filter(([lang])=>lang!==sourceLang)
    .map(([targetLang,expected])=>({id:'ui-'+sourceLang+'-'+targetLang,sourceLang,targetLang,source,expected})))

export const pages=langs.flatMap(lang=>['dialogue','vertical','silent','small','sfx'].map((kind,i)=>{
  const id=lang+'-p'+(i+1)
  const start=[0,2,0,4,6][i]
  const lines=paragraphs.filter(p=>p.sourceLang===lang).slice(start,start+2)
  const bubbles=kind==='silent'?[]:lines.map((line,j)=>({
    ...line,id:id+'-b'+(j+1),paragraphId:line.id,
    box:kind==='vertical'?[j?115:560,j?480:85,115,414]:[j?95:55,j?745:112,650,134],
  }))
  return {id,sourceLang:lang,targetLang:'vi',kind,width,height,bubbles}
}))

const normalize=str=>String(str??'').normalize('NFC').trim().replace(/\s+/gu,' ')
function distance(a,b) {
  const prev=Array.from({length:b.length+1},(_,i)=>i)
  for(let i=1;i<=a.length;i++){
    let diagonal=prev[0]
    prev[0]=i
    for(let j=1;j<=b.length;j++){
      const old=prev[j]
      prev[j]=Math.min(old+1,prev[j-1]+1,diagonal+Number(a[i-1]!==b[j-1]))
      diagonal=old
    }
  }
  return prev[b.length]
}
function overlap([x,y,w,h],box) {
  if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite))return 0
  const [u,v,a,b]=box
  if(a<=0||b<=0)return 0
  const area=Math.max(0,Math.min(x+w,u+a)-Math.max(x,u))*Math.max(0,Math.min(y+h,v+b)-Math.max(y,v))
  return area/(w*h+a*b-area)
}

// Pre-aligned IDs. A repeated observation consumes no second reference.
export function score(refs,observations) {
  const metrics={review:[],extra:[0,observations.length]}
  const pending=new Map(refs.map(r=>[r.id,r]))
  const seen=new Map()
  for(const row of observations){
    if(!pending.delete(row.id)){
      metrics.extra[0]++
      metrics.review.push(row.id)
    }else seen.set(row.id,row)
  }
  function add(key,count,total=1) {
    const pair=metrics[key]??=[0,0]
    pair[0]+=Number(count)
    pair[1]+=total
  }
  for(const key of ['detected','cer','missing','exact','speaker','name','number','unit','negation','pronoun','restriction'])add(key,0,0)
  for(const ref of refs){
    const row=seen.get(ref.id)
    const text=normalize(row?.text)
    const exact=text===normalize(ref.expected)
    const speakerError=ref.speaker && row?.speaker!==ref.speaker
    add('missing',!text)
    add('exact',exact)
    if(ref.speaker && row)add('speaker',speakerError)
    let review=!exact || speakerError
    if(ref.box){
      const found=overlap(ref.box,row?.box)>=0.5
      const chars=Array.from(normalize(ref.source))
      const edits=distance(chars,Array.from(normalize(row?.ocr)))
      add('detected',found)
      add('cer',edits,chars.length)
      review ||= !found || edits>0
    }
    const tokens=text.toLocaleLowerCase('vi').match(/[\p{L}\p{M}]+|\d+(?::\d+)*/gu)??[]
    for(const [key,terms] of Object.entries(ref.checks??{})){
      const expected=terms.map(t=>t.toLocaleLowerCase('vi'))
      const wrong=key==='number'
        ? JSON.stringify(tokens.filter(t=>/^\d/u.test(t)))!==JSON.stringify(expected)
        : expected.some(term=>!(' '+tokens.join(' ')+' ').includes(' '+term+' '))
      add(key,wrong)
      review ||= wrong
    }
    if(review)metrics.review.push(ref.id)
  }
  return metrics
}

// Compare raw RGB pixels. A lossy re-encode should be reviewed separately.
export function compareBackground(before,after,w,h,boxes) {
  assert.equal(before.length,w*h*3)
  assert.equal(after.length,w*h*3)
  let total=0,changed=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(boxes.some(([u,v,a,b])=>x>=u&&x<u+a&&y>=v&&y<v+b))continue
    total++
    const offset=3*(y*w+x)
    if([0,1,2].some(c=>Math.abs(before[offset+c]-after[offset+c])>12))changed++
  }
  return [changed,total]
}

async function render(){
  fs.mkdirSync(dir,{recursive:true})
  assert.equal(fs.realpathSync.native(dir),dir)
  const browser=await puppeteer.launch({headless:true,args:['--disable-gpu']})
  try{
    const tab=await browser.newPage()
    for(const page of pages){
      const data=await tab.evaluate(async p=>{
        const canvas=document.createElement('canvas')
        canvas.width=p.width
        canvas.height=p.height
        const ctx=canvas.getContext('2d')
        const font={en:'Arial',ja:'MS Gothic',ko:'Malgun Gothic','zh-CN':'Microsoft YaHei'}[p.sourceLang]
        const face=await new FontFace('qa','local("'+font+'")').load()
        document.fonts.add(face)
        const sky=ctx.createLinearGradient(0,0,0,p.height)
        sky.addColorStop(0,'#122844')
        sky.addColorStop(1,'#eb8566')
        ctx.fillStyle=sky
        ctx.fillRect(0,0,p.width,p.height)
        ctx.fillStyle='#ffddb4'
        ctx.beginPath()
        ctx.arc(426,416,100,0,2*Math.PI)
        ctx.fill()
        // Distant city, station roof and converging tracks on a patterned ground.
        for(let i=0;i<22;i++){
          const top=422+(i*47)%136
          ctx.fillStyle='#253049'
          ctx.fillRect(i*38,top,39,642-top)
          ctx.fillStyle='#e29b73'
          for(let y=top+14;y<607;y+=22)ctx.fillRect(i*38+10,y,8,9)
        }
        ctx.fillStyle='#11182d'
        ctx.fillRect(0,615,800,465)
        ctx.fillStyle='#394257'
        ctx.fillRect(0,608,800,9)
        ctx.fillStyle='#93898f'
        for(const x of [-430,-110,870,1190]){
          ctx.beginPath()
          ctx.moveTo(400,615)
          ctx.lineTo(x,1080)
          ctx.lineTo(x+42,1080)
          ctx.fill()
        }
        for(let y=628;y<1080;y+=Math.ceil((y-615)*0.27))ctx.fillRect(0,y,800,3)
        if(p.kind==='sfx') {
          ctx.strokeStyle='#edbb82'
          for(let i=0;i<64;i++){
            const angle=i*Math.PI/32
            ctx.beginPath()
            ctx.moveTo(360+Math.cos(angle)*102,210+Math.sin(angle)*101)
            ctx.lineTo(360+Math.cos(angle)*600,210+Math.sin(angle)*600)
            ctx.stroke()
          }
        }
        for(const b of p.bubbles){
          const [x,y,w,h]=b.box
          ctx.fillStyle=p.kind==='sfx'?'rgba(255,245,220,.79)':'#fff'
          ctx.strokeStyle='#11182d'
          ctx.lineWidth=4
          ctx.beginPath()
          ctx.roundRect(x,y,w,h,35)
          ctx.fill()
          ctx.stroke()
          ctx.fillStyle='#11182d'
          ctx.textBaseline='middle'
          ctx.textAlign='center'
          if(p.kind==='vertical'){
            ctx.font='49px qa'
            const chars=Array.from(b.source)
            chars.forEach((c,i)=>ctx.fillText(c,x+w/2,y+h/2+(i-(chars.length-1)/2)*59))
          }else{
            const size=p.kind==='small'?15:b.speaker==='sfx'?68:36
            ctx.font=size+'px qa'
            if(ctx.measureText(b.source).width>w-40)throw Error('Overflow '+b.id)
            ctx.fillText(b.source,x+w/2,y+h/2)
          }
        }
        return canvas.toDataURL()
      },page)
      const png=Buffer.from(data.split(',')[1],'base64')
      const file=path.join(dir,page.id+'.png')
      fs.writeFileSync(file,png)
      const {info}=await sharp(file).raw().toBuffer({resolveWithObject:true})
      assert.equal(info.width,width)
      assert.equal(info.height,height)
    }
    fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({paragraphs,pages,directions},null,2))
    console.log({dir,paragraphs:paragraphs.length,pages:pages.length,directions:directions.length})
  }finally{await browser.close()}
}

async function readRGB(file){
  const {data,info}=await sharp(file).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true})
  assert.deepEqual([info.width,info.height,info.channels],[width,height,3])
  return data
}

export async function report(records,inpaintedDir){
  const result={}
  for(const row of [...records.paragraphs,...records.bubbles]) assert.ok(langs.includes(row.sourceLang),'Unknown language')
  const outcomes=new Map(records.pages.map(p=>[p.id,p.status]))
  assert.equal(outcomes.size,records.pages.length,'Duplicate page')
  for(const id of outcomes.keys())assert.ok(pages.some(p=>p.id===id),'Unknown page')
  for(const lang of langs){
    const byLang=r=>r.sourceLang===lang
    const set=pages.filter(byLang)
    const review=[]
    const changedPixels=[0,0]
    let correct=0
    for(const page of set){
      if(outcomes.get(page.id)===(page.bubbles.length?'complete':'no_text'))correct++
      else review.push(page.id)
      if(inpaintedDir){
        const filename=page.id+'.png'
        const [changed,total]=compareBackground(
          await readRGB(path.join(dir,filename)),await readRGB(path.join(inpaintedDir,filename)),
          width,height,page.bubbles.map(b=>b.box))
        changedPixels[0]+=changed
        changedPixels[1]+=total
        if(changed)review.push(page.id)
      }
    }
    result[lang]={
      text:score(paragraphs.filter(byLang),records.paragraphs.filter(byLang)),
      comic:score(set.flatMap(p=>p.bubbles),records.bubbles.filter(byLang)),
      pages:{correct:[correct,set.length],changedPixels,review:[...new Set(review)]},
    }
  }
  result.directions=score(directions,records.directions)
  return result
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [command,file,inpaintedDir]=process.argv.slice(2)
  if(command==='render')await render()
  else if(command==='score'){
    const records=JSON.parse(fs.readFileSync(file,'utf8'))
    console.log(JSON.stringify(await report(records,inpaintedDir),null,2))
  }else throw Error('Expected render or score <file.json> [inpaintedDir]')
}
