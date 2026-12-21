import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { parseKit } from '../public/recovery.js'
const home = mkdtempSync(tmpdir() + '/bastion-webtest-')
const port = 18787,
  root = 'http://127.0.0.1:' + port
const headers = { 'Content-Type': 'application/json', 'X-Bastion': 'regtest', Origin: root }
async function boot() {
  const server = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, BASTION_HOME: home, BASTION_PORT: port },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  for (let i = 0; i < 80; i++) {
    await delay(100)
    if (server.exitCode !== null) throw Error('Nelze spustit aplikaci pro test.')
    if (server.stdout.readableLength)
      return async () => {
        const done = once(server, 'exit')
        server.kill('SIGTERM')
        await done
      }
  }
  server.kill('SIGTERM')
  throw Error('Start trvá příliš dlouho.')
}
const state = async () => await (await fetch(root + '/api/state')).json()
const act = (body, h = headers) =>
  fetch(root + '/api/action', { method: 'POST', headers: h, body: JSON.stringify(body) })
test('Lokální API, dvě karty, restart procesu a ověření dat v uzlu', async () => {
  let stop = await boot()
  try {
    const fresh = await state()
    assert.equal(fresh.network, 'regtest')
    assert.deepEqual(fresh.vaults, [])
    const q = {
      revision: 0,
      action: 'create',
      sats: 100000000,
      name: 'Rodinná rezerva',
      person: 'Jan',
      interval: 30,
    }
    assert.equal((await act(q, { ...headers, Origin: 'https://example.org' })).status, 403)
    assert.equal((await act({ ...q, sats: 1 })).status, 409)
    const results = await Promise.all([act(q), act(q)])
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
    const loaded = await state()
    assert.equal(loaded.vaults.length, 1)
    const id = loaded.vaults[0].id
    const get = async (name) => (await fetch(root + '/api/' + name + '/' + id, { headers })).json()
    const kit = parseKit(JSON.stringify(await get('kit')))
    assert.equal((await get('plan')).network, 'testnet4')
    assert.equal((await get('proof')).funding.txid, kit.fundingId)
    assert.equal((await act({ action: 'verify', id, revision: loaded.revision, kit })).status, 200)
    await stop()
    stop = await boot()
    assert.equal((await state()).vaults[0].verified, true)
    const change = async (action, options = {}) => {
      const revision = (await state()).revision
      const response = await act({ action, id, revision, ...options })
      assert.equal(response.status, 200)
      return (await response.json()).vaults[0]
    }
    assert.equal((await change('activate', { role: 'contact', kit })).stage, 'active')
    const after = await change('advance', { day: 30 })
    assert.deepEqual(after.routes, [7, 30])
    const paid = await change('withdraw', { day: 30 })
    assert.equal(paid.stage, 'spent')
    assert.equal(paid.balance, 0)
    assert.equal(paid.route, 30)
    assert.equal((await get('proof')).withdrawal.txid, paid.withdrawalId)
    const again = await state()
    assert.deepEqual(again, await state())
  } finally {
    await stop()
  }
})
