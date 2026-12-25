import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parse } from 'dotenv'
import { PrismaClient } from '@prisma/client'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const env = parse(fs.readFileSync(path.join(root, '.env')))
const url = env.DATABASE_URL
assert.ok(url && /;database=LuminaNovel(?=;|$)/i.test(url), 'DATABASE_URL must target LuminaNovel')

const prisma = new PrismaClient({ datasourceUrl: url })
const demoIds = ['348ce9d3-e705-4555-ae68-16de7b09b625', '77913623-5454-4f11-a7e6-a581d3ba68a6']
const hash = (v) => createHash('sha256').update(v).digest('hex')
const ordered = { orderBy: { id: 'asc' } }

async function snapshotDemos() {
  const rows = await prisma.studioProject.findMany({
    where: { id: { in: demoIds } },
    ...ordered,
    include: { pages: ordered, comicChapters: ordered, characters: ordered, novelChapters: ordered },
  })
  assert.equal(rows.length, 2, 'Expected 2 permanent demo works')
  return rows.map(({ views, likesCount, updatedAt, ...item }) => hash(JSON.stringify(item)))
}

try {
  const [dbRow] = await prisma.$queryRawUnsafe('SELECT DB_NAME() AS db')
  assert.equal(dbRow.db, 'LuminaNovel', `Unexpected DB: ${dbRow.db}`)

  const before = await snapshotDemos()
  for (const name of ['v39-content-revisions.sql', 'v39-reading-progress.sql']) {
    const filePath = path.join(root, 'scripts', 'migrations', name)
    const sql = fs.readFileSync(filePath, 'utf8')
    await prisma.$executeRawUnsafe(sql)
    console.log(`[OK] Applied idempotent migration: ${name}`)
  }
  const after = await snapshotDemos()
  assert.deepEqual(after, before, 'Permanent demo works digest mismatch after migration!')
  console.log('[OK] Verified 2 permanent demo works SHA-256 unchanged.')
} finally {
  await prisma.$disconnect()
}
