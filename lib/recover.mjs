import { parseKit } from '../public/recovery.js'
import { contracts, hex, fee, verifyPackage } from './policy.mjs'

// Obnova po ztrátě indexu. Čteme jen místní regtest. Žádné automatické odvysílání.
export async function reconstruct(lab, proposed) {
  const file = parseKit(JSON.stringify(proposed))
  if (lab.data.items.some((v) => v.id === file.id || v.funding.txid === file.fundingId))
    throw Error('Sejf už existuje.')
  const { keys: pk, sats } = JSON.parse(Buffer.from(file.policy, 'hex').toString('utf8'))
  if (
    !Number.isSafeInteger(sats) ||
    sats < 10000 ||
    sats > 1e8 ||
    !pk ||
    Object.keys(pk).length !== 3 ||
    !['owner', 'service', 'contact'].every(
      (role) => typeof pk[role] === 'string' && /^[a-f0-9]{64}$/.test(pk[role]),
    )
  )
    throw Error('Neplatná pravidla.')
  const v = {
    id: file.id,
    name: 'Obnovený sejf ' + file.id.slice(0, 4),
    person: 'Kontakt',
    pk,
    sats,
    interval: 0,
    verified: false,
    funding: { txid: file.fundingId },
    activation: { txid: file.activationId, raw: file.activationHex },
    events: [],
  }
  verifyPackage(v, file)
  // Otisk nestačí. Musí existovat odpovídající klíč kontaktu a potvrzený výstup na téže síti.
  const k = lab.signingKey(v, 'contact')
  k.fill(0)
  const core = lab.core
  const { deposit, activated } = contracts(pk)
  const funding = await core.txInfo(v.funding)
  const checkValue = (out, amount, expected) =>
    Math.round(out.value * 1e8) === amount && out.scriptPubKey.hex === hex(expected.script)
  if (!funding?.confirmations || !checkValue(funding.vout[0], sats, deposit)) throw Error('Chybí vklad.')
  v.funding.raw = funding.hex
  v.funding.height = (await core.rpc('getblockheader', funding.blockhash)).height
  const a = await core.rpc('decoderawtransaction', file.activationHex)
  if (
    a.txid !== file.activationId ||
    a.vin.length !== 1 ||
    a.vin[0].txid !== file.fundingId ||
    a.vin[0].vout !== 0 ||
    a.vout.length !== 1 ||
    !checkValue(a.vout[0], sats - fee, activated)
  )
    throw Error('Aktivace neodpovídá.')
  const active = await core.txInfo(v.activation)
  if (active) {
    if (active.hex !== file.activationHex) throw Error('Aktivace neodpovídá.')
    if (active.confirmations) {
      if (!(await core.rpc('gettxout', file.activationId, 0))) throw Error('Aktivace je utracena.')
      const block = await core.rpc('getblockheader', active.blockhash)
      v.activation.height = block.height
      v.base = (await core.rpc('getblockheader', block.previousblockhash)).mediantime
      v.stage = 'active'
    } else {
      // Aktivace je v mempoolu. Následný sync ji potvrdí existující bezpečnou cestou.
      v.stage = 'locked'
    }
  } else {
    if (!(await core.check(v.activation)).allowed) throw Error('Aktivace není platná.')
    v.stage = 'locked'
  }
  v.last = (await core.info()).mediantime
  v.events.push({ time: v.last, note: 'Sejf obnoven z balíčku. Automatická kontrola vypnutá.' })
  return v
}
