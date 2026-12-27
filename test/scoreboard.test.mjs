import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rankedScores, medalSuffix } from '../client/scoreboard.mjs'

test('rank by average including seven per miss, then wins, then list unranked seats', () => {
  const a = { id: 'a', name: 'Blue', played: 3, solved: 2, guesses: 5, wins: 2 }
  const b = { id: 'b', name: 'Gold', played: 1, solved: 1, guesses: 3, wins: 0 }
  const c = { id: 'c', name: 'Pink', played: 2, solved: 2, guesses: 8, wins: 0 }
  const d = { id: 'd', name: 'Mint', played: 2, solved: 0, guesses: 0, wins: 0 }
  const e = { id: 'e', name: 'Orange' }
  const rows = rankedScores([a, b, c, d], [a, b, c, d, e])
  assert.deepEqual(
    rows.map((r) => [r.id, r.rank, r.average]),
    [
      ['b', 1, 3],
      ['a', 2, 4],
      ['c', 3, 4],
      ['d', 4, 7],
      ['e', undefined, undefined],
    ]
  )
})

test('more wins break equal averages and identical records share a medal', () => {
  const totals = { played: 4, solved: 4, guesses: 16 }
  const rows = rankedScores(
    [
      { ...totals, id: 'a', name: 'Ash', wins: 1 },
      { ...totals, id: 'z', name: 'Zoe', wins: 2 },
      { ...totals, id: 'b', name: 'Bea', wins: 2 },
    ],
    []
  )
  assert.deepEqual(
    rows.map((row) => [row.id, row.rank, medalSuffix(row.rank).trim()]),
    [
      ['b', 1, '🥇'],
      ['z', 1, '🥇'],
      ['a', 3, '🥉'],
    ]
  )
})

test('more games break a tie only after average and wins match', () => {
  const rows = rankedScores(
    [
      { id: 'a', name: 'Ash', played: 3, solved: 3, guesses: 12, wins: 1 },
      { id: 'b', name: 'Bea', played: 2, solved: 2, guesses: 8, wins: 2 },
      { id: 'z', name: 'Zoe', played: 5, solved: 4, guesses: 13, wins: 1 },
    ],
    []
  )
  assert.deepEqual(
    rows.map((row) => [row.name, row.rank]),
    [
      ['Bea', 1],
      ['Zoe', 2],
      ['Ash', 3],
    ]
  )
})

test('only the top three ranks get medals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, undefined].map(medalSuffix), [
    '\u00a0🥇',
    '\u00a0🥈',
    '\u00a0🥉',
    '',
    '',
    '',
  ])
})

test('movement compares consecutive finishes, including shared ranks', async () => {
  const { finishGame } = await import('../server/standings.mjs')
  const room = {
    answer: 'EVICT',
    players: ['A', 'B'].map((id) => ({ id, name: id, words: ['EVICT'] })),
  }
  const movement = () => rankedScores(room.standings, []).map((row) => [row.id, row.movement])
  finishGame(room)
  assert.deepEqual(movement(), [
    ['A', 0],
    ['B', 0],
  ])
  room.players[0].words = ['CRANE', 'EVICT']
  finishGame(room)
  assert.deepEqual(movement(), [
    ['B', 0],
    ['A', -1],
  ])
  room.players.reverse()
  room.players[0].words = ['CRANE', 'CLOUD', 'STONE', 'EVICT']
  finishGame(room)
  assert.deepEqual(movement(), [
    ['A', 1],
    ['B', -1],
  ])
})
