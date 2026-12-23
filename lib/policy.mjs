import * as btc from '@scure/btc-signer'
import { createHash, randomBytes } from 'node:crypto'
export const hex = (b) => Buffer.from(b).toString('hex')
export const bytes = (s) => Uint8Array.from(Buffer.from(s, 'hex'))
export const pub = (k) => hex(btc.utils.pubSchnorr(k))
export const key = () => btc.utils.randomPrivateKeyBytes()
export const digest = (s) => createHash('sha256').update(s).digest('hex')
export const reg = { ...btc.TEST_NETWORK, bech32: 'bcrt' }
export const fee = 500
export const days = [7, 30, 365]
export const delay = (d) => Math.ceil((d * 86400) / 512) * 512
export const sequence = (d) => 0x400000 + delay(d) / 512
export const payment = (pk) => btc.p2tr(bytes(pk), undefined, reg)
export const id = () => randomBytes(16).toString('hex')
const script = (ops) => ({ script: btc.Script.encode(ops) })
const both = (a, b) => [bytes(a), 'CHECKSIGVERIFY', bytes(b), 'CHECKSIG']
export function contracts({ owner, contact, service }) {
  for (const k of [owner, contact, service])
    if (typeof k !== 'string' || !/^[a-f0-9]{64}$/.test(k)) throw Error('Neplatný veřejný klíč role.')
  if (new Set([owner, contact, service]).size !== 3) throw Error('Klíče rolí musí být různé.')
  const initial = script(both(owner, service))
  const branches = days.map((d) =>
    script([
      sequence(d),
      'CHECKSEQUENCEVERIFY',
      'DROP',
      ...(d === 7 ? both(owner, contact) : [bytes(d === 30 ? owner : contact), 'CHECKSIG']),
    ]),
  )
  const tree = [branches[0], [branches[1], branches[2]]]
  const deposit = btc.p2tr(undefined, [initial], reg, true)
  const activated = btc.p2tr(undefined, tree, reg, true)
  return { deposit, activated, initial, branches }
}
export function plan(pk) {
  const { deposit, activated, initial, branches } = contracts(pk)
  return {
    version: 1,
    keys: pk,
    internalKey: hex(deposit.tapInternalKey),
    deposit: hex(deposit.script),
    activated: hex(activated.script),
    initial: hex(initial.script),
    tree: [hex(branches[0].script), branches.slice(1).map((l) => hex(l.script))],
    rules: days.map((d) => ({
      days: d,
      seconds: delay(d),
      sequence: sequence(d),
      roles: d === 7 ? ['owner', 'contact'] : [d === 30 ? 'owner' : 'contact'],
    })),
  }
}
export function testPlan(pk) {
  return {
    network: 'testnet4',
    purpose: 'Policy review only. No funding or signing. Do not send coins.',
    ...plan(pk),
  }
}
export function createTx({ txid, index = 0, value, from, leaf, seq = 0xfffffffd, to, keys, change }) {
  const tx = new btc.Transaction({ version: 2, allowUnknownInputs: true })
  const input = {
    txid,
    index,
    sequence: seq,
    witnessUtxo: { script: from.script, amount: BigInt(value) },
    tapInternalKey: from.tapInternalKey,
  }
  if (leaf) {
    input.tapMerkleRoot = from.tapMerkleRoot
    input.tapLeafScript = from.tapLeafScript.filter(([, b]) => hex(b.slice(0, -1)) === hex(leaf.script))
    if (input.tapLeafScript.length !== 1) throw Error('Neznámý list politiky.')
  }
  tx.addInput(input)
  tx.addOutput({ script: to.script, amount: BigInt(value - fee - (change?.amount || 0)) })
  if (change) tx.addOutput({ script: change.to.script, amount: BigInt(change.amount) })
  const request = Buffer.from(tx.toPSBT()).toString('base64')
  for (const k of keys) tx.signIdx(k, 0)
  const psbt = Buffer.from(tx.toPSBT()).toString('base64')
  tx.finalize()
  return { txid: tx.id, raw: tx.hex, request, psbt }
}
export function prepare({ coin, miner, owner, contact, service, sats }) {
  const pk = { owner: pub(owner), contact: pub(contact), service: pub(service) }
  const { deposit, activated, initial } = contracts(pk)
  const funding = createTx({
    ...coin,
    from: payment(pub(miner)),
    to: deposit,
    keys: [miner],
    change: { amount: coin.value - sats - fee, to: payment(pub(miner)) },
  })
  const activation = createTx({
    txid: funding.txid,
    value: sats,
    from: deposit,
    leaf: initial,
    to: activated,
    keys: [owner, service],
  })
  return { pk, funding, activation }
}
export function spending(v, d, keys, seq = sequence(d)) {
  const { activated, branches } = contracts(v.pk)
  if (!days.includes(d)) throw Error('Neplatná cesta.')
  return createTx({
    txid: v.activation.txid,
    value: v.sats - fee,
    from: activated,
    leaf: branches[days.indexOf(d)],
    seq,
    to: payment(d === 365 ? v.pk.contact : v.pk.owner),
    keys,
  })
}
export function kit(v) {
  const summary = {
    format: 'bastion-v1',
    network: 'regtest',
    id: v.id,
    fundingId: v.funding.txid,
    activationId: v.activation.txid,
    activationHex: v.activation.raw,
    policy: Buffer.from(JSON.stringify({ ...plan(v.pk), sats: v.sats, fee })).toString('hex'),
  }
  return { ...summary, fingerprint: digest(JSON.stringify(summary)) }
}
export function verifyPackage(v, proposed) {
  const expected = kit(v)
  if (
    !proposed ||
    Object.keys(proposed).length !== Object.keys(expected).length ||
    Object.keys(expected).some((k) => proposed[k] !== expected[k])
  )
    throw Error('Balíček neodpovídá tomuto sejfu.')
  return expected
}
