import { createServer } from 'node:http'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Lab, InputError } from './lib/lab.mjs'
import { nodeStart } from './lib/core.mjs'
process.umask(0o077)
const root = fileURLToPath(new URL('./public/', import.meta.url))
const port = Number(process.env.BASTION_PORT || 8786)
if (!Number.isInteger(port) || port < 1024 || port > 50000) throw Error('Neplatný port')
const host = '127.0.0.1:' + port
const dir = resolve(
  process.env.BASTION_HOME || join(homedir(), 'Library/Application Support/Bastion Regtest'),
)
mkdirSync(dir, { recursive: true, mode: 0o700 })
const n = await nodeStart(dir, port + 20000)
let tail = Promise.resolve(),
  lab
const enqueue = (op) => {
  const run = tail.then(op)
  tail = run.catch(() => {})
  return run
}
const headers = {
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; connect-src 'self'; img-src 'self' data:; script-src 'self'",
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
}
const server = createServer(async (req, res) => {
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { ...headers, 'Content-Type': type })
    res.end(type === 'application/json' ? JSON.stringify(body) : body)
  }
  const forbidden = () => send(403, { error: 'Nepovolený zdroj.' })
  try {
    if (req.headers.host !== host || (req.headers['sec-fetch-site'] === 'cross-site' && req.url !== '/'))
      return forbidden()
    if (req.method === 'GET') {
      if (req.url === '/api/state') return send(200, await enqueue(() => lab.view()))
      const m = req.url.match(/^\/api\/(kit|proof|plan)\/([a-f0-9]{32})$/)
      if (m) {
        if (req.headers['x-bastion'] !== 'regtest') return forbidden()
        return send(200, await enqueue(() => lab.export(m[2], m[1])))
      }
      const path = req.url === '/' ? 'index.html' : req.url.slice(1)
      if (!/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(path) || !types[extname(path)] || !existsSync(join(root, path)))
        return send(404, {})
      return send(200, readFileSync(join(root, path)), types[extname(path)])
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/api/action' ||
      req.headers.origin !== 'http://' + host ||
      req.headers['content-type'] !== 'application/json' ||
      req.headers['x-bastion'] !== 'regtest'
    )
      return forbidden()
    let raw = ''
    req.setEncoding('utf8')
    for await (const part of req) {
      raw += part
      if (raw.length > 32000) return send(413, { error: 'Příliš velká data.' })
    }
    let q
    try {
      q = JSON.parse(raw)
    } catch {
      return send(400, { error: 'Vadný požadavek.' })
    }
    const out = await enqueue(async () => {
      try {
        const id = await lab.act(q)
        return { id, ...(await lab.view()) }
      } catch (e) {
        if (!(e instanceof InputError)) lab = new Lab(n, dir)
        throw e
      }
    })
    send(200, out)
  } catch (e) {
    if (e instanceof InputError) return send(409, { error: e.message })
    send(503, { error: 'Ověření přes Bitcoin Core se nezdařilo. Obnov stav před dalším krokem.' })
  }
})
let closing = false
async function close() {
  if (closing) return
  closing = true
  server.close()
  await tail
  await n.stop()
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
server.once('error', async () => {
  console.error('Port je obsazený.')
  await close()
  process.exitCode = 1
})
try {
  lab = new Lab(n, dir)
  await lab.sync()
  await lab.view()
  server.listen(port, '127.0.0.1', () => console.log('Bastion · regtest · http://' + host))
} catch {
  await close()
  console.error('Nepodařilo se načíst stav sejfů.')
  process.exitCode = 1
}
