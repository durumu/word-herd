// Read-only checks for the deployed routes. An invite preview doesn't create a room.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const site = 'https://presley.dev'
const invite = '/wordherd/j/test'
async function read(path) {
  const res = await fetch(new URL(path, site), {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  })
  assert.equal(res.status, 200, path + ' returned ' + res.status)
  return res.text()
}

async function verify() {
  const [home, game, preview, www] = await Promise.all([
    read('/?check=landing'),
    read('/wordherd'),
    read(invite),
    fetch('https://www.presley.dev' + invite, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    }),
  ])
  assert.match(home, /href="\/wordherd"/)
  assert.match(game, /id="scores"/)
  assert.match(preview, /Join Word Herd · TEST/)
  assert.equal(www.status, 308)
  assert.equal(www.headers.get('location'), site + invite)
  const script = game.match(/src="(\/wordherd\/main\.mjs\?v=[\w-]+)"/)?.[1]
  assert(script, 'Missing versioned game script')
  assert.match(await read(script), /GOD MODE/)
}

for (let attempt = 1; ; attempt++) {
  try {
    await verify()
    console.log('Verified landing, game, invite, www redirect and script')
    break
  } catch (error) {
    if (attempt === 8) throw error
    console.log('Waiting for routes and assets to propagate')
    await sleep(4000)
  }
}
