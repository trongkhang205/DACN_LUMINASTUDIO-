import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

export async function startContent(){
  let calls=0
  const spoken=[]
  const started=Promise.withResolvers()
  const release=Promise.withResolvers()
  const server=createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req) body+=chunk
    res.setHeader('Content-Type','application/json')
    const reply=value=>res.end(JSON.stringify(value))
    if(req.url==='/health') return reply({ok:true})
    if(req.url==='/api/tags') return reply({models:[{name:'fixture'}]})
    if(req.url==='/api/v1/tts/edge'){
      spoken.push(JSON.parse(body).text)
      return reply({audio_base64:'VGVzdA==',duration_ms:1000,boundary_mode:'fixture'})
    }
    calls++
    if(req.url==='/nmt'){
      const text=new URLSearchParams(body).get('q')
      return reply([[[text.includes('DropCase')?'...':'NMT '+text,text]]])
    }
    if(req.url==='/api/chat'){
      const content=JSON.parse(body).messages.at(-1).content
      if(content.includes('DropCase')) return reply({message:{content:'...'}})
      if(content.includes('HoldOld')){
        started.resolve()
        await release.promise
      }
      return reply({message:{content:'AI '+content}})
    }
    res.statusCode=404
    reply({})
  })
  server.listen(8099,'127.0.0.1')
  await once(server,'listening')
  async function contentCheck({page,client,username}){
    const {id:storyId}=await client.story.create({data:{title:'QA text '+username,isApproved:true,status:0}})
    const make=(chapterNumber,suffix)=>client.chapter.create({data:{storyId,chapterNumber,title:'The sky '+suffix,
      contentOriginal:'The lighthouse is dark and the boats are missing. '.repeat(12)+suffix}})
    const first=await make(1,'Alpha')
    const {id}=await make(2,'Bravo')
    const post=(path,data)=>page.evaluate(async(path,data)=>{
      const res=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)})
      const body=await res.text()
      if(!res.ok) throw Error(path+' '+res.status+' '+body.slice(0,90))
      return body.trim().split('\n').map(s=>JSON.parse(s))
    },path,data)
    const translate=mode=>post('/api/translation/translate/'+id,{mode,sourceLang:'auto',targetLang:'vi'})
    const audio=()=>post('/api/translation/audio/'+id,{language:'vi'})
    for(const mode of ['nmt','ai']){
      const stream=await translate(mode)
      assert.ok(stream.some(s=>s.chunk?.includes('Bravo')),JSON.stringify(stream).slice(-220))
      assert.equal(stream.at(-1).mode,mode)
      const n=calls
      const again=await translate(mode)
      assert.equal(again.at(-1).cached,true)
      assert.ok(again.some(s=>s.title?.includes('Bravo')))
      assert.equal(calls,n)
    }
    await audio()
    assert.ok(spoken.join(' ').includes('Bravo'))
    spoken.length=0
    await client.chapter.update({where:{id},data:{contentOriginal:first.contentOriginal.replace('Alpha','HoldOld')}})
    const pending=translate('ai')
    try {
      await Promise.race([started.promise,pending.then(()=>{throw Error('expected blocked AI call')})])
    await client.chapter.update({where:{id},data:{title:'The sky Delta',contentOriginal:first.contentOriginal.replace('Alpha','Delta')}})
    await translate('ai')
    } finally { release.resolve() }
    assert.equal((await pending).at(-1).code,'STALE_TRANSLATION')
    assert.ok((await translate('ai')).some(s=>s.cached && s.chunk?.includes('Delta')))
    await audio()
    assert.ok(spoken.join(' ').includes('Delta'))
    await client.storyGlossary.create({data:{storyId,sourceTerm:'boats',targetTerm:'thuyền'}})
    const [window]=await post('/api/translation/prefetch-window',{storyId,currentChapterId:first.id,targetLang:'vi'})
    assert.deepEqual(window.scheduledIds,[id])
    let ready=false
    for(let i=0;i<80;i++){
      const [row]=await client.$queryRaw`SELECT contentTranslated AS content FROM dbo.V39ChapterText WHERE id=${id}`
      if(row.content?.includes('Delta')){ ready=true; break }
      await delay(200)
    }
    assert.ok(ready,'prefetch')
    const n=calls
    const reused=await translate('nmt')
    assert.equal(reused.at(-1).cached,true)
    assert.equal(calls,n)
    assert.ok(reused.some(s=>s.chunk?.includes('Delta')))
    const [long]=await post('/api/translate/text',{text:'x'.repeat(2501),sourceLang:'en',targetLang:'vi',mode:'ai'})
    assert.equal(long.reason,'AI_LENGTH_LIMIT')
    if(process.argv.includes('--g06')){
      const broken=await make(3,'DropCase')
      const events=await post('/api/translation/translate/'+broken.id,{targetLang:'vi'})
      assert.ok(events.at(-1).error)
      assert.ok(events.some(e=>e.original && e.failedIds?.length))
      assert.ok(events.every(e=>!e.done && e.progress!==100))
      const [row]=await client.$queryRaw`SELECT COUNT(*) AS n FROM dbo.ChapterTranslation WHERE chapterId=${broken.id}`
      assert.equal(row.n,0)
      console.log('G06 missing translation: failure IDs, no 100%, no SQL cache PASS')
    }
    console.log('Authenticated AI/NMT, audio text Bravo→Delta, glossary, prefetch, cache, 2501 PASS (fixture providers)')
  }
  return {url:'http://127.0.0.1:8099',contentCheck,close:()=>{server.close();server.closeAllConnections()}}
}
