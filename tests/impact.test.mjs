import test from 'node:test'
import assert from 'node:assert/strict'
import { previewImpact } from '../public/impact.js'

const DAY = 86400
const WEEK = 604800
const NOW = 1_700_000_000

function units(days) {
  return Math.ceil((days * DAY) / 512) * 512
}

function locked(id, name, due, extra = {}) {
  return { id, name, stage: 'locked', due, ...extra }
}

function active(id, name, base, extra = {}) {
  return { id, name, stage: 'active', due: null, base, ...extra }
}

function spent(id, name, extra = {}) {
  return { id, name, stage: 'spent', due: null, ...extra }
}

function byId(rows) {
  return Object.fromEntries(rows.map((row) => [row.id, row]))
}

test('miss: cíl je due fokusu a řádky obsahují jen ostatní sejfy', () => {
  const state = {
    time: NOW,
    vaults: [
      locked('focus', 'Fokus', NOW + 1000),
      locked('a', 'Chata', NOW + 500),
      active('b', 'Byt', NOW),
      spent('c', 'Dřevník'),
    ],
  }

  const result = previewImpact(state, 'focus', 'miss')

  assert.equal(result.target, NOW + 1000)
  assert.deepEqual(
    result.rows.map((row) => row.id),
    ['a'],
  )
  assert.equal(result.rows[0].name, 'Chata')
  assert.equal(result.rows[0].kind, 'reminder')
  assert.deepEqual(Object.keys(result.rows[0]).sort(), ['id', 'kind', 'name', 'text'])
})

test('expire: cíl je due + 604800 a rozhoduje interval (state.time, target]', () => {
  const due = NOW + 10_000
  const target = due + WEEK
  const state = {
    time: NOW,
    vaults: [
      locked('focus', 'Fokus', due),
      locked('auto-edge', 'Na hraně', due),
      locked('auto-before', 'Dřív', due - 2000),
      locked('reminder-edge', 'Připomínka na cíli', target),
      locked('reminder-only', 'Jen připomínka', target - 100),
      locked('outside', 'Daleko', target + 1),
      spent('done', 'Hotovo'),
      active('active-late', 'Pozdní', target),
    ],
  }

  const result = previewImpact(state, 'focus', 'expire')
  const rows = byId(result.rows)

  assert.equal(result.target, target)
  assert.equal(result.rows.length, 4)
  assert.equal(rows['auto-edge'].kind, 'activation')
  assert.equal(rows['auto-before'].kind, 'activation')
  assert.equal(rows['reminder-edge'].kind, 'reminder')
  assert.equal(rows['reminder-only'].kind, 'reminder')
  assert.equal(rows.outside, undefined)
  assert.equal(rows.done, undefined)
  assert.equal(rows['active-late'], undefined)
})

test('hranice: levý kraj intervalu je otevřený, pravý uzavřený', () => {
  const due = NOW + 5000
  const target = due + WEEK
  const state = {
    time: NOW,
    vaults: [
      locked('focus', 'Fokus', due),
      locked('due-now', 'Připomínka teď', NOW),
      locked('auto-after-past-due', 'Automatická po termínu', NOW - 10),
      locked('past', 'Dávno', NOW - WEEK - 10),
      locked('due-target', 'Připomínka na cíli', target),
      active('unlock-now', 'Milník teď', NOW - units(7)),
      active('unlock-just-after', 'Milník za rohem', NOW - units(30) + 1),
      active('unlock-target', 'Milník na cíli', target - units(30)),
      active('unlock-after', 'Milník po cíli', target - units(30) + 1),
      active('unlock-before', 'Milník před', NOW - units(365)),
    ],
  }

  const result = previewImpact(state, 'focus', 'expire')
  const rows = byId(result.rows)

  assert.equal(result.target, target)
  assert.deepEqual(
    result.rows.map((row) => row.id),
    ['due-now', 'auto-after-past-due', 'due-target', 'unlock-just-after', 'unlock-target'],
  )
  assert.equal(rows['due-now'].kind, 'activation')
  assert.equal(rows['auto-after-past-due'].kind, 'activation')
  assert.equal(rows['due-target'].kind, 'reminder')
  assert.equal(rows['unlock-just-after'].kind, 'unlock')
  assert.match(rows['unlock-just-after'].text, /30 dní/)
  assert.doesNotMatch(rows['unlock-just-after'].text, /7 dní/)
  assert.equal(rows['unlock-target'].kind, 'unlock')
  assert.match(rows['unlock-target'].text, /30 dní/)
})

