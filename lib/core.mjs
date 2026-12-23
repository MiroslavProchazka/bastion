import { spawn } from 'node:child_process'
import { writeFileSync, renameSync, mkdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { payment, pub, hex } from './policy.mjs'
const binary =
  process.env.BASTION_CORE || fileURLToPath(new URL('../../core/bitcoin-32.1/bin/bitcoind', import.meta.url))
export async function nodeStart(dir, port) {
  if (!existsSync(binary)) throw Error('Chybí Bitcoin Core. Zkontroluj BASTION_CORE.')
  const data = join(dir, 'core')
  mkdirSync(data, { mode: 0o700, recursive: true })
  const clock = join(dir, 'clock')
  const epoch = existsSync(clock) ? Number(readFileSync(clock, 'utf8')) : Math.floor(Date.now() / 1000)
  if (!Number.isSafeInteger(epoch) || epoch < 1) throw Error('Chybí čas testovací sítě.')
  function persist(t) {
    writeFileSync(clock + '.tmp', String(t), { flush: true })
    renameSync(clock + '.tmp', clock)
  }
  const child = spawn(
    binary,
    [
      '-mocktime=' + epoch,
      '-regtest',
      '-server',
      '-networkactive=0',
      '-listen=0',
      '-connect=0',
      '-dnsseed=0',
      '-disablewallet',
      '-txindex=1',
      '-fallbackfee=0.00002',
      '-printtoconsole=0',
      '-rpcbind=127.0.0.1',
      '-rpcallowip=127.0.0.1',
      '-rpcport=' + port,
      '-datadir=' + data,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  )
  let failure = ''
  child.on('error', () => {
    failure = 'Nelze spustit bitcoind.'
  })
  child.stderr.on('data', (b) => {
    if (/Error:/i.test(b.toString())) failure = b.toString().split('\n')[0].slice(0, 200)
  })
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return
    await new Promise((resolve) => {
      const timer = setTimeout(() => child.kill('SIGKILL'), 15000)
      child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      child.kill('SIGTERM')
    })
  }
  const rpc = async (method, ...params) => {
    if (child.exitCode !== null || child.signalCode) throw Error('Bitcoin Core je vypnutý.')
    const cookie = readFileSync(join(data, 'regtest', '.cookie'))
    const res = await fetch('http://127.0.0.1:' + port + '/', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Basic ' + cookie.toString('base64'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(25000),
    })
    if (!res.ok) throw Error('Uzel neodpověděl.')
    const { result, error } = await res.json()
    if (error) throw Object.assign(Error(method + ': ' + error.message), { code: error.code })
    return result
  }
  try {
    let chain
    for (let i = 0; i < 120; i++) {
      await wait(100)
      if (failure || child.exitCode !== null) throw Error(failure || 'Uzel se zastavil.')
      try {
        chain = await rpc('getblockchaininfo')
        break
      } catch {}
    }
    if (chain?.chain !== 'regtest' || (await rpc('getnetworkinfo')).networkactive)
      throw Error('Vyžadován izolovaný regtest.')
    const start = epoch >= chain.time ? epoch : chain.time + 1
    if (start !== epoch) persist(start)
    await rpc('setmocktime', start)
    const mine = (n = 1) => rpc('generatetodescriptor', n, 'raw(51)')
    if (!chain.blocks) await mine(12)
    const info = () => rpc('getblockchaininfo')
    async function jump(target) {
      const current = await info()
      if (target <= current.mediantime) return
      persist(target)
      await rpc('setmocktime', target)
      for (let i = 0; i < 11 && (await info()).mediantime < target; i++) await mine()
      if ((await info()).mediantime !== target) throw Error('Medián bloku nedosáhl cíle.')
    }
    async function coin(miner) {
      const addr = payment(pub(miner))
      const pool = join(dir, 'pool.json')
      if (!existsSync(pool)) {
        const blocks = await rpc('generatetoaddress', 100, addr.address)
        await mine(100)
        writeFileSync(pool, JSON.stringify(blocks), { flag: 'wx', flush: true })
      }
      for (const block of JSON.parse(readFileSync(pool, 'utf8'))) {
        const tx = (await rpc('getblock', block, 2)).tx[0]
        const out = tx.vout.find((x) => x.scriptPubKey.hex === hex(addr.script))
        if (out && (await rpc('gettxout', tx.txid, out.n)))
          return { txid: tx.txid, index: out.n, value: Math.round(out.value * 1e8) }
      }
      throw Error('Chybí testovací výstup.')
    }
    const check = async (tx) => (await rpc('testmempoolaccept', [tx.raw]))[0]
    async function txInfo(tx) {
      try {
        return await rpc('getrawtransaction', tx.txid, true)
      } catch (e) {
        if (e.code === -5) return null
        throw e
      }
    }
    async function broadcast(tx) {
      let result = await txInfo(tx)
      if (!result) {
        const test = await check(tx)
        if (!test.allowed) throw Error('Core odmítl transakci: ' + test['reject-reason'])
        if ((await rpc('sendrawtransaction', tx.raw)) !== tx.txid) throw Error('Neshoda TXID.')
      }
      if (!result?.confirmations) await mine()
      result = await txInfo(tx)
      if (!result?.confirmations || result.hex !== tx.raw) throw Error('Potvrzení se nepodařilo ověřit.')
      const block = await rpc('getblockheader', result.blockhash)
      const prev = await rpc('getblockheader', block.previousblockhash)
      return { height: block.height, base: prev.mediantime, time: block.mediantime }
    }
    return { rpc, stop, info, jump, mine, coin, check, txInfo, broadcast }
  } catch (e) {
    await stop()
    throw e
  }
}
