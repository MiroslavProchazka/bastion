const mobile = document.body.classList.contains('mobile')
import { previewImpact } from './impact.js'
import { letter, checklist, parseKit } from './recovery.js'
import { art } from './art.js'
const $ = (s) => document.querySelector(s),
  main = $('#main'),
  modal = $('#modal')
const esc = (x) =>
  String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const icon = (k) => `<svg class="icon" aria-hidden="true"><use href="/icons.svg#${k}"/></svg>`
const b = (a, t, i = '', cls = 'btn') =>
  `<button data-a="${a}" class="${cls}">${i ? icon(i) : ''}${t}</button>`
const go = (a, t) => b(a, t + icon('arrow-right'), '', 'btn white')
const fmt = (n) => n.toLocaleString('cs-CZ')
const btc = (n) => (n / 1e8).toFixed(8).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',')
const sats = (n) => fmt(n) + ' sat'
const amount = (n) =>
  `<span class="amount ${btc(n).length > 8 ? 'long' : ''}">${btc(n)} <small>BTC</small></span>`
const date = (t) =>
  new Date(t * 1000).toLocaleDateString('cs-CZ', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/Prague',
  })
const row = (a, t, p, i) =>
  b(a, `<div><b>${t}</b><small>${p}</small></div>${icon('chevron-right')}`, i, 'row')
const tabs = [
  ['home', 'Sejfy', 'vault'],
  ['restore', 'Obnova', 'shield-check'],
  ['log', 'Aktivita', 'history'],
  ['guide', 'Průvodce', 'book-open'],
]
const routes = [7, 30, 365],
  who = { 7: 'Oba společně', 30: 'Vlastník sám', 365: 'Kontakt sám' }
const remaining = (seconds) => {
  const mins = Math.ceil(seconds / 60),
    days = Math.floor(mins / 1440),
    hours = Math.floor((mins % 1440) / 60)
  return [
    days ? days + (days === 1 ? ' den' : days < 5 ? ' dny' : ' dní') : '',
    hours ? hours + ' h' : '',
    mins % 60 && !days ? (mins % 60) + ' min' : '',
  ]
    .filter(Boolean)
    .join(' ')
}
const contactLine = () =>
  `<button data-a="contact" class="contactLine"><img src="/contact.jpg" alt=""><b>${esc(v.person)}</b>${icon('chevron-right')}</button>`
const status = { locked: 'Zamčeno', spent: 'Vybráno', active: 'Aktivováno' }
let pendingKit,
  invite = null,
  jointTimer = null
let state,
  v,
  page = 'home',
  savedKit,
  draft,
  loading = false,
  timer,
  hide = false,
  role = 'owner'