test('jump: přesné cíle po 7, 30 a 365 dnech podle jednotek BIP 68', () => {
  const state = {
    time: NOW,
    vaults: [active('focus', 'Fokus', NOW)],
  }

  const cases = [
    [7, 1182],
    [30, 5063],
    [365, 61594],
  ]

  for (const [day, count] of cases) {
    const result = previewImpact(state, 'focus', 'jump', day)
    assert.equal(result.target, NOW + count * 512)
    assert.deepEqual(result.rows, [])
  }

  assert.equal(previewImpact(state, 'focus', 'jump', 7).target, NOW + 605184)
  assert.equal(previewImpact(state, 'focus', 'jump', 30).target, NOW + 2592256)
  assert.equal(previewImpact(state, 'focus', 'jump', 365).target, NOW + 31536128)
})

test('jump 365: více milníků aktivního sejfu je jeden řádek s nejkratším a nejdelším', () => {
  const state = {
    time: NOW,
    vaults: [active('focus', 'Fokus', NOW), active('multi', 'Více milníků', NOW)],
  }

  const result = previewImpact(state, 'focus', 'jump', 365)
  const rows = result.rows.filter((row) => row.id === 'multi')

  assert.equal(result.target, NOW + units(365))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].kind, 'unlock')
  assert.match(rows[0].text, /nejkratší/i)
  assert.match(rows[0].text, /7 dní/)
  assert.match(rows[0].text, /společný podpis/)
  assert.match(rows[0].text, /nejdelší/)
  assert.match(rows[0].text, /365 dní/)
  assert.match(rows[0].text, /kontakt sám/)
})

test('locked: automatická aktivace má přednost před připomínkou a zůstane jeden řádek', () => {
  const target = NOW + 2 * WEEK
  const state = {
    time: NOW,
    vaults: [locked('focus', 'Fokus', target), locked('both', 'Oboje', NOW + 1000)],
  }

  const result = previewImpact(state, 'focus', 'miss')

  assert.equal(result.target, target)
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0].id, 'both')
  assert.equal(result.rows[0].kind, 'activation')
})

test('disabled: locked s due null se nezmění a fokus bez due nemá platný cíl', () => {
  const state = {
    time: NOW,
    vaults: [
      locked('focus', 'Fokus', NOW + 5000),
      locked('off', 'Vypnutá kontrola', null),
      active('active', 'Aktivní', NOW),
      spent('spent', 'Vybraný'),
    ],
  }

  assert.deepEqual(previewImpact(state, 'focus', 'miss').rows, [])

  const disabledFocus = {
    time: NOW,
    vaults: [locked('focus', 'Fokus', null)],
  }
  assert.throws(() => previewImpact(disabledFocus, 'focus', 'miss'))
  assert.throws(() => previewImpact(disabledFocus, 'focus', 'expire'))
})

