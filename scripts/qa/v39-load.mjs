import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { parse } from 'dotenv'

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
  const cwd = path.join(dir, webDirs[webDirs.length - 1])
  const url = parse(fs.readFileSync('.env')).DATABASE_URL
  const datasourceUrl = url.replace(/;database=LuminaNovel(?=;|$)/i, ';database=' + db)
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

  let server
  try {
    server = spawn(
      process.execPath,
      ['--require', path.resolve('scripts/qa/v39-offline.cjs'), path.resolve('node_modules/next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', '3098'],
      { cwd, env, stdio: 'ignore' }
    )
    let verified=false
    for (let i = 0; i < 60; i++) {
      if(server.exitCode!==null) throw Error('QA server exited')
      if (await fetch(base + '/qa.txt').then((r) => r.text()).catch(() => '') === token) {
        verified=true
        break
      }
      await delay(500)
    }

    assert.ok(verified,'QA server token mismatch')
    if(process.argv.includes('--v40-cache')){
      assert.ok(fs.existsSync(path.join(cwd,'g00.json')))
      const root=path.join(cwd,'public/uploads')
      const folder=fs.readdirSync(root).find(f=>/^[0-9a-f-]{36}$/.test(f) && fs.existsSync(path.join(root,f,'16.png')))
      assert.ok(folder)
      const url=base+'/api/uploads/'+folder+'/16.png'
      const start=performance.now()
      const cold=await fetch(url)
      assert.equal(cold.status,200)
      assert.deepEqual(Buffer.from(await cold.arrayBuffer()),fs.readFileSync(path.join(root,folder,'16.png')))
      const coldMs=performance.now()-start
      const etag=cold.headers.get('etag')
      assert.ok(etag)
      const timings=[]
      for(let i=0;i<30;i++){
        const t=performance.now()
        const res=await fetch(url,{headers:{'If-None-Match':etag}})
        assert.equal(res.status,304)
        assert.equal((await res.arrayBuffer()).byteLength,0)
        timings.push(performance.now()-t)
      }
      timings.sort((a,b)=>a-b)
      console.log('V40 ETag',JSON.stringify({coldMs,p50:timings[14],p95:timings[28],count:timings.length}))
    }
    const endpoints = ['/api/health', '/showcase', '/ranking']
    // Warmup
    for (const ep of endpoints) await fetch(base + ep)

    const summary = []
    for (const concurrency of [1, 5, 10]) {
      const roundStats = []
      for (let round = 1; round <= 3; round++) {
        const latencies = []
        let errors = 0
        let totalBytes = 0
        const totalReqs = 30
        let idx = 0
        const worker = async () => {
          while (true) {
            const my = idx++
            if (my >= totalReqs) break
            const ep = endpoints[my % endpoints.length]
            const t0 = performance.now()
            try {
              const res = await fetch(base + ep, { cache: 'no-store' })
              const buf = await res.arrayBuffer()
              totalBytes += buf.byteLength
              if (!res.ok) errors++
            } catch {
              errors++
            }
            latencies.push(performance.now() - t0)
          }
        }
        await Promise.all(Array.from({ length: concurrency }, () => worker()))
        latencies.sort((a, b) => a - b)
        const p50 = Number(latencies[Math.floor(latencies.length * 0.5)].toFixed(1))
        const p95 = Number(latencies[Math.floor(latencies.length * 0.95)].toFixed(1))
        roundStats.push({ round, p50, p95, errors, avgBytes: Math.round(totalBytes / totalReqs) })
      }
      const totalErrors = roundStats.reduce((s, r) => s + r.errors, 0)
      assert.equal(totalErrors, 0, `Load errors at concurrency=${concurrency}: ${totalErrors}`)
      const avgP50 = Number((roundStats.reduce((s, r) => s + r.p50, 0) / 3).toFixed(1))
      const avgP95 = Number((roundStats.reduce((s, r) => s + r.p95, 0) / 3).toFixed(1))
      summary.push({ concurrency, rounds: 3, reqsPerRound: 30, avgP50, avgP95, errors: totalErrors, avgBytes: roundStats[0].avgBytes })
    }
    console.log('V39 G09 load summary', JSON.stringify(summary))
  } finally {
    if (server && server.exitCode === null) server.kill()
  }
}
