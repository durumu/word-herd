import test from 'node:test'
import { gameResults, winnerMessage, newlySolved } from '../client/effects.mjs'
import assert from 'node:assert/strict'
import { act, join, emptyRoom, view, disconnect } from '../server/room.mjs'
import { render } from '../client/board.mjs'

test('board inspection follows the right player, protects unsolved views and restores my board', () => {
  for (const n of [3, 7, 11]) {
    const s = emptyRoom('HILL', 0)
    for (let i = 0; i < n; i++) join(s, crypto.randomUUID(), 'Player ' + i, 0)
    s.answer = 'APPLY'
    const [me, lily, third] = s.players
    const guess = (p, word) =>
      act(s, p, { type: 'guess', game: s.game, round: p.words.length, word }, 1)
    const screen = (p, watching, w = 390, h = 664) =>
      render(w, h, { ...view(s, p, 2), watching }, 2)
    for (const p of s.players) guess(p, p === me ? 'APPLY' : 'CRANE')
    const hidden = screen(third, lily.id)
    assert(!hidden.controls.some((c) => c.action.startsWith('watch-')))
    assert.match(hidden.descriptions[0], /Player 2, you/)
    for (const [w, h] of [
      [320, 480],
      [390, 664],
      [390, 844],
      [430, 900],
      [859, 907],
      [1440, 900],
    ]) {
      const art = screen(me, lily.id, w, h)
      assert.match(art.descriptions[0], /^Player 1\./)
      assert.match(art.descriptions[1], /^Player 0, you/)
      const inspect = art.controls.filter((c) => c.action.startsWith('watch-'))
      assert.equal(inspect.length, n)
      assert.equal(new Set(inspect.map((c) => c.action)).size, n)
      assert.equal(inspect.filter((c) => c.name === 'Return to my board').length, 2)
      for (const a of inspect)
        for (const b of art.controls)
          if (a !== b)
            assert(
              a.x + a.width <= b.x + 0.01 ||
                b.x + b.width <= a.x + 0.01 ||
                a.y + a.height <= b.y + 0.01 ||
                b.y + b.height <= a.y + 0.01
            )
    }
    guess(lily, 'APPLE')
    assert.match(screen(me, lily.id).descriptions[0], /submitted APPLE/)
    assert.equal(screen(me).descriptions[0].startsWith('Player 0, you'), true)
    disconnect(s, lily, 2)
    assert.match(screen(me, lily.id).descriptions[0], /submitted APPLE/)
    const afterDelay = render(390, 664, { ...view(s, me, 2), watching: lily.id }, 15002)
    assert.match(afterDelay.descriptions[0], /Player 0, you/)
    assert(afterDelay.controls.some((c) => c.action === 'kick-' + lily.id))
  }
})

test('earned medals stay with their players on crowded phone boards and during inspection', () => {
  const room = emptyRoom('HILL', 0)
  for (let i = 0; i < 11; i++)
    join(room, crypto.randomUUID(), i === 0 ? 'Blue' : i === 1 ? 'Gold' : 'Long Player ' + i, 0)
  room.answer = 'APPLY'
  const [me, guest] = room.players
  act(room, me, { type: 'guess', game: room.game, round: 0, word: 'APPLY' }, 1)
  const state = view(room, me, 1)
  state.standings = room.players.map(({ id, name }, i) => ({
    id,
    name,
    played: 1,
    solved: 1,
    guesses: Math.min(i + 1, 6),
    wins: 0,
  }))
  for (const [w, h] of [
    [320, 480],
    [390, 664],
    [390, 844],
    [430, 900],
  ]) {
    for (const watching of [null, guest.id]) {
      const { svg } = render(w, h, { ...state, watching })
      assert.match(svg, /Blue\s🥇</)
      assert.match(svg, /Gold\s🥈</)
      assert.equal(svg.match(/🥉/gu)?.length, 1)
      assert.equal(svg.match(/[🥇🥈🥉]/gu)?.length, 3)
      assert.equal(svg.indexOf('🥈') < svg.indexOf('🥇'), !!watching)
    }
  }
  assert.doesNotMatch(render(390, 664, { ...state, standings: [] }).svg, /[🥇🥈🥉]/u)
})