test('unavailable: sejf má kind unknown bez ohledu na stav a lhůty', () => {
  const state = {
    time: NOW,
    vaults: [
      locked('focus', 'Fokus', NOW + 5000),
      locked('u1', 'Nedostupný uzamčený', null, { unavailable: true }),
      active('u2', 'Nedostupný aktivní', NOW, { unavailable: true }),
      spent('u3', 'Nedostupný vybraný', { unavailable: true }),
      locked('ok', 'Dostupný', null),
    ],
  }

  const result = previewImpact(state, 'focus', 'expire')

  assert.deepEqual(
    result.rows.map((row) => row.id),
    ['u1', 'u2', 'u3'],
  )
  for (const row of result.rows) {
    assert.equal(row.kind, 'unknown')
    assert.match(row.text, /nedostupn/i)
  }
})

test('neplatný cíl: chybějící fokus, akce, den, base, due nebo cíl v minulosti', () => {
  const ok = {
    time: NOW,
    vaults: [locked('focus', 'Fokus', NOW + 1000), active('a', 'A', NOW)],
  }

  assert.throws(() => previewImpact(null, 'focus', 'miss'))
  assert.throws(() => previewImpact({ time: 1.5, vaults: [] }, 'focus', 'miss'))
  assert.throws(() => previewImpact({ time: NOW, vaults: null }, 'focus', 'miss'))
  assert.throws(() => previewImpact(ok, 'missing', 'miss'), /sejf/i)
  assert.throws(() => previewImpact(ok, 'focus', 'explode'), /akce/i)
  assert.throws(() => previewImpact(ok, 'focus', 'jump', 8), /7, 30 nebo 365/)
  assert.throws(() => previewImpact(ok, 'focus', 'jump', 0))
  assert.throws(() => previewImpact(ok, 'focus', 'jump', 31))
  assert.throws(() => previewImpact(ok, 'focus', 'jump', '7'))
  assert.throws(() => previewImpact(ok, 'focus', 'jump', 7), /cíl/i)
  assert.throws(() => previewImpact({ time: NOW, vaults: [active('focus', 'F', null)] }, 'focus', 'jump', 7))
  assert.throws(() => previewImpact({ time: NOW, vaults: [locked('focus', 'F', NOW)] }, 'focus', 'miss'))
  assert.throws(() => previewImpact({ time: NOW, vaults: [locked('focus', 'F', NOW - 1)] }, 'focus', 'miss'))
  assert.throws(() =>
    previewImpact({ time: NOW, vaults: [locked('focus', 'F', NOW - WEEK)] }, 'focus', 'expire'),
  )
  assert.throws(() =>
    previewImpact({ time: NOW, vaults: [locked('focus', 'F', NOW + 10.5)] }, 'focus', 'miss'),
  )
  assert.throws(() =>
    previewImpact({ time: NOW, vaults: [active('focus', 'F', NOW - units(7))] }, 'focus', 'jump', 7),
  )
})

test('nemutuje vstup a texty jsou čistý český text bez HTML a em pomlčky', () => {
  const state = {
    time: NOW,
    vaults: [
      locked('focus', 'Fokus', NOW + 2 * WEEK),
      active('active', 'Aktivní sejf', NOW),
      locked('locked', 'Uzamčený sejf', NOW + 100),
      spent('spent', 'Vybraný sejf'),
      locked('unknown', '<b>Nedostupný</b>', null, { unavailable: true }),
    ],
  }
  const snapshot = JSON.parse(JSON.stringify(state))
  Object.freeze(state)
  for (const vault of state.vaults) Object.freeze(vault)

  const result = previewImpact(state, 'focus', 'miss')

  assert.deepEqual(state, snapshot)
  assert.deepEqual(
    result.rows.map((row) => row.kind),
    ['unlock', 'activation', 'unknown'],
  )
  assert.equal(result.rows[2].name, '<b>Nedostupný</b>')
  for (const row of result.rows) {
    assert.equal(typeof row.text, 'string')
    assert.ok(row.text.length > 0)
    assert.ok(!row.text.includes('<'))
    assert.ok(!row.text.includes('>'))
    assert.ok(!row.text.includes('\u2014'))
    assert.match(row.text, /[áčďéěíňóřšťúůýž]/i)
  }
})
