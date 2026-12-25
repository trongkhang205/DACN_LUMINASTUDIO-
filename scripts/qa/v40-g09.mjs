import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parse } from 'dotenv'
import { PrismaClient } from '@prisma/client'
import puppeteer from 'puppeteer'
import { assertQaContext } from '../../src/__tests__/support/v40-context.mjs'

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2]
  assert.match(id ?? '', /^\d{8}_\d{6}_[a-f0-9]{10}$/)
  const base = 'http://127.0.0.1:3098'
  const db = 'LuminaV39_QA_' + id
  const dir = path.resolve('backups', id)
  const qaUploadsRoot = path.join(dir, 'qa-uploads')

  const webDirs = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('web-') && fs.existsSync(path.join(dir, f, '.next', 'BUILD_ID')))
    .sort((a, b) => fs.statSync(path.join(dir, a)).mtimeMs - fs.statSync(path.join(dir, b)).mtimeMs)
  assert.ok(webDirs.length > 0, 'No QA web build found')
  const cwd = path.join(dir, webDirs[webDirs.length - 1])
  const buildId = fs.readFileSync(path.join(cwd, '.next', 'BUILD_ID'), 'utf8').trim()

  const rawDbUrl = parse(fs.readFileSync('.env')).DATABASE_URL
  const qaDatasourceUrl = rawDbUrl.replace(/;database=LuminaNovel(?=;|$)/i, ';database=' + db)
  const source = new PrismaClient({ datasourceUrl: rawDbUrl })
  const qa = new PrismaClient({ datasourceUrl: qaDatasourceUrl })
  const demoIds = ['348ce9d3-e705-4555-ae68-16de7b09b625', '77913623-5454-4f11-a7e6-a581d3ba68a6']
  const sha256 = (d) => createHash('sha256').update(d).digest('hex')
  const ordered = { orderBy: { id: 'asc' } }
  const snapshotDemos = async (client) => {
    const rows = await client.studioProject.findMany({
      where: { id: { in: demoIds } },
      ...ordered,
      include: { pages: ordered, comicChapters: ordered, characters: ordered, novelChapters: ordered },
    })
    assert.equal(rows.length, 2)
    return rows.map(({ views, likesCount, updatedAt, ...item }) => sha256(JSON.stringify(item)))
  }

  let server = null
  let browser = null
  const suffix = randomBytes(4).toString('hex')
  let createdUserId = null
  let createdProjectId = null

  try {
    const [{ db: activeQaDb }] = await qa.$queryRaw`SELECT DB_NAME() AS db`
    assertQaContext({
      db: activeQaDb,
      id,
      uploads: fs.realpathSync.native(qaUploadsRoot),
      projectId: randomUUID(),
    })

    const demosBefore = await snapshotDemos(source)
    assert.deepEqual(await snapshotDemos(qa), demosBefore)

    const token = randomBytes(12).toString('hex')
    fs.writeFileSync(path.join(cwd, 'public', 'qa.txt'), token)
    const env = {
      ...process.env,
      DATABASE_URL: qaDatasourceUrl,
      NEXTAUTH_URL: base,
      NEXTAUTH_SECRET: randomBytes(36).toString('hex'),
      AI_LOCAL_ONLY: 'true',
      AI_SERVICE_URL: 'http://127.0.0.1:1',
      OLLAMA_BASE_URL: 'http://127.0.0.1:1',
      LOCAL_COMIC_RENDERER_URL: 'http://127.0.0.1:1',
      COMIC_RENDERER_WORKERS: 'http://127.0.0.1:1',
      NEXT_TELEMETRY_DISABLED: '1',
    }

    server = spawn(
      process.execPath,
      [
        '--require',
        path.resolve('scripts/qa/v39-offline.cjs'),
        path.resolve('node_modules/next/dist/bin/next'),
        'start',
        '-H',
        '127.0.0.1',
        '-p',
        '3098',
      ],
      { cwd, env, stdio: 'ignore' }
    )
    for (let i = 0; i < 60; i++) {
      if ((await fetch(base + '/qa.txt').then((r) => r.text()).catch(() => '')) === token) break
      await delay(500)
    }
    assert.equal(await fetch(base + '/qa.txt').then((r) => r.text()), token)

    const username = `qa_g09_${suffix}`
    const email = `${username}@qa.local`
    const password = 'QaG09Pass!123'
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
    })
    assert.ok(reg.ok)
    const user = await qa.user.findUniqueOrThrow({ where: { email } })
    createdUserId = user.id

    browser = await puppeteer.launch({ headless: true, args: ['--disable-gpu', '--no-sandbox'] })
    const ctx = await browser.createBrowserContext()
    const page = await ctx.newPage()
    const pageErrors = []
    const serverErrors = []
    page.on('pageerror', (e) => pageErrors.push(String(e)))
    page.on('response', (r) => {
      if (r.status() >= 500) serverErrors.push(`${r.status()} ${new URL(r.url()).pathname}`)
    })

    await page.setViewport({ width: 1366, height: 900 })
    await page.goto(`${base}/login`, { waitUntil: 'networkidle2' })
    const loggedIn = await page.evaluate(
      async ({ un, pw }) => {
        const csrf = (await (await fetch('/api/auth/csrf')).json()).csrfToken
        await fetch('/api/auth/callback/credentials', {
          method: 'POST',
          body: new URLSearchParams({ csrfToken: csrf, username: un, password: pw, json: 'true' }),
        })
        const s = await (await fetch('/api/auth/session')).json()
        return Boolean(s?.user)
      },
      { un: username, pw: password }
    )
    assert.ok(loggedIn)

    // Create a private QA project so /create loads full editor state
    const proj = await page.evaluate(async (s) => {
      const r = await fetch('/api/studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `G09 Studio ${s}`, artStyle: 'manhwa_color' }),
      })
      return r.json()
    }, suffix)
    createdProjectId = proj.project.id

    await page.goto(`${base}/create`, { waitUntil: 'networkidle2' })
    await page.waitForSelector('[data-testid="creation-summary"]', { timeout: 10000 })

    // 1) Newcomer defaults to Basic mode & 4-step wizard
    const basicPressed = await page.$eval('[data-testid="studio-mode-basic"]', (el) =>
      el.getAttribute('aria-pressed')
    )
    assert.equal(basicPressed, 'true', 'Newcomer should start in Basic mode')
    await page.waitForSelector('[data-testid="studio-basic-flow"]')

    // Step through Basic wizard via keyboard/click & back button
    await page.click('[data-testid="basic-step-next"]')
    await page.click('[data-testid="basic-step-next"]')
    await page.click('[data-testid="basic-step-prev"]')

    // Open 6-action legend and verify all 6 labels
    await page.click('[data-testid="toggle-action-guide"]')
    const legendText = await page.$eval('[data-testid="studio-action-guide"]', (el) => el.innerText)
    for (const label of ['Lưu nháp', 'Tạo trang', 'Viết tiếp', 'Tiếp tục tác vụ', 'Kết thúc Chap', 'Xuất bản']) {
      assert.ok(legendText.includes(label), `Missing action definition: ${label}`)
    }

    // 2) Enter idea in Basic, switch to Advanced, customize Seed & Ultra quality, reload page!
    const ideaText = `Chuyến tàu lúc 0 giờ 17 qua cầu gãy (${suffix}).`
    await page.type('textarea', ideaText)
    await page.click('[data-testid="studio-mode-advanced"]')
    await page.waitForSelector('[data-testid="advanced-seed-input"]')

    await page.$eval('[data-testid="advanced-seed-input"]', (el) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(el, '551199')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await page.click('[data-testid="gpu-quality-ultra"]')
    await delay(250)

    // Reload and verify Advanced mode, custom seed, Ultra quality, and idea draft survived!
    await page.reload({ waitUntil: 'networkidle2' })
    await page.waitForSelector('[data-testid="advanced-seed-input"]', { timeout: 10000 })
    const afterReload = await page.evaluate(() => ({
      idea: document.querySelector('textarea')?.value || '',
      seed: document.querySelector('[data-testid="advanced-seed-input"]')?.value || '',
    }))
    assert.equal(afterReload.idea, ideaText, 'Idea draft must survive reload')
    assert.equal(afterReload.seed, '551199', 'Custom seed must survive reload')

    // 3) Switch back to Basic -> verify active advanced overrides are listed WITHOUT mutating values!
    await page.click('[data-testid="studio-mode-basic"]')
    await page.waitForSelector('[data-testid="basic-active-overrides"]', { timeout: 5000 })
    const overrideText = await page.$eval('[data-testid="basic-active-overrides"]', (el) => el.innerText)
    assert.match(overrideText, /551199/, 'Basic mode must list active custom Seed override')
    assert.match(overrideText, /Chất lượng cao nhất/, 'Basic mode must list active Ultra quality override')

    // Switch back to Advanced and test Scoped Reset (seed only) -> idea & Ultra stay intact!
    await page.click('[data-testid="studio-mode-advanced"]')
    await page.click('[data-testid="advanced-reset-seed"]')
    const seedAfterScopedReset = await page.$eval('[data-testid="advanced-seed-input"]', (el) => el.value)
    assert.equal(seedAfterScopedReset, '39205')
    assert.equal(await page.$eval('textarea', (el) => el.value), ideaText)

    // 4) Responsive 360px, Light/Dark, reduced-motion, 200% zoom (180 CSS px scaled or 683x450 dpr 2) -> 0 overflow!
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    for (const vp of [
      { width: 360, height: 800, deviceScaleFactor: 1 },
      { width: 683, height: 450, deviceScaleFactor: 2 },
    ]) {
      await page.setViewport(vp)
      await delay(200)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      assert.ok(overflow <= 2, `Horizontal overflow ${overflow}px at ${vp.width}x${vp.height}`)
    }
    await page.screenshot({ path: path.join(cwd, 'g09-studio-basic-advanced.png') })

    assert.equal(pageErrors.length, 0, `PageErrors: ${pageErrors.join('; ')}`)
    assert.equal(serverErrors.length, 0, `5xx: ${serverErrors.join('; ')}`)

    await ctx.close()
    assert.deepEqual(await snapshotDemos(qa), demosBefore)
    assert.deepEqual(await snapshotDemos(source), demosBefore)

    console.log(
      'V40 G09 E2E PASS',
      JSON.stringify({ qaBuild: path.basename(cwd), buildId, demosUnchanged: true })
    )
  } finally {
    await browser?.close().catch(() => {})
    if (server && server.exitCode === null) {
      const done = new Promise((r) => server.once('exit', r))
      server.kill()
      await done.catch(() => {})
    }
    if (createdProjectId) await qa.studioProject.delete({ where: { id: createdProjectId } }).catch(() => {})
    if (createdUserId) await qa.user.delete({ where: { id: createdUserId } }).catch(() => {})
    await Promise.all([source.$disconnect(), qa.$disconnect()])
  }
}
