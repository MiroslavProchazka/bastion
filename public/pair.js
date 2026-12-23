const $ = (s) => document.querySelector(s)
async function api(route, body) {
  const res = await fetch('/api/' + route, {
    method: body ? 'POST' : 'GET',
    body: body ? '{}' : undefined,
    headers: { 'X-Bastion': 'regtest', 'Content-Type': 'application/json' },
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'Příkaz se nezdařil.')
  return data
}
async function load() {
  const state = await api('state'),
    box = $('#address')
  box.innerHTML = state.qr
    ? '<p>Připoj telefon ke stejné síti Tailscale. Naskenuj adresu aplikace a vyber Mám párovací kód.</p><img alt="QR kód adresy aplikace"><code></code>'
    : '<p>Místní náhled na Macu. Pro přístup z telefonu je potřeba zapnout soukromé HTTPS.</p><a class="btn" href="' +
      state.origin +
      '">Otevřít náhled</a>'
  if (state.qr) {
    $('img').src = state.qr
    $('code').textContent = state.origin
  }
  $('#steps').innerHTML = state.paired
    ? '<h3>Vlastník připojen</h3><p>Odpojení zruší přístup vlastníka i jeho odběry oznámení. Sejfy a přístupy kontaktů zůstanou.</p><button class="btn" id="revoke">Odpojit vlastníka</button>'
    : '<p>Vytvoř jednorázový kód jen pro svůj telefon. Starší kód přestane platit.</p><button class="btn white" id="pair">Vytvořit kód vlastníka</button>'
}
function fail(e) {
  $('.err').textContent = e.message
}
document.addEventListener('click', async (e) => {
  try {
    if (e.target.id === 'pair') {
      const { code, until } = await api('pair', true)
      $('#steps').innerHTML =
        '<p class="digits"></p><p>Kód může založit účet vlastníka. Zadej ho jen ve vlastní aplikaci. Platí do ' +
        new Date(until).toLocaleTimeString('cs-CZ', { timeZone: 'Europe/Prague' }) +
        '.</p><button id="check" class="btn">Zkontrolovat spojení</button>'
      $('.digits').textContent = code.match(/.{4}/g).join(' ')
      setTimeout(() => location.reload(), 600000)
    }
    if (e.target.id === 'revoke') {
      $('#steps').innerHTML =
        '<h3>Odpojit vlastníka?</h3><p>Zruší se přístup vlastníka i jeho odběry oznámení. Sejfy a přístupy kontaktů zůstanou.</p><div class="actions"><button class="btn white" id="revoke-confirm">Ano, odpojit</button><button class="btn" id="revoke-cancel">Zpět</button></div>'
    }
    if (e.target.id === 'revoke-cancel') location.reload()
    if (e.target.id === 'revoke-confirm') {
      await api('revoke', true)
      location.reload()
    }
    if (e.target.id === 'check') {
      const fresh = await api('state')
      if (fresh.paired || !fresh.pending) location.reload()
      else $('.err').textContent = 'Čekám na potvrzení v telefonu. Kód stále platí.'
    }
  } catch (err) {
    fail(err)
  }
})
load().catch(fail)
