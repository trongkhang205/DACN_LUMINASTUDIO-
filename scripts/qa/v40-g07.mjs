import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:http'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parse } from 'dotenv'
import { PrismaClient } from '@prisma/client'
import puppeteer from 'puppeteer'
import sharp from 'sharp'
import { assertQaContext } from '../../src/__tests__/support/v40-context.mjs'

function buildSilentWavBase64(durationMs = 240, sampleRate = 8000) {
  const numSamples = Math.max(80, Math.floor((sampleRate * durationMs) / 1000))
  const byteRate = sampleRate * 2
  const dataSize = numSamples * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // Mono
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(byteRate, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  return `data:audio/wav;base64,${buf.toString('base64')}`
}

async function startG07FixtureAiServer() {
  const wavDataUri = buildSilentWavBase64(220)
  let failTts = false
  const ttsRequests = []

  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    res.setHeader('Content-Type', 'application/json')

    if (req.url === '/health') {
      return res.end(JSON.stringify({ status: 'ok', model: 'QA-G07', model_ready: true }))
    }
    if (req.url === '/api/tags') {
      return res.end(JSON.stringify({ models: [{ name: 'lumina-story:4b' }] }))
    }
    if (req.url === '/api/v1/tts/edge') {
      const body = JSON.parse(raw || '{}')
      ttsRequests.push(body)
      if (failTts) {
        res.writeHead(503)
        return res.end(JSON.stringify({ detail: 'Simulated :8001 TTS outage' }))
      }
      return res.end(
        JSON.stringify({
          audio_base64: wavDataUri,
          boundary_mode: body.voice || 'kokoro:manh_dung',
          duration_ms: 220,
          word_boundaries: [],
        })
      )
    }
    if (req.url === '/api/v1/translate' || req.url === '/api/v1/translate-batch') {
      const body = JSON.parse(raw || '{}')
      if (Array.isArray(body.segments)) {
        return res.end(
          JSON.stringify({
            translations: body.segments.map((s) => ({
              id: s.id,
              translated: `[VI] ${s.text}`,
            })),
          })
        )
      }
      return res.end(JSON.stringify({ translated_text: `[VI] ${body.text || ''}` }))
    }
    if (req.url === '/api/generate') {
      const body = JSON.parse(raw || '{}')
      return res.end(JSON.stringify({ response: `[Bản dịch VI] ${String(body.prompt || '').slice(0, 180)}`, done: true }))
    }
    return res.end(JSON.stringify({ status: 'ok' }))
  })

  await new Promise((resolve, reject) => server.once('error', reject).listen(8099, '127.0.0.1', resolve))
  return {
    url: 'http://127.0.0.1:8099',
    setFailTts: (v) => {
      failTts = Boolean(v)
    },
    ttsRequests,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

async function checkAccess(page, expected, endpoints) {
  const results = await page.evaluate(async paths => {
    const checks = []
    for (const entry of paths) {
      const [path, ...methods] = entry.split(' ')
      for (const method of methods) {
        const response = await fetch('/api/' + path, {
          method, headers: { 'Content-Type': 'application/json' },
          body: method === 'GET' ? undefined : '{}',
        })
        checks.push([path, method, response.status])
      }
    }
    return checks
  }, endpoints)
  for (const [path, method, status] of results) assert.equal(status, expected, method + ' ' + path)
  console.log('G07', results.length, 'responses', expected)
}

const restricted = [
  'admin/importer POST', 'admin/manga-pretranslate GET POST DELETE',
  'admin/novels GET POST', 'admin/novels/g07-absent GET PUT DELETE',
  'admin/scanner/jobs GET POST DELETE', 'admin/scanner/mangadex-search GET',
  'admin/scanner POST', 'admin/story/scrape POST', 'admin/users GET PATCH',
  'ai/status GET', 'gemini/models GET',
]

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
  assert.ok(webDirs.length > 0, 'Run v39-baseline.mjs --gates first to produce an isolated QA build')
  const cwd = path.join(dir, webDirs[webDirs.length - 1])
  const buildId = fs.readFileSync(path.join(cwd, '.next', 'BUILD_ID'), 'utf8').trim()

  const rawDbUrl = parse(fs.readFileSync('.env')).DATABASE_URL
  assert.match(rawDbUrl, /;database=LuminaNovel(?=;|$)/i)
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
  let aiFixture = null
  let browser = null
  const suffix = randomBytes(4).toString('hex')
  const createdStoryIds = []
  const createdUserIds = []
  const createdProjectIds = []
  const createdFiles = []
  const createdJobs = []

  try {
    const [{ db: activeQaDb }] = await qa.$queryRaw`SELECT DB_NAME() AS db`
    const [{ db: activeSourceDb }] = await source.$queryRaw`SELECT DB_NAME() AS db`
    assert.equal(activeSourceDb, 'LuminaNovel')
    assert.equal(activeQaDb, db)
    assertQaContext({
      db: activeQaDb,
      id,
      uploads: fs.realpathSync.native(qaUploadsRoot),
      projectId: randomUUID(),
    })

    const demosBefore = await snapshotDemos(source)
    assert.deepEqual(await snapshotDemos(qa), demosBefore)

    // Prepare QA manga images inside isolated web-XXXXXX/public/uploads
    const qaImgDir = path.join(cwd, 'public', 'uploads', `g07_${suffix}`)
    fs.mkdirSync(qaImgDir, { recursive: true })
    const pageColors = ['#1e293b', '#334155', '#4c1d95', '#831843', '#0f766e', '#7c2d12']
    const pageUrls = []
    for (let idx = 0; idx < 6; idx++) {
      const fname = `manga_p${idx}.png`
      const fpath = path.join(qaImgDir, fname)
      await sharp({
        create: { width: 800, height: 1300, channels: 3, background: pageColors[idx] },
      })
        .png()
        .toFile(fpath)
      createdFiles.push(fpath)
      pageUrls.push(`/api/uploads/g07_${suffix}/${fname}`)
    }

    // Create QA stories:
    // 1) Duplicate-titled approved Novel A ("Tàn Kiếm Vấn Đạo" - Author A, Kiếm hiệp, Tiên hiệp)
    const novelParagraphs = Array.from(
      { length: 22 },
      (_, i) =>
        `Đoạn ${i + 1}: Đêm mưa trên đỉnh Thanh Phong Sơn, Lục Trầm nắm chặt thanh Tàn Kiếm giữa biển sương lạnh và bậc đá cổ kính kéo dài vô tận.`
    ).join('\n\n')

    const storyDupA = await qa.story.create({
      data: {
        title: `Tàn Kiếm Vấn Đạo ${suffix}`,
        originalTitle: `Can Jian Wen Dao ${suffix}`,
        author: 'Lục Trầm Tác Giả A',
        description: 'Kiếm khách phàm trần nghịch thiên trảm tiên.',
        category: 'Kiếm hiệp, Tiên hiệp',
        status: 1,
        type: 0,
        views: 2000000000,
        rating: 4.8,
        isApproved: true,
      },
    })
    createdStoryIds.push(storyDupA.id)

    const novelCh1 = await qa.chapter.create({
      data: {
        storyId: storyDupA.id,
        chapterNumber: 1,
        title: 'Kiếm Gãy Dưới Trời Mưa Máu',
        contentOriginal: novelParagraphs,
        contentTranslated: novelParagraphs,
      },
    })
    const novelCh2 = await qa.chapter.create({
      data: {
        storyId: storyDupA.id,
        chapterNumber: 2,
        title: 'Kẻ Ăn Tiên Khí',
        contentOriginal: 'Chương 2 nối tiếp hành trình rời khỏi Vạn Kiếm Cốc. '.repeat(35),
      },
    })

    // 2) Duplicate-titled approved Novel B (exact same title, different author & genre!)
    const storyDupB = await qa.story.create({
      data: {
        title: `Tàn Kiếm Vấn Đạo ${suffix}`,
        author: 'Bạch Linh Tác Giả B',
        description: 'Bản song hành tại Hắc Thủy Thành.',
        category: 'Kiếm hiệp, Huyền huyễn',
        status: 0,
        type: 0,
        views: 320,
        rating: 4.8,
        isApproved: true,
      },
    })
    createdStoryIds.push(storyDupB.id)

    // 3) Unapproved / hidden story with matching title keyword (must NEVER appear in public search!)
    const storyHiddenInit = await qa.story.create({
      data: {
        title: `Tàn Kiếm Vấn Đạo ${suffix} Bản Ẩn`,
        author: 'Ẩn Danh',
        category: 'Kiếm hiệp',
        status: 0,
        type: 0,
        views: 9999,
        rating: 5.0,
        isApproved: false,
      },
    })
    createdStoryIds.push(storyHiddenInit.id)

    // 4) Manga Story with 5 pages (page 2 intentionally broken to test broken-image resilience + completed translation job with bubbles for dubbing!)
    const mangaStory = await qa.story.create({
      data: {
        title: `Chuyến Tàu Sương Đêm ${suffix}`,
        author: 'Đạo Diễn QA',
        category: 'Hành động, Trinh thám',
        status: 0,
        type: 1,
        views: 150,
        rating: 4.7,
        isApproved: true,
      },
    })
    createdStoryIds.push(mangaStory.id)

    const mangaCh1 = await qa.chapter.create({
      data: {
        storyId: mangaStory.id,
        chapterNumber: 1,
        title: 'Ga Đêm 00:17',
        contentOriginal: '',
      },
    })
    // Initial 4 pages: p1, broken-p2, p3, p4 (p0 will be prepended later to test prepended-page anchor preservation!)
    const initialMangaUrls = [
      pageUrls[1],
      `/api/uploads/g07_${suffix}/missing_broken_page.png`,
      pageUrls[3],
      pageUrls[4],
    ]
    for (let i = 0; i < initialMangaUrls.length; i++) {
      await qa.chapterImage.create({
        data: { chapterId: mangaCh1.id, order: i + 1, url: initialMangaUrls[i] },
      })
    }

    const mangaJob = await qa.mangaTranslationJob.create({
      data: {
        chapterId: mangaCh1.id,
        status: 'COMPLETED',
        sourceLang: 'ja',
        targetLang: 'vi',
        totalPages: 4,
        donePages: 4,
      },
    })
    createdJobs.push(mangaJob.id)
    await qa.mangaPageResult.create({
      data: {
        jobId: mangaJob.id,
        pageIndex: 0,
        originalUrl: pageUrls[1],
        finalUrl: pageUrls[1],
        status: 'COMPLETED',
        bubblesData: JSON.stringify([
          {
            id: 'b1',
            readingOrder: 1,
            speaker: 'Lục Trầm',
            shape: 'oval',
            translatedText: `Đêm 24/12/2026 lúc 00:17, Lục Trầm cùng Bạch Linh Nhi vượt 13.500 bậc đá với 95% kiếm khí (${suffix}).`,
          },
          {
            id: 'b2',
            readingOrder: 2,
            speaker: 'Bạch Linh Nhi',
            shape: 'shout',
            translatedText: `Cẩn thận phía trước ga ngầm (${suffix})!`,
          },
        ]),
      },
    })

    aiFixture = await startG07FixtureAiServer()
    const token = randomBytes(12).toString('hex')
    fs.writeFileSync(path.join(cwd, 'public', 'qa.txt'), token)

    const env = {
      ...process.env,
      DATABASE_URL: qaDatasourceUrl,
      NEXTAUTH_URL: base,
      NEXTAUTH_SECRET: randomBytes(36).toString('hex'),
      AI_LOCAL_ONLY: 'true',
      REQUIRE_AI_AUTH: 'true',
      AI_SERVICE_URL: aiFixture.url,
      OLLAMA_BASE_URL: aiFixture.url,
      LOCAL_COMIC_RENDERER_URL: 'http://127.0.0.1:1',
      COMIC_RENDERER_WORKERS: 'http://127.0.0.1:1',
      V39_CONTENT: '1',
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

    browser = await puppeteer.launch({ headless: true, args: ['--disable-gpu', '--no-sandbox'] })

    const registerRole = async (roleName) => {
      const username = `qa_g07_${roleName}_${suffix}`
      const email = `${username}@qa.local`
      const password = 'QaG07Pass!123'
      const reg = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password }),
      })
      assert.ok(reg.ok, `Register ${roleName} failed: ${reg.status}`)
      const u = await qa.user.findUniqueOrThrow({ where: { email } })
      createdUserIds.push(u.id)
      if (roleName === 'admin') {
        await qa.user.update({ where: { id: u.id }, data: { role: 1 } })
      }
      return { user: u, username, password }
    }

    const openActorSession = async (account, viewport = { width: 1366, height: 900 }) => {
      const ctx = await browser.createBrowserContext()
      const page = await ctx.newPage()
      await page.setViewport(viewport)
      const pageErrors = []
      const serverErrors = []
      page.on('pageerror', (e) => pageErrors.push(String(e)))
      page.on('response', (r) => {
        const pathname = new URL(r.url()).pathname
        if (
          r.status() >= 500 &&
          !(r.status() === 502 && pathname === '/api/proxy') &&
          !(r.status() === 503 && pathname === '/api/studio/dubbing')
        ) {
          serverErrors.push(`${r.status()} ${pathname}`)
        }
      })
      if (account) {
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
          { un: account.username, pw: account.password }
        )
        assert.ok(loggedIn, `Login failed for ${account.username}`)
      }
      return { ctx, page, pageErrors, serverErrors }
    }

    const readerAcc = await registerRole('reader')
    const authorAcc = await registerRole('author')
    const adminAcc = await registerRole('admin')

    // ═══════════════════════════════════════════════════════════════════════════
    // 1. G07.4 — Guest Journey, Login callbackUrl Return & Account Draft Isolation
    // ═══════════════════════════════════════════════════════════════════════════
    const guest = await openActorSession(null, { width: 390, height: 844 })
    for (const route of ['/register', '/forgot-password']) {
      const response = await guest.page.goto(base + route, { waitUntil: 'networkidle2' })
      assert.equal(response.status(), 200)
      assert.equal(new URL(guest.page.url()).pathname, route)
    }
    await checkAccess(guest.page, 401, [...restricted, 'assistant/chat POST', 'reader/ai-assistant POST',
      'user/change-password GET POST', 'user/history POST DELETE', 'user/notifications GET PUT',
      'user/profile PUT', 'user/settings GET PATCH', 'user/upload-avatar POST'])
    await checkAccess(guest.page, 400, ['auth/forgot-password POST', 'auth/reset-password POST', 'proxy GET', 'translate/tts POST'])
    await checkAccess(guest.page, 200, ['health GET', 'auth/session GET'])
    for (const route of ['/', '/ranking', '/search', `/novel/${storyDupA.id}`, `/read/${storyDupA.id}/${novelCh1.id}`]) {
      const resp = await guest.page.goto(`${base}${route}`, { waitUntil: 'networkidle2' })
      assert.equal(resp.status(), 200, `Guest failed on ${route}`)
    }
    const moderationStatus = page => page.evaluate(async () => Promise.all([
      fetch('/api/admin/story/pending').then(r => r.status),
      fetch('/api/admin/story/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(r => r.status),
    ]))
    assert.deepEqual(await moderationStatus(guest.page), [401, 401])
    // Guest tries /login?callbackUrl=/read/<story>/<chapter> -> submits login form -> lands right back on target chapter!
    const targetReturnPath = `/read/${storyDupA.id}/${novelCh1.id}`
    await guest.page.goto(`${base}/login?callbackUrl=${encodeURIComponent(targetReturnPath)}`, {
      waitUntil: 'networkidle2',
    })
    await guest.page.type('#login-identifier', readerAcc.username)
    await guest.page.type('#login-password', readerAcc.password)
    await Promise.all([
      guest.page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 15000 }),
      guest.page.click('button[type="submit"]'),
    ])
    assert.equal(new URL(guest.page.url()).pathname, targetReturnPath, 'Login must return to exact callbackUrl')
    await guest.ctx.close()

    // Author creates private draft project & local draft -> Reader on another account cannot access it!
    const author = await openActorSession(authorAcc)
    const authorProj = await author.page.evaluate(async (s) => {
      localStorage.setItem('lumina_canvas_v2:author_private', JSON.stringify({ secretDraft: s }))
      const r = await fetch('/api/studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `Draft G07 ${s}`, artStyle: 'manhwa_color' }),
      })
      const j = await r.json()
      return { status: r.status, id: j.project?.id }
    }, suffix)
    assert.equal(authorProj.status, 201)
    createdProjectIds.push(authorProj.id)

    const reader = await openActorSession(readerAcc, { width: 390, height: 844 })
    const crossReadStatus = await reader.page.evaluate(async (pid) => {
      const r = await fetch(`/api/studio/projects/${pid}`)
      return r.status
    }, authorProj.id)
    assert.ok([403, 404].includes(crossReadStatus), `Reader must not access author draft project (${crossReadStatus})`)
    console.log('G07.4 Guest -> callbackUrl login return & Author/Reader draft isolation PASS')

    // ═══════════════════════════════════════════════════════════════════════════
    // 2. G07.3 — Search (Accented / Unaccented / NFD / Duplicate Titles / Genre / Pagination)
    // ═══════════════════════════════════════════════════════════════════════════
    const nfdQuery = `Ta\u0300n Kie\u0302\u0301m Va\u0302\u0301n Đa\u0323o ${suffix}`
    const unaccentedQuery = `tan kiem van dao ${suffix}`
    const accentedQuery = `Tàn Kiếm Vấn Đạo ${suffix}`

    for (const q of [accentedQuery, unaccentedQuery, nfdQuery]) {
      const res = await fetch(`${base}/api/search?q=${encodeURIComponent(q)}&withMeta=1&page=1&pageSize=10`)
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.equal(data.totalItems, 2, `Query "${q}" should match both duplicate-titled approved stories and 0 hidden`)
      assert.ok(!data.items.some((x) => x.id === storyHiddenInit.id), 'Hidden story leaked into search!')
    }

    // Pagination over duplicate titles: page 1 (size 1) and page 2 (size 1) return distinct deterministic IDs
    const p1 = await (
      await fetch(`${base}/api/search?q=${encodeURIComponent(unaccentedQuery)}&withMeta=1&page=1&pageSize=1`)
    ).json()
    const p2 = await (
      await fetch(`${base}/api/search?q=${encodeURIComponent(unaccentedQuery)}&withMeta=1&page=2&pageSize=1`)
    ).json()
    assert.equal(p1.totalPages, 2)
    assert.equal(p1.items.length, 1)
    assert.equal(p2.items.length, 1)
    assert.notEqual(p1.items[0].id, p2.items[0].id, 'Duplicate-titled works must paginate without overlap')

    // Genre filter
    const genreFiltered = await (
      await fetch(
        `${base}/api/search?q=${encodeURIComponent(unaccentedQuery)}&category=tien-hiep&withMeta=1`
      )
    ).json()
    assert.equal(genreFiltered.totalItems, 1)
    assert.equal(genreFiltered.items[0].id, storyDupA.id)

    // UI /search page renders unaccented query results cleanly
    await reader.page.goto(`${base}/search?q=${encodeURIComponent(unaccentedQuery)}`, {
      waitUntil: 'networkidle2',
    })
    const uiCount = await reader.page.$eval('[data-testid="search-total-count"]', (el) => Number(el.textContent.trim()))
    assert.equal(uiCount, 2)
    console.log('G07.3 Accented/Unaccented/NFD/Duplicate-Title/Genre/Paginated search PASS')

    // ═══════════════════════════════════════════════════════════════════════════
    // 3. G07.1 — Manga & Novel Reading Progress (Page ID + Relative Offset, Rotate,
    //    Prepended Page, Broken Image, Font Size, Prefetch No-Jump, 2-Device Conflict)
    // ═══════════════════════════════════════════════════════════════════════════
    await reader.page.goto(`${base}/read/${mangaStory.id}/${mangaCh1.id}`, { waitUntil: 'networkidle2' })
    await reader.page.waitForSelector('[data-manga-page-idx="2"]', { timeout: 10000 })

    // Scroll Manga Page index 2 into view so its lazy 800x1300 PNG decodes, then position 35% into it
    await reader.page.$eval('[data-manga-page-idx="2"]', (el) => el.scrollIntoView({ behavior: 'auto', block: 'start' }))
    await reader.page.waitForFunction(() => {
      const img = document.querySelector('[data-manga-page-idx="2"] img')
      return Boolean(img && img.complete && img.naturalHeight > 0)
    }, { timeout: 8000 })
    const targetAnchorId = await reader.page.$eval('[data-manga-page-idx="2"]', (el) => {
      const r = el.getBoundingClientRect()
      const absTop = window.scrollY + r.top
      window.scrollTo({ top: Math.round(absTop + r.height * 0.35 - 108), behavior: 'auto' })
      window.dispatchEvent(new Event('scroll'))
      return el.getAttribute('data-progress-anchor')
    })
    assert.ok(targetAnchorId && targetAnchorId.startsWith('img:'), 'Expected stable image anchor ID')
    await delay(1000) // wait for 600ms debounce flushProgress -> PATCH /api/user/history

    const savedMangaHist = await qa.readingHistory.findUniqueOrThrow({
      where: { userId_storyId: { userId: readerAcc.user.id, storyId: mangaStory.id } },
    })
    assert.ok(
      savedMangaHist.progressAnchor?.startsWith(targetAnchorId),
      `Expected saved anchor to start with ${targetAnchorId}, got ${savedMangaHist.progressAnchor}`
    )

    // Trigger the view changes without Puppeteer's automatic scroll to the toolbar.
    for (const label of ['Bản gốc', 'Bản dịch AI']) {
      await reader.page.evaluate(text => {
        const control = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === text)
        if (!control) throw new Error('Missing reader control ' + text)
        control.click()
      }, label)
      await reader.page.waitForFunction((text, anchor) => {
        const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === text)
        const rect = document.querySelector('[data-progress-anchor="' + anchor + '"]')?.getBoundingClientRect()
        return button?.classList.contains('shadow-sm') && rect?.height && Math.abs(rect.top + rect.height * 0.35 - 108) <= 40
      }, { timeout: 6000 }, label, targetAnchorId)
    }
    // Rotate viewport portrait (390x844) -> landscape (844x390): verify target page remains at reading line!
    await reader.page.setViewport({ width: 844, height: 390 })
    await delay(250)
    const afterRotateTop = await reader.page.$eval(
      `[data-progress-anchor="${targetAnchorId}"]`,
      (el) => el.getBoundingClientRect().top + el.getBoundingClientRect().height * 0.35
    )
    assert.ok(Math.abs(afterRotateTop - 108) <= 40, `Expected anchored page near reading line after rotate, got top=${afterRotateTop}`)

    // Prepend a new cover page at order=0 in SQL so target page shifts from index 2 -> index 3 and contentVersion changes!
    await qa.chapterImage.create({
      data: { chapterId: mangaCh1.id, order: 0, url: pageUrls[0] },
    })

    // Simulate slow network (250ms latency) and open fresh tab after closing previous position
    const freshMangaTab = await reader.ctx.newPage()
    const cdp = await freshMangaTab.createCDPSession()
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 250,
      downloadThroughput: (750 * 1024) / 8,
      uploadThroughput: (250 * 1024) / 8,
    })

    await freshMangaTab.setViewport({ width: 390, height: 844 })
    await freshMangaTab.goto(`${base}/read/${mangaStory.id}/${mangaCh1.id}`, { waitUntil: 'networkidle2' })
    await freshMangaTab.waitForSelector('[data-testid="reader-restore-notice"]', { timeout: 10000 })
    const shiftedIndex = await freshMangaTab.$eval(
      `[data-progress-anchor="${targetAnchorId}"]`,
      (el) => ({
        idx: Number(el.getAttribute('data-manga-page-idx')),
        top: el.getBoundingClientRect().top + el.getBoundingClientRect().height * 0.35,
      })
    )
    assert.equal(shiftedIndex.idx, 3, 'Prepended page should shift target page index from 2 to 3')
    assert.ok(
      Math.abs(shiftedIndex.top - 108) <= 40,
      `Reader must restore to shifted page 3 by ID + offset (not old index 2), got top=${shiftedIndex.top}`
    )
    await freshMangaTab.screenshot({ path: path.join(cwd, 'g07-manga-restored-notice.png') })
    await freshMangaTab.close()


    // Novel reading progress: fontSize change + translation + prefetch no-jump + 2-device out-of-order conflict
    await reader.page.setViewport({ width: 1366, height: 900 })
    await reader.page.goto(`${base}/read/${storyDupA.id}/${novelCh1.id}`, { waitUntil: 'networkidle2' })
    await reader.page.waitForSelector('[data-progress-anchor="p:10"]', { timeout: 10000 })
    await reader.page.$eval('[data-progress-anchor="p:10"]', (el) => {
      const r = el.getBoundingClientRect()
      window.scrollTo({ top: Math.round(window.scrollY + r.top - 108), behavior: 'auto' })
      window.dispatchEvent(new Event('scroll'))
    })
    await delay(900)

    // Increase font size twice via A+ button -> verify p:10 remains anchored and does not jump to end
    await reader.page.click('button[aria-label="Tăng cỡ chữ"]')
    await reader.page.click('button[aria-label="Tăng cỡ chữ"]')
    await delay(200)
    const p10TopAfterFont = await reader.page.$eval(
      '[data-progress-anchor="p:10"]',
      (el) => el.getBoundingClientRect().top
    )
    assert.ok(Math.abs(p10TopAfterFont - 108) < 160, `Expected p:10 anchored after font resize, got ${p10TopAfterFont}`)

    // Wait > 4.2s so background next-chapter prefetch fires -> verify scrollY did NOT jump to end of page!
    const scrollBeforePrefetch = await reader.page.evaluate(() => window.scrollY)
    await delay(4300)
    const scrollAfterPrefetch = await reader.page.evaluate(() => ({
      y: window.scrollY,
      maxScroll: document.documentElement.scrollHeight - window.innerHeight,
    }))
    assert.ok(
      Math.abs(scrollAfterPrefetch.y - scrollBeforePrefetch) < 50 &&
        scrollAfterPrefetch.y < scrollAfterPrefetch.maxScroll - 100,
      'Next-chapter prefetch must never jump scroll position to the end!'
    )

    const preview = await reader.page.evaluate(async id => {
      const response = await fetch('/api/translation/translate/' + id, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ previewOnly: true, targetLang: 'en', force: true }),
      })
      return [response.status, await response.json()]
    }, novelCh1.id)
    assert.deepEqual(preview, [200, { success: false, reason: 'preview_unavailable' }])
    assert.ok(await reader.page.$('[data-progress-anchor="p:10"]'))

    // Device B logs in as the same reader and advances to p:18
    const readerDeviceB = await openActorSession(readerAcc, { width: 1366, height: 900 })
    await readerDeviceB.page.goto(`${base}/read/${storyDupA.id}/${novelCh1.id}`, { waitUntil: 'networkidle2' })
    await delay(400)
    const devBUpdate = await readerDeviceB.page.evaluate(
      async ({ nid, cid }) => {
        const cur = await (await fetch(`/api/user/history?novelId=${nid}`)).json()
        const ver = Number(cur?.progress?.progressVersion || 0)
        const res = await fetch('/api/user/history', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            novelId: nid,
            chapterId: cid,
            position: 0.86,
            anchor: 'p:18@0.2500',
            audioMs: 14000,
            expectedVersion: ver,
          }),
        })
        return { status: res.status, body: await res.json() }
      },
      { nid: storyDupA.id, cid: novelCh1.id }
    )
    assert.equal(devBUpdate.status, 200)
    const versionFromB = devBUpdate.body.progress.progressVersion

    // Stale Device A sends out-of-order PATCH (gets 409) and then closes tab -> must NOT overwrite Device B's p:18!
    const staleAttempt = await reader.page.evaluate(
      async ({ nid, cid, staleVer }) => {
        const res = await fetch('/api/user/history', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            novelId: nid,
            chapterId: cid,
            position: 0.32,
            anchor: 'p:6',
            audioMs: 1000,
            expectedVersion: staleVer,
          }),
        })
        return res.status
      },
      { nid: storyDupA.id, cid: novelCh1.id, staleVer: Math.max(0, versionFromB - 1) }
    )
    assert.equal(staleAttempt, 409)
    await readerDeviceB.ctx.close()

    const latestAfterConflict = await qa.readingHistory.findUniqueOrThrow({
      where: { userId_storyId: { userId: readerAcc.user.id, storyId: storyDupA.id } },
    })
    assert.equal(latestAfterConflict.progressAnchor, 'p:18@0.2500')
    console.log('G07.1 Reading progress anchor, rotate, prepend, font-size, prefetch & 2-device conflict PASS')

    // ═══════════════════════════════════════════════════════════════════════════
    // 4. G07.2 — Audio / Dubbing Single-Stream, Vietnamese Speech Normalization & Failed-Segment Guard
    // ═══════════════════════════════════════════════════════════════════════════
    aiFixture.ttsRequests.length = 0
    await reader.page.goto(`${base}/read/${mangaStory.id}/${mangaCh1.id}`, { waitUntil: 'networkidle2' })
    await reader.page.waitForSelector('[data-testid="manga-reader-dubbing-toggle"]', { timeout: 10000 })
    await reader.page.click('[data-testid="manga-reader-dubbing-toggle"]')
    await reader.page.waitForSelector('[data-testid="studio-dubbing-player"]', { timeout: 8000 })

    // Open line picker to inspect data-heard & data-failed attributes per line
    await reader.page.click('button[title="Mở danh sách câu thoại để bấm nhảy nhanh"]')
    await reader.page.waitForSelector('[data-testid="dubbing-line-picker"]')

    // Arm failure BEFORE line 2 by letting line 1 succeed first, pausing right on line 1, or failing line 2!
    // First test failure isolation directly on Line 1 when TTS service :8001 is down:
    await reader.page.evaluate(() => {
      window.qaAudio = new Set()
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        window.qaAudio.add(this)
        return play.call(this)
      }
    })
    aiFixture.setFailTts(true)
    await reader.page.click('[data-testid="dubbing-play-btn"]')
    await reader.page.waitForSelector('[data-testid="dubbing-error-alert"]', { timeout: 8000 })
    const failedState = await reader.page.$eval('[data-testid="dubbing-active-subtitle"]', (el) => ({
      heard: el.getAttribute('data-heard'),
      failed: el.getAttribute('data-failed'),
    }))
    assert.equal(failedState.failed, 'true', 'Failed TTS segment must be marked data-failed=true')
    assert.equal(failedState.heard, 'false', 'Failed TTS segment must NEVER be marked data-heard=true')

    // Restore TTS service and click Retry -> verifies Vietnamese date/time/number normalization & clean playback!
    aiFixture.setFailTts(false)
    await reader.page.click('[data-testid="dubbing-retry-btn"]')
    await reader.page.waitForSelector('[data-testid="dubbing-line-picker"] button:first-child[data-heard="true"]', { timeout: 8000 })

    const matchedLine1Req = aiFixture.ttsRequests.find((r) => String(r.text || '').includes('Lục Trầm'))
    assert.ok(matchedLine1Req, `Expected Line 1 TTS request in ${JSON.stringify(aiFixture.ttsRequests)}`)
    const spokenPayload = String(matchedLine1Req.text || '')
    assert.match(spokenPayload, /Lục Trầm/)
    assert.match(spokenPayload, /Bạch Linh Nhi/)
    assert.match(spokenPayload, /ngày 24 tháng 12 năm 2026/)
    assert.match(spokenPayload, /0 giờ 17 phút/)
    assert.match(spokenPayload, /13500/)
    assert.match(spokenPayload, /95 phần trăm/)

    // Verify Line 1 completed and is now marked data-heard=true, data-failed=false
    const line1AfterRetry = await reader.page.$eval(
      '[data-testid="dubbing-line-picker"] button:first-child',
      (el) => ({
        heard: el.getAttribute('data-heard'),
        failed: el.getAttribute('data-failed'),
      })
    )
    assert.equal(line1AfterRetry.heard, 'true')
    assert.equal(line1AfterRetry.failed, 'false')

    // Verify single-stream guarantee: claiming another stream stops StudioDubbingPlayer immediately
    await reader.page.click('[data-testid="dubbing-line-picker"] button:first-child')
    await reader.page.waitForFunction(() => Array.from(window.qaAudio).some(a => !a.paused), { polling: 10, timeout: 5000 })
    await reader.page.evaluate(() => {
      window.dispatchEvent(
        new CustomEvent('lumina-exclusive-audio-start', { detail: { sourceId: 'lumina-global-audio-player' } })
      )
    })
    const activeAudios = await reader.page.evaluate(
      () => Array.from(window.qaAudio).filter((a) => !a.paused).length
    )
    assert.equal(activeAudios, 0, 'Exclusive stream claim must stop other active audio streams')
    await reader.page.waitForFunction(() => document.querySelector('[data-testid="dubbing-play-btn"]').textContent.includes('Nghe'))
    const speedRequest = reader.page.waitForRequest(req => req.url().endsWith('/api/studio/dubbing') && JSON.parse(req.postData()).speed === 1.15, { timeout: 8000 })
    await reader.page.evaluate(() => {
      const buttons = document.querySelectorAll('[data-testid="studio-dubbing-player"] button')
      Array.from(buttons).find(b => b.textContent.trim() === '1.15x').click()
    })
    await reader.page.waitForFunction(() => Array.from(document.querySelectorAll('[data-testid="studio-dubbing-player"] button'))
      .some(b => b.textContent.trim() === '1.15x' && b.classList.contains('text-white')))
    await reader.page.click('[data-testid="dubbing-line-picker"] button:first-child')
    await speedRequest
    await reader.page.waitForFunction(() => Array.from(window.qaAudio).some(a => !a.paused), { polling: 10, timeout: 5000 })
    const paused = await reader.page.evaluate(() => {
      document.querySelector('[data-testid="dubbing-play-btn"]').click()
      return Array.from(window.qaAudio).every(a => a.paused)
    })
    assert.equal(paused, true)
    console.log('G07.2 Dubbing Vietnamese speech normalization, error isolation & single-stream PASS')

    // ═══════════════════════════════════════════════════════════════════════════
    // 5. G07.3 & G07.4 — Bookmark, History, Comment, Admin Hide & Restore Consistency
    // ═══════════════════════════════════════════════════════════════════════════
    const engageRes = await reader.page.evaluate(
      async ({ sid, cid }) => {
        const bm = await fetch('/api/user/bookmark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ novelId: sid }),
        })
        const cm = await fetch('/api/user/comment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ storyId: sid, chapterId: cid, content: 'Chương mở đầu rất cuốn!' }),
        })
        return { bmStatus: bm.status, cmStatus: cm.status }
      },
      { sid: storyDupA.id, cid: novelCh1.id }
    )
    assert.equal(engageRes.bmStatus, 200)
    assert.equal(engageRes.cmStatus, 200)
    const interact = (method, rating) => reader.page.evaluate(async ({sid, method, rating}) => {
      return Promise.all(['like', 'rating'].map(async kind => {
        const r = await fetch('/api/user/' + kind + '?novelId=' + sid, {
          method, headers: {'Content-Type':'application/json'},
          body: method === 'POST' ? JSON.stringify({novelId:sid, rating}) : undefined,
        })
        const data = await r.json()
        return [r.status, kind === 'like' ? data.liked : data.userRating]
      }))
    }, {sid:storyDupA.id, method, rating})
    assert.deepEqual((await interact('POST', 4)).map(r => r[0]), [200, 200])
    assert.deepEqual(await interact('GET'), [[200, true], [200, 4]])

    const admin = await openActorSession(adminAcc, { width: 1440, height: 900 })
    // SQL fixture insertion bypasses catalog invalidation. Publish through the admin API.
    const publishStatus = await admin.page.evaluate(async sid => (await fetch('/api/admin/novels/' + sid, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isApproved: true }),
    })).status, storyDupA.id)
    assert.equal(publishStatus, 200)
    const checkRanking = async visible => {
      const response = await reader.page.goto(base + '/ranking', { waitUntil: 'networkidle2' })
      assert.equal(response.status(), 200)
      await reader.page.waitForSelector('a[href^="/novel/"]')
      assert.equal(Boolean(await reader.page.$('a[href="/novel/' + storyDupA.id + '"]')), visible)
    }
    await checkRanking(true)

    // Admin opens /admin/novels and clicks Hide ("Ẩn") on storyDupA
    await admin.page.goto(`${base}/admin/novels`, { waitUntil: 'networkidle2' })
    await admin.page.waitForSelector(`[data-testid="admin-hide-novel-${storyDupA.id}"]`, { timeout: 10000 })
    await Promise.all([
      admin.page.waitForResponse(
        (r) => r.url().includes(`/api/admin/novels/${storyDupA.id}`) && r.request().method() === 'PATCH'
      ),
      admin.page.click(`[data-testid="admin-hide-novel-${storyDupA.id}"]`),
    ])
    await delay(250)

    await checkRanking(false)
    assert.deepEqual((await interact('POST', 1)).map(r => r[0]), [404, 404])
    const hiddenInteractions = await interact('GET')
    assert.deepEqual(hiddenInteractions[0], [200, false])
    assert.equal(hiddenInteractions[1][0], 404)
    // Verify storyDupA is consistently hidden across search, library, history, bookmarks, comments, detail, and reader
    const hiddenChecks = await reader.page.evaluate(async ({sid, query}) => {
      const [lib, hist, bm, cm, search] = await Promise.all([
        fetch('/api/user/library').then((r) => r.json()),
        fetch('/api/user/history').then((r) => r.json()),
        fetch(`/api/user/bookmark?novelId=${sid}`).then((r) => r.json()),
        fetch(`/api/user/comment?storyId=${sid}`),
        fetch(`/api/search?q=${encodeURIComponent(query)}`).then((r) => r.json()),
      ])
      return {
        inLibBookmarks: lib.bookmarks.some((b) => b.id === sid),
        inLibHistory: lib.history.some((h) => h.id === sid),
        inHistoryList: hist.some((h) => h.story?.id === sid),
        bookmarkedFlag: bm.bookmarked,
        commentStatus: cm.status,
        searchCount: Array.isArray(search) ? search.filter((s) => s.id === sid).length : -1,
      }
    }, {sid: storyDupA.id, query: unaccentedQuery})

    assert.deepEqual(hiddenChecks, {
      inLibBookmarks: false,
      inLibHistory: false,
      inHistoryList: false,
      bookmarkedFlag: false,
      commentStatus: 404,
      searchCount: 0,
    })

    // Direct links /novel/<id> and /read/<id>/<ch> must show not-found messaging for non-admin reader
    await reader.page.goto(`${base}/novel/${storyDupA.id}`, { waitUntil: 'networkidle2' })
    assert.match(await reader.page.evaluate(() => document.body.innerText), /Không tìm thấy truyện/i)
    await reader.page.goto(`${base}/read/${storyDupA.id}/${novelCh1.id}`, { waitUntil: 'networkidle2' })
    assert.match(await reader.page.evaluate(() => document.body.innerText), /Không tìm thấy chương truyện/i)

    // CRITICAL G07.5 invariant: SQL ReadingHistory row was NOT deleted while story was hidden!
    const preservedRowWhileHidden = await qa.readingHistory.findUnique({
      where: { userId_storyId: { userId: readerAcc.user.id, storyId: storyDupA.id } },
    })
    assert.ok(preservedRowWhileHidden, 'ReadingHistory row must NOT be deleted when a story is hidden!')
    assert.equal(preservedRowWhileHidden.progressAnchor, 'p:18@0.2500')

    // Admin restores storyDupA -> Reader sees history & exact p:18@0.2500 progress back immediately!
    const restoreRes = await admin.page.evaluate(async (sid) => {
      const r = await fetch(`/api/admin/novels/${sid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isApproved: true }),
      })
      return r.status
    }, storyDupA.id)
    assert.equal(restoreRes, 200)
    assert.deepEqual(await interact('GET'), [[200, true], [200, 4]])
    await checkRanking(true)

    const restoredLib = await reader.page.evaluate(async (sid) => {
      const [lib, prog] = await Promise.all([
        fetch('/api/user/library').then((r) => r.json()),
        fetch(`/api/user/history?novelId=${sid}`).then((r) => r.json()),
      ])
      return {
        inLibBookmarks: lib.bookmarks.some((b) => b.id === sid),
        inLibHistory: lib.history.some((h) => h.id === sid),
        restoredAnchor: prog.progress?.progressAnchor,
      }
    }, storyDupA.id)
    assert.deepEqual(restoredLib, {
      inLibBookmarks: true,
      inLibHistory: true,
      restoredAnchor: 'p:18@0.2500',
    })

    for (const actor of [reader, author]) {
      await checkAccess(actor.page, 403, restricted)
      assert.deepEqual(await moderationStatus(actor.page), [403, 403])
    }
    await admin.page.goto(base + '/admin/discovery', { waitUntil: 'networkidle2' })
    const moderation = await admin.page.evaluate(async storyId => {
      const pending = async () => (await (await fetch('/api/admin/story/pending')).json()).some(s => s.id === storyId)
      const before = await pending()
      const res = await fetch('/api/admin/story/approve', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storyId, action: 'approve' }),
      })
      return [before, res.status, await pending()]
    }, storyHiddenInit.id)
    assert.deepEqual(moderation, [true, 200, false])
    const published = await fetch(base + '/api/search?q=' + encodeURIComponent(unaccentedQuery)).then(r => r.json())
    assert.ok(published.some(item => item.id === storyHiddenInit.id))

    // Visit remaining outside-Studio & Admin screens to verify 0 PageErrors and 0 HTTP 5xx
    await checkAccess(admin.page, 400, ['admin/importer POST'])
    await checkAccess(admin.page, 403, ['admin/users GET PATCH'])
    const catalog = (method, id = '', body) => admin.page.evaluate(async ({method, id, body}) => {
      const res = await fetch('/api/admin/novels' + (id ? '/' + id : ''), {
        method, headers: {'Content-Type':'application/json'}, body: JSON.stringify(body),
      })
      return {status: res.status, data: await res.json()}
    }, {method, id, body})
    const title = 'G07 catalog ' + suffix
    const added = await catalog('POST', '', {title, coverImage: ''})
    assert.equal(added.status, 200)
    assert.equal(added.data.title, title)
    const catalogId = added.data.id
    assert.ok(catalogId && !demoIds.includes(catalogId))
    createdStoryIds.push(catalogId)
    assert.equal((await catalog('PUT', catalogId, {title: title + ' updated'})).status, 200)
    assert.equal((await catalog('GET', catalogId)).data.title, title + ' updated')
    assert.equal((await catalog('DELETE', catalogId)).status, 200)
    createdStoryIds.pop()
    assert.equal((await catalog('GET', catalogId)).status, 404)
    for (const rPath of ['/settings', '/my-works', '/showcase', '/library', '/history', `/genre/kiem-hiep`, `/read/${storyDupA.id}/${novelCh2.id}`]) {
      const resp = await reader.page.goto(`${base}${rPath}`, { waitUntil: 'networkidle2' })
      assert.equal(resp.status(), 200, `Reader route ${rPath} failed`)
    }
    for (const aPath of ['/admin', '/admin/importer', '/admin/scanner', '/admin/users', '/admin/novels/new', '/admin/novels/' + storyDupA.id + '/edit', '/admin/manga-jobs']) {
      const pendingJobs = aPath === '/admin/manga-jobs'
        ? admin.page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/manga-jobs')
        : null
      const resp = await admin.page.goto(`${base}${aPath}`, { waitUntil: 'networkidle2' })
      assert.equal(resp.status(), 200, `Admin route ${aPath} failed`)
      if (pendingJobs) {
        const response = await pendingJobs
        assert.equal(response.status(), 200)
        const { jobs, stats } = await response.json()
        assert.equal(stats.totalJobs, jobs.length)
        assert.equal(jobs.find(job => job.id === mangaJob.id)?.chapter?.story?.id, mangaStory.id)
        await admin.page.waitForFunction(title => document.body.innerText.includes(title), {}, mangaStory.title)
        const missing = jobs.filter(job => !job.chapter).length
        if (missing) await admin.page.waitForFunction(() => document.body.innerText.includes('Không tìm thấy chương'))
        console.log('G07 admin jobs', { total: jobs.length, missing })
      }
    }
    await admin.page.screenshot({ path: path.join(cwd, 'g07-admin-verified.png') })
    await reader.page.screenshot({ path: path.join(cwd, 'g07-reader-verified.png') })

    for (const [label, actor] of [
      ['guest', guest],
      ['deviceB', readerDeviceB],
      ['author', author],
      ['reader', reader],
      ['admin', admin],
    ]) {
      assert.equal(actor.pageErrors.length, 0, `${label} PageErrors: ${actor.pageErrors.join('; ')}`)
      assert.equal(actor.serverErrors.length, 0, `${label} 5xx: ${actor.serverErrors.join('; ')}`)
    }

    await Promise.all([author.ctx.close(), reader.ctx.close(), admin.ctx.close()])

    // Verify permanent demos unchanged on both Source and QA DB
    assert.deepEqual(await snapshotDemos(qa), demosBefore)
    assert.deepEqual(await snapshotDemos(source), demosBefore)

    console.log(
      'V40 G07 E2E PASS',
      JSON.stringify({
        qaBuild: path.basename(cwd),
        buildId,
        ttsNormalizedCalls: aiFixture.ttsRequests.length,
        demosUnchanged: true,
      })
    )
  } finally {
    await browser?.close().catch(() => {})
    if (server && server.exitCode === null) {
      const exited = new Promise((r) => server.once('exit', r))
      server.kill()
      await exited.catch(() => {})
    }
    await aiFixture?.close().catch(() => {})

    for (const jobId of createdJobs) {
      await qa.mangaPageResult.deleteMany({ where: { jobId } })
      await qa.mangaTranslationJob.deleteMany({ where: { id: jobId } })
    }
    for (const pid of createdProjectIds) {
      await qa.studioProject.delete({ where: { id: pid } }).catch(() => {})
    }
    for (const sid of createdStoryIds) {
      await qa.comment.deleteMany({ where: { storyId: sid } }).catch(() => {})
      await qa.readingHistory.deleteMany({ where: { storyId: sid } }).catch(() => {})
      await qa.bookmark.deleteMany({ where: { storyId: sid } }).catch(() => {})
      await qa.story.delete({ where: { id: sid } }).catch(() => {})
    }
    for (const uid of createdUserIds) {
      await qa.user.delete({ where: { id: uid } }).catch(() => {})
    }
    for (const fp of createdFiles) {
      try {
        fs.unlinkSync(fp)
      } catch {}
    }
    await Promise.all([source.$disconnect(), qa.$disconnect()])
  }
}
