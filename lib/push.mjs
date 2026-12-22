import { ECDH, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateVAPIDKeys, sendNotification } from 'web-push'

// A push endpoint is both an address and a capability. Never expose it in errors or logs.
// Accept only known service routes, without arbitrary ports, queries or encoded separators.
const routes = [
  /^https:\/\/fcm\.googleapis\.com\/fcm\/send\/[A-Za-z0-9_:-]{12,}={0,2}$/,
  /^https:\/\/updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/[A-Za-z0-9_-]{12,}={0,2}$/,
  /^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]{12,}={0,2}$/,
]

function validBytes(value, length) {
  if (typeof value !== 'string' || value.length > 100) return false
  const bytes = Buffer.from(value, 'base64url')
  return bytes.length === length && bytes.toString('base64url') === value
}

function subscription(input) {
  const { endpoint, keys, expirationTime } = input ?? {}
  if (
    typeof endpoint !== 'string' ||
    endpoint.length > 2048 ||
    !routes.some((route) => route.test(endpoint)) ||
    !validBytes(keys?.p256dh, 65) ||
    !validBytes(keys?.auth, 16) ||
    (expirationTime != null && (!Number.isSafeInteger(expirationTime) || expirationTime <= Date.now()))
  )
    throw Error('Neplatný nebo nepodporovaný odběr oznámení.')
  try {
    const point = Buffer.from(keys.p256dh, 'base64url')
    if (point[0] !== 4 || !ECDH.convertKey(point, 'prime256v1').equals(point)) throw Error()
  } catch {
    throw Error('Neplatný veřejný klíč odběru.')
  }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}

function validUser(uid) {
  if (typeof uid !== 'string' || !uid || uid.length > 256) throw Error('Chybí účet pro odběr oznámení.')
}

function writePrivate(path, data) {
  const temp = path + '.' + randomUUID()
  writeFileSync(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600, flush: true })
  renameSync(temp, path)
}

function readPrivate(path) {
  const info = lstatSync(path)
  if (!info.isFile() || info.mode & 0o077) throw Error()
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function createPush(dir, origin) {
  const location = new URL(origin)
  if (location.protocol !== 'https:' || location.hostname === 'localhost') {
    return {
      publicKey: null,
      subscribe() {
        throw Error('Oznámení vyžadují připojení přes HTTPS.')
      },
      registered: () => false,
      unsubscribe: () => false,
      revoke: () => false,
      notify: async () => ({ accepted: 0, failed: 0, expired: 0 }),
    }
  }
  if (location.origin !== origin) throw Error('Neplatná adresa pro odběr oznámení.')
  const store = join(dir, 'push')
  const vapidFile = join(store, 'vapid.json')
  const devicesFile = join(store, 'subscriptions.json')
  let vapid, devices
  try {
    mkdirSync(store, { recursive: true, mode: 0o700 })
    const info = lstatSync(store)
    if (!info.isDirectory() || info.mode & 0o077) throw Error()
    if (!existsSync(vapidFile)) {
      if (existsSync(devicesFile)) throw Error()
      writePrivate(vapidFile, generateVAPIDKeys())
    }
    vapid = readPrivate(vapidFile)
    if (!validBytes(vapid.publicKey, 65) || !validBytes(vapid.privateKey, 32)) throw Error()
    devices = existsSync(devicesFile)
      ? readPrivate(devicesFile).map(({ uid, sub }) => {
          validUser(uid)
          return { uid, sub: subscription(sub) }
        })
      : []
  } catch {
    throw Error('Zkontroluj soubory oznámení a jejich přístupová práva.')
  }

  const persist = (next) => {
    try {
      writePrivate(devicesFile, next)
      devices = next
    } catch {
      throw Error('Změnu odběru se nepodařilo uložit.')
    }
  }
  const remove = (matches) => {
    const next = devices.filter((row) => !matches(row))
    if (devices.length === next.length) return false
    persist(next)
    return true
  }
  return {
    publicKey: vapid.publicKey,
    registered: (uid) => devices.some((row) => row.uid === uid),
    subscribe(uid, input) {
      validUser(uid)
      const sub = subscription(input)
      const current = devices.find((row) => row.sub.endpoint === sub.endpoint)
      if (current && current.uid !== uid) throw Error('Na tomto zařízení nejdřív vypni předchozí odběr.')
      const next = devices.filter((row) => row !== current)
      if (next.filter((row) => row.uid === uid).length >= 4)
        throw Error('Pro jeden účet lze zapnout až čtyři zařízení.')
      persist([...next, { uid, sub }])
      return true
    },
    unsubscribe: (uid, endpoint) => remove((row) => row.uid === uid && row.sub.endpoint === endpoint),
    revoke: (uid) => remove((row) => row.uid === uid),
    // Only the authenticated action handler may trigger this on a simulated deadline change.
    async notify(uid) {
      const result = { accepted: 0, expired: 0, failed: 0 }
      await Promise.all(
        devices
          .filter((row) => row.uid === uid)
          .map(async (row) => {
            try {
              // web-push 4 uses a single https.request without redirect following.
              await sendNotification(row.sub, 'Bastion', {
                vapidDetails: { subject: origin, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
                TTL: 300,
                timeout: 5000,
                urgency: 'normal',
                topic: 'bastion',
              })
              result.accepted++
            } catch (error) {
              if ([404, 410].includes(error?.statusCode)) {
                try {
                  // Keep a new subscription that may have replaced this one in flight.
                  remove((current) => current === row)
                  result.expired++
                  return
                } catch {
                  /* Report only the error count. */
                }
              }
              result.failed++
            }
          }),
      )
      return result
    },
  }
}
