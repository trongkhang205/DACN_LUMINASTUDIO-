// Loaded only in the isolated Next QA process. Prisma uses its native SQL driver.
const net = require('node:net')
const original = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0]
  const { host, port, path } = typeof first === 'object' ? first : {port:first,host:args[1]}
  const ports = process.env.V39_FAULT_URL || process.env.V39_CAST || process.env.V39_CONTENT ? [1433,3098,8099] : [1433,3098]
  if (path || !['127.0.0.1','localhost','::1'].includes(host) || !ports.includes(Number(port))) {
    this.destroy(Object.assign(new Error('Outbound connection blocked by QA'),{code:'ECONNREFUSED'}))
    return this
  }
  return original.apply(this,args)
}

if (process.env.V39_CONTENT==='1') {
  const originalFetch=globalThis.fetch
  globalThis.fetch=(url,init)=>originalFetch(
    String(url).startsWith('https://translate.googleapis.com/translate_a/single?')
      ? 'http://127.0.0.1:8099/nmt' : url,init)
}

// Inject one write failure inside the QA transaction, after the chapter was created.
if (process.env.V39_FAULT_URL) {
  if (!/;database=LuminaV39_QA_\d{8}_\d{6}_[a-f0-9]{10}(;|$)/i.test(process.env.DATABASE_URL)) throw Error('Expected QA database')
  const {PrismaClient}=require('@prisma/client')
  global.prisma=new PrismaClient()
  global.prisma.$use(async (params,next)=>{
    if (params.model==='ChapterImage' && ['create','createMany'].includes(params.action) &&
        [params.args.data].flat().some(row=>row.url.endsWith(process.env.V39_FAULT_URL))) {
      if (process.env.V39_FAULT_URL==='/g05-fault.png' && params.runInTransaction) {
        const written=await next(params)
        require('node:fs').writeFileSync('g05-write-count.txt',String(written.count))
      }
      throw Error('QA deliberate ChapterImage failure')
    }
    return next(params)
  })
}
