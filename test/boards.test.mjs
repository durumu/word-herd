import test from 'node:test'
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
    assert.match(screen(me, lily.id).descriptions[0], /Player 0, you/)
    assert(screen(me, lily.id).controls.some((c) => c.action === 'kick-' + lily.id))
  }
})
