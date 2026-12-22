import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { createECDH, randomBytes } from 'node:crypto'
import { createPush } from '../lib/push.mjs'
import { enablePush, disablePush } from '../public/push.js'

const origin = 'https://app.example.org'
const dir = () => mkdtempSync(join(tmpdir(), 'bastion-webpush-'))
const fcm = 'https://fcm.googleapis.com/fcm/send/'
const apple = 'https://web.push.apple.com/'
const mozilla = 'https://updates.push.services.mozilla.com/wpush/v2/'
function browser(base = fcm) {
  return {
    endpoint: base + randomBytes(32).toString('base64url'),
    expirationTime: null,
    keys: {
      auth: randomBytes(16).toString('base64url'),
      p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
    },
  }
}

// Test real VAPID + payload formation but intercept before any HTTP request is made.
function mockProvider(t, codes) {
  const calls = []
  t.mock.method(https, 'request', (options, receive) => {
    const req = new EventEmitter()
    const info = {
      host: options.hostname,
      signed: options.headers.Authorization?.startsWith('vapid t='),
      encrypted: options.headers['Content-Encoding'] === 'aes128gcm',
      method: options.method,
    }
    calls.push(info)
    req.write = (data) => {
      info.hasBody = Buffer.isBuffer(data) && data.length > 0
    }
    req.end = () =>
      queueMicrotask(() => {
        const code = codes.shift()
        if (!code) return req.emit('error', Error('Zkušební výpadek'))
        const reply = new EventEmitter()
        reply.statusCode = code
        reply.headers = code === 302 ? { location: 'https://example.invalid/' } : {}
        receive(reply)
        reply.emit('end')
      })
    return req
  })
  return calls
}

test('Push vyžaduje HTTPS a vypnutý režim nevytváří klíče', async (t) => {
  const calls = mockProvider(t, [])
  const root = dir()
  const push = createPush(root, 'http://localhost:8786')
  assert.equal(push.publicKey, null)
  assert.throws(() => push.subscribe('a', browser()), /HTTPS/)
  await push.notify('a')
  assert.equal(calls.length, 0)
  assert.equal(existsSync(join(root, 'push')), false)
})

test('Soukromá oprávnění, restart, opětovná registrace a oddělení účtů', async (t) => {
  const calls = mockProvider(t, [201, 202])
  const root = dir()
  const first = createPush(root, origin)
  const a = browser()
  first.subscribe('a', a)
  first.subscribe('a', a)
  first.subscribe('a', browser(apple))
  first.subscribe('b', browser(mozilla))
  assert.throws(() => first.subscribe('b', a))
  assert.equal(first.unsubscribe('b', a.endpoint), false)
  assert.equal(statSync(join(root, 'push')).mode & 0o777, 0o700)
  for (const name of ['vapid.json', 'subscriptions.json'])
    assert.equal(statSync(join(root, 'push', name)).mode & 0o777, 0o600)
  const push = createPush(root, origin)
  assert.ok(push.publicKey === first.publicKey)
  assert.deepEqual(await push.notify('a'), { accepted: 2, expired: 0, failed: 0 })
  assert.deepEqual(
    calls.map((x) => x.host),
    ['fcm.googleapis.com', 'web.push.apple.com'],
  )
  assert.ok(calls.every((x) => x.signed && x.encrypted && x.hasBody && x.method === 'POST'))
  assert.equal(push.unsubscribe('a', a.endpoint), true)
  assert.equal(push.registered('a'), true)
  push.revoke('a')
  const after = createPush(root, origin)
  assert.equal(after.registered('a'), false)
  assert.equal(after.registered('b'), true)
  await after.notify('a')
  assert.equal(calls.length, 2)
})

test('Nepovolené cíle, neplatná data a příliš mnoho zařízení', () => {
  const push = createPush(dir(), origin)
  const a = browser()
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/abcdef123456',
    'https://fcm.googleapis.com.example.org/fcm/send/abcdef123456',
    'https://fcm.googleapis.com:443/fcm/send/abcdef123456',
    'https://fcm.googleapis.com@localhost/fcm/send/abcdef123456',
    'https://example.org/fcm/send/abcdef123456',
    fcm + '../otherapi/abcdef123456',
    fcm + 'abcdef123456?next=abc',
    fcm + 'abcdef123456#frag',
    fcm + 'abcdef123456%2fother',
    fcm + 'abcdef123456\n',
    apple + 'a'.repeat(2049),
  ])
    assert.throws(() => push.subscribe('a', { ...a, endpoint }))
  assert.throws(() => push.subscribe('a', { ...a, expirationTime: 1234 }))
  assert.throws(() =>
    push.subscribe('a', { ...a, keys: { ...a.keys, p256dh: Buffer.alloc(65).toString('base64url') } }),
  )
  assert.throws(() => push.subscribe('a', { ...a, keys: { ...a.keys, auth: '' } }))
  assert.throws(() => push.subscribe('', a))
  assert.equal(push.registered('a'), false)
  for (let i = 0; i < 4; i++) push.subscribe('a', browser())
  assert.throws(() => push.subscribe('a', a))
})

test('Přesměrování ani výpadek nemění odběr, 404 a 410 ho zneplatní', async (t) => {
  const calls = mockProvider(t, [302, 0, 410, 404, 201, 201])
  const root = dir()
  const push = createPush(root, origin)
  for (const service of [mozilla, apple, fcm, apple]) push.subscribe('a', browser(service))
  assert.deepEqual(await push.notify('a'), { accepted: 0, expired: 2, failed: 2 })
  assert.equal(calls.length, 4)
  assert.deepEqual(await createPush(root, origin).notify('a'), { accepted: 2, expired: 0, failed: 0 })
  assert.equal(calls.length, 6)
})

test('Pozdní 410 neruší novou registraci', async (t) => {
  mockProvider(t, [410])
  const push = createPush(dir(), origin)
  const a = browser()
  push.subscribe('a', a)
  const attempt = push.notify('a')
  push.subscribe('a', a)
  assert.equal((await attempt).expired, 1)
  assert.equal(push.registered('a'), true)
})

test('Uživatel nejdřív udělí souhlas a může odběr zase vypnout', async (t) => {
  const a = browser()
  const publicKey = createECDH('prime256v1').generateKeys()
  let subscribed = false,
    asked = false
  const sub = {
    endpoint: a.endpoint,
    toJSON: () => a,
    unsubscribe: async () => {
      subscribed = false
      return true
    },
  }
  const registration = {
    pushManager: {
      subscribe: async (options) => {
        assert.equal(options.userVisibleOnly, true)
        assert.ok(Buffer.from(options.applicationServerKey).equals(publicKey))
        subscribed = true
        return sub
      },
      getSubscription: async () => (subscribed ? sub : null),
    },
  }
  const settings = {
    permission: 'default',
    requestPermission: async () => {
      asked = true
      return 'granted'
    },
  }
  for (const [key, value] of Object.entries({
    navigator: {
      serviceWorker: { ready: Promise.resolve(registration), getRegistration: async () => registration },
    },
    Notification: settings,
    PushManager: class {},
    isSecureContext: true,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
  }
  const operation = enablePush(publicKey.toString('base64url'))
  assert.equal(asked, true)
  assert.ok((await operation) === a)
  assert.ok((await disablePush()) === a.endpoint)
  assert.equal(await disablePush(), null)
  settings.requestPermission = async () => 'denied'
  await assert.rejects(enablePush(publicKey.toString('base64url')), /vypnutá/)
  assert.equal(subscribed, false)
})
