import assert from 'node:assert/strict'
import { CrawlJobManager } from '../../src/services/CrawlJobManager'
import { PuppeteerService } from '../../src/services/PuppeteerService'

const before = CrawlJobManager.list()
assert.equal(CrawlJobManager.cancel('g07-missing-job'), false)
assert.deepEqual(CrawlJobManager.list(), before)
for (const method of ['getHtml', 'scrapeImages']) {
  await assert.rejects(PuppeteerService[method]('file:///invalid'), /SSRF blocked/)
}
console.log('G07 import checks passed')
