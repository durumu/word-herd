import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rankedScores, medalSuffix, nameSuffix } from '../client/scoreboard.mjs'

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
  const rows = rankedScores([
    { ...totals, id: 'a', name: 'Ash', wins: 1 },
    { ...totals, id: 'z', name: 'Zoe', wins: 2 },
    { ...totals, id: 'b', name: 'Bea', wins: 2 },
  ])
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
  const rows = rankedScores([
    { id: 'a', name: 'Ash', played: 3, solved: 3, guesses: 12, wins: 1 },
    { id: 'b', name: 'Bea', played: 2, solved: 2, guesses: 8, wins: 2 },
    { id: 'z', name: 'Zoe', played: 5, solved: 4, guesses: 13, wins: 1 },
  ])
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
  const movement = () =>
    rankedScores(room.standings, room.players).map((row) => [row.id, row.movement])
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

test('the current seats determine ranks without deleting the returning player’s score', async () => {
  const { finishGame } = await import('../server/standings.mjs')
  const { targetBits } = await import('../server/timeout.mjs')
  const players = ['Gold', 'Mint', 'Blue'].map((id) => ({ id, name: id, words: ['STONE'] }))
  const standings = players.map(({ id, name }, i) => ({
    id,
    name,
    played: 1,
    solved: 1,
    wins: 0,
    guesses: i + 2,
  }))
  const [leader, second, third] = players
  const room = { players: [second, third], standings, answer: 'CRANE', round: 1 }
  const rows = () => rankedScores(room.standings, room.players)
  assert.deepEqual(
    rows().map((r) => [r.name, r.rank]),
    [
      ['Mint', 1],
      ['Blue', 2],
    ]
  )
  assert.equal(targetBits(room, second), 0.4)
  assert.equal(targetBits(room, third), 0.9)
  assert.deepEqual(rankedScores(standings, []), [])
  assert.equal(standings.length, 3)
  finishGame(room)
  assert.deepEqual(
    rows().map((r) => r.movement),
    [0, 0]
  )
  assert.equal(standings[0].played, 1)
  room.players.push(leader)
  assert.deepEqual(
    rows().map((r) => [r.name, r.rank]),
    [
      ['Gold', 1],
      ['Mint', 2],
      ['Blue', 3],
    ]
  )
  assert.equal(rows()[0].average, 2)
})

test('flames start on win three including ties, reset on a loss or skipped game and ignore historical wins', async () => {
  const { finishGame } = await import('../server/standings.mjs')
  const [a, b] = ['A', 'B'].map((id) => ({ id, name: id, words: ['CRANE'] }))
  const room = {
    answer: 'CRANE',
    players: [a, b],
    standings: [{ id: 'A', name: 'A', played: 5, solved: 5, wins: 5, guesses: 5 }],
  }
  const badges = () =>
    rankedScores(room.standings, room.players).map((row) => nameSuffix(row).includes('🔥'))
  for (let i = 1; i <= 4; i++) {
    finishGame(room)
    assert.deepEqual(badges(), [i >= 3, i >= 3])
  }
  b.words = ['STONE', 'CRANE']
  finishGame(room)
  assert.deepEqual(badges(), [true, false])
  room.players = [b]
  finishGame(room)
  room.players.push(a)
  assert.deepEqual(badges(), [false, false])
  assert.equal(room.standings[0].wins, 10)
  assert.equal(nameSuffix({ rank: 4, streak: 3 }).trim(), '🔥')
})
