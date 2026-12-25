import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { parse } from 'dotenv'
import { PrismaClient } from '@prisma/client'
import puppeteer from 'puppeteer'

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2]
  assert.match(id ?? '', /^\d{8}_\d{6}_[a-f0-9]{10}$/)
  assert.equal(process.argv[3], '--base-url')
  const base = process.argv[4]
  assert.equal(base, 'http://127.0.0.1:3098')

  const db = 'LuminaV39_QA_' + id
  const dir = path.resolve('backups', id)
  const webDirs = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('web-') && fs.existsSync(path.join(dir, f, '.next', 'BUILD_ID')))
    .sort((a, b) => fs.statSync(path.join(dir, a)).mtimeMs - fs.statSync(path.join(dir, b)).mtimeMs)
  assert.ok(webDirs.length > 0, 'No built QA web dir found')
  const cwd = path.join(dir, webDirs[webDirs.length - 1])
  const url = parse(fs.readFileSync('.env')).DATABASE_URL
  const datasourceUrl = url.replace(/;database=LuminaNovel(?=;|$)/i, ';database=' + db)
  const qa = new PrismaClient({ datasourceUrl })
  const token = randomBytes(12).toString('hex')
  fs.writeFileSync(path.join(cwd, 'public/qa.txt'), token)
  const env = {
    ...process.env,
    DATABASE_URL: datasourceUrl,
    NEXTAUTH_URL: base,
    NEXTAUTH_SECRET: randomBytes(36).toString('hex'),
    AI_LOCAL_ONLY: 'true',
    AI_SERVICE_URL: 'http://127.0.0.1:1',
    OLLAMA_BASE_URL: 'http://127.0.0.1:1',
    LOCAL_COMIC_RENDERER_URL: 'http://127.0.0.1:1',
    NEXT_TELEMETRY_DISABLED: '1',
  }

  let server, browser
  const suffix = randomBytes(4).toString('hex')
  let storyId, ch1Id, u1Id, u2Id
  try {
    const [row] = await qa.$queryRawUnsafe('SELECT DB_NAME() AS db')
    assert.equal(row.db, db)

    // Apply Gói 08 migration twice idempotently on QA DB only
    const sql = fs.readFileSync(path.resolve('scripts/migrations/v39-reading-progress.sql'), 'utf8')
    for (let pass = 1; pass <= 2; pass++) {
      await qa.$executeRawUnsafe(sql)
      console.log('G08 QA migration pass', pass, 'OK on', row.db)
    }

    const story = await qa.story.create({
      data: { title: `QA Progress ${suffix}`, author: 'QA', status: 1, views: 10 },
    })
    storyId = story.id
    const ch1 = await qa.chapter.create({
      data: { storyId: story.id, chapterNumber: 1, title: 'Chap 1', contentOriginal: 'Đoạn văn mẫu. '.repeat(200) },
    })
    ch1Id = ch1.id

    server = spawn(
      process.execPath,
      ['--require', path.resolve('scripts/qa/v39-offline.cjs'), path.resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '3098'],
      { cwd, env, stdio: 'ignore' }
    )
    for (let i = 0; i < 60; i++) {
      if (await fetch(base + '/qa.txt').then((r) => r.text()).catch(() => '') === token) break
      await delay(500)
    }

    const email1 = `qa_prog1_${suffix}@qa.local`
    const email2 = `qa_prog2_${suffix}@qa.local`
    for (const [username, email] of [[`qa_prog1_${suffix}`, email1], [`qa_prog2_${suffix}`, email2]]) {
      const reg = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password: 'QaPass123!' }),
      })
      assert.ok(reg.ok, `Register failed for ${email}: HTTP ${reg.status}`)
    }
    const u1 = await qa.user.findUniqueOrThrow({ where: { email: email1 } })
    const u2 = await qa.user.findUniqueOrThrow({ where: { email: email2 } })
    u1Id = u1.id
    u2Id = u2.id

    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] })
    const loginContext = async (username) => {
      const ctx = await browser.createBrowserContext()
      const p = await ctx.newPage()
      await p.goto(`${base}/login`, { waitUntil: 'networkidle2' })
      const ok = await p.evaluate(async (un) => {
        const csrf = (await (await fetch('/api/auth/csrf')).json()).csrfToken
        const body = new URLSearchParams({ csrfToken: csrf, username: un, password: 'QaPass123!', json: 'true' })
        await fetch('/api/auth/callback/credentials', { method: 'POST', body })
        const sess = await (await fetch('/api/auth/session')).json()
        return Boolean(sess?.user)
      }, username)
      assert.ok(ok, 'QA login failed for ' + username)
      return { ctx, page: p }
    }

    const dev1 = await loginContext(u1.username)
    const dev2 = await loginContext(u1.username)
    const otherUser = await loginContext(u2.username)

    // Device 1 writes v1 -> version becomes 1
    const r1 = await dev1.page.evaluate(async (payload) => {
      const res = await fetch('/api/user/history', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      return { status: res.status, body: await res.json() }
    }, { novelId: storyId, chapterId: ch1Id, position: 0.45, anchor: 'p:10', audioMs: 12000, expectedVersion: 0 })
    assert.equal(r1.status, 200)
    assert.equal(r1.body.progress.progressVersion, 1)

    // Device 2 writes v2 -> version becomes 2
    const r2 = await dev2.page.evaluate(async (payload) => {
      const res = await fetch('/api/user/history', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      return { status: res.status, body: await res.json() }
    }, { novelId: storyId, chapterId: ch1Id, position: 0.78, anchor: 'p:22', audioMs: 25000, expectedVersion: 1 })
    assert.equal(r2.status, 200)
    assert.equal(r2.body.progress.progressVersion, 2)

    // Stale Device 1 tries to overwrite with expectedVersion 1 -> must get 409!
    const stale = await dev1.page.evaluate(async (payload) => {
      const res = await fetch('/api/user/history', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      return { status: res.status, body: await res.json() }
    }, { novelId: storyId, chapterId: ch1Id, position: 0.25, anchor: 'p:4', audioMs: 5000, expectedVersion: 1 })
    assert.equal(stale.status, 409)
    assert.equal(stale.body.latest.progressVersion, 2)
    assert.equal(stale.body.latest.scrollPosition, 0.78)

    // User 2 has completely separate progress (null)
    const u2Prog = await otherUser.page.evaluate(async (nid) => (await fetch('/api/user/history?novelId=' + nid)).json(), storyId)
    assert.equal(u2Prog.progress, null)

    // Views must NOT increase on PATCH progress saves
    const afterStory = await qa.story.findUnique({ where: { id: storyId }, select: { views: true } })
    assert.equal(afterStory.views, 10)

    console.log('V39 G08 multi-device & multi-account progress check PASS (views unchanged=10, stale=409)')
    await Promise.all([dev1.ctx.close(), dev2.ctx.close(), otherUser.ctx.close()])
  } finally {
    await browser?.close()
    if (server && server.exitCode === null) server.kill()
    if (storyId) await qa.story.delete({ where: { id: storyId } }).catch(() => {})
    if (u1Id) await qa.user.delete({ where: { id: u1Id } }).catch(() => {})
    if (u2Id) await qa.user.delete({ where: { id: u2Id } }).catch(() => {})
    await qa.$disconnect()
  }
}
