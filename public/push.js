// Call directly from the user's tap, once the service worker has been registered.
export async function enablePush(publicKey) {
  if (!publicKey || !globalThis.isSecureContext) throw Error('Oznámení vyžadují připojení přes HTTPS.')
  if (!navigator.serviceWorker || !globalThis.PushManager || !globalThis.Notification?.requestPermission)
    throw Error('Tento prohlížeč oznámení nepodporuje. Na iPhonu otevři Bastion z plochy.')
  const allowed = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (allowed === 'denied')
    throw Error('Oznámení jsou vypnutá. Povol je v nastavení prohlížeče nebo telefonu.')
  if (allowed !== 'granted') throw Error('Oznámení zůstávají vypnutá.')
  let timer
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error()), 8000)
      }),
    ])
    const bytes = atob(publicKey.replaceAll('-', '+').replaceAll('_', '/'))
    const applicationServerKey = Uint8Array.from(bytes, (c) => c.charCodeAt(0))
    const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    return sub.toJSON()
  } catch {
    throw Error('Odběr se nepodařilo zapnout. Zkontroluj připojení a oprávnění pro oznámení.')
  } finally {
    clearTimeout(timer)
  }
}

export async function disablePush() {
  if (!navigator.serviceWorker || !globalThis.PushManager) return null
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = await registration?.pushManager?.getSubscription()
    if (!subscription) return null
    const endpoint = subscription.endpoint
    if (!(await subscription.unsubscribe()) && (await registration.pushManager.getSubscription()))
      throw Error()
    return endpoint
  } catch {
    throw Error('Odběr se nepodařilo vypnout. Zkontroluj připojení a zkus to znovu.')
  }
}
