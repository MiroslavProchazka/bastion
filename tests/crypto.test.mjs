import test from 'node:test'
import assert from 'node:assert/strict'
import * as btc from '@scure/btc-signer'
import {
  hex,
  bytes,
  pub,
  key,
  fee,
  days,
  delay,
  sequence,
  payment,
  contracts,
  plan,
  testPlan,
  spending,
  kit,
  verifyPackage,
} from '../lib/policy.mjs'

// BIP341 NUMS point: unspendable internal key, no known private key exists.
const NUMS = '50929b74c1a04954b78b4b6035e97a5e078a5a0f28ec96d547bfee9ace803ac0'
const roles = () => ({ owner: pub(key()), contact: pub(key()), service: pub(key()) })
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b))
const sequenceOf = (decoded) => {
  const b = decoded[0]
  return b[0] | (b[1] << 8) | (b[2] << 16)
}

test('Taproot politika • NUMS interní klíč, tři listy a oddělené role', () => {
  const pk = roles()
  const c = contracts(pk)
  assert.equal(hex(c.deposit.tapInternalKey), NUMS)
  assert.equal(hex(c.activated.tapInternalKey), NUMS)
  assert.equal(c.deposit.leaves.length, 1)
  assert.equal(c.activated.leaves.length, 3)
  assert.equal(hex(c.deposit.leaves[0].script), hex(c.initial.script))

  const service = bytes(pk.service)
  const owner = bytes(pk.owner)
  const contact = bytes(pk.contact)
  assert.ok(Buffer.from(c.initial.script).includes(service))
  assert.ok(Buffer.from(c.initial.script).includes(owner))

  const leaves = new Map()
  for (const leaf of c.activated.leaves) {
    const decoded = btc.Script.decode(leaf.script)
    const scriptBytes = Buffer.from(leaf.script)
    // Služba nesmí mít po aktivaci žádný list ani klíč.
    assert.equal(scriptBytes.includes(service), false)
    assert.equal(decoded[1], 'CHECKSEQUENCEVERIFY')
    assert.equal(decoded[2], 'DROP')
    leaves.set(sequenceOf(decoded), decoded)
  }
  assert.deepEqual(
    [...leaves.keys()].sort((a, b) => a - b),
    days.map(sequence),
  )

  const shared = leaves.get(sequence(7))
  assert.deepEqual(shared.slice(3), [owner, 'CHECKSIGVERIFY', contact, 'CHECKSIG'])
  const soleOwner = leaves.get(sequence(30))
  assert.deepEqual(soleOwner.slice(3), [owner, 'CHECKSIG'])
  const soleContact = leaves.get(sequence(365))
  assert.deepEqual(soleContact.slice(3), [contact, 'CHECKSIG'])
})

test('Časové zámky • jednotky BIP68 a validace klíčů', () => {
  assert.deepEqual(days, [7, 30, 365])
  assert.equal(delay(7), 1182 * 512)
  assert.equal(delay(30), 5063 * 512)
  assert.equal(delay(365), 61594 * 512)
  for (const d of days) {
    const seq = sequence(d)
    assert.equal(seq & 0x80000000, 0)
    assert.equal(seq & 0x00400000, 0x00400000)
    assert.equal(seq & 0xffff, delay(d) / 512)
    assert.ok(seq <= 0x0040ffff)
  }
  const pk = roles()
  assert.throws(() => contracts({ ...pk, contact: pk.owner }), /různé/)
  assert.throws(() => contracts({ ...pk, service: 'not-a-key' }), /klíč/)
  assert.throws(() => contracts({ ...pk, owner: pk.owner.toUpperCase() }), /klíč/)
})

test('Výběr • cíl je vždy vlastník nebo kontakt, částka po dvou poplatcích', () => {
  assert.ok(10000 - 2 * fee >= 330, 'minimální vklad musí po poplatcích zůstat nad prachem P2TR')
  const priv = { owner: key(), contact: key(), service: key() }
  const pk = { owner: pub(priv.owner), contact: pub(priv.contact), service: pub(priv.service) }
  const v = { pk, sats: 100000, activation: { txid: 'ab'.repeat(32) } }
  const cases = [
    [7, [priv.owner, priv.contact], pk.owner],
    [30, [priv.owner], pk.owner],
    [365, [priv.contact], pk.contact],
  ]
  for (const [day, keys, target] of cases) {
    const tx = spending(v, day, keys)
    const parsed = btc.Transaction.fromRaw(bytes(tx.raw))
    assert.equal(parsed.outputsLength, 1)
    assert.equal(hex(parsed.getOutput(0).script), hex(payment(target).script))
    assert.equal(Number(parsed.getOutput(0).amount), v.sats - 2 * fee)
    assert.notEqual(hex(parsed.getOutput(0).script), hex(payment(pk.service).script))
  }
})

test('Plán a balíček • veřejná pravidla, žádná adresa v návrhu Testnet4, otisk', () => {
  const pk = roles()
  const p = plan(pk)
  assert.equal(p.version, 1)
  assert.deepEqual(
    p.rules.map((r) => r.days),
    days,
  )
  assert.deepEqual(
    p.rules.map((r) => r.roles),
    [['owner', 'contact'], ['owner'], ['contact']],
  )
  assert.equal(p.rules[0].seconds, delay(7))
  assert.equal(p.internalKey, NUMS)
  const t = testPlan(pk)
  assert.equal(t.network, 'testnet4')
  assert.equal('address' in t, false)
  assert.equal('deposit' in t, true)

  const v = {
    id: '00'.repeat(16),
    pk,
    sats: 100000,
    funding: { txid: '11'.repeat(32) },
    activation: { txid: '22'.repeat(32), raw: '00' },
  }
  const k = kit(v)
  assert.match(k.fingerprint, /^[a-f0-9]{64}$/)
  assert.equal(verifyPackage(v, k).fingerprint, k.fingerprint)
  assert.throws(() => verifyPackage(v, { ...k, fingerprint: 'f'.repeat(64) }))
  assert.throws(() => verifyPackage(v, { ...k, activationHex: 'ff' }))
  assert.throws(() => verifyPackage(v, { ...k, extra: '1' }))
})
