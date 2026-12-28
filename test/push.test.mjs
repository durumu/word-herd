import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { generateKeys, subscription, deliver } from '../server/push.mjs'

test('Web Push uses signed encrypted requests to push services only', async () => {
  const [keys, device] = await Promise.all([generateKeys(), generateKeys()])
  const sub = {
    endpoint: 'https://web.push.apple.com/device',
    keys: { p256dh: device.publicKey, auth: Buffer.alloc(16, 42).toString('base64url') },
  }
  for (const endpoint of [
    'https://example.org/push',
    'https://web.push.apple.com.example.org/device',
    'http://web.push.apple.com/device',
    'https://fcm.googleapis.com/unrelated',
    'https://web.push.apple.com@localhost/private',
  ])
    assert.throws(() => subscription({ ...sub, endpoint }))
  assert.throws(() => subscription({ ...sub, keys: {} }))
  assert.equal(
    await deliver(keys, sub, { room: 'HERD', event: 'turn' }, async (url, options) => {
      assert.equal(url, sub.endpoint)
      assert.equal(options.redirect, 'manual')
      assert.equal(options.headers['content-encoding'], 'aes128gcm')
      assert.match(options.headers.authorization, /^vapid t=/)
      assert(options.headers.authorization.endsWith('k=' + keys.publicKey))
      assert.equal(options.headers.topic, 'wordherd-HERD')
      assert.equal(options.body.byteLength, 4096)
      return { status: 201 }
    }),
    201
  )
})

test('push opens the right room or focuses its existing window', async () => {
  const listeners = {}
  const shown = []
  const opened = []
  const windows = []
  const self = {
    addEventListener: (kind, handler) => (listeners[kind] = handler),
    registration: { showNotification: (title, options) => shown.push({ title, options }) },
    clients: { matchAll: () => windows, openWindow: (path) => opened.push(path) },
  }
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL })
  async function dispatch(kind, event) {
    let done
    listeners[kind]({ ...event, waitUntil: (promise) => (done = promise) })
    await done
  }
  for (const event of ['turn', 'rematch']) {
    await dispatch('push', { data: { json: () => ({ room: 'HERD', event }) } })
    await dispatch('notificationclick', {
      notification: { close() {}, data: shown.at(-1).options.data },
    })
    windows.push({ url: 'https://presley.dev/wordherd/j/herd', focus: () => opened.push('focus') })
  }
  assert.deepEqual(
    shown.map((x) => x.title),
    ['It’s your turn', 'A new game started']
  )
  assert.deepEqual(opened, ['/wordherd/j/herd', 'focus'])
})
