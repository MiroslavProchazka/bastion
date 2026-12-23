import { createServer } from 'node:http'
import { createServer as createTLS } from 'node:https'
import { isIPv4 } from 'node:net'
import { X509Certificate } from 'node:crypto'
import { readFileSync, mkdirSync, existsSync, lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import QRCode from 'qrcode'
import { access, ensure, Denied } from './lib/access.mjs'
import { mobileActions } from './lib/mobile-actions.mjs'
import { createPush } from './lib/push.mjs'
import { Lab, InputError } from './lib/lab.mjs'
import { nodeStart } from './lib/core.mjs'
process.umask(0o077)
const root = fileURLToPath(new URL('./public/', import.meta.url))
const port = Number(process.env.MOBILE_PORT || 8794)
ensure(Number.isInteger(port) && port >= 1024 && port < 45000)
const local = 'http://localhost:' + port
const origin = process.env.MOBILE_ORIGIN || local
const url = new URL(origin)
const secure = origin !== local
const bind = process.env.MOBILE_BIND || '127.0.0.1'
function inVpn(ip) {
  return (
    isIPv4(ip) && ip.startsWith('100.') && Number(ip.split('.')[1]) >= 64 && Number(ip.split('.')[1]) <= 127
  )
}
ensure(bind === '127.0.0.1' || (secure && inVpn(bind)))
ensure(
  !secure ||
    (url.protocol === 'https:' &&
      url.origin === origin &&
      Number(url.port) === port &&
      url.hostname.includes('.')),
)
let tls
if (secure) {
  const certificateDir = resolve(
    process.env.MOBILE_TLS || join(homedir(), 'Library/Application Support/Bastion TLS'),
  )
  tls = {
    key: readFileSync(join(certificateDir, 'key.pem')),
    cert: readFileSync(join(certificateDir, 'chain.pem')),
    minVersion: 'TLSv1.2',
  }
  const cert = new X509Certificate(tls.cert)
  ensure(
    cert.checkHost(url.hostname) &&
      Date.parse(cert.validTo) > Date.now() &&
      Date.parse(cert.validFrom) <= Date.now(),
  )
}
const adminOrigin = 'http://127.0.0.1:' + (port + 1)
const dir = resolve(
  process.env.MOBILE_HOME ||
    join(
      homedir(),
      'Library/Application Support',
      origin === local ? 'Bastion Mobile Preview' : 'Bastion Mobile',
    ),
)
mkdirSync(dir, { recursive: true, mode: 0o700 })
if (!lstatSync(dir).isDirectory() || lstatSync(dir).mode & 0o077)
  throw Error('Složka s daty Bastionu musí mít oprávnění jen pro vlastníka (0700): ' + dir)
const auth = access(dir, origin)
const push = createPush(dir, origin)
const qr = origin === local ? null : await QRCode.toDataURL(origin, { margin: 3, width: 300 })
const host = new URL(origin).host
const cookie = secure ? '__Host-bastion' : 'bastionlocal'
const setCookie = (sid) =>
  cookie +
  '=' +
  sid +
  '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
  (sid ? 900 : 0) +
  (secure ? '; Secure' : '')
let n
let tail = Promise.resolve(),
  lab,
  actions
const requests = new Map()
function reload() {
  lab = new Lab(n, dir)
  actions = mobileActions(lab, auth, push, requests)
}
const headers = {
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; connect-src 'self'; img-src 'self' data:; script-src 'self'; worker-src 'self'",
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
}
const tlsHeaders = secure ? { ...headers, 'Strict-Transport-Security': 'max-age=604800' } : headers
function wantsGzip(value) {
  return String(value || '')
    .split(',')
    .some((part) => {
      const [name, ...params] = part.trim().split(';')
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      return name.trim() === 'gzip' && (!q || Number(q.slice(2)) > 0)
    })
}
const cacheable = new Set(['.woff2', '.png', '.jpg', '.svg'])
const compressible = new Set(['.html', '.css', '.js', '.svg', '.webmanifest'])
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
}
function asset(path, admin) {
  if (path === '/') path = admin ? '/pair.html' : '/mobile.html'
  if (path === '/passkey.js' && !admin)
    return readFileSync(
      new URL('./node_modules/@simplewebauthn/browser/dist/bundle/index.umd.min.js', import.meta.url),
    )
  ensure(/^\/[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(path) && types[extname(path)] && path !== '/index.html', 404)
  if (admin)
    ensure(
      /^\/(pair\.html|pair\.js|style\.css|mobile\.css|fonts\.css|favicon\.svg|\d\.woff2)$/.test(path),
      404,
    )
  else ensure(!path.startsWith('/pair.'), 404)
  ensure(existsSync(join(root, path)), 404)
  return readFileSync(join(root, path))
}
function endpoint(admin) {
  const httpOptions = { requestTimeout: 12000, headersTimeout: 10000 }
  const listener = async (req, res) => {
    const activeHeaders = secure && !admin ? tlsHeaders : headers
    const send = (status, body, type = 'application/json', extra = {}) => {
      res.writeHead(status, { ...activeHeaders, 'Content-Type': type, ...extra })
      res.end(type === 'application/json' ? JSON.stringify(body) : body)
    }
    try {
      if (!admin && bind !== '127.0.0.1') ensure(inVpn(req.socket.remoteAddress))
      ensure(req.headers.host === (admin ? new URL(adminOrigin).host : host))
      const path = req.url
      if (req.method === 'GET' && !path.startsWith('/api/')) {
        const kind = path === '/' ? '.html' : extname(path)
        const type = kind === '.html' ? types['.html'] : types[kind]
        const data = asset(path, admin)
        const extra = {}
        if (cacheable.has(kind)) extra['Cache-Control'] = 'public, max-age=3600'
        if (compressible.has(kind)) {
          extra['Vary'] = 'Accept-Encoding'
          if (wantsGzip(req.headers['accept-encoding'])) {
            extra['Content-Encoding'] = 'gzip'
            return send(200, gzipSync(data), type, extra)
          }
        }
        return send(200, data, type, extra)
      }
      ensure(
        path.startsWith('/api/') &&
          req.headers['x-bastion'] === 'regtest' &&
          (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'),
      )
      const route = path.slice(5)
      const get = req.method === 'GET'
      ensure(get === (route === 'state' || /^(kit|proof|plan)\/[a-f0-9]{32}$/.test(route)))
      let q = {}
      if (!get) {
        ensure(
          req.method === 'POST' &&
            req.headers.origin === (admin ? adminOrigin : origin) &&
            req.headers['content-type'] === 'application/json',
        )
        let raw = ''
        req.setEncoding('utf8')
        for await (const part of req) {
          raw += part
          ensure(raw.length <= 32000, 413)
        }
        try {
          q = JSON.parse(raw)
        } catch {
          throw new Denied(400)
        }
        ensure(q && typeof q === 'object' && !Array.isArray(q), 400)
      }
      const run = tail.then(async () => {
        if (admin) {
          if (route === 'state')
            return { origin, qr, paired: !!auth.active('owner', null).length, pending: auth.waiting(null) }
          if (route === 'pair') return auth.invite()
          if (route === 'revoke') {
            const uids = auth.revoke()
            actions.reset()
            for (const uid of uids) push.revoke(uid)
            return { ok: true }
          }
          throw new Denied()
        }
        const sid = req.headers.cookie
          ?.split(/;\s*/)
          .find((x) => x.startsWith(cookie + '='))
          ?.slice(cookie.length + 1)
        if (route === 'options') return auth.options(q.code, req.socket.remoteAddress || '')
        if (route === 'finish') {
          const session = await auth.finish(q)
          if (sid) auth.logout(sid)
          res.setHeader('Set-Cookie', setCookie(session))
          return { ok: true }
        }
        if (route === 'logout') {
          auth.logout(sid)
          res.setHeader('Set-Cookie', setCookie(''))
          return { ok: true }
        }
        const user = auth.get(sid)
        if (route !== 'state' || req.headers['x-view']) ensure(req.headers['x-view'] === user.view, 401)
        res.setHeader('Set-Cookie', setCookie(sid))
        res.setHeader('X-Bastion-Valid-For', String(user.validFor))
        try {
          return await actions.handle(user, route, q)
        } catch (e) {
          if (!(e instanceof InputError || e instanceof Denied)) reload()
          throw e
        }
      })
      tail = run.catch(() => {})
      send(200, await run)
    } catch (e) {
      if (e instanceof Denied) return send(e.status, { error: e.message })
      if (e instanceof InputError) return send(409, { error: e.message })
      send(503, { error: 'Příkaz nelze ověřit. Zkontroluj stav před opakováním.' })
    }
  }
  return secure && !admin
    ? createTLS({ ...httpOptions, ...tls }, listener)
    : createServer(httpOptions, listener)
}
const servers = [endpoint(false), endpoint(true)]
let closing = false
async function close() {
  if (closing) return
  closing = true
  for (const s of servers) s.close()
  await tail
  await n?.stop()
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
try {
  n = await nodeStart(dir, port + 20000)
  reload()
  await lab.sync()
  await lab.view()
  for (const [i, s] of servers.entries())
    await new Promise((ok, fail) => {
      s.once('error', fail)
      s.listen(port + i, i === 0 ? bind : '127.0.0.1', ok)
    })
  console.log('Bastion Mobile · regtest · párování na ' + adminOrigin)
} catch {
  await close()
  console.error('Mobilní server se nepodařilo spustit. Zkontroluj porty a uzel.')
  process.exitCode = 1
}
