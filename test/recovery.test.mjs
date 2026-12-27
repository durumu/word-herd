import test from 'node:test'
import assert from 'node:assert/strict'
import { authorize, consolidate } from '../server/recovery.mjs'
test('only one disconnected record can be combined into the current seat once', async () => {
  const p = { id: 'live', name: 'Blue', connection: { state: 'online' } }
  const s = {
    game: 7,
    players: [p],
    standings: [
      { id: 'old', name: 'BLUE', played: 4, wins: 2, guesses: 10, solved: 3 },
      { id: 'live', name: 'Blue', played: 2, wins: 0, guesses: 5, solved: 1 },
    ],
  }
  const before = structuredClone(s)
  assert.equal(consolidate(s, 'blue', false).rows.length, 2)
  assert.deepEqual(s, before)
  assert.equal(consolidate(s, 'red', true).total, undefined)
  const result = consolidate(s, 'blue', true)
  assert.deepEqual(result.total, {
    id: 'live',
    name: 'Blue',
    played: 6,
    wins: 2,
    solved: 4,
    guesses: 15,
  })
  assert.deepEqual(s.standings, [result.total])
  assert.equal(consolidate(s, 'blue', true).total, undefined)
  assert.equal(
    await authorize(
      new Request('https://example.org/', { method: 'POST', body: '{}' }),
      Date.now()
    ),
    undefined
  )
})
