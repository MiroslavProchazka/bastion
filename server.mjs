import { createServer } from 'node:http'
import { readFileSync, mkdirSync, existsSync, lstatSync } from 'node:fs'
import { homedir, networkInterfaces } from 'node:os'
import { resolve, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { Lab, InputError } from './lib/lab.mjs'
import { nodeStart } from './lib/core.mjs'
process.umask(0o077)
const root = fileURLToPath(new URL('./public/', import.meta.url))
const port = Number(process.env.BASTION_PORT || 8786)
if (!Number.isInteger(port) || port < 1024 || port > 50000) throw Error('Neplatný port')
const host = '127.0.0.1:' + port
const lan = process.env.BASTION_LAN === '1'
const allowedHosts = new Set([host])
if (lan) {
  allowedHosts.add('localhost:' + port)
  for (const list of Object.values(networkInterfaces()))
    for (const address of list || [])
      if ((address.family === 'IPv4' || address.family === 4) && !address.internal)
        allowedHosts.add(address.address + ':' + port)
}
const dir = resolve(
  process.env.BASTION_HOME || join(homedir(), 'Library/Application Support/Bastion Regtest'),
)
mkdirSync(dir, { recursive: true, mode: 0o700 })
if (!lstatSync(dir).isDirectory() || lstatSync(dir).mode & 0o077)
  throw Error('Složka s daty Bastionu musí mít oprávnění jen pro vlastníka (0700): ' + dir)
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
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Referrer-Policy': 'no-referrer',
}
const cacheable = new Set(['.woff2', '.png', '.jpg', '.svg'])
const compressible = new Set(['.html', '.css', '.js', '.svg'])
function wantsGzip(value) {
  return String(value || '')
    .split(',')
    .some((part) => {
      const [name, ...params] = part.trim().split(';')
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      return name.trim() === 'gzip' && (!q || Number(q.slice(2)) > 0)
    })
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
  const send = (status, body, type = 'application/json', extra = {}) => {
    res.writeHead(status, { ...headers, 'Content-Type': type, ...extra })
    res.end(type === 'application/json' ? JSON.stringify(body) : body)
  }
  const forbidden = () => send(403, { error: 'Nepovolený zdroj.' })
  try {
    if (!allowedHosts.has(req.headers.host) || (req.headers['sec-fetch-site'] === 'cross-site' && req.url !== '/'))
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
      const kind = extname(path)
      const data = readFileSync(join(root, path))
      const extra = {}
      if (cacheable.has(kind)) extra['Cache-Control'] = 'public, max-age=3600'
      if (compressible.has(kind)) {
        extra['Vary'] = 'Accept-Encoding'
        if (wantsGzip(req.headers['accept-encoding'])) {
          extra['Content-Encoding'] = 'gzip'
          return send(200, gzipSync(data), types[kind], extra)
        }
      }
      return send(200, data, types[kind], extra)
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/api/action' ||
      req.headers.origin !== 'http://' + req.headers.host ||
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
  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () =>
    console.log('Bastion · regtest · http://' + host + (lan ? ' · dostupné v domácí síti' : '')),
  )
} catch {
  await close()
  console.error('Nepodařilo se načíst stav sejfů.')
  process.exitCode = 1
}
