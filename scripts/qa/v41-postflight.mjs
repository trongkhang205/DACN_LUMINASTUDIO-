import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import {createHash} from 'node:crypto'
import {PrismaClient} from '@prisma/client'
import {parse} from 'dotenv'

const id=process.argv[2]
assert.match(id,/^\d{8}_\d{6}_[a-f0-9]{10}$/)
const expected=JSON.parse(fs.readFileSync('docs/qa/v41/g00/baseline.json')).demos
const ids=['348ce9d3-e705-4555-ae68-16de7b09b625','77913623-5454-4f11-a7e6-a581d3ba68a6']
const ordered={orderBy:{id:'asc'}}
const url=parse(fs.readFileSync('.env')).DATABASE_URL
for(const db of ['LuminaNovel','LuminaV39_QA_'+id]){
  const client=new PrismaClient({datasourceUrl:url.replace(/;database=LuminaNovel(?=;|$)/i,';database='+db)})
  try{
    const [row]=await client.$queryRaw`SELECT DB_NAME() AS db`
    assert.equal(row.db,db)
    const items=await client.studioProject.findMany({where:{id:{in:ids}},...ordered,
      include:{pages:ordered,comicChapters:ordered,characters:ordered,novelChapters:ordered}})
    assert.equal(items.length,2)
    items.forEach(({views,likesCount,updatedAt,...item},i)=>{
      assert.equal(createHash('sha256').update(JSON.stringify(item)).digest('hex'),expected[i].digest)
    })
    if(db!=='LuminaNovel'){
      assert.equal(await client.studioRenderJob.count({where:{status:{notIn:['COMPLETED','CANCELLED','FAILED']}}}),0)
      assert.equal(await client.mangaTranslationJob.count({where:{status:{notIn:['COMPLETED','FAILED']}}}),0)
      console.log('QA story/chapter/glossary counts',await client.story.count(),await client.chapter.count(),await client.storyGlossary.count())
    }
  } finally {await client.$disconnect()}
}
const dir=path.resolve('backups',id,'qa-uploads')
assert.equal(fs.realpathSync.native(dir),dir)
const {images}=JSON.parse(fs.readFileSync(path.join(dir,'..','verified.json')))
assert.equal(Object.keys(images).length,573)
for(const [name,hash] of Object.entries(images)){
  const file=fs.realpathSync.native(path.resolve(dir,name))
  assert.ok(file.startsWith(dir+path.sep))
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash)
}
const server=net.createServer()
await new Promise((resolve,reject)=>server.once('error',reject).listen(3098,'127.0.0.1',resolve))
server.close()
console.log('Source and QA demo checksums, QA images, jobs and port OK')
