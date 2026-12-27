import test from 'node:test'
import assert from 'node:assert/strict'
import { route } from '../server/routes.mjs'
const request = (path) => route({ url: 'https://presley.dev' + path })
test('landing, invites and game resources stay inside their respective routes', () => {
  assert.equal(request('/?v=1').url.pathname, '/landing')
  assert.equal(request('/wordherd').kind, 'game')
  assert.deepEqual(request('/wordherd/j/abCd'), { kind: 'game', code: 'ABCD' })
  assert.equal(request('/wordherd/main.mjs?v=3').url.search, '?v=3')
  assert.equal(request('/wordherd/api/create').kind, 'api')
  assert.equal(request('/elsewhere').kind, 'origin')
})
test('www redirects to the same landing page or invite on the bare domain', () => {
  for (const path of ['/', '/?v=1', '/wordherd', '/wordherd/j/abcd?from=chat']) {
    const result = route({ url: 'https://www.presley.dev' + path })
    assert.equal(result.kind, 'redirect')
    assert.equal(result.url.href, 'https://presley.dev' + path)
  }
})