const toast = (t) => {
  clearTimeout(timer)
  $('#toast').textContent = t
  timer = setTimeout(() => ($('#toast').textContent = ''), 4000)
}
function box(title, html, over = 'Bastion · Regtest') {
  modal.innerHTML = `<div class="topline"><span class="kicker">${over}</span><button aria-label="Zavřít" data-a="close" class="circle">${icon('x')}</button></div><h2 id="boxTitle" tabindex="-1">${title}</h2>${html}<p class="err" role="alert"></p>`
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
  modal.querySelector('h2')?.focus({ preventScroll: true })
}
function error(e) {
  if (modal.open) $('#modal .err').textContent = e.message
  else toast(e.message)
}
function inviteBox(checked = false) {
  box(
    'Připojit kontakt',
    `<p>Na druhém telefonu otevři přes Tailscale stejnou adresu aplikace a vyber Mám párovací kód.</p><code>${esc(location.origin)}</code><div class="digits">${invite.code.match(/.{4}/g).join(' ')}</div><p>Platí do ${new Date(invite.until).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague' })}. Kód ukaž jen vybranému člověku. Umožňuje ovládat tento sejf jako kontakt.</p>${checked ? '<p class="notice">Telefon ještě nepotvrdil. Kód zůstává zobrazený.</p>' : ''}${b('checkInvite', 'Zkontrolovat spojení', 'refresh-cw', 'btn white')}${b('unpair', 'Zrušit přístup', '', 'quiet')}`,
  )
}
async function api(url, body) {
  const res = await fetch('/api/' + url, {
    headers: {
      ...(mobile ? { 'X-View': window.bastionView } : {}),
      'X-Bastion': 'regtest',
      'Content-Type': 'application/json',
    },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw Error(
      mobile
        ? 'Zkontroluj připojení k Macu a Tailscale.'
        : 'Místní aplikace je nedostupná. Zkontroluj, zda běží.',
    )
  })
  if (mobile && res.status === 401) {
    sessionStorage.setItem('notice', 'expired')
    location.replace('/')
    throw Error('Přístup vypršel.')
  }
  const data = await res.json()
  const left = Number(res.headers.get('X-Bastion-Valid-For'))
  if (mobile && left > 0) window.bastionExtend?.(left)
  if (mobile && data.access === 'contact') {
    location.replace('/')
    throw Error('Přístup se změnil.')
  }
  if (!res.ok) throw Error(data.error || 'Požadavek se nepodařil.')
  return data
}
function select(uid) {
  v = state.vaults.find((x) => x.id === uid) || state.vaults[0]
  if (v) sessionStorage.setItem('current', v.id)
  if (savedKit?.id !== v?.id) savedKit = null
}
function show(where = 'home') {
  modal.close()
  page = where
  render()
  window.scrollTo({ top: 0, behavior: 'instant' })
}
async function mutate(action, extra = {}, msg = '', dest = 'home') {
  if (loading) return
  loading = true
  document.body.classList.add('busy')
  modal.setAttribute('aria-busy', 'true')
  main.setAttribute('aria-busy', 'true')
  try {
    state = await api('action', { action, id: v?.id, revision: state.revision, ...extra })
    select(state.id)
    if (action === 'verify' || action === 'recover') savedKit = extra.kit
    if (action === 'create') {
      role = 'owner'
      hide = false
      draft = null
    }
    show(dest)
    if (msg) toast(msg)
  } catch (e) {
    if (e.message.includes('Stav se změnil')) {
      modal.close()
      await init()
      toast('Přehled aktualizován. Zkontroluj stav a akci zopakuj.')
      return
    }
    if (
      action === 'refresh' ||
      e.message.includes('nedostupná') ||
      e.message.includes('Ověření přes Bitcoin') ||
      e.message.includes('Příkaz nelze ověřit')
    )
      return offline(e)
    error(e)
  } finally {
    loading = false
    document.body.classList.remove('busy')
    modal.removeAttribute('aria-busy')
    main.removeAttribute('aria-busy')
  }
}
function offline(e) {
  modal.close()
  v = null
  state = null
  $('#status').classList.add('offline')
  main.innerHTML = `<section class="inner"><h1>Spojení <em>přerušeno.</em></h1><p>${esc(e.message)}</p>${go('retry', 'Zkusit znovu')}</section>`
}
async function init() {
  try {
    state = await api('state')
    select(sessionStorage.getItem('current'))
    $('#status').classList.remove('offline')
    render()
  } catch (e) {
    offline(e)
  }
}
function landing() {
  return `<section class="hero"><div class="intro"><span class="eyebrow">${icon('shield-check')} Bitcoinový sejf pro dědictví</span>
 <h1>Tvůj bitcoin.<br><em>Tvoji blízcí.</em></h1>
 <p>Vyber člověka, kterému věříš. Vyzkoušej si, jak se k bitcoinu dostane, i když tu jednou nebudeš.</p>
 <div class="actions">${go('new', 'Vytvořit sejf')}${b('guide', 'Jak to funguje', 'circle-play', 'btn soft')}</div>
 <small class="fine">${icon('flask-conical')} Zkušební mince bez hodnoty · Izolovaná síť</small>
 </div>${art(null, esc)}</section>
 <div class="sectiontitle"><h2>Po aktivaci sejfu</h2>${b('rules', 'Pravidla', 'info', 'quiet')}</div>${timeline()}`
}
function timeline() {
  return `<div class="timeline">${routes
    .map((d, i) => {
      const open = v?.routes?.includes(d)
      return b(
        'rule-' + d,
        `<span class="milestone">${icon(['users-round', 'key-round', 'user-round'][i])}<span>${d} dní</span>${icon(open ? 'check' : 'chevron-right')}</span><strong>${who[d]}</strong>
 <small>${open ? 'Výběr je dostupný' : v?.stage === 'active' ? 'Přístup od ' + date(v.base + Math.ceil((d * 86400) / 512) * 512) : ['S tvým podpisem i podpisem kontaktu', 'Stačí podpis vlastníka', 'Stačí podpis kontaktu'][i]}</small>`,
        '',
        'tile t' + i + (open ? ' open' : ''),
      )
    })
    .join('')}</div>`
}
function selector() {
  return `<div class="sectiontitle selector">${b('list', esc(v.name) + icon('chevron-down'), 'vault', 'selectorBtn')}${b('new', 'Nový sejf', 'plus', 'btn small')}</div>`
}
function tracker() {
  const step = v.routes.length
  return `<div class="tracker" aria-label="Průběh aktivace">${[0, ...routes].map((x, i) => `<div class="${step >= i ? 'done' : ''}"><span></span>${x ? x + '. den' : 'Start'}</div>`).join('')}</div>`
}
function home() {
  if (!v) return landing()
  if (v.unavailable) return selector() + unavailable()
  const locked = v.stage === 'locked',
    spent = v.stage === 'spent',
    miss = v.due && v.time >= v.due

  const quick = (a, i, t) => b(a, `<span>${icon(i)}</span>${t}`, '', 'quick')
  const top = `<button class="eye" data-a="hide" aria-label="${hide ? 'Zobrazit' : 'Skrýt'} zůstatek">${icon(hide ? 'eye-off' : 'eye')}</button>`
  const sub = spent
    ? 'Výběr potvrdil Bitcoin Core.'
    : locked
      ? 'Aktivace čeká na odeslání.'
      : v.routes.length
        ? 'Odemčeno'
        : 'První výběr bude možný po 7 dnech.'
  return (
    selector() +
    `<h1 class="sr-only">${esc(v.name)} · ${status[v.stage]}</h1>` +
    `<section class="balance ${v.stage}"><div class="summary">
 <div class="statusline"><div class="chip">${icon(locked ? 'lock' : spent ? 'check' : 'timer')}${status[v.stage]}${!locked && !spent && v.time - v.base >= 86400 ? ' · ' + Math.floor((v.time - v.base) / 86400) + '. den' : ''}</div>${contactLine()}</div>
 <div class="money">${hide ? '<span class="amount">••••••</span>' : amount(v.balance)}${top}</div>
 <div class="caption">${hide ? 'Zůstatek skrytý' : sats(v.balance)} · ${locked ? 'Testovací vklad' : spent ? 'Sejf je prázdný' : 'Po odečtení poplatku za aktivaci'}</div>
 <div class="quickset">
 ${locked ? quick('activate', 'play', 'Aktivovat') : spent ? quick('new', 'plus', 'Nový sejf') : quick('withdraw', 'arrow-up-right', 'Vybrat')}
 ${quick('restore', 'shield-check', 'Obnova')}${quick('proof', 'scan-line', 'Důkaz')}
 </div></div>${art(v, esc)}</section>
 ${mobile && v.joint ? `<section class="panel joint"><h2>Čeká na souhlas kontaktu</h2><p>Společný výběr čeká do ${new Date(v.joint.until).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague' })}. Změna kteréhokoli sejfu žádost zruší. Kontakt uvidí žádost v aplikaci do deseti sekund.</p><div class="actions">${b('refresh', 'Ověřit stav', 'refresh-cw', 'btn small')}${b('cancelJoint', 'Zrušit žádost', '', 'quiet')}</div></section>` : ''}
 <div class="panels">
 ${
   locked
     ? `<section class="panel"><div class="heading">${icon('activity')}Kontrola aktivity</div>
 <h2>${!v.due ? 'Vypnuto' : miss ? 'Čekám na tebe' : 'Další kontrola za ' + remaining(v.due - v.time)}</h2>
 <p>${!v.due ? 'Aktivaci můžeš spustit ty nebo kontakt.' : miss ? 'Do automatické aktivace zbývá ' + remaining(v.due + 604800 - v.time) + '.' : 'Potvrď aktivitu, nebo vyzkoušej, co se stane bez odpovědi.'}</p>
 <div class="actions">${v.due ? b('beat', 'Jsem tady', 'check', 'btn small') + b(miss ? 'expire' : 'miss', miss ? 'Nechat vypršet' : 'Vynechat kontrolu', '', 'quiet') : b('rules', 'Pravidla', 'info', 'quiet')}</div></section>`
     : `<section class="panel"><div class="heading">${icon(spent ? 'circle-check' : 'timer')}${spent ? 'Potvrzeno' : 'Čas od aktivace'}</div><h2>${spent ? 'Vybráno ' + (hide ? '••••' : sats(v.sats - 2 * v.fee)) : v.next ? 'Další milník za ' + remaining(v.nextTime - v.time) : 'Všechny cesty jsou otevřené'}</h2>
 <p>${sub}${spent ? ' ' + who[v.route] : v.routes.length ? ' · ' + v.routes.map((d) => who[d]).join(' · ') : ''}</p>${spent ? '' : tracker()}<div class="actions">
 ${spent ? go('proof', 'Zobrazit transakci') : (v.next ? go('jump-' + v.next, 'Přejít na ' + v.next + '. den') : '') + (v.routes.length ? b('withdraw', 'Vybrat', 'arrow-up-right') : '')}</div></section>`
 }
 <section class="panel">${
   spent
     ? `<div class="heading">${icon('file-check-2')}Dokončeno</div>
 <h2>Sejf je uzavřený</h2><p>Výstup byl utracen. Záloha už nemůže znovu spustit aktivaci ani výběr.</p><div class="actions">${b('log', 'Historie sejfu', 'history', 'btn small')}${b('new', 'Nový sejf', 'plus', 'quiet')}</div>`
     : `<div class="heading">${icon('shield-check')}Obnova</div><h2>${v.verified ? 'Balíček ověřen' : 'Ověř si zálohu'}</h2>
 <p>${v.verified ? 'Ověřený soubor odpovídá aktuálnímu sejfu.' : locked ? 'Zkontroluj si, že má tvůj kontakt vše potřebné ke spuštění aktivace.' : 'Aktivace proběhla. Ověř, že má kontakt správný balíček pro případ ztráty přehledu.'}</p>
 <div class="actions">${b('restore', v.verified ? 'Zobrazit zálohu' : 'Připravit balíček', 'file-lock-2', 'btn small')}${b('letter', 'Dopis pro kontakt', '', 'quiet')}</div>`
 }</section></div>
 ${spent ? '' : `<div class="sectiontitle"><h2>${locked ? 'Po aktivaci sejfu' : 'Kdo může vybrat?'}</h2>${b('rules', 'Pravidla', 'info', 'quiet')}</div>${timeline()}`}
 <div class="sectiontitle"><h2>Poslední aktivita</h2>${b('log', 'Zobrazit vše', 'arrow-up-right', 'quiet')}</div>${history(2)}`
  )
}
function history(n = Infinity) {
  return `<section class="list">${v.events
    .slice(0, n)
    .map(
      (e) =>
        `<div class="row">${icon({ funding: 'arrow-down-left', activation: 'timer', withdrawal: 'arrow-up-right' }[e.type] || 'activity')}<div><b>${esc(e.note)}</b><small>${date(e.time)} · čas sítě</small></div>${e.type ? b('proof', 'TXID', 'scan-line', 'quiet') : ''}</div>`,
    )
    .join('')}</section>`
}
function unavailable() {
  return `<h2>Stav se nepodařilo ověřit.</h2><p>Dokud uzel nepotvrdí výstup, akce pro tento sejf jsou uzamčené.</p>${b('refresh', 'Načíst znovu', 'refresh-cw')}`
}
function restore() {
  if (v.stage === 'spent')
    return `<section class="inner"><h1>Sejf je <em>uzavřený.</em></h1><p>Výběr už proběhl. Dřívější balíček tento sejf znovu neotevře. Můžeš si prohlédnout výběr nebo načíst balíček ztraceného sejfu.</p><input hidden type="file" id="file" accept=".json,application/json"><div class="actions">${go('proof', 'Zobrazit výběr')}${b('upload', 'Jiný balíček', 'file-check-2')}</div></section>`

  const ready = savedKit?.id === v.id
  return `<div class="sectiontitle"><h1>Obnova <em>sejfu.</em></h1></div>
 ${mobile ? b('contact', v.paired ? 'Správa kontaktu' : 'Připojit kontakt', 'users-round', 'btn small') : ''}<div class="switch">${b('as-owner', 'Vlastník', 'user-round', role === 'owner' ? 'sel' : '')}${b('as-contact', 'Kontakt', 'users-round', role === 'contact' ? 'sel' : '')}</div>
 <div class="columns"><div>
 <p class="lede">${role === 'owner' ? 'Ulož balíček a dopis odděleně. Kdo má balíček, může spustit odpočet. K výběru ale potřebuje i správný klíč.' : 'Ověř soubor od vlastníka proti tomuto sejfu. Samotné načtení nespustí odpočet. Testovací klíče jsou uložené na tomto Macu.'}</p>
 <div class="list">${role === 'owner' ? row('kit', 'Stáhnout balíček', 'Veřejná pravidla a podepsaná aktivace · JSON', 'download') + row('letter', 'Dopis pro kontakt', 'Otevři stažený dopis a vytiskni ho · HTML', 'mail') : ''}
 ${row('upload', 'Načíst a ověřit balíček', mobile ? 'Soubor se ověří na tvém Macu' : 'Soubor zůstane na tomto počítači', 'file-check-2')}</div>
 <input hidden type="file" id="file" accept=".json,application/json">
 ${!mobile && ready && v.stage === 'locked' ? go('activate', 'Aktivovat z balíčku') : v.stage === 'active' ? go('home', 'Přejít k výběru') : ''}
 </div><aside class="panel"><div class="heading">${icon('shield-check')}Kontrola obnovy</div>
 ${checklist(v)
   .map(
     (x, i) =>
       `<div class="check ${x.done ? 'ok' : ''}">${icon(x.done ? 'circle-check' : 'circle')}${i === 1 && !x.done ? 'Ověření souboru čeká' : esc(x.title)}</div>`,
   )
   .join('')}
 <p>Otisk balíčku</p><code>${v.fingerprint}</code>${b('proof', 'Porovnat identifikátory', 'scan-line', 'quiet')}
 </aside></div>`
}
function guide() {
  return `<section class="inner"><span class="eyebrow">${icon('book-open')}Průvodce</span><h1>Jak to <em>funguje?</em></h1>
 <p class="lede">${mobile ? 'Připoj kontakt přes jeho jméno v přehledu.' : 'Zkus si roli vlastníka i člověka, kterému důvěřuješ.'} Používáš skutečné bitcoinové transakce na soukromé testovací síti.</p>
 <div class="list">
 ${row('new', '01   Vytvoř sejf', 'Testovací vklad se uzamkne dvěma podpisy.', 'vault')}
 ${row('restore', '02   Připrav kontakt', 'Ulož a ověř balíček. Dopis neobsahuje klíče.', 'mail')}
 ${row('rules', '03   Spusť odpočet', 'Aktivuj sejf ručně, nebo vynech kontrolu.', 'timer')}
 ${row('status', '04   Ověř výsledek', 'Bitcoin Core zkontroluje každý výběr.', 'scan-line')}</div>
 <p>${mobile ? 'Kontakt musí schválit společný výběr ze svého účtu.' : 'Všechny role v této laboratoři ovládáš na jednom počítači.'} Nic se neposílá skutečným kontaktům. Aplikace neslouží k úschově peněz.</p></section>`
}
function render() {
  $('#nav').innerHTML = tabs.map(([a, t, i]) => b(a, t, i, page === a ? 'selected' : '')).join('')
  $('#status').innerHTML = `<i></i>Regtest ${icon('chevron-down')}`
  $('nav .selected')?.setAttribute('aria-current', 'page')
  main.innerHTML =
    page === 'home'
      ? home()
      : page === 'guide'
        ? guide()
        : !v && page === 'restore'
          ? `<section class="inner"><h1>Obnova <em>sejfu.</em></h1><p>Pokud se ztratil přehled, načti balíček pro tento Mac. Potřebuješ původní řetězec a místní testovací klíč kontaktu. Když začínáš poprvé, vytvoř si nový sejf.</p><input hidden type="file" id="file" accept=".json,application/json"><div class="actions">${go('upload', 'Načíst balíček')}${b('new', 'Nový sejf', 'plus')}</div></section>`
          : !v
            ? `<section class="inner"><h1>Nejdřív založ <em>sejf.</em></h1><p>Obnova a přehled transakcí patří ke konkrétnímu sejfu na tomto počítači.</p>${go('new', 'Vytvořit sejf')}</section>`
            : selector() +
              (v.unavailable
                ? unavailable()
                : page === 'restore'
                  ? restore()
                  : `<section class="inner"><h1>Aktivita <em>sejfu.</em></h1>${history()}${b('proof', 'Ověřit transakce', 'scan-line')}</section>`)
  watchJoint()
}
function watchJoint() {
  clearInterval(jointTimer)
  jointTimer = null
  if (!mobile || !v?.joint || v.unavailable) return
  jointTimer = setInterval(async () => {
    if (document.hidden || modal.open || loading) return
    try {
      const fresh = await api('state')
      if (!fresh) return
      const w = fresh.vaults.find((x) => x.id === v.id)
      if (!w || !w.joint || w.stage !== v.stage) {
        state = fresh
        select(w?.id)
        render()
      }
    } catch {}
  }, 5000)
}

function setup(edit = false) {
  if (!edit) {
    let name = 'Rodinný sejf',
      i = 1
    while (state.vaults.some((w) => w.name === name)) name = 'Rodinný sejf ' + ++i
    draft = { name, person: 'Anna', sats: 42000000, interval: 90 }
  }
  box(
    'Nový sejf',
    `<p>Pro zkoušku použij přezdívku. Žádné skutečné peníze ani kontakty nepotřebuješ.</p>
 <form id="setup">
 <label>Název sejfu<input name="name" required maxlength="26" value="${esc(draft.name)}"></label>
 <label>Důvěryhodný kontakt<input name="person" required maxlength="18" value="${esc(draft.person)}"></label>
 <label>Testovací vklad v satoshi<input name="sats" required inputmode="numeric" maxlength="12" value="${fmt(draft.sats)}"></label>
 <small id="convert">${btc(draft.sats)} BTC</small>
 <label>Kontrola aktivity<select name="interval">${[30, 90, 180, 0].map((d) => `<option value="${d}" ${d === draft.interval ? 'selected' : ''}>${d ? 'Každých ' + d + ' dní' : 'Vypnout'}</option>`).join('')}</select></label>
 <button class="btn white">Zkontrolovat pravidla ${icon('arrow-right')}</button></form>`,
    '01 / 02   ·   Nastavení',
  )
}
const detail = (t, p) => `<div class="detail"><span>${t}</span><b>${p}</b></div>`
const txLine = (label, id) => `<div class="tx"><small>${label}</small><code>${id}</code></div>`
modal.addEventListener('input', (e) => {
  if (e.target.name === 'sats') {
    const value = Number(e.target.value.replace(/\s/g, ''))
    $('#convert').textContent =
      Number.isSafeInteger(value) && value >= 10000 && value <= 1e8
        ? btc(value) + ' BTC'
        : 'Rozsah je 10 000 až 100 000 000 sat'
  }
})
modal.addEventListener('submit', (e) => {
  e.preventDefault()
  if (loading) return
  const f = new FormData(e.target)
  draft = {
    name: f.get('name').trim(),
    person: f.get('person').trim(),
    sats: Number(f.get('sats').replace(/\s/g, '')),
    interval: Number(f.get('interval')),
  }
  if (!/^\d+$/.test(f.get('sats').replace(/\s/g, '')) || draft.sats < 10000 || draft.sats > 1e8)
    return error(Error('Vyplň 10 000 až 100 000 000 celých satoshi.'))
  if (!draft.name || !draft.person) return error(Error('Vyplň název i kontakt.'))
  box(
    'Potvrď pravidla',
    `<p>${esc(draft.name)} · ${esc(draft.person)}</p>
 ${detail('Vklad', sats(draft.sats))}${detail('Aktivace a výběr', '2 × 500 sat')}${detail('K výběru', sats(draft.sats - 1000))}
 ${detail('Kontrola', draft.interval ? draft.interval + ' dní + 7 dní navíc' : 'Vypnutá')}
 <p>7 dní po aktivaci můžete vybírat společně, po 30 dnech ty a po 365 dnech i kontakt samostatně.</p>
 <p>Testovací vklad financuje lokální uzel včetně 500 sat za jeho vytvoření. Každý sejf má vlastní zálohu. ${mobile ? 'Kontakt připojíš po založení sejfu.' : 'Obě role ovládáš na tomto Macu.'}</p>
 ${go('create', 'Potvrdit a vložit')}${b('edit', 'Zpět k úpravám', '', 'quiet')}`,
    '02 / 02   ·   Regtest',
  )
})
function download(name, data, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type })),
    a = document.createElement('a')
  a.href = url
  a.download = 'Bastion-' + v.id.slice(0, 8) + '-' + name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
main.addEventListener('change', async (e) => {
  if (e.target.id !== 'file' || !e.target.files.length) return
  try {
    const file = e.target.files[0]
    e.target.value = ''
    if (file.size > 30000) throw Error('Zvol menší soubor JSON z Bastionu.')
    const kit = parseKit(await file.text())
    if (!state.vaults.some((w) => w.id === kit.id)) {
      pendingKit = kit
      return box(
        'Obnovit z balíčku?',
        `<p>Pokud na tomto Macu zůstal řetězec a testovací klíč kontaktu, lze doplnit ztracený záznam. Jména a nastavení kontrol se neobnoví. Nic se neodešle do sítě.</p>${txLine('Otisk k porovnání s dopisem', kit.fingerprint)}${go('recover', 'Ověřit a obnovit')}${b('close', 'Zrušit', '', 'quiet')}`,
      )
    }
    if (kit.id !== v?.id) throw Error('Balíček patří jinému sejfu. Přepni sejf nahoře.')
    await mutate('verify', { kit }, 'Soubor odpovídá sejfu.', 'restore')
  } catch (e) {
    error(e)
  }
})
const warnClock = 'Čas se posune pro všechny sejfy. Tento krok nejde vrátit.'
function proof() {
  box(
    'Důkaz v řetězci',
    `<p>Bitcoin Core zkontroloval částku i skript aktuálního výstupu.</p>
 ${detail('Počet potvrzení', v.confirmations)}${detail('Vklad', sats(v.sats))}${detail('Čistá částka po výběru', sats(v.sats - 2 * v.fee))}
 ${txLine('Vklad · TXID', v.fundingId)}${txLine('Aktivace · ' + (v.stage === 'locked' ? 'připravená' : 'potvrzená'), v.activationId)}
 ${v.withdrawalId ? txLine('Výběr · TXID', v.withdrawalId) : ''}
 ${txLine('Adresa aktuálního výstupu · regtest', v.address)}
 ${b('proofFile', 'Stáhnout transakce a PSBT', 'download')}
 <small>Obsahuje i podepsanou aktivaci. Soubor chraň před předčasným použitím.</small>
 ${b('plan', 'Návrh pravidel pro Testnet4', 'file-code-2', 'quiet')}
 <small>Jen veřejné skripty pro kontrolu. Aplikace se k Testnet4 nepřipojuje.</small>`,
  )
}
function rules() {
  box(
    'Kdy lze vybrat?',
    `<p>Čas začne běžet až potvrzením aktivace. První týden nevybere nikdo.</p>${routes.map((d) => detail('Po ' + d + ' dnech', who[d])).join('')}
 <p>Každá dřívější možnost zůstane otevřená. První potvrzený výběr utratí celý zůstatek.</p>
 <p>Bitcoin měří čas podle mediánu posledních 11 bloků, zaokrouhleně na 512 sekund. Datum je orientační.</p>
 ${b('close', 'Rozumím', 'check', 'btn white')}`,
  )
}
async function handle(a) {
  if (loading) return
  const [cmd, arg] = a.split('-')
  if (a === 'close') return modal.close()
  if (!state || a === 'retry') return init()
  if (tabs.some((t) => t[0] === a)) {
    if (a === 'restore') role = 'owner'
    return show(a)
  }
  if (a === 'status')
    return box(
      'Bitcoin Core',
      `<div class="chip">${icon('circle-check')} Regtest · připojeno</div>${detail('Výška bloku', fmt(state.blocks))}${detail('Čas sítě', date(state.time))}
 <p>Tento Mac provozuje izolovanou testovací síť. Bloky vznikají při akcích v aplikaci. Není připojena k internetu ani k síti se skutečnými penězi.</p>
 <p>Oba podpisy spravuje stejný počítač. Čas a kontrola aktivity se mění jen při testování.</p>${b('refresh', 'Ověřit stav', 'refresh-cw')}`,
    )
  if (a === 'refresh') return mutate('refresh', {}, 'Stav načten z uzlu.')
  if (a === 'upload') return $('#file').click()
  if (a === 'recover' && pendingKit)
    return mutate('recover', { kit: pendingKit }, 'Obnovený sejf je připraven.', 'restore')
  if (a === 'new' || a === 'edit') return setup(a === 'edit')
  if (a === 'create') return mutate('create', draft, 'Vklad potvrzen. Aktivace je připravena.')
  if (a === 'rules' || (cmd === 'rule' && !v)) return rules()
  if (!v) return
  if (a === 'list')
    return box(
      'Moje sejfy',
      `<div class="list">${state.vaults.map((w) => row('select-' + w.id, esc(w.name) + (state.vaults.some((x) => x.id !== w.id && x.name === w.name) ? ' · ' + esc(w.id.slice(0, 6)) : ''), w.unavailable ? 'Nedostupný' : (hide ? '••••' : sats(w.balance)) + ' · ' + status[w.stage], w.id === v.id ? 'circle-check' : 'vault')).join('')}</div>${b('new', 'Vytvořit sejf', 'plus', 'btn white')}`,
    )
  if (cmd === 'select') {
    select(arg)
    role = 'owner'
    return show(page)
  }
  if (a === 'hide') {
    hide = !hide
    return render()
  }
  if (a === 'as-owner' || a === 'as-contact') {
    role = arg
    return render()
  }
  if (mobile && a === 'contact') {
    return box(
      'Přístup kontaktu',
      `<h3>${esc(v.person)}</h3>
    <p>${v.paired ? 'Telefon je připojený. Kontakt vidí jen tento sejf.' : v.invited ? 'Kód je připravený. Při vytvoření nového starší přestane platit.' : 'Kontakt potřebuje přístup do stejné soukromé sítě. Otevře adresu aplikace a vytvoří si vlastní přístupový klíč.'}</p>
    <p>Kontakt může spustit odpočet, schválit společný výběr pro vlastníka a po roce vybrat sám. Klíče k bitcoinům zůstávají na Macu.</p>
    ${v.stage !== 'spent' && !v.paired ? go('invite', 'Vytvořit jednorázový kód') : ''}
    ${v.paired || v.invited ? b('unpair', v.paired ? 'Odpojit kontakt' : 'Zrušit pozvánku', '', 'btn') : ''}
    ${b('refresh', 'Ověřit stav', 'refresh-cw', 'quiet')}`,
    )
  }
  if (mobile && a === 'invite') {
    const { code, until } = await api('invite', { id: v.id, revision: state.revision })
    v.invited = true
    invite = { code, until, id: v.id }
    inviteBox()
    setTimeout(() => {
      if (modal.querySelector('.digits')) modal.close()
    }, 600000)
    return
  }
  if (mobile && a === 'checkInvite') {
    state = await api('state')
    select(invite?.id)
    const w = state.vaults.find((x) => x.id === invite?.id)
    if (w?.paired) {
      invite = null
      return box(
        'Kontakt připojen',
        `<p>${esc(w.person)} se připojil k sejfu ${esc(w.name)}.</p>${b('close', 'Hotovo', 'check', 'btn white')}`,
      )
    }
    if (!w?.invited || !invite) {
      invite = null
      return box(
        'Kód vypršel',
        `<p>Pozvánka už neplatí. Vytvoř nový kód v přístupu kontaktu.</p>${go('contact', 'Přístup kontaktu')}${b('close', 'Zavřít', '', 'quiet')}`,
      )
    }
    return inviteBox(true)
  }
  if (mobile && a === 'unpair')
    return box(
      'Zrušit přístup?',
      `<p>Telefon i kód přestanou fungovat. Tento krok nemění pravidla pro podpisy ani případné dříve stažené balíčky.</p>${go('disconnect', 'Odpojit přístup')}${b('close', 'Zpět', '', 'quiet')}`,
    )
  if (mobile && a === 'disconnect') {
    await api('disconnect', { id: v.id, revision: state.revision })
    return mutate('refresh', {}, 'Přístup odpojen.')
  }
  if (mobile && a === 'cancelJoint') return mutate('reject', {}, 'Žádost zrušena.')
  if (a === 'contact' && v.stage === 'spent') return proof()
  if (a === 'contact')
    return box(
      'Důvěryhodný kontakt',
      `<div class="recipient"><img src="/contact.jpg" alt=""><div><h3>${esc(v.person)}</h3><small>${esc(v.name)}</small></div></div><p>Kontakt může předložit podepsanou aktivaci. Po týdnu potřebuje k výběru i tvůj podpis. Po roce stačí jeho vlastní.</p>${txLine('Veřejný klíč kontaktu', v.contact)}${go('contactView', 'Přejít do role kontaktu')}${b('letter', 'Dopis pro kontakt', 'mail', 'quiet')}`,
    )
  if (a === 'contactView') {
    role = 'contact'
    return show('restore')
  }
  if (a === 'proof') return proof()
  if (a === 'letter') return download('dopis.html', letter(v), 'text/html;charset=utf-8')
  if (['proofFile', 'kit', 'plan'].includes(a)) {
    const type = a === 'proofFile' ? 'proof' : a
    const body = await api(type + '/' + v.id)
    return download(type + '.json', JSON.stringify(body, null, 2))
  }
  if (a === 'beat') return mutate('beat', {}, 'Aktivita potvrzena.')
  if (cmd === 'rule') {
    if (v.stage === 'locked') return rules()
    if (mobile && +arg === 365 && v.routes.includes(365))
      return box(
        'Po roce může vybrat ' + esc(v.person),
        `<p>Kontakt může od této chvíle vybrat celý zůstatek sám. Ty můžeš vybrat po 7 dnech se společným podpisem nebo po 30 dnech sám.</p><p>Kontakt má vlastní přístup jen k tomuto sejfu. Jeho přístup můžeš spravovat v přehledu sejfu.</p>${go('contact', 'Správa kontaktu')}${b('close', 'Zavřít', '', 'quiet')}`,
      )
    if (v.routes.includes(+arg)) return handle('withdraw')
    return handle('jump-' + arg)
  }
  if (a === 'miss' || a === 'expire' || cmd === 'jump') {
    const title =
      a === 'miss'
        ? 'Vynechat kontrolu?'
        : a === 'expire'
          ? 'Nechat lhůtu vypršet?'
          : 'Přejít na ' + arg + '. den?'
    const body =
      a === 'miss'
        ? 'Přeskočíš na termín kontroly. Pak máš ještě 7 dní na odpověď.'
        : a === 'expire'
          ? 'Služba odešle aktivaci. Po potvrzení ji už nezastavíš.'
          : 'Uzel vytvoří bloky do dalšího milníku. Bitcoin se sám nepřevede.'
    const impact = previewImpact(state, v.id, cmd, Number(arg))
    const affected = impact.rows
      .map((r) => `<div class="impact"><b>${esc(r.name)}</b><span>${esc(r.text)}</span></div>`)
      .join('')
    return box(
      title,
      `<p>${body}</p>${detail('Testovací datum', date(impact.target))}<div class="notice">${warnClock}</div>${affected}${go('time-' + (arg || a), 'Posunout čas')}${b('close', 'Zrušit', '', 'quiet')}`,
    )
  }
  if (cmd === 'time')
    return ['miss', 'expire'].includes(arg)
      ? mutate(arg, {}, arg === 'miss' ? 'Kontrola čeká na odpověď.' : 'Sejf byl aktivován.')
      : mutate('advance', { day: +arg }, 'Čas ověřen v Bitcoin Core.')
  if (a === 'activate') {
    const fromKit = !mobile && page === 'restore' && savedKit?.id === v.id
    return box(
      'Spustit odpočet?',
      `<p>${fromKit ? 'Použije se ověřená aktivace z balíčku.' : 'Odešleš předem podepsanou transakci.'} Prvních sedm dní nevybere nikdo. Potom se možnosti postupně otevřou.</p>
  ${detail('Poplatek za aktivaci', sats(v.fee))}${txLine('TXID aktivace', v.activationId)}
  <div class="notice">Po potvrzení už odpočet nejde zastavit. ${!v.verified ? 'Zálohu zatím nemáš ověřenou.' : ''}</div>
  ${go(fromKit ? 'start-contact' : 'start-owner', 'Aktivovat sejf')}${b('close', 'Zrušit', '', 'quiet')}`,
    )
  }
  if (cmd === 'start')
    return mutate(
      'activate',
      { role: arg, kit: arg === 'contact' ? savedKit : undefined },
      'Aktivace potvrzena v bloku.',
    )
  if (a === 'withdraw') {
    if (!v.routes.length)
      return box(
        'Zatím zamčeno',
        `<p>Společný výběr se otevře po sedmi dnech.</p>${go('jump-7', 'Přejít na 7. den')}`,
      )
    return box(
      'Zvol podpisy',
      `<p>Vyber, kdo podepíše výběr celého zůstatku. Každá možnost vede do určené testovací peněženky.</p><div class="list">${[
        ...v.routes.filter((d) => !mobile || d !== 365),
      ]
        .reverse()
        .map((d) =>
          row(
            'sign-' + d,
            who[d],
            d === 365 ? 'Pro kontakt · ' + esc(v.person) : 'Do peněženky vlastníka',
            d === 7 ? 'users-round' : 'key-round',
          ),
        )
        .join('')}</div>`,
    )
  }
  if (mobile && cmd === 'sign' && arg === '7') {
    if (!v.paired) return handle('contact')
    if (v.joint)
      return box(
        'Žádost už čeká',
        `<p>Kontakt musí potvrdit výběr. Obnov stav před dalším krokem.</p>${go('refresh', 'Ověřit stav')}`,
      )
    return box(
      'Požádat o souhlas?',
      `<p>Kontakt bude mít 10 minut na schválení. Po potvrzení přijde zůstatek do testovací peněženky vlastníka a sejf se uzavře.</p><h3>${sats(v.sats - 2 * v.fee)}</h3>${detail('Poplatek za aktivaci', sats(v.fee))}${detail('Poplatek za výběr', sats(v.fee))}${go('askJoint', 'Vytvořit žádost')}${b('close', 'Zrušit', '', 'quiet')}`,
    )
  }
  if (mobile && a === 'askJoint') return mutate('withdraw', { day: 7 }, 'Žádost je připravená pro kontakt.')
  if (cmd === 'sign')
    return box(
      'Potvrď výběr',
      `<div class="recipient"><img src="/${+arg === 365 ? 'contact' : 'you'}.jpg" alt=""><div><small>Příjemce</small><h3>${+arg === 365 ? esc(v.person) : 'Vlastník sejfu'}</h3></div></div><div class="payout">${sats(v.sats - 2 * v.fee)}</div>${detail('Podepíše', who[arg])}${detail('Poplatek za aktivaci', sats(v.fee))}${detail('Poplatek za výběr', sats(v.fee))}<p>Výběr ukončí tento sejf. Podpisy vytvoří místní testovací klíče.</p>${go('send-' + arg, 'Podepsat a vybrat')}${b('close', 'Zrušit', '', 'quiet')}`,
    )
  if (cmd === 'send') return mutate('withdraw', { day: +arg }, 'Výběr potvrdil Bitcoin Core.')
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]')?.dataset.a
  if (a) handle(a).catch(error)
})
modal.addEventListener('cancel', (e) => {
  if (loading) e.preventDefault()
})
init()
