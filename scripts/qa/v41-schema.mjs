import assert from 'node:assert/strict'
import fs from 'node:fs'
import {parse} from 'dotenv'
import {createJiti} from 'jiti'
import {PrismaClient} from '@prisma/client'

const id=process.argv[2]
assert.match(id,/^\d{8}_\d{6}_[a-f0-9]{10}$/)
const name='LuminaV39_QA_'+id
const url=parse(fs.readFileSync('.env')).DATABASE_URL
const qa=new PrismaClient({datasourceUrl:url.replace(/;database=LuminaNovel(?=;|$)/i,';database='+name)})
try {
  const [row]=await qa.$queryRaw`SELECT DB_NAME() AS db`
  assert.equal(row.db,name)
  const keys=await qa.$queryRaw`SELECT TABLE_NAME AS tbl,COLUMN_NAME AS col,DATA_TYPE AS typ,CHARACTER_MAXIMUM_LENGTH AS len
    FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME IN ('StoryGlossary','Story') AND COLUMN_NAME IN ('id','storyId','glossaryRevision')`
  console.table(keys)
  const sample=await qa.chapter.findFirstOrThrow({select:{id:true,contentOriginal:true}})
  let reads=0
  // Inject a real missing-view error without changing the QA schema.
  globalThis.prisma={$queryRaw:(...args)=>++reads===1
    ? qa.$queryRaw`SELECT * FROM dbo.V41MissingViewProbe`
    : qa.$queryRaw(...args)}
  const {getChapterText}=await createJiti(import.meta.url,{fsCache:false}).import('../../src/lib/chapter-translation-cache.ts')
  const result=await getChapterText(sample.id)
  assert.equal(reads,2)
  assert.ok(result.contentOriginal===sample.contentOriginal && result.contentTranslated===null)
  assert.equal(result.contentRevision,0)
  assert.equal(result.glossaryRevision,0)
  console.log('Missing view fallback OK')
} finally {
  delete globalThis.prisma
  await qa.$disconnect()
}