test('solve badges pair each guess count with its emoji', async () => {
  const { solveBadge } = await import('../client/effects.mjs')
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(solveBadge), [
    'IN 1! 🤯',
    'IN 2! 🔥',
    'IN 3! 🎯',
    'IN 4! 😎',
    'IN 5! 😅',
    'IN 6! 😮‍💨',
  ])
})

test('trophy names the sole winner or all joint winners, once and in room order', async () => {
  const standings = ['Presley', 'Jeff', 'Alice', 'Blue'].map((name) => ({ id: name, name }))
  const [a, b, c, d] = standings.map((p) => ({ ...p, solved: true, rows: ['ggggg'] }))
  d.rows = ['nnnnn', 'ggggg']
  const before = { game: 3, stage: 'playing' }
  const result = (players) => ({ game: 3, stage: 'over', players, standings })
  const solo = gameResults(before, result([d, a])).winners
  assert.equal(winnerMessage(solo, a), '🏆 You won!')
  assert.equal(winnerMessage(solo, d), '🏆 Presley won!')
  assert.equal(
    winnerMessage(gameResults(before, result([b, a])).winners, b),
    '🏆 Presley and Jeff won!'
  )
  for (const me of [a, b, c, d]) {
    const players = [me, ...[a, b, c, d].filter((p) => p !== me)]
    assert.equal(
      winnerMessage(gameResults(before, result(players)).winners, me),
      '🏆 Presley, Jeff, and Alice won!'
    )
  }
  assert.deepEqual(gameResults(before, result([{ ...d, solved: false }])).winners, [])
  assert.equal(gameResults(before, { ...result([a]), game: 4 }), null)
  assert.equal(gameResults(before, { ...before, players: [a] }), null)
  assert.equal(gameResults(result([a]), result([a])), null)
})

test('Same Brain groups complete identical histories only at game end', () => {
  const previous = { stage: 'playing', game: 2 }
  const board = (name, words) => ({ id: name, name, words, rows: words.map(() => 'nnnnn') })
  const a = board('A', ['STONE', 'SHARE', 'CRANE'])
  const b = board('B', ['STONE', 'SHARE', 'CRANE'])
  const c = board('C', ['STONE', 'SHARE'])
  const d = board('D', ['SHARE', 'STONE', 'CRANE'])
  const e = board('E', ['STONE', 'SPARE', 'CRANE'])
  const f = board('F', ['STONE', 'SPARE', 'CRANE'])
  const g = board('G', ['STONE', 'SPARE', 'CRANE'])
  const room = { ...previous, players: [a, b, c, d, e, f, g, board('H', []), board('I', [])] }
  assert.equal(gameResults(previous, room), null)
  const end = { ...room, stage: 'over' }
  assert.deepEqual(gameResults(previous, end).sameBrains, [
    [a, b],
    [e, f, g],
  ])
  assert.deepEqual(gameResults(previous, { ...end, players: [a, c, d, e] }).sameBrains, [])
  assert.equal(gameResults(end, end), null)
})
test('Big Move uses leaderboard rank, skips first placements and only celebrates climbs of two or more', () => {
  const players = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, id: name, words: [], rows: [] }))
  const previous = { game: 1, stage: 'playing' }
  const standings = [...players, { name: 'Away', id: 'gone' }].map(({ name, id }, i) => ({
    name,
    id,
    previousRank: [3, 5, 4, 1, undefined, 9][i],
    guesses: i + 1,
    played: 1,
    solved: 1,
    wins: 0,
  }))
  const result = gameResults(previous, { ...previous, stage: 'over', players, standings })
  assert.deepEqual(
    result.bigMoves.map((p) => [p.name, p.movement]),
    [
      ['A', 2],
      ['B', 3],
    ]
  )
})

