import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { parse } from 'dotenv'
import { PrismaClient } from '@prisma/client'

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2]
  assert.match(id ?? '', /^\d{8}_\d{6}_[a-f0-9]{10}$/)
  assert.equal(process.argv[3], '--base-url')
  const base = process.argv[4]
  assert.equal(base, 'http://127.0.0.1:3098')

  const db = 'LuminaV39_QA_' + id
  const dir = path.resolve('backups', id)
  const builtDirs = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('web-') && fs.existsSync(path.join(dir, f, '.next', 'BUILD_ID')))
    .sort((a, b) => fs.statSync(path.join(dir, a)).mtimeMs - fs.statSync(path.join(dir, b)).mtimeMs)
  assert.ok(builtDirs.length >= 2, 'Need at least 2 built QA releases to rehearse switch and rollback')

  const prevRelease = path.join(dir, builtDirs[builtDirs.length - 2])
  const nextRelease = path.join(dir, builtDirs[builtDirs.length - 1])
  const prevBuildId = fs.readFileSync(path.join(prevRelease, '.next', 'BUILD_ID'), 'utf8').trim()
  const nextBuildId = fs.readFileSync(path.join(nextRelease, '.next', 'BUILD_ID'), 'utf8').trim()
  assert.notEqual(prevBuildId, nextBuildId, 'Expected distinct BUILD_ID between releases')

  const envFile = parse(fs.readFileSync('.env'))
  const sourceUrl = envFile.DATABASE_URL
  const qaUrl = sourceUrl.replace(/;database=LuminaNovel(?=;|$)/i, ';database=' + db)
  const source = new PrismaClient({ datasourceUrl: sourceUrl })
  const qa = new PrismaClient({ datasourceUrl: qaUrl })
  const demoIds = ['348ce9d3-e705-4555-ae68-16de7b09b625', '77913623-5454-4f11-a7e6-a581d3ba68a6']
  const hash = (d) => createHash('sha256').update(d).digest('hex')
  const ordered = { orderBy: { id: 'asc' } }
  const snapshot = async (client) => {
    const rows = await client.studioProject.findMany({
      where: { id: { in: demoIds } },
      ...ordered,
      include: { pages: ordered, comicChapters: ordered, characters: ordered, novelChapters: ordered },
    })
    assert.equal(rows.length, 2)
    return rows.map(({ views, likesCount, updatedAt, ...item }) => hash(JSON.stringify(item)))
  }

  const runRelease = async (releaseDir, expectedBuildId, label) => {
    const t0 = performance.now()
    const token = randomBytes(10).toString('hex')
    fs.writeFileSync(path.join(releaseDir, 'public/qa.txt'), token)
    const env = {
      ...process.env,
      DATABASE_URL: qaUrl,
      NEXTAUTH_URL: base,
      NEXTAUTH_SECRET: randomBytes(36).toString('hex'),
      AI_LOCAL_ONLY: 'true',
      AI_SERVICE_URL: 'http://127.0.0.1:1',
      OLLAMA_BASE_URL: 'http://127.0.0.1:1',
      LOCAL_COMIC_RENDERER_URL: 'http://127.0.0.1:1',
      NEXT_TELEMETRY_DISABLED: '1',
    }
    const server = spawn(
      process.execPath,
      ['--require', path.resolve('scripts/qa/v39-offline.cjs'), path.resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '3098'],
      { cwd: releaseDir, env, stdio: 'ignore' }
    )
    try {
      for (let i = 0; i < 60; i++) {
        if (await fetch(base + '/qa.txt').then((r) => r.text()).catch(() => '') === token) break
        await delay(500)
      }
      const healthRes = await fetch(base + '/api/health')
      assert.equal(healthRes.status, 200, `${label} /api/health failed`)
      const health = await healthRes.json()
      assert.equal(health.capabilities?.read, true)

      const homeRes = await fetch(base + '/')
      assert.equal(homeRes.status, 200, `${label} / failed`)
      const manifestBuildId = fs.readFileSync(path.join(releaseDir, '.next', 'BUILD_ID'), 'utf8').trim()
      assert.equal(manifestBuildId, expectedBuildId)
      const elapsedMs = Math.round(performance.now() - t0)
      console.log('Release rehearsal', JSON.stringify({ label, dir: path.basename(releaseDir), buildId: manifestBuildId, elapsedMs }))
      return elapsedMs
    } finally {
      if (server.exitCode === null) {
        const done = new Promise((r) => server.once('exit', r))
        server.kill()
        await done
      }
    }
  }

  try {
    const sourceBefore = await snapshot(source)
    const qaBefore = await snapshot(qa)
    assert.deepEqual(qaBefore, sourceBefore)

    const switchMs = await runRelease(nextRelease, nextBuildId, 'cutover-next')
    const rollbackMs = await runRelease(prevRelease, prevBuildId, 'rollback-prev')

    assert.deepEqual(await snapshot(source), sourceBefore)
    assert.deepEqual(await snapshot(qa), qaBefore)
    console.log('V39 G10 release cutover & rollback rehearsal PASS', JSON.stringify({
      nextBuildId,
      prevBuildId,
      switchMs,
      rollbackMs,
      demosIntact: true,
    }))
  } finally {
    await Promise.all([source.$disconnect(), qa.$disconnect()])
  }
}
