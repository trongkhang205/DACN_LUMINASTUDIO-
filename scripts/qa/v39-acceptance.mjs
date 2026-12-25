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

if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) || ['--g01','--g03','--g05'].includes(process.argv[5])) {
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
  const v41 = process.argv[5]==='--v41'
  const selected=v41 ? process.argv[7] : webDirs.at(-1)
  if(v41) {
    assert.match(process.argv[6],/^g0[012]$/)
    assert.match(selected,/^web-[a-z0-9]{6}$/i)
    assert.ok(webDirs.includes(selected))
    assert.equal(fs.realpathSync.native(dir),dir)
    for(const sub of ['', 'public','public/uploads','.next']){
      const p=path.join(dir,selected,sub)
      assert.equal(fs.realpathSync.native(p),p)
    }
  }
  const cwd = path.join(dir, selected)
  if (['--g05','--g06-reader'].includes(process.argv[5])) {
    const uploads = path.join(cwd, 'public', 'uploads')
    assert.equal(fs.realpathSync.native(uploads), uploads)
    assert.equal(fs.realpathSync.native(path.join(dir, 'qa-uploads')), path.join(dir, 'qa-uploads'))
  }
  const url = parse(fs.readFileSync('.env')).DATABASE_URL
  const datasourceUrl = url.replace(/;database=LuminaNovel(?=;|$)/i, ';database=' + db)
  const qa = new PrismaClient({ datasourceUrl })
  const token = randomBytes(12).toString('hex')
  fs.writeFileSync(path.join(cwd, 'public/qa.txt'), token)
  const g03Live = process.argv[5] === '--g03' && !process.argv.includes('--before')
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k])=>!v41 || !k.startsWith('V41_'))),
    ...(v41 && process.argv[6]!=='g00' ? {V41_PERSONAL_MEMORY:'1'} : {}),
    ...(process.argv.includes('--g05') ? {V39_FAULT_URL:'/g05-fault.png'} : {}),
    DATABASE_URL: datasourceUrl,
    NEXTAUTH_URL: base,
    NEXTAUTH_SECRET: randomBytes(36).toString('hex'),
    AI_LOCAL_ONLY: 'true',
    AI_SERVICE_URL: g03Live ? 'http://127.0.0.1:8099' : 'http://127.0.0.1:1',
    OLLAMA_BASE_URL: g03Live ? 'http://127.0.0.1:8099' : 'http://127.0.0.1:1',
    LOCAL_COMIC_RENDERER_URL: g03Live ? 'http://127.0.0.1:8099' : 'http://127.0.0.1:1',
    COMIC_RENDERER_WORKERS: g03Live ? 'http://127.0.0.1:8099' : 'http://127.0.0.1:1',
    ...(g03Live ? { LUMINA_MANAGED_WORKER: '1', V39_CONTENT: '1' } : {}),
    NEXT_TELEMETRY_DISABLED: '1',
  }

  let server, browser
  const suffix = randomBytes(4).toString('hex')
  const createdUserIds = []
  let createdProjectId = null
  try {
    const [row] = await qa.$queryRawUnsafe('SELECT DB_NAME() AS db')
    assert.equal(row.db, db)

    server = spawn(
      process.execPath,
      ['--require', path.resolve('scripts/qa/v39-offline.cjs'), path.resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '3098'],
      { cwd, env, stdio: 'ignore' }
    )
    for (let i = 0; i < 60; i++) {
      if (await fetch(base + '/qa.txt').then((r) => r.text()).catch(() => '') === token) break
      await delay(500)
    }

    assert.equal(await fetch(base+'/qa.txt').then(r=>r.text()),token)
    const createAndLogin = async (ctx, role) => {
      const username = `qa_${role}_${suffix}`
      const email = `${username}@qa.local`
      const password = 'QaAccept123!'
      const reg = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password }),
      })
      assert.ok(reg.ok, `Register ${role} failed: ${reg.status}`)
      const u = await qa.user.findUniqueOrThrow({ where: { email } })
      createdUserIds.push(u.id)
      if (role === 'admin') {
        await qa.user.update({ where: { id: u.id }, data: { role: 1 } })
      }
      const page = await ctx.newPage()
      const pageErrors = []
      const serverErrors = []
      page.on('pageerror', (e) => pageErrors.push(String(e)))
      page.on('response', (r) => {
        const pathname = new URL(r.url()).pathname
        if (r.status() >= 500 && !(r.status() === 502 && pathname === '/api/proxy')) {
          serverErrors.push(`${r.status()} ${pathname}`)
        }
      })
      await page.goto(`${base}/login`, { waitUntil: 'networkidle2' })
      const ok = await page.evaluate(async ({ un, pw }) => {
        const csrf = (await (await fetch('/api/auth/csrf')).json()).csrfToken
        await fetch('/api/auth/callback/credentials', {
          method: 'POST',
          body: new URLSearchParams({ csrfToken: csrf, username: un, password: pw, json: 'true' }),
        })
        const s = await (await fetch('/api/auth/session')).json()
        return Boolean(s?.user)
      }, { un: username, pw: password })
      assert.ok(ok, `Login ${role} failed`)
      return { page, user: u, pageErrors, serverErrors }
    }

    assert.equal(await fetch(base+'/qa.txt').then(r=>r.text()),token)
    browser = await puppeteer.launch({ headless: true, args: ['--disable-gpu'] })
    const authorCtx = await browser.createBrowserContext()
    const readerCtx = await browser.createBrowserContext()
    const adminCtx = await browser.createBrowserContext()

    const author = await createAndLogin(authorCtx, 'author')
    const reader = await createAndLogin(readerCtx, 'reader')
    const admin = await createAndLogin(adminCtx, 'admin')
    if(process.argv[5]==='--v41'){
      const url=base+'/api/manga/glossary?storyId=v41-nonexistent'
      assert.equal((await fetch(url)).status,401)
      for(const [actor,write] of [[author,403],[reader,403],[admin,400]]){
        const statuses=await actor.page.evaluate(async endpoint=>[
          (await fetch(endpoint)).status,
          (await fetch(endpoint,{method:'POST',body:'{}'})).status,
          (await fetch(endpoint,{method:'DELETE'})).status
        ],url)
        assert.deepEqual(statuses,[200,write,write])
      }
      console.log('V41 glossary access guest 401, users 200/403, manager 200/400')
      if(process.argv[6]!=='g00'){
        const {check}=await import('./v41-'+process.argv[6]+'.mjs')
        await check({browser,base,authorCtx,readerCtx,cwd})
      }
    }

    // 1. Author empty state on /my-works & project creation + empty publish guard (422)
    await author.page.goto(`${base}/my-works`, { waitUntil: 'networkidle2' })
    const createRes = await author.page.evaluate(async (s) => {
      const pRes = await fetch('/api/studio/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `QA Acceptance ${s}`, artStyle: 'manhwa_color' }),
      })
      const pJson = await pRes.json()
      const pubRes = await fetch(`/api/studio/projects/${pJson.project.id}/publish-catalog`, { method: 'POST' })
      const pubJson = await pubRes.json()
      return { pStatus: pRes.status, projectId: pJson.project?.id, pubStatus: pubRes.status, pubCode: pubJson.code }
    }, suffix)
    assert.equal(createRes.pStatus, 201)
    createdProjectId = createRes.projectId
    if(process.argv[5]==='--g06-reader'){
      const {checkTranslationReader}=await import('./v40-g06-reader.mjs')
      await checkTranslationReader({qa,id,dir,cwd,projectId:createdProjectId,reader,base})
    }
    if(process.argv[5]==='--g05'){
      const {checkCanvas}=await import('./v40-g05.mjs')
      await checkCanvas({qa,id,author,reader,projectId:createdProjectId,dir,cwd,base})
    }
    assert.equal(createRes.pubStatus, 422)
    assert.equal(createRes.pubCode, 'NO_PUBLISHABLE_CHAPTERS')
    if(process.argv[5]==='--g01'){
      const {checkTargets}=await import('./v40-g01.mjs')
      await checkTargets({qa,id,author,projectId:createdProjectId,dir})
    }
    if(process.argv[5]==='--g03'){
      const {checkAppend}=await import('./v40-g03.mjs')
      await checkAppend({qa,id,author,reader,projectId:createdProjectId,dir,cwd,base,env,token})
    }

    // 2. Reader browses home, showcase, search, ranking without 5xx or JS errors
    for (const route of ['/', '/showcase', '/ranking', '/search']) {
      await reader.page.goto(`${base}${route}`, { waitUntil: 'networkidle2' })
    }

    // 3. Admin visits /admin dashboard and health check
    await admin.page.goto(`${base}/admin`, { waitUntil: 'networkidle2' })
    const health = await admin.page.evaluate(async () => (await fetch('/api/health')).json())
    assert.equal(typeof health.capabilities?.read, 'boolean')
    assert.equal(typeof health.capabilities?.render, 'boolean')

    for (const actor of [author, reader, admin]) {
      assert.equal(actor.pageErrors.length, 0, `PageErrors: ${actor.pageErrors.join('; ')}`)
      assert.equal(actor.serverErrors.length, 0, `5xx: ${actor.serverErrors.join('; ')}`)
    }

    console.log('V39 G09 acceptance E2E (author + reader + admin) PASS', JSON.stringify({
      emptyPublishGuard: createRes.pubStatus,
      capabilities: health.capabilities,
      qaBuild: path.basename(cwd),
    }))
    await Promise.all([authorCtx.close(), readerCtx.close(), adminCtx.close()])
  } finally {
    await browser?.close()
    if (server && server.exitCode === null) server.kill()
    if (createdProjectId) await qa.studioProject.delete({ where: { id: createdProjectId } }).catch(() => {})
    for (const uid of createdUserIds) await qa.user.delete({ where: { id: uid } }).catch(() => {})
    await qa.$disconnect()
  }
}
