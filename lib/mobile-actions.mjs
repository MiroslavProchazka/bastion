import { ensure } from './access.mjs'
import { InputError } from './lab.mjs'
const changed = 'Stav se změnil. Obnov přehled a zkus to znovu.'
const missed = (v) => v?.stage === 'locked' && v.due && v.time >= v.due
export function mobileActions(lab, auth, push, requests = new Map()) {
  const connected = (id) => auth.active('contact', id)[0]
  function request(v) {
    const r = requests.get(v.id)
    return r &&
      r.until > Date.now() &&
      r.rev === lab.data.revision &&
      r.contact === connected(v.id)?.uid &&
      r.owner === auth.active('owner', null)[0]?.uid
      ? r
      : null
  }
  function view(user, state) {
    const owner = user.role === 'owner'
    const vaults = state.vaults
      .filter((v) => owner || v.id === user.vault)
      .map((v) => {
        const r = request(v)
        const extra = { joint: r ? { until: r.until, ...(!owner ? { ref: r.ref } : {}) } : null }
        if (owner) return { ...v, ...extra, paired: !!connected(v.id), invited: auth.waiting(v.id) }
        const { id, name, stage, balance, fee, sats, base, routes, time, unavailable, route, withdrawalId } =
          v
        return {
          id,
          name,
          stage,
          balance,
          fee,
          sats,
          base,
          routes,
          time,
          unavailable,
          route,
          withdrawalId,
          ...extra,
        }
      })
    return {
      ...state,
      vaults,
      view: user.view,
      validFor: user.validFor,
      access: user.role,
      notifications: owner && push.registered(user.uid),
      pushKey: owner ? push.publicKey : null,
    }
  }
  async function handle(user, route, q) {
    const owner = user.role === 'owner'
    if (route === 'state') return view(user, await lab.view())
    if (route === 'subscribe' || route === 'unsubscribe') {
      ensure(owner && push.publicKey)
      try {
        if (route === 'subscribe') push.subscribe(user.uid, q.subscription)
        else push.unsubscribe(user.uid, q.endpoint)
      } catch (e) {
        const known = [
          'Neplatný nebo nepodporovaný odběr oznámení.',
          'Neplatný veřejný klíč odběru.',
          'Pro jeden účet lze zapnout až čtyři zařízení.',
          'Na tomto zařízení nejdřív vypni předchozí odběr.',
          'Změnu odběru se nepodařilo uložit.',
        ]
        throw new InputError(
          known.includes(e?.message) ? e.message : 'Odběr se nepodařilo uložit. Zkontroluj podporu oznámení.',
        )
      }
      return { ok: true }
    }
    const exportMatch = route.match(/^(kit|proof|plan)\/([a-f0-9]{32})$/)
    if (exportMatch) {
      ensure(owner)
      return lab.export(exportMatch[2], exportMatch[1])
    }
    const before = await lab.view()
    ensure(q.revision === before.revision, 409, changed)
    const v = before.vaults.find((x) => x.id === q.id)
    if (route === 'invite' || route === 'disconnect') {
      ensure(owner && v)
      if (route === 'invite') ensure(!v.unavailable && v.stage !== 'spent')
      if (route === 'disconnect') {
        auth.revoke(v.id)
        requests.delete(v.id)
        return { ok: true }
      }
      return auth.invite(v.id)
    }
    ensure(route === 'action' && typeof q.action === 'string')
    const { action, day } = q
    if (!owner)
      ensure(v && v.id === user.vault && ['activate', 'withdraw', 'reject', 'refresh'].includes(action))
    if (action === 'withdraw' && day === 7) {
      ensure(
        v && !v.unavailable && v.routes.includes(7) && connected(v.id),
        409,
        'Pro společný výběr nejdřív připoj kontakt.',
      )
      if (owner) {
        requests.set(v.id, {
          until: Date.now() + 600000,
          rev: before.revision,
          contact: connected(v.id).uid,
          owner: user.uid,
          ref: crypto.randomUUID(),
        })
        return { ...view(user, before), id: v.id }
      }
      const r = request(v)
      ensure(r && q.ref === r.ref, 409, changed)
      // Žádost se maže až po úspěšném provedení, aby ji výpadek uzlu neznehodnotil.
    } else if (action === 'reject') {
      ensure(v && request(v) && (owner || q.ref === request(v).ref))
      requests.delete(v.id)
      return { ...view(user, before), id: v.id }
    } else if (action === 'withdraw') ensure(day === (owner ? 30 : 365))
    else if (action === 'activate') {
      ensure(v)
      q = {
        action,
        id: v.id,
        revision: q.revision,
        role: user.role,
        kit: owner ? undefined : lab.export(v.id, 'kit'),
      }
    } else
      ensure(
        action === 'refresh' ||
          (owner && ['create', 'recover', 'verify', 'beat', 'miss', 'expire', 'advance'].includes(action)),
        'Neznámá volba.',
      )
    const id = await lab.act(q)
    const after = await lab.view()
    if (action === 'withdraw') {
      requests.delete(id)
      auth.cancel(id)
    }
    if (
      owner &&
      ['miss', 'expire', 'advance'].includes(action) &&
      after.vaults.some((w) => {
        const old = before.vaults.find((x) => x.id === w.id)
        return (
          old &&
          !old.unavailable &&
          !w.unavailable &&
          old.stage === 'locked' &&
          ((!missed(old) && missed(w)) || w.stage === 'active')
        )
      }) &&
      push.registered(user.uid)
    ) {
      void Promise.resolve()
        .then(() => push.notify(user.uid))
        .catch(() => console.warn('Oznámení se nepodařilo doručit službě.'))
    }
    return { ...view(user, after), id }
  }
  return { handle, reset: () => requests.clear() }
}
