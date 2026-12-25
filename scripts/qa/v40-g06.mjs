import assert from 'node:assert/strict'
const [id]=process.argv.slice(2)
assert.match(id,/^\d{8}_\d{6}_[a-f0-9]{10}$/)
process.argv.push('--base-url','http://127.0.0.1:3098','--content','--gates','--g06')
await import('./v39-baseline.mjs')
