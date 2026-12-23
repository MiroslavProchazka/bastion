import { reconstruct } from './recover.mjs'
import { mkdirSync, writeFileSync, readFileSync, renameSync, existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import {
  key,
  pub,
  id,
  prepare,
  spending,
  fee,
  days,
  delay,
  kit,
  verifyPackage,
  contracts,
  hex,
  payment,
  testPlan,
} from './policy.mjs'
const DAY = 86400
function atomic(path, data) {
  const tmp = path + '.' + id()
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx', flush: true })
  renameSync(tmp, path)
}
export class InputError extends Error {}
function requireThat(condition, message = 'Neplatný požadavek.') {
  if (!condition) throw new InputError(message)
}
function label(s, n) {
  requireThat(
    typeof s === 'string' &&
      s.trim().length > 0 &&
      s.trim().length <= n &&
      /^[\p{L}\p{M}\p{N} ._’-]+$/u.test(s.trim()),
    'Použij krátké jméno bez zvláštních znaků.',
  )
  return s.trim()
}
export class Lab {
  constructor(core, dir) {
    this.blocked = new Set()
    this.core = core
    this.path = join(dir, 'vaults.json')
    this.store = join(dir, 'signers')
    mkdirSync(this.store, { recursive: true, mode: 0o700 })
    if (!lstatSync(this.store).isDirectory() || lstatSync(this.store).mode & 0o077)
      throw Error('Složka podpisů nemá bezpečná práva (0700).')
    if (existsSync(this.path)) {
      const info = lstatSync(this.path)
      if (!info.isFile() || info.mode & 0o077) throw Error('Soubor sejfů nemá bezpečná práva (0600).')
      this.data = JSON.parse(readFileSync(this.path, 'utf8'))
    } else this.data = { revision: 0, items: [] }
  }
  save() {
    this.data.revision++
    atomic(this.path, this.data)
  }
  find(uid) {
    const v = this.data.items.find((x) => x.id === uid)
    requireThat(v, 'Vyber známý sejf.')
    return v
  }
  signingKey(v, role) {
    let k
    try {
      const file = join(this.store, v.id + '.' + role)
      const info = lstatSync(file)
      if (!info.isFile() || info.mode & 0o077) throw Error()
      k = readFileSync(file)
    } catch {
      throw new InputError('Nedostupný podpis ' + (role === 'owner' ? 'vlastníka.' : 'kontaktu.'))
    }
    if (k.length !== 32 || pub(k) !== v.pk[role]) {
      k.fill(0)
      throw new InputError('Nesouhlasí testovací podpis.')
    }
    return k
  }
  async create({ name, person, sats, interval }) {
    name = label(name, 26)
    person = label(person, 18)
    requireThat([0, 30, 90, 180].includes(interval), 'Neznámý interval.')
    requireThat(
      Number.isSafeInteger(sats) && sats >= 10000 && sats <= 100000000,
      'Zadej 10 000 až 100 000 000 sat.',
    )
    requireThat(this.data.items.length < 100, 'Laboratoř má limit 100 sejfů.')
    const faucet = join(this.store, 'faucet')
    if (!existsSync(faucet)) writeFileSync(faucet, key(), { mode: 0o600, flag: 'wx', flush: true })
    const miner = readFileSync(faucet),
      owner = key(),
      contact = key(),
      service = key()
    try {
      const coin = await this.core.coin(miner)
      requireThat(coin.value > sats + fee + 500, 'Nedostatek testovacích prostředků.')
      const v = {
        id: id(),
        name,
        person,
        sats,
        interval,
        stage: 'preparing',
        events: [],
        verified: false,
        ...prepare({ coin, miner, owner, contact, service, sats }),
      }
      service.fill(0)
      miner.fill(0)
      const checks = await this.core.rpc('testmempoolaccept', [v.funding.raw, v.activation.raw])
      if (checks.length !== 2 || checks.some((t) => !t.allowed))
        throw Error('Vklad s aktivací neprošel společnou kontrolou uzlu.')
      for (const [role, k] of Object.entries({ owner, contact })) {
        writeFileSync(join(this.store, v.id + '.' + role), k, { mode: 0o600, flag: 'wx', flush: true })
        k.fill(0)
      }
      this.data.items.unshift(v)
      v.pending = { type: 'funding', note: 'Vklad potvrzen. Aktivace je podepsaná.' }
      this.save()
      await this.complete(v)
      return v
    } finally {
      for (const k of [miner, owner, contact, service]) k.fill(0)
    }
  }
  async complete(v) {
    const { type, note } = v.pending
    const proof = await this.core.broadcast(v[type])
    v[type].height = proof.height
    const time = proof.time
    if (type === 'funding') {
      v.stage = 'locked'
      v.last = time
    }
    if (type === 'activation') {
      v.stage = 'active'
      v.base = proof.base
    }
    if (type === 'withdrawal') v.stage = 'spent'
    v.events.unshift({ time, note, type })
    delete v.pending
    this.save()
  }
  async send(v, type, note) {
    v.pending = { type, note }
    this.save()
    await this.complete(v)
  }
  due(v) {
    return v.stage === 'locked' && v.interval ? v.last + v.interval * DAY : null
  }
  routes(v, time) {
    return v.stage === 'active' ? days.filter((d) => time >= v.base + delay(d)) : []
  }
  async sync() {
    this.blocked.clear()
    for (const v of this.data.items) {
      try {
        if (v.pending) await this.complete(v)
        if (v.stage === 'locked' && (await this.core.txInfo(v.activation)))
          await this.send(v, 'activation', 'Aktivace z balíčku potvrzena.')
      } catch {
        this.blocked.add(v.id)
      }
    }
    const time = (await this.core.info()).mediantime
    for (const v of this.data.items) {
      if (this.blocked.has(v.id)) continue
      try {
        const due = this.due(v)
        if (due && time >= due + 7 * DAY)
          await this.send(v, 'activation', 'Služba aktivovala sejf po vypršení dodatečné lhůty.')
      } catch {
        this.blocked.add(v.id)
      }
    }
  }
  async advance(target) {
    const deadlines = this.data.items
      .map((v) => this.due(v))
      .filter(Boolean)
      .map((d) => d + 7 * DAY)
      .filter((t) => t <= target)
      .sort((a, b) => a - b)
    for (const d of [...new Set([...deadlines, target])]) {
      await this.core.jump(d)
      await this.sync()
    }
  }
  async view() {
    const { blocks, mediantime: time } = await this.core.info()
    const vaults = []
    for (const v of this.data.items) {
      vaults.push(
        await (async () => {
          try {
            if (v.pending || this.blocked.has(v.id)) throw Error()
            const { id, name, person, sats, interval, stage, events, verified, base, pk } = v
            const c = contracts(pk)
            const which = stage === 'locked' ? 'funding' : stage === 'active' ? 'activation' : 'withdrawal'
            const receipt = await this.core.rpc('gettxout', v[which].txid, 0)
            const destination = payment(v.route === 365 ? pk.contact : pk.owner)
            const expected = stage === 'locked' ? c.deposit : stage === 'active' ? c.activated : destination
            const balance = sats - (stage === 'locked' ? 0 : stage === 'active' ? fee : fee * 2)
            if (
              !receipt?.confirmations ||
              Math.round(receipt.value * 1e8) !== balance ||
              receipt.scriptPubKey.hex !== hex(expected.script)
            )
              throw Error('Uzel nepotvrdil očekávaný výstup.')
            const due = this.due(v)
            const routes = this.routes(v, time)
            const next = stage === 'active' ? days.find((d) => !routes.includes(d)) : null
            return {
              id,
              name,
              person,
              sats,
              interval,
              stage,
              events,
              verified,
              base,
              fee,
              time,
              due,
              routes,
              next,
              route: v.route,
              nextTime: next ? base + delay(next) : null,
              balance: stage === 'spent' ? 0 : balance,
              confirmations: receipt.confirmations,
              address: expected.address,
              activationId: v.activation.txid,
              fundingId: v.funding.txid,
              withdrawalId: v.withdrawal?.txid,
              fingerprint: kit(v).fingerprint,
              owner: pk.owner,
              contact: pk.contact,
            }
          } catch {
            return { id: v.id, name: v.name, unavailable: true, stage: v.stage, events: v.events }
          }
        })(),
      )
    }
    return { time, blocks, network: 'regtest', vaults, revision: this.data.revision }
  }
  async act(q) {
    requireThat(q && typeof q === 'object')
    await this.sync()
    if (q.action === 'refresh') return q.id
    requireThat(q.revision === this.data.revision, 'Stav se změnil. Obnov přehled a zkus to znovu.')
    if (q.action === 'recover') {
      requireThat(this.data.items.length < 100)
      let restored
      try {
        restored = await reconstruct(this, q.kit)
      } catch {
        throw new InputError(
          'Obnova vyžaduje stejný řetězec, neutracený sejf a odpovídající místní klíč kontaktu.',
        )
      }
      this.data.items.unshift(restored)
      this.save()
      await this.sync()
      return restored.id
    }
    if (q.action === 'create') return (await this.create(q)).id
    const v = this.find(q.id),
      time = (await this.core.info()).mediantime,
      due = this.due(v)
    requireThat(
      !(await this.view()).vaults.find((x) => x.id === v.id)?.unavailable,
      'Výstup sejfu nelze ověřit. Akce je zablokovaná.',
    )
    switch (q.action) {
      case 'verify': {
        try {
          verifyPackage(v, q.kit)
        } catch {
          throw new InputError('Balíček se neshoduje. Zkontroluj vybraný sejf a původ souboru.')
        }
        if (v.stage === 'locked' && !(await this.core.check(v.activation)).allowed)
          throw new InputError('Uzel aktivaci odmítl.')
        if (!v.verified) {
          v.verified = true
          v.events.unshift({ time, note: 'Záloha ověřena proti sejfu.' })
          this.save()
        }
        break
      }
      case 'beat':
        requireThat(due)
        v.last = time
        v.events.unshift({ time, note: 'Aktivita potvrzena.' })
        this.save()
        break
      case 'miss':
        requireThat(due && time < due)
        await this.advance(due)
        v.events.unshift({ time: due, note: 'Kontrola bez odpovědi. Zbývá 7 dní.' })
        this.save()
        break
      case 'expire':
        requireThat(due && time >= due)
        await this.advance(due + 7 * DAY)
        break
      case 'activate':
        requireThat(v.stage === 'locked' && ['owner', 'contact'].includes(q.role))
        if (q.role === 'contact') {
          try {
            verifyPackage(v, q.kit)
          } catch {
            throw new InputError('Kontakt musí předložit správný balíček.')
          }
        }
        await this.send(
          v,
          'activation',
          q.role === 'contact' ? 'Aktivaci předložil kontakt.' : 'Aktivaci spustil vlastník.',
        )
        break
      case 'advance':
        requireThat(v.stage === 'active' && days.includes(q.day) && time < v.base + delay(q.day))
        await this.advance(v.base + delay(q.day))
        v.events.unshift({
          time: (await this.core.info()).mediantime,
          note: 'Dosažen milník ' + q.day + ' dní.',
        })
        this.save()
        break
      case 'withdraw': {
        requireThat(this.routes(v, time).includes(q.day), 'Tato cesta zatím není otevřená.')
        const roles = q.day === 7 ? ['owner', 'contact'] : [q.day === 30 ? 'owner' : 'contact']
        const keys = []
        let tx
        try {
          for (const r of roles) keys.push(this.signingKey(v, r))
          tx = spending(v, q.day, keys)
        } finally {
          for (const k of keys) k.fill(0)
        }
        if (!(await this.core.check(tx)).allowed) throw new InputError('Uzel výběr odmítl.')
        v.route = q.day
        v.withdrawal = tx
        await this.send(
          v,
          'withdrawal',
          'Výběr potvrzen. ' + { 7: 'Oba podpisy.', 30: 'Podpis vlastníka.', 365: 'Podpis kontaktu.' }[q.day],
        )
        break
      }
      default:
        throw new InputError('Neznámá volba.')
    }
    return v.id
  }
  export(uid, type) {
    const v = this.find(uid)
    if (type === 'kit') return kit(v)
    if (type === 'plan') return testPlan(v.pk)
    if (type === 'proof')
      return {
        network: 'regtest',
        policy: JSON.parse(Buffer.from(kit(v).policy, 'hex').toString()),
        funding: v.funding,
        activation: v.activation,
        withdrawal: v.withdrawal,
      }
    throw new InputError('Neznámý formát.')
  }
}
