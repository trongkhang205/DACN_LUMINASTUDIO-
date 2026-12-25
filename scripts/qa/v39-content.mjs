import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {createJiti} from 'jiti'
import {parse} from 'dotenv'
import {PrismaClient} from '@prisma/client'

const id = process.argv[2] ?? process.env.V39_QA_ID
assert.match(id ?? '', /^\d{8}_\d{6}_[a-f0-9]{10}$/)
const name = 'LuminaV39_QA_' + id
assert.ok(fs.existsSync(path.resolve('backups', id, 'qa-uploads')))
const url = parse(fs.readFileSync('.env')).DATABASE_URL
assert.match(url, /;database=LuminaNovel(?=;|$)/i)
const source = new PrismaClient({datasourceUrl:url})
const qa = new PrismaClient({datasourceUrl:url.replace(/;database=LuminaNovel(?=;|$)/i, ';database='+name)})
async function inspect(client, expected) {
  const [db] = await client.$queryRaw`SELECT DB_NAME() AS db`
  assert.equal(db.db, expected)
  const columns = await client.$queryRaw`SELECT TABLE_NAME AS tbl,COLUMN_NAME AS col,DATA_TYPE AS typ,
    CHARACTER_MAXIMUM_LENGTH AS len, IS_NULLABLE AS nullable
    FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA='dbo'
    AND TABLE_NAME IN ('Chapter','Story','ChapterImage','ChapterTranslation','StoryGlossary','CrawlChapterCommit')
    ORDER BY TABLE_NAME,COLUMN_NAME`
  const keys = columns.filter(c=>c.col==='id' || c.tbl==='CrawlChapterCommit' || /Revision$/.test(c.col))
  console.log(expected, columns.length, keys.map(c=>[c.tbl,c.col,c.typ,c.len,c.nullable].join('/')).join(' '))
  return columns
}
const chapter = createJiti(import.meta.url, {fsCache:false})('../../src/lib/chapter-content.ts')
const pages = ['https://cdn.example.org/a.jpg','https://cdn.example.org/b.jpg']
const links = pages.map((url,idx)=>({url,title:'QA '+idx}))
const run = (storyId,jobId) => ({storyId,jobId,runKey:chapter.crawlRunKey(storyId,true,links,true)})
const chapters = storyId => qa.chapter.findMany({where:{storyId},orderBy:{chapterNumber:'asc'},
  include:{images:{orderBy:{order:'asc'}}}})
const marks = storyId => qa.$queryRaw`
  SELECT m.* FROM dbo.CrawlChapterCommit m JOIN dbo.Chapter c ON m.chapterId=c.id
  WHERE c.storyId=${storyId} ORDER BY c.chapterNumber`

