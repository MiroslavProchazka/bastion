import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { inflateSync } from 'node:zlib'

const asset = (file) => readFileSync(new URL('../public/' + file, import.meta.url))
const origin = 'https://bastion.example'
const home = origin + '/'

test('PWA spouští kořen v samostatném okně a má správně velké, neprůhledné ikony', () => {
  const manifest = JSON.parse(asset('manifest.webmanifest'))
  for (const key of ['id', 'start_url', 'scope']) assert.equal(manifest[key], '/')
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.short_name, 'Bastion')
  const icons = new Map(manifest.icons.map((icon) => [icon.purpose + icon.sizes, icon]))
  for (const [file, size, purpose] of [
    ['icon-192.png', 192, 'any'],
    ['icon-512.png', 512, 'any'],
    ['maskable.png', 512, 'maskable'],
    ['apple-touch-icon.png', 180],
  ]) {
    if (purpose) {
      const icon = icons.get(purpose + size + 'x' + size)
      assert.equal(icon.src, '/' + file)
      assert.equal(icon.type, 'image/png')
    }
    const png = asset(file)
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
    assert.equal(png[25], 2)
    if (purpose !== 'maskable') continue
    // Ověříme, že celá silueta leží ve středovém kruhu o poloměru 40 %.
    const chunks = []
    for (let offset = 8; offset < png.length;) {
      const length = png.readUInt32BE(offset)
      if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT')
        chunks.push(png.subarray(offset + 8, offset + 8 + length))
      offset += length + 12
    }
    const pixels = inflateSync(Buffer.concat(chunks))
    let gold = 0
    for (let y = 0; y < size; y++) {
      const start = y * (size * 3 + 1)
      assert.equal(pixels[start], 0)
      for (let x = 0; x < size; x++) {
        const color = pixels.readUIntBE(start + 1 + x * 3, 3)
        if (color === 0x0a0b0d) continue
        if (color === 0xf7b955) gold++
        assert.ok(Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) <= size * 0.4)
      }
    }
    assert.ok(gold > (size * size) / 5)
  }
})

test('Offline stránka vystačí bez skriptů, externích stylů a síťových zdrojů', () => {
  const html = asset('offline.html').toString()
  assert.match(html, /href="\/"/)
  assert.match(html, /Zkusit znovu/)
  assert.doesNotMatch(html, /<script|<link|src=|url\(|@import|\/api\//i)
})

function worker(mocks) {
  const handlers = {}
  const self = {
    location: { origin },
    addEventListener(name, handler) {
      handlers[name] = handler
    },
    clients: mocks.clients,
    registration: mocks.registration,
  }
  runInNewContext(asset('sw.js').toString(), {
    self,
    URL,
    Response,
    caches: mocks.caches,
    fetch: mocks.fetch,
  })
  return (name, data = {}) => {
    let promise
    const handle = (p) => {
      promise = p
    }
    handlers[name]({ ...data, waitUntil: handle, respondWith: handle })
    return promise
  }
}

test('Pracovník ukládá jen offline stránku a nezasahuje do API, cizích stránek ani chyb HTTP', async () => {
  let offline = false
  let claimed = false
  const stores = new Map([
    ['bastion-offline-v0', new Map()],
    ['jina-aplikace', new Map()],
  ])
  const send = worker({
    caches: {
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
      async open(name) {
        if (!stores.has(name)) stores.set(name, new Map())
        return { put: async (k, v) => stores.get(name).set(k, v) }
      },
      match: async (k, { cacheName }) => stores.get(cacheName)?.get(k),
    },
    clients: {
      claim: async () => {
        claimed = true
      },
    },
    async fetch(input, options) {
      if (offline) throw Error('Síť není k dispozici.')
      if (input === '/offline.html') {
        assert.equal(options.credentials, 'omit')
        assert.equal(options.redirect, 'error')
        return new Response('offline', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      }
      return new Response('nepřihlášen', { status: 401 })
    },
  })
  await send('install')
  await send('activate')
  assert.ok(claimed)
  assert.equal(stores.has('jina-aplikace'), true)
  assert.equal(stores.has('bastion-offline-v0'), false)
  const request = { mode: 'navigate', method: 'GET', url: home }
  assert.equal((await send('fetch', { request })).status, 401)
  offline = true
  for (const change of [
    { url: home + 'api/state' },
    { url: home + 'api/kit/demo' },
    { url: 'https://example.net/' },
    { mode: 'cors' },
    { method: 'POST' },
  ])
    assert.equal(send('fetch', { request: { ...request, ...change } }), undefined)
  assert.equal(await (await send('fetch', { request })).text(), 'offline')
  assert.deepEqual(
    [...stores.values()].flatMap((store) => [...store.keys()]),
    ['/offline.html'],
  )
})

test('Push ignoruje obsah, po klepnutí použije existující okno nebo otevře kořen aplikace', async () => {
  const messages = []
  const actions = []
  const tabs = [{ url: 'https://example.net/', focus: () => actions.push('cizí') }]
  const send = worker({
    registration: { showNotification: async (title, options) => messages.push({ title, options }) },
    clients: { matchAll: async () => tabs, openWindow: async (url) => actions.push(url) },
  })
  await send('push', {
    data: {
      json: () => {
        throw Error('Obsah se nemá číst.')
      },
    },
  })
  await send('push')
  assert.equal(messages.length, 2)
  assert.deepEqual(messages[0], messages[1])
  assert.equal(messages[0].title, 'Bastion')
  assert.equal(messages[0].options.body, 'Otevři aplikaci a zkontroluj aktuální stav.')
  const notification = { close: () => actions.push('zavřít'), data: { url: 'https://example.net/' } }
  await send('notificationclick', { notification })
  tabs.push({ url: home, focus: () => actions.push('aktivovat') })
  await send('notificationclick', { notification })
  assert.deepEqual(actions, ['zavřít', home, 'zavřít', 'aktivovat'])
})
