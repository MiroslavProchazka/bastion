import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, generateKeyPairSync, sign, createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { encodeCBOR } from '@levischuck/tiny-cbor'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { access } from '../lib/access.mjs'

const port = 18794,
  origin = 'https://bastion.example:' + port,
  admin = 'http://127.0.0.1:' + (port + 1)
const home = () => mkdtempSync(tmpdir() + '/mobile-bastion-')
const hash = (x) => createHash('sha256').update(x).digest()
const b64 = (x) => Buffer.from(x).toString('base64url')
// Software authenticator for local interoperability testing only. No persisted private keys.
function phone() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pub = publicKey.export({ format: 'jwk' })
  const id = randomBytes(32)
  let uid,
    counter = 0
  return function respond(options, source = origin, verified = true) {
    const reg = !!options.user
    const client = Buffer.from(
      JSON.stringify({
        type: reg ? 'webauthn.create' : 'webauthn.get',
        challenge: options.challenge,
        origin: source,
        crossOrigin: false,
      }),
    )
    const header = Buffer.concat([
      hash(new URL(origin).hostname),
      Buffer.from([(reg ? 64 : 0) + 1 + (verified ? 4 : 0), 0, 0, 0, counter++]),
    ])
    const response = { clientDataJSON: b64(client) }
    if (reg) {
      uid = options.user.id
      const cose = encodeCBOR(
        new Map([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, new Uint8Array(Buffer.from(pub.x, 'base64url'))],
          [-3, new Uint8Array(Buffer.from(pub.y, 'base64url'))],
        ]),
      )
      const data = Buffer.concat([header, Buffer.alloc(16), Buffer.from([0, 32]), id, cose])
      response.attestationObject = b64(
        encodeCBOR(
          new Map([
            ['fmt', 'none'],
            ['attStmt', new Map()],
            ['authData', new Uint8Array(data)],
          ]),
        ),
      )
    } else {
      response.userHandle = uid
      response.authenticatorData = b64(header)
      response.signature = b64(sign('sha256', Buffer.concat([header, hash(client)]), privateKey))
    }
    return { type: 'public-key', id: b64(id), rawId: b64(id), clientExtensionResults: {}, response }
  }
}
test('WebAuthn • povinné ověření uživatele, původ, jednorázovost, odvolání a čas', async () => {
  let time = Date.now()
  const auth = access(home(), origin, () => time),
    device = phone()
  const { code } = auth.invite()
  const finish = async (code, source = origin, uv = true) => {
    const { flow, options } = await auth.options(code)
    const data = { flow, response: device(options, source, uv) }
    const sid = await auth.finish(data)
    await assert.rejects(auth.finish(data))
    return sid
  }
  await assert.rejects(finish(code, origin, false))
  await assert.rejects(finish(code, 'https://wrong.example'))
  const sid = await finish(code)
  assert.equal(auth.get(sid).role, 'owner')
  await assert.rejects(auth.options(code))
  await assert.rejects(finish(undefined, origin, false))
  const second = await finish()
  assert.throws(() => auth.get(sid))
  time += 600000
  assert.equal(auth.get(second).validFor, 900000)
  time += 600000
  assert.equal(auth.get(second).validFor, 900000)
  time += 900001
  assert.throws(() => auth.get(second))
  const last = await finish()
  auth.revoke()
  assert.throws(() => auth.get(last))
  await assert.rejects(finish())
  const { code: expired } = auth.invite()
  time += 600001
  await assert.rejects(auth.options(expired))
  // Jeden klient nesmí vyčerpat limit pro ostatní.
  const fair = access(home(), origin, () => time)
  for (let i = 0; i < 20; i++) await fair.options(undefined, 'client-a')
  await assert.rejects(fair.options(undefined, 'client-a'), /mnoho/)
  await fair.options(undefined, 'client-b')
})
let ca
function boot(dir) {
  const processChild = spawn(process.execPath, ['mobile.mjs'], {
    env: {
      ...process.env,
      MOBILE_PORT: port,
      MOBILE_HOME: dir,
      MOBILE_ORIGIN: origin,
      MOBILE_TLS: dir,
      MOBILE_BIND: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => {
      processChild.kill('SIGTERM')
      fail(Error('Timeout'))
    }, 9000)
    processChild.once('exit', () => {
      clearTimeout(timer)
      fail(Error('Mobilní server neběží.'))
    })
    processChild.stdout.once('data', () => {
      clearTimeout(timer)
      ok(async () => {
        const done = once(processChild, 'exit')
        processChild.kill('SIGTERM')
        await done
      })
    })
  })
}
import http from 'node:http'
import https from 'node:https'
function client(isAdmin = false) {
  const base = isAdmin ? admin : origin
  let cookie = '',
    view = ''
  const call = (route, body, expected = 200, overrides = {}) =>
    new Promise((resolve, reject) => {
      const request = (isAdmin ? http : https).request(
        {
          ...(isAdmin ? {} : { ca, servername: 'bastion.example' }),
          hostname: '127.0.0.1',
          port: port + Number(isAdmin),
          path: '/api/' + route,
          method: body ? 'POST' : 'GET',
          headers: {
            Host: new URL(base).host,
            Origin: base,
            Cookie: cookie,
            'Content-Type': 'application/json',
            'X-Bastion': 'regtest',
            ...(view ? { 'X-View': view } : {}),
            ...overrides,
          },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (b) => (text += b))
          res.on('end', () => {
            try {
              call.last = res.headers
              assert.equal(res.statusCode, expected, route + ' status ' + res.statusCode)
              const data = JSON.parse(text)
              if (res.headers['set-cookie']) {
                const c = res.headers['set-cookie'][0]
                assert.ok(c.includes('; Secure') && c.includes('HttpOnly') && c.includes('SameSite=Strict'))
                const freshCookie = c.split(';')[0]
                if (freshCookie !== cookie) view = ''
                cookie = freshCookie
              }
              if (data.view) view = data.view
              resolve(data)
            } catch (e) {
              reject(e)
            }
          })
        },
      )
      request.on('error', reject)
      request.end(body ? JSON.stringify(body) : undefined)
    })
  const device = phone()
  call.login = async (code) => {
    const { flow, options } = await call('options', { code })
    await call('finish', { response: device(options), flow })
    return call('state')
  }
  return call
}
test('Mobilní HTTPS rozhraní • dvě role, společný podpis, roční výběr, odpojení a restart', async () => {
  const dir = home()
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=bastion.example',
      '-addext',
      'subjectAltName=DNS:bastion.example',
      '-keyout',
      dir + '/key.pem',
      '-out',
      dir + '/chain.pem',
    ],
    { stdio: 'ignore' },
  )
  ca = readFileSync(dir + '/chain.pem')
  let stop = await boot(dir)
  try {
    const adminClient = client(true),
      owner = client(),
      contact = client()
    const raw = (path, headers = {}) =>
      new Promise((resolve, reject) => {
        const req = https.request(
          {
            ca,
            servername: 'bastion.example',
            hostname: '127.0.0.1',
            port,
            path,
            method: 'GET',
            headers: { Host: new URL(origin).host, ...headers },
          },
          (res) => {
            const chunks = []
            res.on('data', (c) => chunks.push(c))
            res.on('end', () =>
              resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }),
            )
          },
        )
        req.on('error', reject)
        req.end()
      })
    const page = await raw('/')
    assert.equal(page.status, 200)
    assert.match(page.headers['content-security-policy'], /default-src 'self'/)
    assert.match(page.headers['strict-transport-security'], /max-age=604800/)
    assert.equal(page.headers['cross-origin-opener-policy'], 'same-origin')
    assert.equal(page.headers['x-frame-options'], 'DENY')
    assert.equal(page.headers['cache-control'], 'no-store')
    const compressed = await raw('/style.css', { 'Accept-Encoding': 'gzip' })
    assert.equal(compressed.headers['content-encoding'], 'gzip')
    assert.equal(compressed.headers['vary'], 'Accept-Encoding')
    assert.equal(compressed.headers['cache-control'], 'no-store')
    assert.ok(gunzipSync(compressed.body).toString().includes('--bg'))
    const font = await raw('/2.woff2')
    assert.equal(font.headers['cache-control'], 'public, max-age=3600')
    assert.equal(font.headers['content-encoding'], undefined)
    const fontGz = await raw('/2.woff2', { 'Accept-Encoding': 'gzip' })
    assert.equal(fontGz.headers['cache-control'], 'public, max-age=3600')
    assert.equal(fontGz.headers['content-encoding'], undefined)
    const gzipOff = await raw('/style.css', { 'Accept-Encoding': 'gzip;q=0' })
    assert.equal(gzipOff.headers['content-encoding'], undefined)
    await owner('state', null, 401)
    await owner('pair', {}, 401)
    await adminClient('pair', {}, 403, { Origin: origin })
    await owner('options', {}, 403, { Host: 'example.org' })
    assert.ok((await adminClient('state')).qr.startsWith('data:image/png'))
    const pair = await adminClient('pair', {})
    let s = await owner.login(pair.code)
    assert.equal(s.access, 'owner')
    assert.equal(owner.last['x-bastion-valid-for'], '900000')
    assert.ok(owner.last['set-cookie']?.[0].includes('Max-Age=900'))
    await owner('options', { code: pair.code }, 403)
    await owner('action', { action: 'refresh' }, 401, { 'X-View': 'wrong' })
    const create = { action: 'create', sats: 300000, name: 'Rodina', person: 'Jan', interval: 30 }
    const act = (who, action, id, extra = {}, status = 200) =>
      who('action', { action, id, revision: s.revision, ...extra }, status)
    s = await act(owner, 'create', undefined, create)
    const first = s.id
    s = await act(owner, 'create', undefined, { ...create, interval: 0, name: 'Jiný' })
    const other = s.id
    const invite = await owner('invite', { id: first, revision: s.revision })
    let c = await contact.login(invite.code)
    assert.deepEqual(
      c.vaults.map((v) => v.id),
      [first],
    )
    await act(contact, 'refresh', first, {}, 200)
    assert.equal(c.vaults[0].owner, undefined)
    await contact('kit/' + first, null, 403)
    await contact('proof/' + other, null, 403)
    await act(contact, 'create', undefined, create, 403)
    await act(contact, 'activate', other, {}, 403)
    await act(contact, 'beat', first, {}, 403)
    s = await act(contact, 'activate', first, { role: 'owner' })
    assert.equal(s.vaults[0].stage, 'active')
    await act(contact, 'advance', first, { day: 7 }, 403)
    s = await act(owner, 'advance', first, { day: 7 })
    await act(contact, 'withdraw', first, { day: 7 }, 409)
    s = await act(owner, 'withdraw', first, { day: 7 })
    assert.equal(s.vaults.find((v) => v.id === first).stage, 'active')
    const ref = (await contact('state')).vaults[0].joint.ref
    await act(contact, 'reject', first, { ref })
    await act(owner, 'withdraw', first, { day: 7 })
    await act(contact, 'withdraw', first, { day: 7, ref }, 409)
    const fresh = (await contact('state')).vaults[0].joint.ref
    s = await act(contact, 'withdraw', first, { day: 7, ref: fresh })
    assert.equal(s.vaults[0].route, 7)
    assert.equal(s.vaults[0].stage, 'spent')
    await owner('disconnect', { id: first, revision: s.revision })
    await contact('state', null, 401)
    const replacement = client()
    const invite2 = await owner('invite', { id: other, revision: s.revision })
    await replacement.login(invite2.code)
    s = await act(owner, 'activate', other)
    s = await act(owner, 'advance', other, { day: 365 })
    await act(owner, 'withdraw', other, { day: 365 }, 403)
    await act(replacement, 'withdraw', other, { day: 30 }, 403)
    await stop()
    stop = await boot(dir)
    await owner('state', null, 401)
    s = await replacement.login()
    s = await act(replacement, 'withdraw', other, { day: 365 })
    assert.equal(s.vaults[0].route, 365)
    assert.equal(s.vaults[0].balance, 0)
    await owner.login()
    await owner('logout', {}, 200, { 'X-View': '' })
    await owner('state', null, 401)
    await owner.login()
    await adminClient('revoke', {})
    await owner('state', null, 401)
  } finally {
    await stop()
  }
})