async function counts() {
  return Promise.all([qa.story.count(),qa.chapter.count(),qa.chapterImage.count(),
    qa.chapterTranslation.count(),qa.storyGlossary.count()])
}
async function migrate() {
  const sql = fs.readFileSync('scripts/migrations/v39-content-revisions.sql','utf8')
  const before = await counts()
  for (let i=1;i<=2;i++) {
    await qa.$transaction(async tx => {
      const [db] = await tx.$queryRaw`SELECT DB_NAME() AS db`
      assert.equal(db.db,name)
      await tx.$executeRawUnsafe(sql)
    })
    assert.deepEqual(await counts(),before)
    console.log('migration',i,'row counts unchanged',before)
  }
  const cols = (await inspect(qa,name)).filter(c=>c.tbl==='CrawlChapterCommit')
  assert.deepEqual(cols.map(c=>c.col), ['chapterId','committedAt','finished','jobId','runKey'])
}
async function resume(storyId,tag) {
  assert.match(tag,/^[a-f0-9-]{36}$/)
  const story = await qa.story.findUniqueOrThrow({where:{id:storyId},select:{title:true}})
  assert.equal(story.title,'QA-v39-import-'+tag)
  const next = run(storyId,'crawl_resume_'+tag)
  const done = await chapter.completedCrawlChapters(qa,next,true,true)
  assert.deepEqual([...done],[1])
  for(const [i,link] of links.entries()) {
    if(!done.has(i+1)) await chapter.commitCrawlChapter(qa,next,i+1,link.title,{images:pages})
  }
  await chapter.finishCrawl(qa,next.runKey)
}
async function verifyImport() {
  const tag = randomUUID()
  const {id:storyId} = await qa.story.create({data:{title:'QA-v39-import-'+tag,type:1,status:0,isApproved:false}})
  const first = run(storyId,'crawl_first_'+tag)
  let fault = ''
  qa.$use(async (params,next) => {
    if (params.model==='ChapterImage' && params.action==='createMany') {
      if (fault==='after-delete') throw new Error(fault)
      if (fault==='insert') params.args.data[1].chapterId = randomUUID()
    }
    return next(params)
  })
  await chapter.commitCrawlChapter(qa,first,1,links[0].title,{images:pages})
  const saved = await chapters(storyId)
  const receipt = await marks(storyId)
  assert.deepEqual(saved[0].images.map(i=>[i.url,i.order]),pages.map((u,i)=>[u,i]))
  assert.equal(receipt.length,1)
  for (fault of ['after-delete','insert']) {
    await assert.rejects(chapter.commitCrawlChapter(qa,{...first,jobId:'crawl_bad'},1,'Bad',{images:[...pages].reverse()}),
      err=>fault==='insert' ? err.code==='P2003' : err.message===fault)
    assert.deepEqual(await chapters(storyId),saved)
    assert.deepEqual(await marks(storyId),receipt)
    console.log('rollback',fault,'unchanged title, images, IDs, order, receipt')
  }
  fault = ''
  const restart = spawnSync(process.execPath,[process.argv[1],id,'--resume',storyId,tag],
    {stdio:'inherit',timeout:30000})
  assert.equal(restart.status,0)
  const rows = await chapters(storyId)
  assert.equal(rows.length,2)
  assert.deepEqual(rows[0],saved[0])
  assert.equal(rows[1].images.length,2)
  assert.deepEqual((await marks(storyId)).map(r=>[r.jobId,r.finished]),[[first.jobId,true],['crawl_resume_'+tag,true]])
  assert.equal((await chapter.completedCrawlChapters(qa,first,true,false)).size,2)
  assert.equal((await chapter.completedCrawlChapters(qa,first,true,true)).size,0)
  console.log('restart PASS',storyId,'2 chapters, 4 images, 2 distinct receipts, first unchanged')
}
async function verifyRevisions() {
  // Bind application helpers to the already checked QA client before loading them.
  globalThis.prisma=qa
  const load=createJiti(import.meta.url,{fsCache:false,alias:{'@':path.resolve('src')}})
  const cache=load('../../src/lib/chapter-translation-cache.ts')
  assert.equal(load('../../src/lib/prisma.ts').prisma,qa)
  const tag=randomUUID()
  const {id:storyId}=await qa.story.create({data:{title:'QA-v39-text-'+tag,status:0}})
  const create=(number,contentTranslated=null,contentOriginal='English source text. '.repeat(8))=>
    qa.chapter.create({data:{storyId,chapterNumber:number,title:'Chapter '+number,contentOriginal,contentTranslated}})
  const {id}=await create(1)
  const read=()=>cache.getChapterText(id)
  const save=(snapshot,mode,label)=>cache.saveCachedChapterTranslation(snapshot,'vi',label,(label+' bản dịch ').repeat(12),mode)
  const hit=(snapshot,mode)=>cache.getCachedChapterTranslation(snapshot,'vi',mode)
  await qa.chapterTranslation.create({data:{chapterId:id,lang:'vi',title:'Old',content:'Legacy '.repeat(20)}})
  const v1=await read()
  assert.equal(await hit(v1,'nmt'),null)
  assert.equal(v1.contentRevision,1)
  await qa.chapter.update({where:{id},data:{title:v1.title,views:{increment:1}}})
  assert.equal((await read()).contentRevision,1)
  await qa.chapter.update({where:{id},data:{title:v1.title.toUpperCase()}})
  assert.equal((await read()).contentRevision,2)
  await chapter.commitCrawlChapter(qa,run(storyId,'crawl_'+tag),1,v1.title.toUpperCase(),{text:'Changed source. '.repeat(10)})
  const v2=await read()
  assert.equal(v2.contentRevision,3)
  for(const mode of ['nmt','ai']) {
    assert.equal(await save(v2,mode,mode+' V2'),'saved')
    assert.equal(await save(v1,mode,mode+' V1'),'stale')
    const row=await hit(v2,mode)
    assert.equal(row.title,mode+' V2')
    assert.equal(row.content,(mode+' V2 bản dịch ').repeat(12))
    assert.deepEqual(await hit(v2,mode),row)
  }
  assert.equal((await read()).translatedTitle,'ai V2')
  const text=(await read()).contentTranslated
  assert.equal((await qa.chapter.findUniqueOrThrow({where:{id}})).contentTranslated,text)
  assert.notEqual(cache.audioTextKey('x'.repeat(501)+'1'),cache.audioTextKey('x'.repeat(501)+'2'))
  const word=await qa.storyGlossary.create({data:{storyId,sourceTerm:'master',targetTerm:'thầy'}})
  const changed=await read()
  assert.equal(changed.glossaryRevision,2)
  assert.equal(changed.contentTranslated,null)
  for(const mode of ['nmt','ai']) {
    assert.equal(await hit(changed,mode),null)
    assert.equal(await save(v2,mode,'late'),'stale')
  }
  await qa.storyGlossary.update({where:{id:word.id},data:{targetTerm:'sư phụ'}})
  await qa.storyGlossary.delete({where:{id:word.id}})
  assert.equal((await read()).glossaryRevision,4)
  const manual=await create(2,'Bản dịch thủ công')
  const author=await create(3,'Tác giả viết tiếng Việt','Tác giả viết tiếng Việt')
  for(const ch of [manual,author]) {
    const snapshot=await cache.getChapterText(ch.id)
    assert.equal(snapshot.authored,ch===author)
    assert.equal(snapshot.contentTranslated,ch===author ? ch.contentOriginal : null)
    await save(snapshot,'ai','machine')
    assert.equal((await qa.chapter.findUniqueOrThrow({where:{id:ch.id}})).contentTranslated,ch.contentTranslated)
  }
  assert.equal((await cache.getChapterText(author.id)).contentTranslated,author.contentOriginal)
  console.log('Revisions PASS: title, source, glossary 1→4, AI/NMT late writes rejected, legacy/manual and author protected')
}
try {
  const baseline = await inspect(source,'LuminaNovel')
  const current = await inspect(qa,name)
  const legacy = cols => cols.filter(c=>c.tbl!=='CrawlChapterCommit' && !/Revision$/.test(c.col))
  assert.deepEqual(legacy(current),legacy(baseline))
  for (const c of current.filter(c=>/Revision$/.test(c.col))) {
    assert.equal(c.typ,'int')
    assert.equal(c.nullable, (c.tbl==='Chapter' && c.col==='contentRevision') || c.tbl==='Story' ? 'NO' : 'YES')
  }
  if(process.argv[3]==='--inspect') console.log('Original columns match')
  else if (process.argv[3]==='--resume') await resume(process.argv[4],process.argv[5])
  else if (process.argv[3]!=='--inspect') {
    await migrate()
    await verifyImport()
    await verifyRevisions()
  }
} finally {
  await Promise.all([qa.$disconnect(), source.$disconnect()])
}
