import { art } from './art.js'
import { enablePush, disablePush } from './push.js'
const $ = (s) => document.querySelector(s),
  main = $('#main'),
  modal = $('#modal')
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const icon = (k) => `<svg aria-hidden="true" class="icon"><use href="/icons.svg#${k}"/></svg>`
const button = (a, t, i = '', cls = 'btn white') =>
  `<button class="${cls}" data-m="${a}">${i ? icon(i) : ''}${t}</button>`
const money = (x) => x.toLocaleString('cs-CZ') + ' sat'
let account,
  installPrompt,
  running = false,
  away,
  expiry
const appmode = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone
if (appmode()) $('#install').hidden = true
if (navigator.serviceWorker)
  navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {
    $('#install').textContent = 'Instalace není dostupná'
  })
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installPrompt = e
})
addEventListener('appinstalled', () => {
  $('#install').hidden = true
  installPrompt = null
  modal.close()
})
function box(title, body) {
  modal.innerHTML = `<div class="topline"><span class="kicker">Bastion · Regtest</span><button aria-label="Zavřít" class="circle" data-m="close">${icon('x')}</button></div><h2 id="boxTitle">${title}</h2>${body}<p class="err" role="alert"></p>`
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
function error(msg) {
  const p = modal.open ? modal.querySelector('.err') : main.querySelector('.m-error')
  if (p) p.textContent = msg
  else box('Zkus to znovu', `<p>${esc(msg)}</p>`)
}
async function api(url, body) {
  const res = await fetch('/api/' + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(account?.view ? { 'X-View': account.view } : {}),
      'X-Bastion': 'regtest',
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw Error('Zkontroluj připojení k Macu a Tailscale.')
  })
  if (res.status === 401) {
    if (account) location.reload()
    return null
  }
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'Zkus to znovu.')
  return data
}
async function install() {
  if (installPrompt) {
    const p = installPrompt
    installPrompt = null
    await p.prompt()
    return
  }
  box(
    'Přidat na plochu',
    `<p><b>Android</b><br>Otevři Bastion v Chromu. V nabídce ⋮ zvol Přidat na plochu a Nainstalovat.</p><p><b>iPhone</b><br>V Safari vyber Sdílet a Přidat na plochu. Zapni volbu Otevřít jako webovou aplikaci, pokud ji telefon nabízí.</p><p>Pro práci se sejfem potřebuješ připojení k Macu.</p>${button('close', 'Rozumím')}`,
  )
}
$('#install').onclick = install
function gate() {
  main.innerHTML = `<section class="unlock">
 <div class="vaultMark">${art(null, esc)}</div>
 <div class="welcome"><h1>Tvůj bitcoin.<br><em>Tvoji blízcí.</em></h1>
 <p>Odemkni svůj sejf přístupovým klíčem telefonu.</p>
 ${button('login', 'Odemknout Bastion', 'key-round')}
 ${button('pair', 'Mám párovací kód', 'scan-line', 'btn soft')}
 <p class="m-error err" role="alert"></p>
 <button class="quiet" data-m="help">Jsem tu poprvé ${icon('chevron-right')}</button></div>
 </section>`
}
async function authenticate(code) {
  if (!window.PublicKeyCredential || !window.SimpleWebAuthnBrowser || !isSecureContext)
    throw Error('Otevři aplikaci v aktuálním prohlížeči přes zabezpečené připojení.')
  const { flow, options } = await api('options', code ? { code } : {})
  const auth = window.SimpleWebAuthnBrowser
  let response
  try {
    response = code
      ? await auth.startRegistration({ optionsJSON: options })
      : await auth.startAuthentication({ optionsJSON: options })
  } catch {
    throw Error('Telefon přístup nepotvrdil. Zkontroluj zámek obrazovky a zkus to znovu.')
  }
  await api('finish', { response, flow })
  sessionStorage.removeItem('locked')
  location.replace('/')
}
async function profile() {
  const state = await api('state')
  if (!state) return
  const owner = state.access === 'owner'
  let subscribed = false
  if (owner && state.pushKey && state.notifications && navigator.serviceWorker) {
    const reg = await navigator.serviceWorker.getRegistration()
    subscribed = !!(await reg?.pushManager?.getSubscription())
  }
  box(
    owner ? 'Vlastník' : 'Důvěryhodný kontakt',
    `<p>Ověření přes přístupový klíč. Relace platí 15 minut. Bitcoinové podpisy vytváří testovací uzel na Macu.</p>
 ${owner ? (state.pushKey ? `<h3>Oznámení</h3><p>Jen při simulovaném vypršení kontroly či aktivaci po nečinnosti. Doručení přes službu prohlížeče sdílí čas, doménu a IP serveru. Bez částek a jmen.</p>${subscribed ? button('off', 'Vypnout na tomto telefonu', '', 'btn') : button('on', 'Povolit oznámení', '', 'btn')}` : '<p>V místním náhledu jsou oznámení vypnutá.</p>') : ''}
 ${!appmode() ? button('install', 'Přidat na plochu', 'download', 'quiet') : ''}
 ${button('logout', 'Odhlásit se', 'key-round')}`,
  )
}
$('#profile').onclick = () => profile().catch((e) => error(e.message))
function contact() {
  const v = account.vaults[0]
  if (!v || v.unavailable) {
    main.innerHTML = `<section class="inner"><h2>Sejf není dostupný.</h2>${button('reload', 'Načíst znovu')}</section>`
    return
  }
  const paid = v.stage === 'spent',
    locked = v.stage === 'locked',
    unlocked = v.routes.includes(365)
  main.innerHTML = `<section class="heir"><div class="sectiontitle"><span class="eyebrow">${icon('users-round')} Role kontaktu</span>${button('reload', 'Obnovit', 'refresh-cw', 'quiet')}</div>
 <div class="panel"><div class="heading">${icon('vault')} ${esc(v.name)}</div>
 <h1>${paid ? 'Vybráno' : locked ? 'Zamčeno' : unlocked ? 'Připraveno' : Math.floor((v.time - v.base) / 86400) + '. den'}</h1>
 <p>${paid ? 'Výběr už proběhl. Další výběr není možný.' : locked ? 'Můžeš spustit odpočet. Po roce můžeš vybrat i bez vlastníka.' : unlocked ? 'Po roce můžeš celý zůstatek vybrat samostatně.' : 'Čas posouvá vlastník v testovacím režimu. Po sedmi dnech může požádat o společný výběr.'}</p>
 ${paid ? `<code>${esc(v.withdrawalId)}</code>` : `<div class="detail"><span>Po odečtení poplatků</span><b>${money(v.sats - 2 * v.fee)}</b></div>`}
 ${locked ? button('activate', 'Spustit odpočet', 'timer') : unlocked ? button('claim', 'Vybrat pro sebe', 'arrow-up-right') : ''}</div>
 ${v.joint ? `<section class="panel"><h3>Žádost o společný výběr</h3><p>Vlastník žádá o převod celého výstupu do své testovací peněženky. Žádost je platná do ${new Date(v.joint.until).toLocaleTimeString('cs-CZ')} nebo do další změny sejfů.</p>${button('review', 'Zkontrolovat žádost')}${button('reject', 'Odmítnout', '', 'quiet')}</section>` : ''}
 <p class="fine">Tento přístup platí jen pro jeden testovací sejf. Podpisy vytváří Mac. Pro změny od vlastníka klepni na Obnovit.</p><p class="m-error err" role="alert"></p></section>`
}
async function handle(a) {
  if (a === 'close') return modal.close()
  if (a === 'reload') return location.reload()
  if (a === 'install') return install()
  if (a === 'help')
    return box(
      'První připojení',
      `<p>Jako vlastník si na Macu otevři správu párování a vytvoř kód. Jako kontakt si kód vyžádej od vlastníka sejfu.</p><p>Kód platí deset minut. Po zadání si v telefonu vytvoříš přístupový klíč. Ověření může proběhnout otiskem prstu nebo zámkem obrazovky.</p>${button('pair', 'Zadat kód')}`,
    )
  if (a === 'pair') {
    box(
      'Připojit telefon',
      `<p>Zadej 12 číslic z obrazovky vlastníka nebo ze správy na Macu.</p><label>Párovací kód<input id="pin" inputmode="numeric" type="password" maxlength="14" autocomplete="off" placeholder="•••• •••• ••••"></label>${button('register', 'Vytvořit přístupový klíč', 'key-round')}`,
    )
    $('#pin').focus()
    return
  }
  if (a === 'register') {
    const code = $('#pin').value.replace(/\s/g, '')
    if (!/^\d{12}$/.test(code)) throw Error('Kód musí mít 12 číslic.')
    return authenticate(code)
  }
  if (a === 'login') return authenticate()
  if (a === 'logout') {
    await api('logout', {})
    return location.replace('/')
  }
  if (a === 'on' || a === 'off') {
    if (a === 'on') await api('subscribe', { subscription: await enablePush(account.pushKey) })
    else await api('unsubscribe', { endpoint: await disablePush() })
    return profile()
  }
  const v = account.vaults[0]
  if (a === 'activate')
    return box(
      'Spustit odpočet?',
      `<p>Po potvrzení už odpočet nepůjde zastavit. Ze sejfu se odečte ${v.fee} sat. K převodu zatím nedojde.</p>${button('start', 'Spustit odpočet')}${button('close', 'Zrušit', '', 'quiet')}`,
    )
  if (a === 'review' || a === 'claim')
    return box(
      'Potvrdit výběr?',
      `<p>Celý výstup obdrží ${a === 'review' ? 'vlastník' : 'tvá testovací peněženka'}. Výběr uzavře sejf.</p><h3>${money(v.sats - 2 * v.fee)}</h3><p>Poplatek ${v.fee} sat je už odečtený.</p>${button(a === 'review' ? 'joint' : 'send', a === 'review' ? 'Schválit pro vlastníka' : 'Vybrat pro sebe')}${button('close', 'Zrušit', '', 'quiet')}`,
    )
  if (['start', 'reject', 'joint', 'send'].includes(a)) {
    account = await api('action', {
      action: a === 'start' ? 'activate' : a === 'reject' ? 'reject' : 'withdraw',
      revision: account.revision,
      id: v.id,
      day: a === 'joint' ? 7 : 365,
      ref: v.joint?.ref,
    })
    modal.close()
    contact()
  }
}
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-m]')?.dataset.m
  if (!a || running) return
  try {
    running = true
    document.body.classList.add('busy')
    await handle(a)
  } catch (e) {
    error(e.message)
  } finally {
    running = false
    document.body.classList.remove('busy')
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'pin') $('[data-m=register]').click()
})
document.addEventListener('visibilitychange', () => {
  if (!account) return
  if (document.hidden) {
    away = Date.now()
    document.body.classList.add('covered')
  } else if (away && Date.now() - away > 60000) {
    sessionStorage.setItem('locked', 'yes')
    location.replace('/')
  } else document.body.classList.remove('covered')
})
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
async function start() {
  if (sessionStorage.getItem('locked')) {
    await api('logout', {})
    sessionStorage.removeItem('locked')
    return gate()
  }
  account = await api('state')
  if (!account) return gate()
  window.bastionView = account.view
  expiry = setTimeout(() => location.replace('/'), Math.max(1, account.validFor))
  $('#profile').hidden = false
  if (account.access === 'owner') {
    document.body.classList.remove('lockedUI')
    await import('./app.js')
  } else {
    contact()
    $('.brand').onclick = () => location.reload()
  }
}
start().catch(() => {
  main.innerHTML = `<section class="inner"><h2>Připojení se nezdařilo</h2><p>Zkontroluj, zda Mac běží a máš zapnutý Tailscale.</p>${button('reload', 'Načíst znovu')}</section>`
})
