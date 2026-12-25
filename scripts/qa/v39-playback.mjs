import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer'

const base = process.argv[2] === '--base-url' ? process.argv[3] : 'http://127.0.0.1:3098'
if (path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(base, 'http://127.0.0.1:3098', 'Refusing non-QA URL')
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.setViewport({ width: 1366, height: 900 })

    // Verify /not-found recovery link navigates home cleanly
    await page.goto(`${base}/duong-dan-khong-ton-tai-v39`, { waitUntil: 'networkidle2' })
    const homeHref = await page.evaluate(() => {
      const link = document.querySelector('a[href="/"]')
      return link ? link.getAttribute('href') : null
    })
    assert.equal(homeHref, '/', 'Expected home navigation link on error/not-found page')

    // Verify /studio renders with zero active audio after mount and zero page errors
    await page.goto(`${base}/studio`, { waitUntil: 'networkidle2' })
    const activeAudio = await page.evaluate(() => {
      const audios = Array.from(document.querySelectorAll('audio'))
      return audios.filter((a) => !a.paused).length
    })
    assert.equal(activeAudio, 0, 'No audio should play automatically')
    assert.equal(errors.length, 0, `Unexpected page errors: ${errors.join('; ')}`)
    console.log('V39 G07 playback/error-page smoke PASS')
  } finally {
    await browser.close()
  }
}
