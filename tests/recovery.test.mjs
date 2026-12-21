import test from 'node:test'
import assert from 'node:assert/strict'
import { letter, parseKit, checklist } from '../public/recovery.js'

const ID = '1'.repeat(32)
const FUNDING_ID = '2'.repeat(64)
const ACTIVATION_ID = '3'.repeat(64)
const FINGERPRINT = '4'.repeat(64)
const POLICY_HEX = Buffer.from(
  JSON.stringify({
    version: 1,
    type: 'bastion-policy',
    note: 'x'.repeat(40),
  }),
).toString('hex')

function validKit(overrides = {}) {
  return {
    format: 'bastion-v1',
    network: 'regtest',
    id: ID,
    fundingId: FUNDING_ID,
    activationId: ACTIVATION_ID,
    activationHex: 'ab'.repeat(100),
    policy: POLICY_HEX,
    fingerprint: FINGERPRINT,
    ...overrides,
  }
}

function vault(overrides = {}) {
  return {
    id: ID,
    name: 'Rodinný sejf',
    person: 'Jana',
    sats: 250000,
    fee: 1500,
    stage: 'locked',
    verified: true,
    activationId: ACTIVATION_ID,
    fundingId: FUNDING_ID,
    fingerprint: FINGERPRINT,
    ...overrides,
  }
}

function assertCzechError(fn) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof Error)
    assert.ok(error.message.length > 0 && error.message.length <= 90)
    assert.ok(!/[<>]/.test(error.message))
    assert.match(error.message, /[áčďéěíňóřšťúůýž]/i)
    return true
  })
}

test('letter: vytvoří samostatný tisknutelný český HTML dokument bez skriptů a vnějších zdrojů', () => {
  const secretHex = 'cd'.repeat(600)
  const html = letter(vault({ activationHex: secretHex }))

  assert.equal(typeof html, 'string')
  assert.match(html, /^<!DOCTYPE html>/i)
  assert.match(html, /<html lang="cs">/)
  assert.match(html, /<meta charset="utf-8">/)
  assert.match(html, /@media print/)
  assert.ok(html.includes('Regtest'))
  assert.ok(html.includes('regtest'))
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /<link/i)
  assert.doesNotMatch(html, /<img/i)
  assert.doesNotMatch(html, /@import/i)
  assert.doesNotMatch(html, /url\(/i)
  assert.doesNotMatch(html, /https?:\/\//i)
  assert.doesNotMatch(html, /psbt/i)
  assert.ok(!html.includes(secretHex))
  assert.ok(!html.includes('\u2014'))
})

test('letter: obsahuje částky, poplatky, milníky, přesné identifikátory a aktivaci s placeholderem', () => {
  const v = vault({ sats: 250000, fee: 1500 })
  const html = letter(v)

  assert.ok(html.includes(v.id))
  assert.ok(html.includes(v.fundingId))
  assert.ok(html.includes(v.activationId))
  assert.ok(html.includes(v.fingerprint))
  assert.ok(html.includes('data-sats="250000"'))
  assert.ok(html.includes('data-fee="1500"'))
  assert.ok(html.includes('data-total-fee="3000"'))
  assert.ok(html.includes('data-net="247000"'))
  assert.ok(html.includes('247 000 sat'))
  assert.ok(html.includes('250 000 sat'))
  assert.ok(html.includes('7 dní'))
  assert.ok(html.includes('30 dní'))
  assert.ok(html.includes('365 dní'))
  assert.ok(html.includes('bitcoin-cli -regtest sendrawtransaction'))
  assert.ok(html.includes('&lt;HEX_AKTIVACE_Z_BALÍČKU&gt;'))
  assert.ok(html.includes('potvrzenou aktivaci nelze zastavit'))
  assert.ok(!/[0-9a-f]{100,}/i.test(html))
})

test('letter: escapuje jméno i příjemce a nepropíše cizí pole', () => {
  const name = '<img src=x onerror="alert(1)"> & "Sejf"'
  const person = '<script>alert(1)</script> Jana'
  const secretHex = 'ab'.repeat(600)
  const html = letter(vault({ name, person, activationHex: secretHex }))

  assert.ok(!html.includes('<img src=x'))
  assert.ok(!html.includes('<script>alert(1)'))
  assert.ok(!html.includes(secretHex))
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;Sejf&quot;'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; Jana'))
})

test('letter: zobrazí stav sejfu a stav ověření zálohy', () => {
  const locked = letter(vault({ stage: 'locked', verified: false }))
  assert.ok(locked.includes('data-stage="locked"'))
  assert.ok(locked.includes('data-verified="false"'))
  assert.ok(locked.includes('Uzamčeno'))
  assert.ok(locked.includes('Neověřená'))

  const active = letter(vault({ stage: 'active', verified: true }))
  assert.ok(active.includes('data-stage="active"'))
  assert.ok(active.includes('data-verified="true"'))
  assert.ok(active.includes('Aktivní'))
  assert.ok(active.includes('Ověřená'))

  const spent = letter(vault({ stage: 'spent', verified: true }))
  assert.ok(spent.includes('data-stage="spent"'))
  assert.ok(spent.includes('Vybráno'))
})

