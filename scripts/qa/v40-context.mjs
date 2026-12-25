import fs from 'node:fs'
import {assertQaContext} from '../../src/__tests__/support/v40-context.mjs'

export async function verifyFixture(qa, id, uploads, projectId) {
  const [{db}] = await qa.$queryRaw`SELECT DB_NAME() AS db`
  assertQaContext({db,id,uploads:fs.realpathSync.native(uploads),projectId})
}