test('rename, inspect and reaction targets stay separate through a tie', async () => {
  const s = emptyRoom('HILL', 0)
  for (let i = 0; i < 11; i++) join(s, crypto.randomUUID(), 'Player ' + i, 0)
  s.answer = 'EVICT'
  const [me, b] = s.players
  const before = view(s, me, 0)
  for (const p of s.players) act(s, p, { type: 'guess', game: s.game, round: 0, word: 'EVICT' }, 1)
  const after = view(s, me, 1)
  assert.equal(newlySolved(before, after).length, 11)
  assert.equal(gameResults(before, after).winners.length, 11)
  assert.equal(gameResults(after, after), null)
  assert.equal(gameResults(null, after), null)
  const players = [
    ...after.players.slice(0, 2),
    { solved: true, rows: ['nnnnn', 'ggggg'] },
    { solved: false, rows: ['nnnnn'] },
  ]
  assert.deepEqual(gameResults(before, { ...after, players }).winners, players.slice(0, 2))
  assert.deepEqual(newlySolved(after, after), [])
  assert.deepEqual(newlySolved(null, after), [])
  for (const [w, h] of [
    [320, 480],
    [390, 664],
    [430, 932],
  ]) {
    const art = render(w, h, { ...after, watching: b.id })
    assert.doesNotMatch(art.svg, /Photo finish/i)
    for (const action of ['react', 'rename', 'next']) {
      const a = art.controls.find((c) => c.action === action)
      assert(a.width >= 24 && a.height >= 24)
      for (const other of art.controls)
        if (other !== a)
          assert(
            a.x + a.width <= other.x + 0.01 ||
              other.x + other.width <= a.x + 0.01 ||
              a.y + a.height <= other.y + 0.01 ||
              other.y + other.height <= a.y + 0.01
          )
    }
    assert.equal(render(w, h, { ...after, reconnecting: true }).message, 'Reconnecting…')
  }
})

test('tablet and desktop boards stay square and controls stay clear from solo to eleven players', () => {
  const s = emptyRoom('PLAY', 0)
  const overlaps = (a, b) =>
    a.x < b.x + b.width - 0.01 &&
    b.x < a.x + a.width - 0.01 &&
    a.y < b.y + b.height - 0.01 &&
    b.y < a.y + a.height - 0.01
  for (let n = 1; n <= 11; n++) {
    join(s, crypto.randomUUID(), 'Player ' + n, 0)
    const state = view(s, s.players[0], 0)
    for (const [w, h] of [
      [500, 300],
      [594, 368],
      [678, 340],
      [871, 525],
      [951, 543],
      [951, 585],
      [512, 960],
      [669, 825],
      [768, 1024],
      [834, 1100],
      [1024, 1220],
      [1194, 834],
      [600, 540],
      [640, 810],
      [720, 900],
      [768, 640],
      [859, 907],
      [919, 699],
      [920, 700],
      [1024, 768],
      [1280, 720],
      [1366, 768],
      [1440, 900],
      [1440, 1100],
    ]) {
      const { stats, controls } = render(w, h, state, 0)
      const [main, ...others] = stats
      const key = (name) => controls.find((c) => c.action === name)
      const center = main.x + main.bw / 2
      const keyboardCenter = (key('Q').x + key('P').x + key('P').width) / 2
      const sideways = h < 540 || (h <= 620 && w >= 1.5 * h)
      if (sideways) {
        assert(key('Q').x > main.x + main.bw)
        assert(others.every((b) => b.x > main.x + main.bw && b.y + b.bh < key('Q').y))
      } else {
        const tablet = h > 1.08 * w || w < 600
        assert(Math.abs(keyboardCenter - (tablet ? w / 2 : center)) < 0.01)
        if (n !== 2) assert.equal(center, w / 2)
        assert.equal(others.filter((b) => b.x < center).length, n === 2 ? 0 : Math.floor(n / 2))
      }
      const grids = stats.map(({ x, y, bw, bh, tw, th }) => {
        assert.equal(tw, th)
        assert(tw >= (h < 340 ? 4 : h < 420 ? 6 : 8) && tw <= main.tw, [w, h, n, tw].join(' '))
        return { x, y, width: bw, height: bh }
      })
      const all = [...grids, ...controls.filter((c) => c.action !== 'rename')]
      for (const [i, box] of all.entries()) {
        assert(
          box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= w + 0.01 &&
            box.y + box.height <= h + 0.01
        )
        assert(
          !all.slice(0, i).some((other) => overlaps(box, other)),
          `${n} players at ${w}x${h}: ${JSON.stringify(box)} overlaps`
        )
      }
    }
  }
})
