import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { verifyFixture } from './v40-context.mjs'

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const before = process.argv[3] === '--before'
  const focus=process.argv[3]==='--story-only'
  process.argv.splice(3, Infinity, '--base-url', 'http://127.0.0.1:3098', '--g03', ...(before ? ['--before'] : focus ? ['--story-only'] : []))
  void import('./v39-acceptance.mjs')
}

async function startFixtureAiServer() {
  const frameBuf = await sharp({
    create: { width: 768, height: 1024, channels: 3, background: '#264b78' },
  })
    .png()
    .toBuffer()
  const frameB64 = frameBuf.toString('base64')
  let renderCalls = 0
  let failNextRender = false
  let holdGate = null
  let holdAtCallNum = null

  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    res.setHeader('Content-Type', 'application/json')

    if (req.url === '/health') {
      return res.end(JSON.stringify({ status: 'ok', model: 'QA-G03', model_ready: true, cuda: true }))
    }
    if (req.url === '/api/tags') {
      return res.end(JSON.stringify({ models: [{ name: 'lumina-story:4b' }] }))
    }
    if (req.url === '/api/v1/preencode-batch' || req.url === '/api/v1/unload') {
      return res.end(JSON.stringify({ status: 'ok' }))
    }
    if (req.url === '/api/generate') {
      const body = JSON.parse(raw || '{}')
      if (body.keep_alive === 0 && !body.prompt) {
        return res.end(JSON.stringify({ done: true }))
      }
      const prompt = String(body.prompt || '')
      if (prompt.includes('Lập kịch bản')) {
        const m = prompt.match(/đúng\s+(\d+)\s+cảnh/)
        const count = m ? Number(m[1]) : 4
        const outline = {
          chapterTitleVi: 'Chuyến Tàu Đêm Lũ',
          arcTitle: 'Hồi 1',
          colorMood: 'Xanh sương đêm',
          scenes: Array.from({ length: count }, (_, i) => ({
            sceneTitleVi: `Cảnh nối ${i + 1}`,
            summaryVi: `Diễn biến nối tiếp cảnh ${i + 1} trên đường ray cổ.`,
            keyDialogueBeatVi: i === count - 2 ? 'Đừng kéo cần chuyển ray!' : '',
            castNames: [],
            locationAnchorEn: 'old misty railway station platform at night, rain, cool blue lantern glow',
          })),
        }
        return res.end(JSON.stringify({ response: JSON.stringify(outline) }))
      }
      const countMatch = prompt.match(/đúng\s+(\d+)\s+ô/)
      const pageMatch = prompt.match(/trang\s+(\d+)\/(\d+)/i)
      const panelCount = countMatch ? Number(countMatch[1]) : 1
      const pageIdx = pageMatch ? Number(pageMatch[1]) : 1
      const wrongSpeaker=prompt.includes('Giữ tay trái bị thương') && pageIdx===1
      const script = {
        summary: `Tóm tắt trang nối #${pageIdx}`,
        panels: Array.from({ length: panelCount }, (_, k) => ({
          prompt: 'old misty railway signal tower in rain, wide cinematic establishing shot, lantern glow',
          dialogue: k === 0 ? `Tín hiệu ga số ${pageIdx}` : '',
          speaker: wrongSpeaker ? 'Ngoài cảnh' : '',
          bubbleType: wrongSpeaker ? 'oval' : 'box',
          shot: 'wide establishing shot',
          characters: [],
          sceneCategory: 'scenery',
        })),
      }
      return res.end(JSON.stringify({ response: JSON.stringify(script) }))
    }
    if (req.url === '/api/v1/generate') {
      const payload = JSON.parse(raw || '{}')
      if (!(payload.width * payload.height >= 520000)) {
        res.writeHead(400)
        return res.end(JSON.stringify({ detail: 'Resolution below 0.52 MP floor' }))
      }
      renderCalls++
      if (holdAtCallNum !== null && renderCalls >= holdAtCallNum && holdGate) {
        holdAtCallNum = null
        await holdGate.promise
      } else if (holdAtCallNum === null && holdGate) {
        await holdGate.promise
      }
      if (failNextRender) {
        failNextRender = false
        res.writeHead(503)
        return res.end(JSON.stringify({ detail: 'Simulated transient disk/renderer failure' }))
      }
      return res.end(
        JSON.stringify({
          model: 'QA-G03',
          image_base64: frameB64,
          faces: [],
          gpu_temp_c: 56,
        })
      )
    }
    return res.end(JSON.stringify({ status: 'ok', models: [] }))
  })

  await new Promise((resolve, reject) => server.once('error', reject).listen(8099, '127.0.0.1', resolve))
  return {
    calls: () => renderCalls,
    injectOneFailure() {
      failNextRender = true
    },
    hold(atCall = null) {
      let releaseFn
      const promise = new Promise((r) => {
        releaseFn = r
      })
      holdAtCallNum = atCall
      holdGate = { promise, release: releaseFn }
      return () => {
        const g = holdGate
        holdGate = null
        holdAtCallNum = null
        g?.release()
      }
    },
    close() {
      if (holdGate) {
        holdGate.release()
        holdGate = null
      }
      server.close()
      server.closeAllConnections()
    },
  }
}

