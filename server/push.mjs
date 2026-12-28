import { buildPushPayload } from '@block65/webcrypto-web-push'

// Accept only browser push services. A socket must never be able to choose
// an arbitrary Worker fetch destination, even via a redirect.
const services = new Map([
  ['https://web.push.apple.com', /^\/.+/],
  ['https://fcm.googleapis.com', /^\/(fcm\/send|wp)\/.+/],
  ['https://updates.push.services.mozilla.com', /^\/wpush\/v[12]\/.+/],
])
export function subscription(value) {
  if (value === null) return null
  const { endpoint, keys } = value ?? {}
  const url = typeof endpoint === 'string' && URL.canParse(endpoint) && new URL(endpoint)
  if (
    !url ||
    url.username ||
    url.password ||
    url.hash ||
    !services.get(url.origin)?.test(url.pathname) ||
    typeof keys?.p256dh !== 'string' ||
    !/^[\w-]{87}$/.test(keys.p256dh) ||
    typeof keys.auth !== 'string' ||
    !/^[\w-]{22}$/.test(keys.auth)
  )
    throw Error('Unsupported push subscription')
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}

// One stable application key for all rooms and deployments. Only the public
// half leaves the named signing object.
export async function generateKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const raw = await crypto.subtle.exportKey('raw', pair.publicKey)
  const publicKey = btoa(String.fromCharCode(...new Uint8Array(raw)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
  return { publicKey, privateKey: d, subject: 'https://presley.dev/wordherd' }
}

export async function deliver(keys, target, data, request = fetch) {
  const sub = subscription(target)
  const payload = await buildPushPayload(
    {
      data,
      options: { ttl: 60, urgency: 'high', topic: 'wordherd-' + data.room },
    },
    sub,
    keys
  )
  const response = await request(sub.endpoint, {
    ...payload,
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  })
  return response.status
}
