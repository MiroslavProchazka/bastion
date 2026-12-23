import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir, networkInterfaces } from 'node:os'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'

const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((a) => (a.family === 'IPv4' || a.family === 4) && !a.internal)?.address

test('Režim domácí sítě přijme adresu počítače a odmítne cizí hlavičku', { skip: !lanAddress }, async () => {
  const home = mkdtempSync(tmpdir() + '/bastion-lantest-')
  const port = 18797
  const server = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, BASTION_HOME: home, BASTION_PORT: port, BASTION_LAN: '1' },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  let started = false
  for (let i = 0; i < 80; i++) {
    await delay(100)
    if (server.exitCode !== null) throw Error('Nelze spustit aplikaci pro test.')
    if (server.stdout.readableLength) {
      started = true
      break
    }
  }
  assert.ok(started)
  try {
    const local = await fetch(`http://127.0.0.1:${port}/api/state`)
    assert.equal(local.status, 200)
    const lan = await fetch(`http://${lanAddress}:${port}/api/state`)
    assert.equal(lan.status, 200)
    assert.equal((await lan.json()).network, 'regtest')
    const forged = await new Promise((resolve, reject) => {
      const req = request(
        { host: '127.0.0.1', port, path: '/api/state', headers: { Host: 'example.org:' + port } },
        (res) => {
          res.resume()
          resolve(res.statusCode)
        },
      )
      req.on('error', reject)
      req.end()
    })
    assert.equal(forged, 403)
    const action = await fetch(`http://${lanAddress}:${port}/api/action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bastion': 'regtest',
        Origin: `http://${lanAddress}:${port}`,
      },
      body: JSON.stringify({
        revision: 0,
        action: 'create',
        sats: 100000000,
        name: 'Síť',
        person: 'Jan',
        interval: 30,
      }),
    })
    assert.equal(action.status, 200)
    assert.equal((await action.json()).vaults.length, 1)
  } finally {
    const done = once(server, 'exit')
    server.kill('SIGTERM')
    await done
  }
})
