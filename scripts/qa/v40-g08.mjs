import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { parse } from 'dotenv'
import { PrismaClient } from '@prisma/client'
import { assertQaContext } from '../../src/__tests__/support/v40-context.mjs'
import { randomUUID } from 'node:crypto'

const id = process.argv[2]
assert.match(id, /^\d{8}_\d{6}_[a-f0-9]{10}$/)
const dir = path.resolve('backups', id)
const url = parse(fs.readFileSync('.env')).DATABASE_URL.replace(/;database=LuminaNovel(?=;|$)/i, ';database=LuminaV39_QA_' + id)
const qa = new PrismaClient({ datasourceUrl: url })
try {
  const [{ db }] = await qa.$queryRaw`SELECT DB_NAME() AS db`
  assertQaContext({ id, db, uploads: fs.realpathSync.native(path.join(dir, 'qa-uploads')), projectId: randomUUID() })
  const [book] = await qa.chapter.groupBy({ by: ['storyId'], _count: { id: true }, orderBy: { _count: { id: 'desc' } }, take: 1 })
  const query = { where: { storyId: book.storyId }, orderBy: { chapterNumber: 'asc' }, select: { id: true, chapterNumber: true, title: true } }
  const all = await qa.chapter.findMany(query)
  assert.ok(all.length >= 4)
  const results = []
  for (let round = 0; round < 3; round++) {
    const times = [[], []]
    for (let n = 0; n < 30; n++) {
      const index = Math.floor(n * (all.length - 1) / 29)
      for (const variant of (n + round) % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now()
        const rows = await qa.chapter.findMany(variant ? { ...query, cursor: { id: all[index].id }, take: 4 } : query)
        const at = rows.findIndex(row => row.id === all[index].id)
        assert.ok(at >= 0)
        const selected = rows.slice(at + 1, at + 4)
        times[variant].push(performance.now() - start)
        assert.deepEqual(selected, all.slice(index + 1, index + 4))
      }
    }
    results.push(times.map(sample => {
      sample.sort((a,b) => a-b)
      return { p50: sample[14], p95: sample[28] }
    }))
  }
  const report = { chapters: all.length, rounds: results }
  fs.writeFileSync(path.join(dir, 'g08-query-' + Date.now() + '.json'), JSON.stringify(report))
  console.log(JSON.stringify(report))
} finally {
  await qa.$disconnect()
}
