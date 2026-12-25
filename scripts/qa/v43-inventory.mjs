// Read-only. No network, database, dotenv or model calls. Run from the app root.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const run = (bin, ...args) => execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim();
const optional = (...args) => { try { return run(...args); } catch { return null; } };
const json = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const files = run('git','ls-files','-z','--cached','--others','--exclude-standard','--',
  'src','ai-service/*.py','prisma/schema.prisma','package.json','package-lock.json','scripts/qa')
  .split('\0').filter(p => /^(src\/.*\.(tsx?|jsx?)|ai-service\/[^/]+\.py|scripts\/qa\/[^/]+\.(mjs|json)|prisma\/schema\.prisma|package(-lock)?\.json)$/.test(p)).sort();
assert(files.includes('src/services/CrawlJobManager.ts'), 'Run from LuminaNovel1_src');
const hash = createHash('sha256');
for (const path of files) {
  hash.update(path).update('\0').update(existsSync(path)
    ? createHash('sha256').update(readFileSync(path)).digest('hex') : 'deleted').update('\0');
}
const qa = 'docs/qa/v42/g02/g02-results.json';
let historicalV42 = null;
if (existsSync(qa)) {
  const rows = json(qa);
  const times = rows.map(r => r.elapsedMs).sort((a,b)=>a-b);
  assert(times.length && times.every(t => Number.isFinite(t) && t > 0));
  historicalV42 = { source:qa, sortedMs:times, meanMs:times.reduce((a,b)=>a+b,0)/times.length,
    medianMs:(times[Math.floor((times.length-1)/2)] + times[Math.floor(times.length/2)])/2 };
}
const dirty = run('git','status','--porcelain','--untracked-files=all','--','src','ai-service/*.py','scripts/qa','prisma/schema.prisma','package*.json');
console.log(JSON.stringify({
  utc:new Date().toISOString(), head:run('git','rev-parse','HEAD'), scopedDirtyCount:dirty ? dirty.split('\n').length : 0,
  scopedSha256:hash.digest('hex'), scopedFiles:files.length,
  node:process.version, nextInstalled:existsSync('node_modules/next/package.json')?json('node_modules/next/package.json').version:null,
  python:optional('ai-service/venv/Scripts/python.exe','--version'),
  gpuSnapshot:optional('nvidia-smi','--query-gpu=name,memory.total,memory.used,utilization.gpu','--format=csv'),
  historicalV42
}, null, 2));
