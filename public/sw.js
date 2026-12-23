// Jedinou uloženou odpovědí je veřejná statická stránka bez uživatelských dat.
// Verzi měníme při změně offline.html. Nová verze počká, až se stará přestane používat.
const cachePrefix = 'bastion-offline-'
const cacheName = cachePrefix + 'v2'
const fallback = '/offline.html'
const home = new URL('/', self.location.origin).href

async function installFallback() {
  const page = await fetch(fallback, { credentials: 'omit', cache: 'no-store', redirect: 'error' })
  if (!page.ok || !page.headers.get('content-type')?.startsWith('text/html')) {
    throw new Error('Záložní stránku nelze připravit.')
  }
  const store = await caches.open(cacheName)
  await store.put(fallback, page)
}

self.addEventListener('install', (event) => event.waitUntil(installFallback()))

async function activate() {
  for (const key of await caches.keys()) {
    if (key.startsWith(cachePrefix) && key !== cacheName) await caches.delete(key)
  }
  await self.clients.claim()
}

self.addEventListener('activate', (event) => event.waitUntil(activate()))

async function navigate(request) {
  try {
    return await fetch(request)
  } catch {
    return (await caches.match(fallback, { cacheName })) || Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.mode !== 'navigate') return
  const url = new URL(request.url)
  if (url.origin === self.location.origin && url.pathname === '/') event.respondWith(navigate(request))
})

// Obsah zprávy nečteme. Na uzamčené obrazovce nesmí být jméno, zůstatek ani přístupový odkaz.
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Bastion', {
      body: 'Otevři aplikaci a zkontroluj aktuální stav.',
      icon: '/icon-192.png',
      tag: 'bastion-reminder',
    }),
  )
})

async function openHome() {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const current = tabs.find((tab) => tab.url === home && 'focus' in tab)
  if (current) return current.focus()
  return self.clients.openWindow(home)
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(openHome())
})
