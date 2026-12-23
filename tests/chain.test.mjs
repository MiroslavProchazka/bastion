import { previewImpact } from '../public/impact.js'
import { parseKit } from '../public/recovery.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { nodeStart } from '../lib/core.mjs'
import { Lab } from '../lib/lab.mjs'
import {
  delay,
  sequence,
  fee,
  spending,
  kit,
  verifyPackage,
  days,
  contracts,
  createTx,
  payment,
} from '../lib/policy.mjs'
import { Transaction } from '@scure/btc-signer'
const opts = { name: 'Zkouška', person: 'Anna', interval: 90, sats: 2200000 }
const dir = mkdtempSync(tmpdir() + '/bastion-utxo-')
const port = 28753
test('Core, Taproot, PSBT a obnova', async (t) => {
  let n = await nodeStart(dir, port),
    lab = new Lab(n, dir)
  const act = (v, action, q = {}) => lab.act({ id: v.id, action, revision: lab.data.revision, ...q })
  try {
    await t.test('Krátký skok o 13 s i následující sekundu', async () => {
      const before = (await n.info()).mediantime
      for (const step of [13, 14]) {
        await n.jump(before + step)
        assert.equal((await n.info()).mediantime, before + step)
      }
    })
    for (const path of [7, 30, 365]) {
      await t.test('Transakce pro ' + path + ' dní', async () => {
        const v = await lab.create({ ...opts, interval: 0 })
        const backup = parseKit(JSON.stringify(kit(v)))
        assert.throws(() => verifyPackage(v, { ...backup, activationHex: '00' }))
        assert.throws(() => verifyPackage(v, { ...backup, network: 'testnet4' }))
        assert.equal(lab.export(v.id, 'plan').network, 'testnet4')
        assert.equal((await n.check(v.activation)).allowed, true)
        assert.equal(
          Transaction.fromPSBT(Buffer.from(v.activation.psbt, 'base64'), {
            allowUnknownInputs: true,
          }).getInput(0).tapScriptSig.length,
          2,
        )
        assert.equal((await n.rpc('decodepsbt', v.activation.psbt)).tx.txid, v.activation.txid)
        const owner = lab.signingKey(v, 'owner'),
          contact = lab.signingKey(v, 'contact')
        const { deposit, initial } = contracts(v.pk)
        assert.throws(
          () =>
            createTx({
              txid: v.funding.txid,
              value: v.sats,
              from: deposit,
              leaf: initial,
              to: payment(v.pk.owner),
              keys: [owner],
            }),
          /empty witness/,
        )
        assert.throws(() =>
          createTx({
            txid: v.funding.txid,
            value: v.sats,
            from: deposit,
            leaf: initial,
            to: payment(v.pk.owner),
            keys: [contact],
          }),
        )
        await assert.rejects(act(v, 'miss'))
        await assert.rejects(act(v, 'activate', { role: 'contact' }))
        await act(v, 'verify', { kit: backup })
        if (path === 365) {
          await n.stop()
          n = await nodeStart(dir, port)
          lab = new Lab(n, dir)
          assert.equal(lab.find(v.id).verified, true)
          await n.rpc('sendrawtransaction', backup.activationHex)
          await n.mine()
          await lab.sync()
          Object.assign(v, lab.find(v.id))
        } else await act(v, 'activate', { role: path === 7 ? 'contact' : 'owner', kit: backup })
        const txs = days.map((d) => spending(v, d, d === 7 ? [owner, contact] : [d === 30 ? owner : contact]))
        for (const d of days) {
          await n.jump(v.base + delay(d) - 1)
          const tx = txs[days.indexOf(d)]
          assert.equal((await n.check(tx))['reject-reason'], 'non-BIP68-final')
          await assert.rejects(act(v, 'withdraw', { day: d }))
          await n.jump(v.base + delay(d))
          for (const [i, raw] of txs.entries()) assert.equal((await n.check(raw)).allowed, days[i] <= d)
          const tooShort = spending(
            v,
            d,
            d === 7 ? [owner, contact] : [d === 30 ? owner : contact],
            sequence(d) - 1,
          )
          assert.equal((await n.check(tooShort)).allowed, false)
          if (d === 7) {
            for (const k of [owner, contact])
              assert.equal((await n.check(spending(v, 7, [k]))).allowed, false)
          }
          if (d === path) break
        }
        await act(v, 'withdraw', { day: path })
        assert.equal((await n.check(txs[0])).allowed, false)
        const view = (await lab.view()).vaults.find((x) => x.id === v.id)
        assert.equal(view.stage, 'spent')
        assert.equal(view.balance, 0)
        const paid = await n.rpc('gettxout', view.withdrawalId, 0)
        assert.equal(Math.round(paid.value * 1e8), opts.sats - fee * 2)
        await assert.rejects(act(v, 'withdraw', { day: path }))
      })
    }
    await t.test('Heartbeat, závod požadavků, přenos času mezi sejfy', async () => {
      const v = await lab.create(opts)
      const other = await lab.create({ ...opts, interval: 0 })
      const rev = lab.data.revision
      await act(v, 'miss')
      assert.equal(v.stage, 'locked')
      await act(v, 'beat')
      await assert.rejects(act(v, 'expire'))
      await assert.rejects(lab.act({ action: 'create', ...opts, revision: rev }))
      await act(v, 'miss')
      await act(v, 'expire')
      assert.equal(v.stage, 'active')
      assert.equal(other.stage, 'locked')
      const third = await lab.create({ ...opts, name: 'Druhý plán', interval: 30 })
      const impact = previewImpact(await lab.view(), v.id, 'jump', 365)
      assert.deepEqual(
        impact.rows.map((r) => [r.id, r.kind]),
        [[third.id, 'activation']],
      )
      await act(v, 'advance', { day: 365 })
      const after = await lab.view()
      assert.ok(after.time >= impact.target)
      assert.deepEqual(after.vaults.find((x) => x.id === third.id).routes, [7, 30])
      assert.equal(other.stage, 'locked')
      assert.deepEqual((await lab.view()).vaults.find((x) => x.id === v.id).routes, [7, 30, 365])
      await act(v, 'withdraw', { day: 7 })
      assert.equal(v.stage, 'spent')
    })
    await t.test('Neověřitelný výstup blokuje jen svůj sejf', async () => {
      const broken = await lab.create({ ...opts, interval: 0 })
      const good = await lab.create({ ...opts, interval: 0 })
      const stored = broken.sats
      try {
        broken.sats++
        const state = await lab.view()
        assert.equal(state.vaults.find((x) => x.id === broken.id).unavailable, true)
        await assert.rejects(act(broken, 'activate', { role: 'owner' }), /nelze ověřit/)
        await act(good, 'activate', { role: 'owner' })
        assert.equal(good.stage, 'active')
        assert.equal(broken.stage, 'locked')
      } finally {
        broken.sats = stored
        lab.save()
      }
    })
  } finally {
    await n.stop()
  }
})
test('Ztráta indexu, obnova jen s kontaktem, celá částka a poškozený balíček', async () => {
  const root = mkdtempSync(tmpdir() + '/bastion-restore-')
  const n = await nodeStart(root, port)
  try {
    const lab = new Lab(n, root)
    const v = await lab.create(opts)
    const backup = kit(v)
    const { renameSync } = await import('node:fs')
    renameSync(lab.path, lab.path + '.saved')
    renameSync(lab.store + '/' + v.id + '.owner', lab.store + '/' + v.id + '.owner.saved')
    const recovered = new Lab(n, root)
    const call = (action, args = {}) =>
      recovered.act({ action, id: v.id, revision: recovered.data.revision, ...args })
    await assert.rejects(call('recover', { kit: { ...backup, id: '../' } }))
    await assert.rejects(call('recover', { kit: { ...backup, activationHex: '00'.repeat(150) } }))
    await call('recover', { kit: backup })
    assert.equal(recovered.find(v.id).stage, 'locked')
    await call('activate', { role: 'contact', kit: backup })
    renameSync(lab.path, lab.path + '.active')
    const active = new Lab(n, root)
    await active.act({ action: 'recover', revision: 0, kit: backup })
    assert.equal(active.find(v.id).stage, 'active')
    await active.act({ action: 'advance', revision: active.data.revision, id: v.id, day: 365 })
    await assert.rejects(
      active.act({ action: 'withdraw', revision: active.data.revision, id: v.id, day: 30 }),
      /vlastníka/,
    )
    await active.act({ action: 'withdraw', revision: active.data.revision, id: v.id, day: 365 })
    assert.equal(active.find(v.id).stage, 'spent')
  } finally {
    await n.stop()
  }
})

test('Obnova rozpozná aktivaci v mempoolu a nepřebírá ověření', async () => {
  const root = mkdtempSync(tmpdir() + '/bastion-mempool-')
  const n = await nodeStart(root, port)
  try {
    const lab = new Lab(n, root)
    const v = await lab.create(opts)
    const backup = kit(v)
    assert.equal(await n.rpc('sendrawtransaction', backup.activationHex), backup.activationId)
    const mempool = await n.txInfo(v.activation)
    assert.ok(!mempool.confirmations)
    assert.equal(mempool.hex, backup.activationHex)
    const { renameSync } = await import('node:fs')
    renameSync(lab.path, lab.path + '.saved')
    renameSync(lab.store + '/' + v.id + '.owner', lab.store + '/' + v.id + '.owner.saved')
    const recovered = new Lab(n, root)
    await recovered.act({ action: 'recover', revision: 0, kit: backup })
    const restored = recovered.find(v.id)
    assert.equal(restored.stage, 'active')
    assert.equal(restored.verified, false)
  } finally {
    await n.stop()
  }
})