test('parseKit: přijme přesně tvarovaný balíček bez změn a vrátí nový objekt', () => {
  const kit = validKit()
  const parsed = parseKit(JSON.stringify(kit, null, 2))

  assert.deepEqual(parsed, kit)
  assert.notEqual(parsed, kit)
  assert.deepEqual(Object.keys(parsed), [
    'format',
    'network',
    'id',
    'fundingId',
    'activationId',
    'activationHex',
    'policy',
    'fingerprint',
  ])
})

test('parseKit: hlídá délky, sudost a hex formát jednotlivých polí', () => {
  const base = validKit()
  const minKit = { ...base, policy: 'a'.repeat(100), activationHex: '0'.repeat(100) }
  assert.equal(parseKit(JSON.stringify(minKit)).policy.length, 100)
  assert.equal(parseKit(JSON.stringify(minKit)).activationHex.length, 100)

  const maxKit = { ...base, policy: 'b'.repeat(16000), activationHex: 'f'.repeat(5000) }
  assert.equal(parseKit(JSON.stringify(maxKit)).policy.length, 16000)
  assert.equal(parseKit(JSON.stringify(maxKit)).activationHex.length, 5000)

  const badKits = [
    { ...base, policy: 'a'.repeat(98) },
    { ...base, policy: 'a'.repeat(16002) },
    { ...base, policy: 'a'.repeat(101) },
    { ...base, policy: 'A'.repeat(100) },
    { ...base, policy: 'g'.repeat(100) },
    { ...base, activationHex: 'a'.repeat(98) },
    { ...base, activationHex: 'a'.repeat(5002) },
    { ...base, activationHex: 'a'.repeat(101) },
    { ...base, activationHex: 'AB'.repeat(100) },
    { ...base, id: 'a'.repeat(63) },
    { ...base, id: 'A'.repeat(32) },
    { ...base, fundingId: 'z'.repeat(64) },
    { ...base, activationId: '1'.repeat(65) },
    { ...base, fingerprint: 'A'.repeat(64) },
    { ...base, format: 'bastion-v2' },
    { ...base, network: 'mainnet' },
  ]

  for (const item of badKits) {
    assertCzechError(() => parseKit(JSON.stringify(item)))
  }
})

test('parseKit: odmítne HTML, cizí i podvodná pole, chybný tvar a špatné typy', () => {
  assertCzechError(() => parseKit('<!DOCTYPE html><html><body>ahoj</body></html>'))
  assertCzechError(() => parseKit('<script>alert(1)</script>'))
  assertCzechError(() => parseKit(''))
  assertCzechError(() => parseKit(null))
  assertCzechError(() => parseKit(42))

  const base = validKit()
  assertCzechError(() => parseKit(JSON.stringify([base])))
  assertCzechError(() => parseKit(JSON.stringify(null)))
  assertCzechError(() => parseKit(JSON.stringify({ ...base, name: '<b>Jana</b>' })))
  assertCzechError(() => parseKit(JSON.stringify({ ...base, person: 'Jana' })))
  assertCzechError(() => parseKit(JSON.stringify({ ...base, format: '<b>bastion-v1</b>' })))
  assertCzechError(() => parseKit(JSON.stringify({ ...base, id: {} })))

  const missing = { ...base }
  delete missing.policy
  assertCzechError(() => parseKit(JSON.stringify(missing)))

  const protoAttack = JSON.stringify(base).replace('{', '{"__proto__":{"polluted":true},')
  assertCzechError(() => parseKit(protoAttack))
})

test('checklist: vrátí přesně tři položky se stavem a správnými typy', () => {
  const items = checklist(vault({ stage: 'locked', verified: false }))

  assert.equal(items.length, 3)
  for (const item of items) {
    assert.deepEqual(Object.keys(item).sort(), ['detail', 'done', 'title'])
    assert.equal(typeof item.title, 'string')
    assert.ok(item.title.length > 3)
    assert.equal(typeof item.detail, 'string')
    assert.ok(item.detail.length > 10)
    assert.equal(typeof item.done, 'boolean')
    assert.ok(!item.title.includes('\u2014'))
    assert.ok(!item.detail.includes('\u2014'))
  }

  assert.equal(items[0].done, true)
  assert.equal(items[1].done, false)
  assert.equal(items[2].done, false)
  assert.match(items[2].title, /čeká/i)
})

test('checklist: reaguje na ověření zálohy i na stav sejfu', () => {
  const unverified = checklist(vault({ verified: false }))
  const verified = checklist(vault({ verified: true }))
  assert.equal(unverified[1].done, false)
  assert.equal(verified[1].done, true)
  assert.notEqual(unverified[1].detail, verified[1].detail)

  const active = checklist(vault({ stage: 'active' }))
  assert.equal(active[2].done, true)
  assert.match(active[2].title, /potvrzená/i)

  const spent = checklist(vault({ stage: 'spent' }))
  assert.equal(spent[2].done, true)
  assert.match(spent[2].title, /výběr/i)
})

test('checklist: nepropíše neznámé hodnoty ani HTML a je stabilní', () => {
  const v = vault({ fingerprint: '<img src=x>', name: '<script>', fundingId: 'x' })
  const first = checklist(v)
  const second = checklist(v)
  const text = first.map((item) => item.title + ' ' + item.detail).join(' ')

  assert.deepEqual(first, second)
  assert.ok(!text.includes('<'))
  assert.ok(!text.includes('>'))
  assert.equal(first[0].done, false)
  assert.ok(text.includes('neuvedený otisk'))
})