// Legacy V39 worker check used during rollback rehearsal: only accepted 'produce' | 'upgrade'
function legacyV39OperationFor(raw, total) {
  const { completedPageNumbers: done, pageIds: ids, pendingUpgrades: pending, operation } = raw
  const upgraded = raw.upgradedHeroPages
  if (
    !Number.isInteger(total) ||
    total < 1 ||
    !Array.isArray(done) ||
    !Array.isArray(ids) ||
    !Array.isArray(pending) ||
    !Array.isArray(upgraded)
  ) {
    return null
  }
  if (operation === 'upgrade') return done.length === total && raw.previousChapterStatus === 'COMPLETED' ? 'upgrade' : null
  if (operation === 'produce') return pending.length ? null : 'produce'
  if (operation !== undefined) return null
  if (pending.length) return done.length === total ? 'upgrade' : null
  return done.length < total ? 'produce' : null
}

export async function checkAppend({ qa, id, author, reader, projectId, dir, cwd, base, env, token }) {
  const uploads = path.join(dir, 'qa-uploads')
  await verifyFixture(qa, id, uploads, projectId)
  const userId = author.user.id
  const owner = { userId, projectId }
  const beforeMode = process.argv.includes('--before')

  const userDir = path.join(cwd, 'public/uploads/studio', userId)
  fs.mkdirSync(userDir, { recursive: true })
  const baseImageUrl = `/api/uploads/studio/${userId}/g03_base.png`
  await sharp({ create: { width: 860, height: 1680, channels: 3, background: '#1e3a5f' } })
    .png()
    .toFile(path.join(userDir, 'g03_base.png'))

  await qa.studioProject.update({
    where: { id: projectId },
    data: { coverUrl: baseImageUrl, title: 'QA G03 Project' },
  })

  const makeOccupiedChapter = async (chapterNumber, readingMode, title) => {
    const ch = await qa.studioComicChapter.create({
      data: {
        ...owner,
        chapterNumber,
        title,
        arcTitle: 'Hồi Gốc',
        colorMood: 'Xanh gốc',
        thumbnailUrl: baseImageUrl,
        plannedPages: 15,
        readingMode,
        status: 'COMPLETED',
      },
    })
    const startMax =
      (await qa.studioComicPage.aggregate({ where: { projectId }, _max: { pageNumber: true } }))._max.pageNumber || 0
    const created = []
    for (let i = 1; i <= 15; i++) {
      created.push(
        await qa.studioComicPage.create({
          data: {
            ...owner,
            chapterId: ch.id,
            chapterNumber,
            pageNumber: startMax + i,
            title: `${title} Base #${i}`,
            layoutTemplate: readingMode === 'webtoon_scroll' ? 'webtoon_duo_breath' : 'single',
            panelsJson: '[]',
            composedImageUrl: baseImageUrl,
            status: 'RENDERED',
          },
        })
      )
    }
    return { chapter: ch, basePages: created }
  }

  const { chapter: webtoonCh, basePages: webtoonBase } = await makeOccupiedChapter(1, 'webtoon_scroll', 'QA Webtoon 15')

  const scenes15 = Array.from({ length: 4 }, (_, i) => ({
    sceneIndex: i + 1,
    sceneTitleVi: 'Bến tàu',
    pageStart: Math.floor((i * 15) / 4) + 1,
    pageEnd: Math.floor(((i + 1) * 15) / 4),
    castNames: [],
    locationAnchorEn: 'harbor at night',
    pacingGoal: 'setup',
    summaryVi: 'Tìm tàu',
    keyDialogueBeatVi: '',
    heroSplashPage: null,
  }))
  const createPayload = {
    approved: true,
    projectId,
    chapterId: webtoonCh.id,
    formatPreset: 'webtoon_standard',
    artStyle: 'manhwa_color',
    localOnly: true,
    adaptiveResolution: true,
    renderMode: 'draft_all',
    lockedCharacterIds: [],
    beatSheet: {
      chapterTitleVi: 'Đêm',
      arcTitle: 'Ga',
      colorMood: 'Xanh',
      scenes: scenes15,
      totalPlannedPages: 15,
      estimatedPanels: 30,
    },
  }
  const postApi = (actor, url, body, method = 'POST') =>
    actor.page.evaluate(
      async ({ url, body, method }) => {
        const r = await fetch(url, {
          method,
          headers: { 'content-type': 'application/json' },
          body: method === 'GET' ? undefined : JSON.stringify(body),
        })
        return { status: r.status, data: await r.json().catch(() => ({})) }
      },
      { url, body, method }
    )

  // G03.1: Occupied 15-page chapter MUST return 409 on create flow
  const createOnOccupied = await postApi(author, '/api/studio/jobs', {
    projectId,
    jobType: 'chapter_production',
    payload: createPayload,
  })
  assert.equal(createOnOccupied.status, 409)
  assert.equal(await qa.studioComicPage.count({ where: { chapterId: webtoonCh.id } }), 15)
  console.log('G03.1 create on occupied chapter ->', createOnOccupied.status, createOnOccupied.data.message)

  if (beforeMode) return

  let fixture = null
  let worker = null
  let otherProjectId = null
  const stopFile = path.join(cwd, 'stop-g03-worker')
  const workerLogPath = path.join(cwd, 'g03-worker.log')

  const startWorker = () => {
    if (fs.existsSync(stopFile)) fs.unlinkSync(stopFile)
    const workerEnv = {
      ...env,
      LUMINA_WEB_URL: base,
      LUMINA_MANAGED_WORKER: '1',
      LUMINA_STOP_FILE: stopFile,
      LUMINA_QA_ID: id,
      LUMINA_QA_TOKEN: token,
    }
    const out = fs.openSync(workerLogPath, 'a')
    worker = spawn(
      process.execPath,
      ['--require', path.resolve('scripts/qa/v39-offline.cjs'), path.resolve('scripts/windows/chapter-worker.mjs')],
      { cwd, env: workerEnv, windowsHide: true, stdio: ['ignore', out, out] }
    )
    fs.closeSync(out)
  }

  const stopWorker = async () => {
    if (!worker || worker.exitCode !== null) return
    fs.writeFileSync(stopFile, 'stop')
    const exited = once(worker, 'exit')
    await Promise.race([exited, delay(8000)])
    if (worker.exitCode === null) {
      worker.kill()
      await exited.catch(() => {})
    }
    worker = null
  }

  const waitUntil = async (fn, label, timeoutMs = 120000) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (worker && worker.exitCode !== null) {
        const tail = fs.existsSync(workerLogPath) ? fs.readFileSync(workerLogPath, 'utf8').slice(-800) : ''
        throw new Error(`Worker exited unexpectedly during ${label}: ${tail}`)
      }
      if (await fn()) return
      await delay(250)
    }
    throw new Error(`Timed out waiting for ${label}`)
  }

  try {
    fixture = await startFixtureAiServer()

    // Published chapter must reject append beats (409)
    const publishedCh = await qa.studioComicChapter.create({
      data: {
        ...owner,
        chapterNumber: 99,
        title: 'Published Chap',
        readingMode: 'webtoon_scroll',
        status: 'PUBLISHED',
        publishedChapterId: randomUUID(),
        plannedPages: 2,
      },
    })
    await qa.studioComicPage.create({
      data: {
        ...owner,
        chapterId: publishedCh.id,
        chapterNumber: 99,
        pageNumber: 900,
        title: 'Pub 1',
        panelsJson: '[]',
        composedImageUrl: baseImageUrl,
        status: 'PUBLISHED',
      },
    })
    const pubBeats = await postApi(author, '/api/studio/chapter-beats', {
      append: true,
      projectId,
      chapterId: publishedCh.id,
      formatPreset: 'webtoon_standard',
      chapterIdeaVi: 'Thử nối vào Chap đã xuất bản',
      totalPlannedPages: 3,
      localOnly: true,
    })
    assert.equal(pubBeats.status, 409)

    // G03.2: Over-limit append (>10 pages) returns 422 APPEND_SPLIT_REQUIRED with [10, 3]
    const overLimit = await postApi(author, '/api/studio/chapter-beats', {
      append: true,
      projectId,
      chapterId: webtoonCh.id,
      formatPreset: 'webtoon_standard',
      chapterIdeaVi: 'Nối vượt ngưỡng 10 trang trên 16GB RAM',
      totalPlannedPages: 13,
      localOnly: true,
    })
    assert.equal(overLimit.status, 422)
    assert.equal(overLimit.data.code, 'APPEND_SPLIT_REQUIRED')
    assert.deepEqual(overLimit.data.suggestedBatches, [10, 3])
    console.log('G03.2 split guard 13 ->', overLimit.status, overLimit.data.suggestedBatches)

    // Lock fast 1-panel slots on a BeatSheet when we want fast real Sharp multi-style verification without altering 1500ms sleep
    const lockSingleSlots = (sheet, style) => {
      const layout = style === 'webtoon' ? 'webtoon_solo_cinematic' : 'single'
      const pages = sheet.pagePlan.pages.map((p) => ({
        ...p,
        panelCount: 1,
        layout,
        locked: true,
      }))
      return {
        ...sheet,
        estimatedPanels: pages.length,
        pagePlan: { ...sheet.pagePlan, pages },
      }
    }

    if(process.argv.includes('--story-only')){
      const novelUrl='/api/studio/novels/write'
      const manual={mode:'manual_save',projectId,chapterId:randomUUID(),manualContent:'Bản nháp kiểm tra đích ghi không tồn tại.'}
      const before=await qa.studioNovelChapter.count({where:{projectId}})
      assert.equal((await postApi(author,novelUrl,manual)).status,409)
      assert.equal((await postApi(reader,novelUrl,manual)).status,403)
      assert.equal((await postApi(author,novelUrl,{...manual,projectId:randomUUID()})).status,409)
      assert.equal(await qa.studioNovelChapter.count({where:{projectId}}),before)
      console.log('G04 novel invalid target, foreign user, unknown project 409/403/409, zero insertions')
      startWorker()
    } else {
    // G03.3: Plan +5 append batch on Webtoon 15-page chapter, test idempotency, payload mismatch 409, 2-tab conflict 409, and user isolation
    const beats5 = await postApi(author, '/api/studio/chapter-beats', {
      append: true,
      projectId,
      chapterId: webtoonCh.id,
      formatPreset: 'webtoon_standard',
      chapterIdeaVi: 'An lần theo đường ray ngập nước tới tháp tín hiệu số 2.',
      totalPlannedPages: 5,
      localOnly: true,
    })
    assert.equal(beats5.status, 200, JSON.stringify(beats5.data))
    assert.equal(beats5.data.append.baseCount, 15)
    assert.equal(beats5.data.append.pages.length, 5)

    const fastSheet5 = lockSingleSlots(beats5.data.beatSheet, 'webtoon')
    const appendPayload5 = {
      projectId,
      chapterId: webtoonCh.id,
      approved: true,
      intent: 'append',
      append: { ...beats5.data.append, pages: fastSheet5.pagePlan.pages },
      formatPreset: 'webtoon_standard',
      beatSheet: fastSheet5,
      renderMode: 'draft_all',
      adaptiveResolution: true,
      artStyle: 'manhwa_color',
      localOnly: true,
      lockedCharacterIds: [],
    }

    const firstEnqueue = await postApi(author, '/api/studio/jobs', {
      projectId,
      jobType: 'chapter_production',
      payload: appendPayload5,
    })
    assert.equal(firstEnqueue.status, 201)
    const job1Id = firstEnqueue.data.job.id

    // Retry with identical (userId, requestId) and identical payload -> replays same job ID, 0 duplicate rows
    const replayEnqueue = await postApi(author, '/api/studio/jobs', {
      projectId,
      jobType: 'chapter_production',
      payload: appendPayload5,
    })
    assert.equal(replayEnqueue.status, 201)
    assert.equal(replayEnqueue.data.job.id, job1Id)
    assert.equal(await qa.studioRenderJob.count({ where: { projectId, jobType: 'chapter_production' } }), 1)

    // Same (userId, requestId) with different content -> 409
    const mismatchEnqueue = await postApi(author, '/api/studio/jobs', {
      projectId,
      jobType: 'chapter_production',
      payload: {
        ...appendPayload5,
        append: { ...appendPayload5.append, instruction: 'Nội dung bị thay đổi trên cùng requestId' },
      },
    })
    assert.equal(mismatchEnqueue.status, 409)

    // Second tab sending a DIFFERENT requestId for the same active chapter -> 409
    const secondTabEnqueue = await postApi(author, '/api/studio/jobs', {
      projectId,
      jobType: 'chapter_production',
      payload: {
        ...appendPayload5,
        append: { ...appendPayload5.append, requestId: randomUUID() },
      },
    })
    assert.equal(secondTabEnqueue.status, 409)

    // Second user sending the SAME requestId UUID on their own project/chapter -> isolated (201, different PK)
    const otherProjRes = await postApi(reader, '/api/studio/projects', {
      title: 'Reader Isolated Project',
      artStyle: 'manhwa_color',
    })
    assert.equal(otherProjRes.status, 201)
    otherProjectId = otherProjRes.data.project.id
    const otherCh = await qa.studioComicChapter.create({
      data: {
        userId: reader.user.id,
        projectId: otherProjectId,
        chapterNumber: 1,
        title: 'Other 1',
        readingMode: 'webtoon_scroll',
        status: 'COMPLETED',
        plannedPages: 1,
      },
    })
    await qa.studioComicPage.create({
      data: {
        userId: reader.user.id,
        projectId: otherProjectId,
        chapterId: otherCh.id,
        chapterNumber: 1,
        pageNumber: 1,
        title: 'Other Base 1',
        panelsJson: '[]',
        composedImageUrl: baseImageUrl,
        status: 'RENDERED',
      },
    })
    const otherBeats = await postApi(reader, '/api/studio/chapter-beats', {
      append: true,
      projectId: otherProjectId,
      chapterId: otherCh.id,
      formatPreset: 'webtoon_standard',
      chapterIdeaVi: 'Tác giả thứ hai dùng trùng mã UUID requestId',
      totalPlannedPages: 1,
      localOnly: true,
    })
    assert.equal(otherBeats.status, 200)
    const otherEnqueue = await postApi(reader, '/api/studio/jobs', {
      projectId: otherProjectId,
      jobType: 'chapter_production',
      payload: {
        projectId: otherProjectId,
        chapterId: otherCh.id,
        approved: true,
        intent: 'append',
        append: { ...otherBeats.data.append, requestId: beats5.data.append.requestId },
        formatPreset: 'webtoon_standard',
        beatSheet: otherBeats.data.beatSheet,
        renderMode: 'draft_all',
        adaptiveResolution: true,
        artStyle: 'manhwa_color',
        localOnly: true,
        lockedCharacterIds: [],
      },
    })
    assert.equal(otherEnqueue.status, 201)
    assert.notEqual(otherEnqueue.data.job.id, job1Id)
    await postApi(reader, `/api/studio/jobs/${otherEnqueue.data.job.id}`, { action: 'cancel' }, 'PATCH')
    console.log('G03.3 idempotency, 409 mismatch, 409 two-tab lock, cross-user requestId isolation PASS')

    // G03.8 Rollback rehearsal check: old V39 worker operationFor returns null for v2 'append' job
    const rawJob1 = await qa.studioRenderJob.findUniqueOrThrow({ where: { id: job1Id } })
    assert.equal(legacyV39OperationFor(JSON.parse(rawJob1.resultJson), 5), null)

    // G03.6 & G03.7: Start worker, deterministically hold on render call #3 (right after page 17 = 2/5 commits!), verify Chromium UI & resume to 20
    const releaseHold = fixture.hold(fixture.calls() + 3)
    startWorker()
    await waitUntil(async () => (await qa.studioComicPage.count({ where: { chapterId: webtoonCh.id } })) === 17, 'page 17 commit')
    const pauseRes = await postApi(author, `/api/studio/jobs/${job1Id}`, { action: 'pause' }, 'PATCH')
    assert.equal(pauseRes.status, 200)
    releaseHold()
    await stopWorker()

    const savedAtPause = await qa.studioComicPage.count({ where: { chapterId: webtoonCh.id } })
    assert.equal(savedAtPause, 17)
    const expectedProgressText = 'Đã lưu 17 trang · đang thêm 2/5'

    // Open Chromium /create?tab=prompt-comic and verify UI status + choices + mobile 360px layout
    await author.page.setViewport({ width: 1440, height: 900 })
    await author.page.goto(`${base}/create?tab=prompt-comic`, { waitUntil: 'networkidle2' })
    await author.page.waitForSelector('[data-testid="production-mode-selector"]')
    await author.page.evaluate(() => {
      const btn = [...document.querySelectorAll('[data-testid="mode-chapter-production"]')].find((b) => b.offsetParent)
      btn?.click()
    })
    await author.page.select('[data-testid="create-target-chapter-select"]', webtoonCh.id)
    await author.page.waitForFunction(
      (txt) => document.body.innerText.includes(txt),
      { timeout: 10000 },
      expectedProgressText
    )
    await author.page.waitForSelector('[data-testid="choice-resume-batch"]')
    await author.page.waitForSelector('[data-testid="choice-next-chapter"]')
    await author.page.screenshot({ path: path.join(cwd, 'g03-paused-1440.png') })

    await author.page.setViewport({ width: 360, height: 844 })
    const mobileOverflow = await author.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(mobileOverflow <= 2, `G03 mobile overflow ${mobileOverflow}px`)
    await author.page.screenshot({ path: path.join(cwd, 'g03-paused-360.png') })
    await author.page.setViewport({ width: 1440, height: 900 })

    // Click "Tiếp tục đợt bị dừng" in Chromium -> resumes existing job1Id without creating a new batch
    await author.page.click('[data-testid="choice-resume-batch"]')
    await waitUntil(async () => (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: job1Id } })).status === 'QUEUED', 'resume queued')
    assert.equal(await qa.studioRenderJob.count({ where: { projectId, jobType: 'chapter_production' } }), 1)

    startWorker()
    await waitUntil(async () => (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: job1Id } })).status === 'COMPLETED', 'batch 1 complete (20 pages)')
    assert.equal(await qa.studioComicPage.count({ where: { chapterId: webtoonCh.id } }), 20)
    console.log('G03 Webtoon 15 -> 20 with pause/restart & Chromium UI resume PASS:', expectedProgressText)

    // Verify Chromium split confirmation UI (>10 pages -> 13 -> [10, 3]) on the now-20-page chapter
    await author.page.goto(`${base}/create?tab=prompt-comic`, { waitUntil: 'networkidle2' })
    await author.page.evaluate(() => {
      const btn = [...document.querySelectorAll('[data-testid="mode-chapter-production"]')].find((b) => b.offsetParent)
      btn?.click()
    })
    await author.page.select('[data-testid="create-target-chapter-select"]', webtoonCh.id)
    await author.page.waitForSelector('[data-testid="choice-append-chapter"]')
    await author.page.$eval('[data-testid="chapter-beats"] input[type="number"]', (el) => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, '13')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await author.page.waitForSelector('[data-testid="append-split-banner"]')
    await author.page.click('[data-testid="confirm-split-batch"]')

    // Concurrent Chap 2 atomic pageNumber + Batch 2 (20 -> 30, +10 pages, hybrid_draft_hero) + transient render failure recovery
    const chap2 = await qa.studioComicChapter.create({
      data: { ...owner, chapterNumber: 2, title: 'QA Chap 2 Concurrent', readingMode: 'manga_page', status: 'DRAFT', plannedPages: 2 },
    })
    const chap2Beats = await postApi(author, '/api/studio/chapter-beats', {
      append: false,
      projectId,
      chapterId: chap2.id,
      formatPreset: 'cinematic',
      chapterIdeaVi: 'Chap 2 chạy song song kiểm tra cấp số trang nguyên tử.',
      totalPlannedPages: 2,
      localOnly: true,
    })
    assert.equal(chap2Beats.status, 200)

    const beats10 = await postApi(author, '/api/studio/chapter-beats', {
      append: true,
      projectId,
      chapterId: webtoonCh.id,
      formatPreset: 'webtoon_standard',
      chapterIdeaVi: 'Đợt nối thứ hai thêm 10 trang từ 20 lên 30 trang.',
      totalPlannedPages: 10,
      localOnly: true,
    })
    assert.equal(beats10.status, 200)
    const fastSheet10 = lockSingleSlots(beats10.data.beatSheet, 'webtoon')

    const [enqChap2, enqBatch2] = await Promise.all([
      postApi(author, '/api/studio/jobs', {
        projectId,
        jobType: 'chapter_production',
        payload: {
          projectId,
          chapterId: chap2.id,
          approved: true,
          formatPreset: 'cinematic',
          beatSheet: chap2Beats.data.beatSheet,
          renderMode: 'draft_all',
          adaptiveResolution: true,
          artStyle: 'manhwa_color',
          localOnly: true,
          lockedCharacterIds: [],
        },
      }),
      postApi(author, '/api/studio/jobs', {
        projectId,
        jobType: 'chapter_production',
        payload: {
          projectId,
          chapterId: webtoonCh.id,
          approved: true,
          intent: 'append',
          append: { ...beats10.data.append, pages: fastSheet10.pagePlan.pages },
          formatPreset: 'webtoon_standard',
          beatSheet: fastSheet10,
          renderMode: 'draft_all',
          adaptiveResolution: true,
          artStyle: 'manhwa_color',
          localOnly: true,
          lockedCharacterIds: [],
        },
      }),
    ])
    assert.equal(enqChap2.status, 201)
    assert.equal(enqBatch2.status, 201)
    const job2Id = enqBatch2.data.job.id

    // Inject one transient renderer failure -> worker pauses job without losing saved pages or leaving .tmp.jpg
    fixture.injectOneFailure()
    await waitUntil(async () => {
      const s1 = (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: enqChap2.data.job.id } })).status
      const s2 = (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: job2Id } })).status
      return s1 === 'PAUSED' || s2 === 'PAUSED'
    }, 'injected failure pause')
    assert.equal(fs.readdirSync(userDir).filter((f) => f.endsWith('.tmp.jpg')).length, 0)
    for (const jid of [enqChap2.data.job.id, job2Id]) {
      const row = await qa.studioRenderJob.findUniqueOrThrow({ where: { id: jid } })
      if (row.status === 'PAUSED') {
        const res = await postApi(author, `/api/studio/jobs/${jid}`, { action: 'resume' }, 'PATCH')
        assert.equal(res.status, 200)
      }
    }
    await waitUntil(async () => {
      const s1 = (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: enqChap2.data.job.id } })).status
      const s2 = (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: job2Id } })).status
      return s1 === 'COMPLETED' && s2 === 'COMPLETED'
    }, 'batch 2 + chap 2 complete')
    assert.equal(await qa.studioComicPage.count({ where: { chapterId: webtoonCh.id } }), 30)
    assert.equal(await qa.studioComicPage.count({ where: { chapterId: chap2.id } }), 2)

    // Hero upgrade on completed append job2Id: out-of-batch / base page index (15) MUST return 409; batch index 1 upgrades page 21 only!
    const rejectBaseHero = await postApi(
      author,
      `/api/studio/jobs/${job2Id}`,
      { action: 'upgrade_hero_pages', pageNumbers: [15] },
      'PATCH'
    )
    assert.equal(rejectBaseHero.status, 409)
    const upgradeAppendedHero = await postApi(
      author,
      `/api/studio/jobs/${job2Id}`,
      { action: 'upgrade_hero_pages', pageNumbers: [1] },
      'PATCH'
    )
    assert.equal(upgradeAppendedHero.status, 200)
    await waitUntil(async () => (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: job2Id } })).status === 'COMPLETED', 'hero upgrade on appended page')

    // Batch 3 (30 -> 33, +3 pages) on Webtoon
    const beats3 = await postApi(author, '/api/studio/chapter-beats', {
      append: true,
      projectId,
      chapterId: webtoonCh.id,
      formatPreset: 'webtoon_standard',
      chapterIdeaVi: 'Ba trang kết thúc hành trình đoàn tụ tại ga.',
      totalPlannedPages: 3,
      localOnly: true,
    })
    assert.equal(beats3.status, 200)
    const fastSheet3 = lockSingleSlots(beats3.data.beatSheet, 'webtoon')
    const enqBatch3 = await postApi(author, '/api/studio/jobs', {
      projectId,
      jobType: 'chapter_production',
      payload: {
        projectId,
        chapterId: webtoonCh.id,
        approved: true,
        intent: 'append',
        append: { ...beats3.data.append, pages: fastSheet3.pagePlan.pages },
        formatPreset: 'webtoon_standard',
        beatSheet: fastSheet3,
        renderMode: 'draft_all',
        adaptiveResolution: true,
        artStyle: 'manhwa_color',
        localOnly: true,
        lockedCharacterIds: [],
      },
    })
    assert.equal(enqBatch3.status, 201)
    await waitUntil(
      async () => (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: enqBatch3.data.job.id } })).status === 'COMPLETED',
      'batch 3 complete (33 pages)'
    )

    const verify33Chapter = async (chapterId, originalBase, expectedTitle) => {
      const chAfter = await qa.studioComicChapter.findUniqueOrThrow({ where: { id: chapterId } })
      assert.equal(chAfter.title, expectedTitle)
      assert.equal(chAfter.thumbnailUrl, baseImageUrl)
      const pages = await qa.studioComicPage.findMany({
        where: { chapterId },
        orderBy: [{ pageNumber: 'asc' }, { id: 'asc' }],
      })
      assert.equal(pages.length, 33)
      assert.equal(new Set(pages.map((p) => p.id)).size, 33)
      assert.equal(new Set(pages.map((p) => p.pageNumber)).size, 33)
      // All 15 base pages retain original ID, pageNumber, updatedAt, title, and image!
      for (let i = 0; i < 15; i++) {
        assert.equal(pages[i].id, originalBase[i].id)
        assert.equal(pages[i].pageNumber, originalBase[i].pageNumber)
        assert.equal(pages[i].updatedAt.toISOString(), originalBase[i].updatedAt.toISOString())
        assert.equal(pages[i].title, originalBase[i].title)
        assert.equal(pages[i].composedImageUrl, originalBase[i].composedImageUrl)
      }
    }

    await verify33Chapter(webtoonCh.id, webtoonBase, 'QA Webtoon 15')
    const projAfterWebtoon = await qa.studioProject.findUniqueOrThrow({ where: { id: projectId } })
    assert.equal(projAfterWebtoon.coverUrl, baseImageUrl)
    console.log('G03 Webtoon 15 -> 20 -> 30 -> 33 verified (15 base pages untouched, cover/title preserved)')

    // Run 15 -> 20 -> 30 -> 33 for Cinematic and Manga styles as well
    for (const [idx, cfg] of [
      { chapNum: 3, format: 'cinematic', mode: 'manga_page', style: 'cinematic', title: 'QA Cinematic 15' },
      { chapNum: 4, format: 'manga_weekly', mode: 'manga_page', style: 'manga', title: 'QA Manga 15' },
    ].entries()) {
      const { chapter: ch, basePages } = await makeOccupiedChapter(cfg.chapNum, cfg.mode, cfg.title)
      for (const addLen of [5, 10, 3]) {
        const bRes = await postApi(author, '/api/studio/chapter-beats', {
          append: true,
          projectId,
          chapterId: ch.id,
          formatPreset: cfg.format,
          chapterIdeaVi: `Nối +${addLen} trang kiểu ${cfg.format}`,
          totalPlannedPages: addLen,
          localOnly: true,
        })
        assert.equal(bRes.status, 200)
        const sheet = cfg.style === 'manga' ? lockSingleSlots(bRes.data.beatSheet, 'manga') : bRes.data.beatSheet
        const jRes = await postApi(author, '/api/studio/jobs', {
          projectId,
          jobType: 'chapter_production',
          payload: {
            projectId,
            chapterId: ch.id,
            approved: true,
            intent: 'append',
            append: { ...bRes.data.append, pages: sheet.pagePlan.pages },
            formatPreset: cfg.format,
            beatSheet: sheet,
            renderMode: 'draft_all',
            adaptiveResolution: true,
            artStyle: 'manhwa_color',
            localOnly: true,
            lockedCharacterIds: [],
          },
        })
        assert.equal(jRes.status, 201)
        await waitUntil(
          async () => (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: jRes.data.job.id } })).status === 'COMPLETED',
          `${cfg.format} +${addLen}`
        )
      }
      await verify33Chapter(ch.id, basePages, cfg.title)
      console.log(`G03 ${cfg.format} 15 -> 20 -> 30 -> 33 PASS (${idx + 2}/3 styles)`)
    }

    }
    // G03.6 Cancel mid-batch: keeps completed pages, shows unfinished remainder in Chromium UI
    const { chapter: cancelCh } = await makeOccupiedChapter(5, 'manga_page', 'QA Cancel Remainder')
    const originalSummary='Hành lang phía Bắc, 0 giờ 17'
    await qa.studioComicChapter.update({where:{id:cancelCh.id},data:{
      continuityLedgerJson:JSON.stringify({lastPageSummaryVi:originalSummary,lastDialogue:'Đừng kéo cần!',authorLocks:'Giữ khăn đỏ.'})
    }})
    await author.page.goto(base+'/create?tab=prompt-comic',{waitUntil:'networkidle2'})
    await author.page.waitForSelector('[data-testid="mode-chapter-production"]')
    await author.page.evaluate(()=>[...document.querySelectorAll('[data-testid="mode-chapter-production"]')].find(b=>b.offsetParent).click())
    await author.page.select('[data-testid="create-target-chapter-select"]',cancelCh.id)
    const notes='[data-testid="chapter-beats"] textarea[maxlength="3500"]'
    await author.page.waitForFunction((s,t)=>document.querySelector(s)?.value.includes(t),{},notes,originalSummary)
    const context=await author.page.$eval(notes,el=>el.value)
    assert.ok(context.includes('Đừng kéo cần!') && context.includes('Giữ khăn đỏ.'))
    assert.ok(!context.includes('Published Chap'))
    await author.page.select('[data-testid="create-target-chapter-select"]',webtoonCh.id)
    await author.page.waitForFunction((s,t)=>document.querySelector(s) && !document.querySelector(s).value.includes(t),{},notes,originalSummary)
    assert.ok(!(await author.page.$eval(notes,el=>el.value)).includes('Giữ khăn đỏ.'))
    await author.page.select('[data-testid="create-target-chapter-select"]',cancelCh.id)
    await author.page.waitForFunction((s,t)=>document.querySelector(s)?.value.includes(t),{},notes,originalSummary)
    const tooLong=await postApi(author,'/api/studio/chapter-beats',{
      append:true,projectId,chapterId:cancelCh.id,formatPreset:'cinematic',totalPlannedPages:3,
      chapterIdeaVi:'a'.repeat(4501),localOnly:true,
      choices:{mode:'fixed',hasSource:true,expand:false,omitted:[],locks:'',hooks:''}
    })
    assert.equal(tooLong.status,422)
    console.log('G04 prior summary, locks, last line and page budget PASS')
    const cancelBeats = await postApi(author, '/api/studio/chapter-beats', {
      choices:{mode:'fixed',hasSource:true,expand:false,omitted:[],locks:'Giữ tay trái bị thương',hooks:''},
      append: true,
      projectId,
      chapterId: cancelCh.id,
      formatPreset: 'cinematic',
      chapterIdeaVi: 'Thử hủy giữa đợt nối 3 trang để kiểm tra giữ trang và hiện phần chưa làm.',
      totalPlannedPages: 3,
      localOnly: true,
    })
    assert.equal(cancelBeats.status, 200)
    const cancelHold = fixture.hold(fixture.calls() + 2)
    const cancelJobRes = await postApi(author, '/api/studio/jobs', {
      projectId,
      jobType: 'chapter_production',
      payload: {
        projectId,
        chapterId: cancelCh.id,
        approved: true,
        intent: 'append',
        append: cancelBeats.data.append,
        formatPreset: 'cinematic',
        beatSheet: cancelBeats.data.beatSheet,
        renderMode: 'draft_all',
        adaptiveResolution: true,
        artStyle: 'manhwa_color',
        localOnly: true,
        lockedCharacterIds: [],
      },
    })
    assert.equal(cancelJobRes.status, 201)
    const cancelJobId = cancelJobRes.data.job.id
    await waitUntil(async()=> (await qa.studioRenderJob.findUniqueOrThrow({where:{id:cancelJobId}})).status==='PAUSED','G04 script review')
    const reviewUrl='/api/studio/jobs/'+cancelJobId
    const pending=(await postApi(author,reviewUrl,{},'GET')).data.job.result
    assert.ok(pending.reviewToken)
    assert.equal(pending.scriptsByPage[1].panels[0].needsCorrection,true)
    assert.equal(pending.coverage.pendingCount,1)
    assert.equal(pending.pageIds.length,0)
    assert.equal((await postApi(author,reviewUrl,{action:'resume'},'PATCH')).status,409)
    await author.page.goto(base+'/create?tab=prompt-comic',{waitUntil:'networkidle2'})
    await author.page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.innerText==='Duyệt kịch bản'))
    await author.page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.innerText==='Duyệt kịch bản').click())
    const picker='select[aria-label="Trang cần duyệt"]'
    await author.page.waitForSelector(picker)
    await author.page.select('select[aria-label="Trang cần duyệt"]','0')
    await author.page.$eval(picker,el=>{
      const select=el.parentElement.querySelector('label select')
      select.value='__caption'
      select.dispatchEvent(new Event('change',{bubbles:true}))
    })
    await author.page.$eval(picker,el=>{
      const field=el.parentElement.querySelector('textarea')
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Tác giả đã sửa trang đầu')
      field.dispatchEvent(new Event('input',{bubbles:true}))
    })
    for(const i of [0,1,2]){
      await author.page.select(picker,String(i))
      await author.page.$eval(picker,el=>el.parentElement.querySelector('input[type=checkbox]').click())
    }
    await author.page.screenshot({path:path.join(cwd,'g04-script-review.png')})
    await author.page.$eval(picker,el=>el.parentElement.querySelector('button:enabled').click())
    console.log('G04 author review blocks drawing, rejects blind resume, accepts corrected script')
    await waitUntil(async () => (await qa.studioComicPage.count({ where: { chapterId: cancelCh.id } })) === 16, 'cancel chapter 16th page')
    const signed=(await postApi(author,reviewUrl,{},'GET')).data.job.result
    assert.equal(signed.authorReviewed,true)
    assert.equal(signed.scriptsByPage[1].panels[0].bubbleType,'box')
    assert.equal(signed.scriptsByPage[1].panels[0].speaker,undefined)
    assert.equal(signed.scriptsByPage[1].summary,'Tác giả đã sửa trang đầu')
    assert.equal(signed.coverage.pendingCount,1)
    const cancelPatch = await postApi(author, `/api/studio/jobs/${cancelJobId}`, { action: 'cancel' }, 'PATCH')
    assert.equal(cancelPatch.status, 200)
    cancelHold()
    const keptAfterCancel = await qa.studioComicPage.count({ where: { chapterId: cancelCh.id } })
    assert.equal(keptAfterCancel, 16)
    await author.page.goto(`${base}/create?tab=prompt-comic`, { waitUntil: 'networkidle2' })
    await author.page.waitForSelector('[data-testid="cancelled-batch-remainder"]')
    await author.page.screenshot({ path: path.join(cwd, 'g03-cancelled-remainder.png') })
    console.log('G03.6 cancel mid-batch kept', keptAfterCancel, 'pages and displayed unfinished remainder UI')

    // G03.7 Base reorder conflict while queued/paused: worker refuses silent merge on stale base
    await stopWorker()
    const { chapter: reorderCh, basePages: reorderBase } = await makeOccupiedChapter(6, 'manga_page', 'QA Reorder Conflict')
    const reorderBeats = await postApi(author, '/api/studio/chapter-beats', {
      append: true,
      projectId,
      chapterId: reorderCh.id,
      formatPreset: 'cinematic',
      chapterIdeaVi: 'Kiểm tra đổi thứ tự trang nền khi đang chờ.',
      totalPlannedPages: 2,
      localOnly: true,
    })
    assert.equal(reorderBeats.status, 200)
    const reorderJobRes = await postApi(author, '/api/studio/jobs', {
      projectId,
      jobType: 'chapter_production',
      payload: {
        projectId,
        chapterId: reorderCh.id,
        approved: true,
        intent: 'append',
        append: reorderBeats.data.append,
        formatPreset: 'cinematic',
        beatSheet: reorderBeats.data.beatSheet,
        renderMode: 'draft_all',
        adaptiveResolution: true,
        artStyle: 'manhwa_color',
        localOnly: true,
        lockedCharacterIds: [],
      },
    })
    assert.equal(reorderJobRes.status, 201)
    const reorderJobId = reorderJobRes.data.job.id
    // Swap base pageNumbers 1 and 2 behind the queued job's back
    await qa.studioComicPage.update({ where: { id: reorderBase[0].id }, data: { pageNumber: reorderBase[1].pageNumber } })
    await qa.studioComicPage.update({ where: { id: reorderBase[1].id }, data: { pageNumber: reorderBase[0].pageNumber } })
    startWorker()
    await waitUntil(async () => (await qa.studioRenderJob.findUniqueOrThrow({ where: { id: reorderJobId } })).status === 'PAUSED', 'base reorder paused')
    const pausedReorder = await qa.studioRenderJob.findUniqueOrThrow({ where: { id: reorderJobId } })
    assert.match(pausedReorder.errorMessage || '', /Trang đã thay đổi/)
    assert.equal(await qa.studioComicPage.count({ where: { chapterId: reorderCh.id } }), 15)
    console.log('G03.7 base reorder conflict detected -> PAUSED with 0 silent merge:', pausedReorder.errorMessage)

    // Verify all project pageNumbers are unique across all 6 test chapters
    const allProjPages = await qa.studioComicPage.findMany({ where: { projectId }, select: { id: true, pageNumber: true } })
    assert.equal(new Set(allProjPages.map((p) => p.pageNumber)).size, allProjPages.length)
    console.log('G03 atomic project pageNumbers verified unique across', allProjPages.length, 'pages')
  } finally {
    await stopWorker()
    fixture?.close()
    if (otherProjectId) {
      await qa.studioRenderJob.deleteMany({ where: { projectId: otherProjectId } }).catch(() => {})
      await qa.studioComicPage.deleteMany({ where: { projectId: otherProjectId } }).catch(() => {})
      await qa.studioProject.delete({ where: { id: otherProjectId } }).catch(() => {})
    }
    await qa.studioRenderJob.deleteMany({ where: { projectId } }).catch(() => {})
    await qa.studioComicPage.deleteMany({ where: { projectId } }).catch(() => {})
  }
}
