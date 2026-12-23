import { randomBytes, randomInt } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server'

export class Denied extends Error {
  constructor(status = 403, message) {
    super(
      message ||
        (status === 400
          ? 'Vadný požadavek.'
          : status === 404
            ? 'Nenalezeno.'
            : status === 413
              ? 'Příliš velká data.'
              : 'K tomuto kroku nemáš přístup.'),
    )
    this.status = status
  }
}
export function ensure(yes, status, msg) {
  if (!yes) throw new Denied(status, msg)
}
const token = () => randomBytes(32).toString('base64url')
const minute = 60000
const badLogin = () => new Denied(403, 'Ověření se nepodařilo. Zkontroluj kód nebo přístupový klíč.')
export function access(dir, origin, now = Date.now) {
  const rpID = new URL(origin).hostname
  const path = join(dir, 'access.json')
  let db
  if (existsSync(path)) {
    const info = lstatSync(path)
    if (!info.isFile() || info.mode & 0o077) throw Error('Soubor přístupů nemá bezpečná práva (0600).')
    db = JSON.parse(readFileSync(path, 'utf8'))
  } else db = { origin, keys: [] }
  ensure(db.origin === origin, 409, 'Tato data jsou svázána s jinou adresou.')
  function save(keys) {
    const next = { origin, keys }
    writeFileSync(path + '.new', JSON.stringify(next), { mode: 0o600, flush: true })
    renameSync(path + '.new', path)
    db = next
  }
  const codes = new Map(),
    pending = new Map(),
    sessions = new Map()
  const active = (role, vault) => db.keys.filter((k) => k.role === role && k.vault === vault && !k.revoked)
  function sweep() {
    for (const all of [codes, pending, sessions])
      for (const [id, x] of all) if (x.until <= now()) all.delete(id)
  }
  function cancel(vault) {
    for (const [code, c] of codes) if (c.vault === vault) codes.delete(code)
    for (const [id, c] of pending) if (c.claim?.vault === vault) pending.delete(id)
  }
  function invite(vault = null) {
    sweep()
    cancel(vault)
    const role = vault ? 'contact' : 'owner'
    ensure(active(role, vault).length === 0, 409, 'Přístup už je aktivní. Nejdřív ho odpoj.')
    let code
    do {
      code = Array.from({ length: 3 }, () => String(randomInt(10000)).padStart(4, '0')).join('')
    } while (codes.has(code))
    const until = now() + 10 * minute
    codes.set(code, { role, vault, uid: token(), until })
    return { code, until }
  }
  function revoke(vault = null) {
    cancel(vault)
    const removed = active(vault ? 'contact' : 'owner', vault)
    if (removed.length) save(db.keys.map((k) => (removed.includes(k) ? { ...k, revoked: true } : k)))
    if (!vault) {
      for (const [code, c] of codes) codes.delete(code)
      pending.clear()
    }
    return removed.map((k) => k.uid)
  }
  const limits = new Map()
  let globalReset = 0,
    globalCount = 0
  async function options(code, client = 'local') {
    sweep()
    const t = now()
    if (t >= globalReset) {
      globalCount = 0
      globalReset = t + minute
    }
    let bucket = limits.get(client)
    if (!bucket || bucket.reset <= t) {
      bucket = { count: 0, reset: t + minute }
      limits.set(client, bucket)
    }
    if (limits.size > 200) for (const [key, value] of limits) if (value.reset <= t) limits.delete(key)
    ensure(
      ++globalCount <= 200 && ++bucket.count <= 20 && pending.size < 100,
      429,
      'Příliš mnoho pokusů. Počkej minutu.',
    )
    const claim = code !== undefined ? codes.get(code) : null
    if (code !== undefined && !claim) throw badLogin()
    const common = { rpID, timeout: 90000 }
    const options = claim
      ? await generateRegistrationOptions({
          ...common,
          rpName: 'Bastion Regtest',
          userID: Buffer.from(claim.uid, 'base64url'),
          userName: (claim.role === 'owner' ? 'Vlastník' : 'Kontakt') + ' · ' + claim.uid.slice(0, 6),
          attestationType: 'none',
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        })
      : await generateAuthenticationOptions({ ...common, userVerification: 'required' })
    const flow = token()
    pending.set(flow, { claim, code, challenge: options.challenge, until: now() + 2 * minute })
    return { flow, options }
  }
  async function finish({ flow, response }) {
    sweep()
    const item = pending.get(flow)
    pending.delete(flow)
    if (!item || !response || typeof response.id !== 'string') throw badLogin()
    const { claim, code, challenge } = item
    const verify = {
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    }
    let user
    try {
      if (claim) {
        if (codes.get(code) !== claim || db.keys.some((k) => k.id === response.id)) throw badLogin()
        const result = await verifyRegistrationResponse(verify)
        if (!result.verified || !result.registrationInfo.userVerified) throw badLogin()
        const { id, publicKey, counter } = result.registrationInfo.credential
        if (id !== response.id || db.keys.some((k) => k.id === id)) throw badLogin()
        user = {
          uid: claim.uid,
          role: claim.role,
          vault: claim.vault,
          id,
          publicKey: Buffer.from(publicKey).toString('base64url'),
          counter,
        }
        if (codes.get(code) !== claim || claim.until <= now()) throw badLogin()
        save([...db.keys, user])
        cancel(user.vault)
      } else {
        const key = db.keys.find((k) => k.id === response.id && !k.revoked)
        if (!key || response.response?.userHandle !== key.uid) throw badLogin()
        const result = await verifyAuthenticationResponse({
          ...verify,
          credential: {
            id: key.id,
            publicKey: Buffer.from(key.publicKey, 'base64url'),
            counter: key.counter,
          },
        })
        if (!result.verified || !result.authenticationInfo.userVerified) throw badLogin()
        user = { ...key, counter: result.authenticationInfo.newCounter }
        save(db.keys.map((k) => (k === key ? user : k)))
      }
    } catch {
      throw badLogin()
    }
    const sid = token()
    for (const [k, s] of sessions) if (s.uid === user.uid) sessions.delete(k)
    sessions.set(sid, { uid: user.uid, view: token(), until: now() + 15 * minute })
    return sid
  }
  function get(sid) {
    sweep()
    const session = sessions.get(sid)
    const user = session && db.keys.find((k) => k.uid === session.uid && !k.revoked)
    ensure(user, 401, 'Odemkni aplikaci přístupovým klíčem.')
    // Klouzavá lhůta: každý ověřený požadavek prodlouží relaci o 15 minut od poslední aktivity.
    const t = now()
    session.until = t + 15 * minute
    return { ...user, view: session.view, validFor: session.until - t }
  }
  return {
    get,
    invite,
    revoke,
    cancel,
    options,
    finish,
    logout: (sid) => sessions.delete(sid),
    active,
    waiting: (vault) => {
      sweep()
      return [...codes.values()].some((x) => x.vault === vault)
    },
  }
}
