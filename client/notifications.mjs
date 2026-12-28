// Browser permission and a PushSubscription are separate. Only request either
// from a user gesture. On reconnect, reuse the existing device subscription.
export function setupNotifications(toggle, note, send, registration) {
  const supported = registration && 'PushManager' in window && 'Notification' in window
  if (!supported) {
    toggle.disabled = true
    note.textContent =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        ? 'Add Word Herd to your Home Screen and open it there.'
        : 'Push notifications are unavailable in this browser.'
    return
  }

  const hint = note.textContent.trim()
  const blocked = 'Allow notifications for Word Herd in your device settings.'
  const failed = 'Couldn’t update notifications. Try again.'
  let revision = 0
  let timeout
  function finish(enabled, error) {
    clearTimeout(timeout)
    toggle.checked = enabled
    toggle.disabled = false
    note.textContent = error || (Notification.permission === 'denied' ? blocked : hint)
  }
  function sync(sub) {
    toggle.disabled = true
    clearTimeout(timeout)
    if (
      !send({ type: 'notifications', subscription: sub?.toJSON() ?? null, hidden: document.hidden })
    )
      return finish(false, failed)
    timeout = setTimeout(() => finish(false, failed), 10000)
  }

  toggle.onchange = async () => {
    const version = ++revision
    const enabled = toggle.checked
    toggle.disabled = true
    try {
      if (
        enabled &&
        Notification.permission !== 'granted' &&
        (await Notification.requestPermission()) !== 'granted'
      ) {
        return finish(
          false,
          Notification.permission === 'denied' ? blocked : 'Permission was not granted.'
        )
      }
      const worker = await registration
      if (!worker) throw Error()
      const manager = worker.pushManager
      let sub = await manager.getSubscription()
      if (enabled && !sub) {
        const response = await fetch('/wordherd/api/push-key')
        if (!response.ok) throw Error()
        const { publicKey } = await response.json()
        sub = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
      } else if (!enabled && sub) {
        await sub.unsubscribe()
        sub = null
      }
      if (version === revision) sync(sub)
    } catch {
      if (version === revision)
        finish(!enabled, Notification.permission === 'denied' ? blocked : failed)
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (Notification.permission === 'granted') send({ type: 'visibility', hidden: document.hidden })
  })
  return {
    async connected() {
      const version = ++revision
      if (Notification.permission !== 'granted') return finish(false)
      try {
        const worker = await registration
        const sub = await worker.pushManager.getSubscription()
        if (version === revision) sync(sub)
      } catch {
        if (version === revision) finish(false, failed)
      }
    },
    acknowledge(message) {
      finish(!!message.enabled, message.error ? failed : null)
    },
  }
}
