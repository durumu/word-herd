import { timeoutHelp, timeoutGuesses, targetBits } from '../server/timeout.mjs'
import { answerPool } from '../server/information.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { answers, guesses } from '../server/words.mjs'
import { dictionary, score, clueError } from '../server/rules.mjs'
import {
  advance,
  disconnect,
  join,
  view,
  emptyRoom,
  act,
  checkpoint,
  upgradeRoom,
} from '../server/room.mjs'
import { render, difficulty } from '../client/board.mjs'
import { secondGuesses } from '../client/scoreboard.mjs'
function create(n = 3) {
  const s = emptyRoom('AVYK', 0)
  for (let i = 0; i < n; i++) join(s, 'token' + i, 'Friend ' + i, 0)
  s.answer = 'EVICT'
  return s
}
const guess = (s, i, word, now = 1, hard = false) =>
  act(
    s,
    s.players[i],
    { type: 'guess', game: s.game, round: s.players[i].words.length, word, hard },
    now
  )
test('word lists exactly match original files', () => {
  for (const [k, list] of Object.entries({ answers, guesses }))
    assert.deepEqual(
      list,
      readFileSync(new URL('../data/wordle-' + k + '.txt', import.meta.url), 'utf8')
        .toUpperCase()
        .trim()
        .split(/\s+/)
    )
  assert.equal(dictionary.size, 12953)
})
test('concurrent round is hidden until final guess, discloses neither solution nor player credentials', () => {
  const s = create()
  guess(s, 0, 'CRATE')
  guess(s, 1, 'STUNG', 100)
  const raw = JSON.stringify(view(s, s.players[2], 120))
  for (const value of ['EVICT', 'CRATE', 'STUNG', 'token']) assert(!raw.includes(value))
  assert.equal(s.clock.kind, 'off')
  assert.throws(() => guess(s, 0, 'AUDIO'))
  guess(s, 2, 'ELECT', 210)
  assert.equal(s.round, 1)
  const state = view(s, s.players[2], 220)
  assert.deepEqual(state.players[0].rows, ['gnngg'])
  assert.deepEqual(state.players[0].words, ['ELECT'])
  assert.equal(state.players[1].words, undefined)
  assert.throws(() =>
    act(s, s.players[0], { type: 'guess', game: 1, round: 0, word: 'LEMON' }, 301)
  )
})
test('GOD MODE reveals other boards only to confirmed solvers and resets on rematch', () => {
  const s = create(),
    [me, other, third] = s.players
  const screen = (p) => render(390, 664, { ...view(s, p, 10), draft: '' }, 10)
  guess(s, 0, 'EVICT')
  guess(s, 1, 'CRANE')
  assert.equal(view(s, me, 1).players[1].pending, 'CRANE')
  assert.equal(screen(me).message, 'GOD MODE')
  assert(!JSON.stringify(view(s, third, 1)).includes('EVICT'))
  guess(s, 2, 'STUNG')
  const art = screen(me)
  assert.equal(art.message, 'GOD MODE')
  assert.match(art.svg, />GOD MODE</)
  assert.match(art.descriptions[1], /C misplaced, R absent, A absent, N absent, E misplaced/)
  const letters = [...art.svg.matchAll(/>([A-Z])<\/text>/g)].map((m) => m[1]).join('')
  assert(letters.startsWith('EVICTCRANESTUNG'))
  assert.deepEqual(view(s, me, 2).players[1].words, ['CRANE'])
  assert(!JSON.stringify(view(s, other, 2)).includes('EVICT'))
  assert(!JSON.stringify(view(s, other, 2)).includes('STUNG'))
  assert.doesNotMatch(screen(other).descriptions[1], /[A-Z] correct/)
  guess(s, 1, 'LEMON')
  const pending = view(s, me, 3).players[1]
  assert.equal(pending.pending, 'LEMON')
  assert.deepEqual(pending.words, ['CRANE'])
  assert.equal(pending.rows.length, 1)
  const watching = screen(me)
  assert.match(watching.descriptions[1], /submitted LEMON/)
  const visible = [...watching.svg.matchAll(/>([A-Z])<\/text>/g)].map((m) => m[1]).join('')
  assert(visible.startsWith('EVICTCRANELEMONSTUNG'))
  assert.equal(view(s, third, 3).players[2].pending, true)
  assert(!JSON.stringify(view(s, third, 3)).includes('LEMON'))
  assert.doesNotMatch(screen(third).descriptions[2], /LEMON/)
  assert.equal(screen(me).message, 'GOD MODE')
  assert.equal(screen(me).remaining, 60)
  guess(s, 2, 'EVICT')
  assert.deepEqual(view(s, me, 4).players[1].words, ['CRANE', 'LEMON'])
  assert.doesNotMatch(screen(me).descriptions[1], /submitted/)
  assert.equal(screen(third).message, 'GOD MODE')
  guess(s, 1, 'EVICT')
  assert.equal(s.stage, 'over')
  assert(screen(me).controls.some((c) => c.action === 'next'))
  assert.equal(screen(me).message, 'GOD MODE')
  act(s, me, { type: 'start' }, 10)
  assert.equal(view(s, me, 11).players[1].words, undefined)
  assert.notEqual(screen(me).message, 'GOD MODE')
})
test('per-player On rails setting, legal non-answer timeout, exact duplicate feedback', () => {
  const s = create(2)
  guess(s, 0, 'ELECT')
  guess(s, 1, 'CRAFT')
  assert.throws(() => guess(s, 0, 'PIVOT', 12, true))
  assert.equal(clueError(['ELECT'], 'EVICT', 'EVICT'), '')
  assert.throws(() => guess(s, 0, 'ZZZZZ'))
  guess(s, 0, 'PIVOT', 12, false)
  advance(s, 60011)
  assert.equal(s.round, 1)
  advance(s, 60012)
  const auto = s.players[1].words[1]
  assert(dictionary.has(auto) && auto !== s.answer)
  assert.equal(score('CRAFT', auto), score('CRAFT', s.answer))
  assert.equal(s.round, 2)
  assert.equal(score('BELLE', 'LEVEL'), 'ngyyy')
})
test('On rails replays all rows, including yellows, gray positions and duplicate limits', () => {
  const s = create(1)
  s.answer = 'STEIN'
  guess(s, 0, 'REFER')
  assert.equal(score('REFER', s.answer), 'nynnn')
  for (const [word, reason] of [
    ['THEME', /Use only one E/],
    ['CREST', /Remove R/],
    ['HEIST', /Move E out of slot 2/],
    ['FLUFF', /Include E|Remove F/],
  ]) {
    assert.throws(() => guess(s, 0, word, 2, true), reason)
    assert.deepEqual(s.players[0].words, ['REFER'])
  }
  guess(s, 0, 'CHESS', 3, true)
  assert.throws(() => guess(s, 0, 'THOSE', 4, true))
  guess(s, 0, 'STEIN', 5, true)
  assert.equal(s.stage, 'over')
  assert.equal(clueError(['REFER'], 'STEIN', 'STEIN'), '')
  assert.equal(clueError(['REFER'], 'SLOPE', 'STEIN'), '')
  assert.match(clueError(['REFER'], 'SLOES', 'STEIN'), /slot 4/)
})

test('all dictionary guesses agree with every row and with the information index', () => {
  for (const [answer, words] of [
    ['STEIN', ['REFER', 'CHESS']],
    ['LEVEL', ['BELLE', 'EERIE']],
    ['EVICT', ['CRAFT']],
    ['SHEEP', ['PEEPS', 'SEEDS']],
  ]) {
    const pool = answerPool(answer, words)
    const possible = []
    for (const guess of dictionary) {
      const legal = words.every((w) => score(w, guess) === score(w, answer))
      assert.equal(!clueError(words, guess, answer), legal, guess)
      if (legal) possible.push(guess)
    }
    const remaining = answers.filter((w) => possible.includes(w))
    assert.equal(pool.size, remaining.length)
    for (const word of dictionary) {
      const survivors = remaining.filter((w) => score(word, w) === score(word, answer))
      assert.equal(pool.gain(word), Math.log2(remaining.length / survivors.length), word)
    }
  }
})
test('reconnect, removal, timer configuration, room capacity, host transfer', () => {
  const s = create(6)
  for (let i = 0; i < 6; i++) guess(s, i, 'CRANE', 0)
  assert.throws(() => act(s, s.players[2], { type: 'timer', seconds: 60 }, 1))
  act(s, s.players[0], { type: 'timer', seconds: 15 }, 1)
  for (let i = 0; i < 5; i++) guess(s, i, 'STUNG', 1)
  assert.equal(s.clock.deadline, 15001)
  const last = s.players[5]
  disconnect(s, last, 100)
  assert.equal(view(s, s.players[0], 0).deadline, null)
  join(s, 'token5', 'stale', 105)
  advance(s, 105)
  assert.equal(s.clock.deadline, 15006) // Only the five milliseconds offline are paused.
  assert.throws(() => act(s, s.players[1], { type: 'kick', id: last.id }, 110))
  disconnect(s, last, 111)
  act(s, s.players[1], { type: 'kick', id: last.id }, 113)
  assert.equal(s.round, 2)
  assert.equal(s.players.length, 5)
  disconnect(s, s.players[0], 200)
  advance(s, 1800201)
  assert.equal(s.players.length, 4)
  act(s, s.players[0], { type: 'timer', seconds: 0 }, 1800202)
})
test('game ends after six guesses, and back-to-back rounds carry previous solution', () => {
  const s = create(2)
  guess(s, 1, 'EVICT')
  for (let i = 0; i < 6; i++) guess(s, 0, 'STONE')
  assert.equal(s.stage, 'over')
  assert.equal(s.players[1].words.length, 1)
  act(s, s.players[0], { type: 'start' }, 70)
  assert.equal(s.previous, 'EVICT')
  assert.notEqual(s.answer, s.previous)
  assert.equal(s.round, 1)
  for (const p of s.players) assert.deepEqual(p.words, ['EVICT'])
})
test('each room excludes exactly its last 100 answers across rematches and restarts', (t) => {
  // Always choose the first eligible word, so eligibility at the boundary is observable.
  t.mock.method(Math, 'random', () => 0)
  let s = emptyRoom('PLAY', 0)
  join(s, 'token', 'Blue', 0)
  for (let i = 0; i < 203; i++) {
    assert.equal(s.answer, answers[i % 101])
    assert.equal(s.recentAnswers.length, Math.min(i, 100))
    assert(!s.recentAnswers.includes(s.answer))
    assert(!('recentAnswers' in view(s, s.players[0], i)))
    guess(s, 0, s.answer, i)
    if (i === 99) s = upgradeRoom(structuredClone(checkpoint(s)))
    act(s, s.players[0], { type: 'start' }, i)
  }
  const other = emptyRoom('ELSE', 0)
  join(other, 'other', 'Gold', 0)
  assert.equal(other.answer, answers[0])
})

test('older rooms seed the history with both answers still available', (t) => {
  const s = create(1)
  delete s.recentAnswers
  s.previous = answers[0]
  s.answer = answers[1]
  guess(s, 0, s.answer)
  t.mock.method(Math, 'random', () => 0)
  act(s, s.players[0], { type: 'start' }, 2)
  assert.equal(s.previous, answers[1])
  assert.equal(s.answer, answers[2])
})
test('everyone sees final guesses after a loss until a player starts the next game', () => {
  for (const first of ['EVICT', 'CRANE']) {
    const s = create(2),
      [a, b] = s.players
    for (let r = 0; r < 6; r++) {
      if (!r || first !== 'EVICT') guess(s, 0, first, r)
      assert.equal(view(s, b, r).players[1].words, undefined)
      guess(s, 1, 'STONE', r)
    }
    assert.equal(s.stage, 'over')
    assert.equal(s.nextGameAt, undefined)
    for (const p of [a, b]) {
      const state = view(s, p, 5)
      assert.deepEqual(state.players[1].words, p === a ? b.words : a.words)
      const art = render(390, 664, state, 5)
      assert(art.controls.some((c) => c.action === 'next'))
      if (!state.players[0].solved) assert.equal(art.message, 'Answer · EVICT')
    }
    disconnect(s, a, 6)
    assert.doesNotMatch(render(390, 664, view(s, b, 6), 6).svg, />Away [^<]*</)
    advance(s, 60000)
    assert.equal(s.game, 1)
    act(s, b, { type: 'start', game: 1 }, 60001)
    assert.equal(s.game, 2)
    assert.equal(view(s, b, 60001).players[1].words, undefined)
    assert.deepEqual(b.words, ['EVICT'])
  }
})
test('clock pulses only for the final ten seconds and keeps its phase while typing', () => {
  const s = create(2)
  guess(s, 0, 'STONE', 0)
  guess(s, 1, 'STONE', 0)
  guess(s, 0, 'CRATE', 0)
  const state = view(s, s.players[1], 0)
  const draw = (msLeft, draft = '') =>
    render(390, 664, { ...state, draft }, state.clock.deadline - msLeft).svg
  assert.doesNotMatch(draw(10001), /clock-urgent/)
  assert.match(draw(10000), /clock-urgent/)
  assert.match(draw(9550, 'A'), /--phase:-450ms/)
  assert.match(draw(8550, 'AB'), /--phase:-450ms/)
  assert.match(draw(1), /clock-urgent/)
  assert.doesNotMatch(draw(0), /clock-urgent/)
})

test('phone: all tile grids fit, targets ≥24px and timer reads from the absolute deadline', () => {
  for (let i = 1; i <= 11; i++) {
    const s = create(i)
    for (let j = 0; j < i; j++) guess(s, j, 'STONE', 0)
    for (let j = 0; j < i - 1; j++) guess(s, j, 'CRATE', 0)
    for (const w of [320, 360, 375, 390, 393, 402, 414, 428, 430, 440, 490])
      for (let h = 480; h <= Math.min(w * 2.06, 930); h += 15) {
        const state = { ...view(s, s.players[0], 0), draft: '', colorBlind: w % 2 === 1 }
        const { stats, controls, svg, remaining } = render(w, h, state, 5000)
        assert.equal(stats.length, i)
        if (i > 1) assert.equal(remaining, 55)
        assert(!/undefined|NaN|Infinity/.test(svg))
        for (const a of stats) {
          assert(a.tw > 0 && a.th > 0 && a.x >= 0 && a.x + a.bw <= w + 0.01)
          if (a.index >= 0) assert(a.tw < stats[0].tw && a.th < stats[0].th)
          for (const b of stats)
            if (a !== b)
              assert(
                a.x + a.bw <= b.x || b.x + b.bw <= a.x || a.y + a.bh <= b.y || b.y + b.bh <= a.y
              )
        }
        for (const a of controls) {
          assert(a.width >= 24 && a.height >= 24)
          assert(a.x >= 0 && a.y >= 0 && a.x + a.width <= w + 0.01 && a.y + a.height <= h + 0.01)
          for (const b of controls)
            if (a !== b)
              assert(
                a.x + a.width <= b.x + 0.01 ||
                  b.x + b.width <= a.x + 0.01 ||
                  a.y + a.height <= b.y + 0.01 ||
                  b.y + b.height <= a.y + 0.01,
                JSON.stringify({ w, h, a, b })
              )
        }
      }
  }
})
test('eleven seats, balanced side grids and rematch in the same room', () => {
  const s = emptyRoom('HERD', 0)
  for (let i = 0; i < 11; i++) join(s, 'seat' + i, 'Guest ' + i, 0)
  assert.throws(() => join(s, 'extra', 'Extra', 0), /room is full/)
  const ids = s.players.map((p) => p.id)
  const word = s.answer
  for (let i = 0; i < 11; i++) guess(s, i, word, 10)
  assert.equal(s.stage, 'over')
  act(s, s.players[0], { type: 'start' }, 20)
  assert.equal(s.room, 'HERD')
  assert.deepEqual(
    s.players.map((p) => p.id),
    ids
  )
  assert.equal(s.game, 2)
  assert.equal(s.previous, word)
  assert(s.players.every((p) => p.words.length === 1 && p.words[0] === word && !p.pending))
  for (const p of s.players) {
    const { stats, svg } = render(390, 664, { ...view(s, p, 20), draft: '' }, 20)
    assert.equal(stats[0].x + stats[0].bw / 2, 195)
    assert.equal(stats.filter((a) => a.x < stats[0].x).length, 5)
    assert.equal(stats.filter((a) => a.x > stats[0].x).length, 5)
    assert(!/>YOU<|>\d\s*\/\s*6</.test(svg))
  }
})
test('sleeping sheep reflect each away player’s solve even before the row reveals', () => {
  const s = create(3)
  const [me, winner, waiting] = s.players
  guess(s, 1, s.answer)
  disconnect(s, winner, 2)
  disconnect(s, waiting, 3)
  const state = view(s, me, 16000)
  const { svg } = render(390, 664, state, 16000)
  assert.deepEqual(
    [...svg.matchAll(/href="#sleeping-sheep" fill="([^"]+)"/g)].map((m) => m[1]),
    ['#63dfa1', '#ffec80']
  )
})

test('disconnected players have an Away removal overlay without a countdown at every board size', () => {
  for (const n of [2, 6, 11]) {
    const s = create(n)
    for (const p of s.players.slice(1)) disconnect(s, p, 0)
    for (const [w, h] of [
      [320, 480],
      [390, 664],
      [390, 844],
      [490, 930],
    ]) {
      const state = view(s, s.players[0], 0)
      const before = render(w, h, state, 14999)
      assert.doesNotMatch(before.svg, /Away|Remove\?|#sleeping-sheep/)
      assert.doesNotMatch(before.svg, /<clipPath/)
      assert(!before.controls.some((c) => c.action.startsWith('kick-')))
      const { stats, controls, svg } = render(w, h, state, 15000)
      assert.equal(svg.match(/>Remove\?</g)?.length, n - 1)
      assert.equal(svg.match(/>Away 15s</g)?.length, n - 1)
      assert.equal(svg.match(/#sleeping-sheep/g)?.length, n - 1)
      assert.doesNotMatch(svg, />54s</)
      for (const { index, x, y, bw, bh } of stats.slice(1)) {
        assert(svg.includes(`<clipPath id="away-${index}">`))
        assert(svg.includes(`clip-path="url(#away-${index})"`))
        const p = s.players[index + 1]
        const btn = controls.find((c) => c.action === 'kick-' + p.id)
        assert.equal(btn.name, 'Remove disconnected player ' + p.name + '? Away 15s')
        assert(
          btn.x >= 0 && btn.x + btn.width <= w && btn.y >= y && btn.y + btn.height <= y + bh + 0.01
        )
        assert.equal(btn.x, x)
        assert.equal(btn.width, bw)
        assert(Math.abs(btn.y + btn.height - y - bh) < 0.01)
        assert(btn.height >= 6 * stats[index + 1].th)
        assert(btn.x + btn.width <= stats[0].x || btn.x >= stats[0].x + stats[0].bw)
      }
    }
  }
})
function lateEntry() {
  const s = create(2)
  for (let round = 0; round < 2; round++) {
    guess(s, 0, 'CRANE', 1)
    guess(s, 1, 'STUNG', 2)
  }
  guess(s, 0, 'LEMON', 3)
  assert.equal(s.clock.deadline, 60003)
  const p = join(s, 'late', 'Late', 4)
  advance(s, 4)
  assert.equal(view(s, s.players[0], 0).deadline, null)
  assert(!JSON.stringify(view(s, p, 4)).includes('LEMON'))
  return { s, p }
}
test('late player catches up from row one, rejoins and gets all six guesses', () => {
  const { s, p } = lateEntry()
  assert.equal(render(390, 664, { ...view(s, p, 4), draft: '' }, 4).message, 'Catching up')
  guess(s, 2, 'ELECT', 5)
  assert.deepEqual(p.words, ['ELECT'])
  assert.equal(s.round, 2)
  assert.equal(p.pending, '')
  assert.throws(() => guess(s, 2, 'PIVOT', 6, true))
  assert.throws(() => act(s, p, { type: 'guess', word: 'STONE', game: s.game, round: 0 }, 7))
  disconnect(s, p, 7)
  assert.equal(join(s, 'late', 'Late', 8), p)
  assert.deepEqual(p.words, ['ELECT'])
  guess(s, 2, 'STONE', 9)
  assert.equal(s.round, 2)
  guess(s, 2, 'AUDIO', 10)
  assert.equal(p.pending, 'AUDIO')
  assert(!JSON.stringify(view(s, s.players[0], 10)).includes('AUDIO'))
  guess(s, 1, 'STUNG', 11)
  assert.equal(s.round, 3)
  assert.deepEqual(p.words, ['ELECT', 'STONE', 'AUDIO'])
  for (let round = 3; round < 6; round++)
    for (let j = 0; j < 3; j++) guess(s, j, 'STONE', 20 + round)
  assert.equal(s.stage, 'over')
  assert.equal(p.words.length, 6)
  act(s, s.players[0], { type: 'start' }, 100)
  assert.deepEqual(p.words, [s.previous])
})
test('timeout help is matched for the live row and a player catching up', () => {
  const { s, p } = lateEntry()
  guess(s, 2, 'STONE', 5)
  assert.equal(s.clock.kind, 'group')
  const late = answerPool(s.answer, p.words)
  const live = answerPool(s.answer, s.players[1].words)
  advance(s, s.clock.deadline)
  assert.equal(p.auto, 1)
  assert.equal(s.players[1].auto, 2)
  assert.equal(s.players[0].pending, 'LEMON')
  assert.notEqual(p.words[1], s.players[1].pending)
  assert(Math.abs(late.gain(p.words[1]) - live.gain(s.players[1].pending)) < 0.1)
  assert(dictionary.has(p.words[1]))
  assert.notEqual(p.words[1], s.answer)
})

test('a full room gets distinct guesses with similar bits after different openers', () => {
  const openers = [
    'CRANE',
    'STUNG',
    'STONE',
    'LEMON',
    'AUDIO',
    'TRAIL',
    'STARE',
    'PLANT',
    'BRUSH',
    'SLATE',
    'FLASK',
  ]
  const s = create(openers.length)
  openers.forEach((word, i) => guess(s, i, word))
  advance(s, s.clock.deadline)
  assert.equal(s.round, 2)
  const gains = s.players.map((p) => {
    const [first, word] = p.words
    assert(dictionary.has(word) && word !== s.answer && word !== first)
    assert.equal(p.auto, 1)
    return answerPool(s.answer, [first]).gain(word)
  })
  assert.equal(new Set(s.players.map((p) => p.words[1])).size, 11)
  assert(Math.max(...gains) - Math.min(...gains) < 0.1)
})

test('last player timer resolves one catch-up row at a time, never an entire backlog', () => {
  const { s, p } = lateEntry()
  guess(s, 1, 'STUNG', 5)
  assert.equal(s.clock.kind, 'off')
  advance(s, 240000)
  assert.deepEqual(p.words, [])
  guess(s, 2, 'CRANE', 240001)
  assert.equal(s.clock.deadline, 300001)
  assert.throws(() => act(s, p, { type: 'guess', game: s.game, round: 0, word: 'ELITE' }, 240002))
  advance(s, 300001)
  assert.equal(p.words.length, 2)
  assert.equal(p.auto, 1)
  assert.equal(s.clock.deadline, 360001)
  assert.equal(s.round, 2)
  advance(s, 360001)
  assert.equal(s.round, 3)
  assert.equal(p.words.length, 3)
  assert.equal(view(s, s.players[0], 0).deadline, null)
})
test('a late solve releases the waiting room, and a disabled timer stays off', () => {
  const { s, p } = lateEntry()
  act(s, s.players[0], { type: 'timer', seconds: 0 }, 5)
  guess(s, 1, 'STUNG', 6)
  advance(s, 99999)
  assert.equal(p.words.length, 0)
  guess(s, 2, 'EVICT', 100000)
  assert.equal(s.round, 3)
  assert.equal(p.words.length, 1)
  assert.equal(view(s, p, 100000).players[0].solved, true)
})
test('timeout help follows revealed solves and falls as a late player catches up', () => {
  const s = create(3),
    p = s.players[2]
  assert.equal(s.seconds, 60)
  guess(s, 0, s.answer)
  guess(s, 1, 'STUNG')
  assert.equal(timeoutHelp(s, p), 0)
  guess(s, 2, 'CRANE')
  assert.equal(timeoutHelp(s, p), 0.5)
  guess(s, 1, s.answer)
  assert.equal(timeoutHelp(s, p), 0.5)
  guess(s, 2, 'LEMON')
  assert.equal(timeoutHelp(s, p), 1)
  const { s: room, p: late } = lateEntry()
  assert.equal(timeoutHelp(room, late), 2 / 3)
  guess(room, 2, 'AUDIO')
  assert.equal(timeoutHelp(room, late), 1 / 3)
  guess(room, 2, 'STONE')
  assert.equal(timeoutHelp(room, late), 0)
})
test('identical guesses get exact gain parity on different timeout words', () => {
  const s = create(11)
  for (let i = 0; i < 11; i++) guess(s, i, 'STONE')
  advance(s, s.clock.deadline)
  const pool = answerPool(s.answer, ['STONE'])
  const words = s.players.map((p) => p.words[1])
  assert.equal(new Set(words).size, 11)
  assert.equal(new Set(words.map((w) => pool.gain(w))).size, 1)
  const sameGain = answers.filter((w) => pool.gain(w) === pool.gain(words[0]))
  assert.equal(
    words.filter((w) => answers.includes(w)).length,
    Math.min(sameGain.length, words.length)
  )
})

test('timeouts are strictly below the weakest timely gain or tied at zero', () => {
  const s = create(4)
  for (let i = 0; i < 4; i++) guess(s, i, 'STONE')
  const pool = answerPool(s.answer, ['STONE'])
  for (const timely of ['FLUFF', 'STONE']) {
    s.players[0].pending = 'ELITE'
    s.players[1].pending = timely
    const guesses = timeoutGuesses(s, s.players.slice(2))
    assert.notEqual(guesses[0], guesses[1])
    for (const word of guesses) {
      assert.notEqual(word, s.answer)
      assert(pool.gain(word) < pool.gain('ELITE'))
      if (timely === 'STONE') assert.equal(pool.gain(word), 0)
      else assert(pool.gain(word) < pool.gain(timely))
    }
  }
})

test('leader gets fewer bits, tied ranks match, new players start neutral, and catch-up helps', () => {
  const s = create(4)
  const [a, b, c, d] = s.players
  for (let i = 0; i < 4; i++) guess(s, i, 'STONE')
  const neutral = targetBits(s, d)
  s.standings = [a, b, c].map(({ id, name }, i) => ({
    id,
    name,
    wins: 1,
    played: 1,
    solved: 1,
    guesses: i ? 4 : 2,
  }))
  assert(targetBits(s, a) < neutral)
  assert.equal(targetBits(s, d), neutral)
  assert(targetBits(s, b) > neutral)
  assert.equal(targetBits(s, b), targetBits(s, c))
  const pool = answerPool(s.answer, ['STONE'])
  const gain = (p) => pool.gain(timeoutGuesses(s, [p])[0])
  const ordinary = gain(a)
  assert(ordinary < gain(b))
  s.round += 3
  assert(gain(a) > ordinary)
})
test('after a manual opener, repeated timeouts spend distinct guesses and cannot win', () => {
  const s = create(2)
  guess(s, 0, s.answer)
  guess(s, 1, 'CRANE')
  for (let i = 1; i < 6; i++) advance(s, s.clock.deadline)
  const p = s.players[1]
  assert.equal(s.stage, 'over')
  assert.equal(new Set(p.words).size, 6)
  assert(p.words.every((w) => dictionary.has(w) && w !== s.answer))
})
test('instant start, manual same-room rematch and previous answer submitted exactly once', () => {
  const s = emptyRoom('TEST', 0)
  const a = join(s, 'a', 'A', 1, true)
  assert.equal(s.stage, 'playing')
  assert.equal(s.game, 1)
  assert.deepEqual(a.words, [])
  const b = join(s, 'b', 'B', 2, true)
  const answer = s.answer
  guess(s, 0, answer, 3)
  guess(s, 1, answer, 4)
  const preview = render(390, 664, view(s, b, 1004), 1004)
  assert.match(preview.svg, />Next game</)
  assert.doesNotMatch(preview.svg, /Next in/)
  advance(s, 5004)
  assert.equal(s.game, 1)
  act(s, b, { type: 'start', game: 1 }, 5005)
  assert.equal(s.game, 2)
  assert.equal(s.round, 1)
  assert.equal(s.nextGameAt, undefined)
  assert.equal(s.room, 'TEST')
  const late = join(s, 'c', 'C', 5006, true)
  join(s, 'c', 'C', 5007, true)
  for (const p of [a, b, late]) assert.deepEqual(p.words, [answer])
})
test('a creator with no preference gets the same scored opener as the guest without Enter', () => {
  for (const starter of [0, 1]) {
    const s = emptyRoom('TEST', 0)
    const a = join(s, 'a', 'Creator', 0)
    const b = join(s, 'b', 'Guest', 0, true)
    const answer = s.answer
    guess(s, 0, answer, 1)
    guess(s, 1, answer, 2)
    act(s, s.players[starter], { type: 'start', game: 1 }, 3)
    assert.equal(s.round, 1)
    for (const p of [a, b]) {
      const state = view(s, p, 5003)
      assert.deepEqual(state.players[0].words, [answer])
      assert.equal(state.players[0].pending, '')
      assert(state.players.every((player) => player.rows.length === 1))
      assert.equal(render(390, 664, state, 5003).message, 'Your turn')
    }
  }
})
test('any player can rematch, opted-out players keep row one and stale starts cannot reset play', () => {
  const s = create(2),
    [a, b] = s.players
  act(s, a, { type: 'prefill', enabled: true }, 1)
  act(s, b, { type: 'prefill', enabled: false }, 1)
  join(s, b.token, b.name, 1)
  guess(s, 0, s.answer, 2)
  guess(s, 1, s.answer, 2)
  act(s, b, { type: 'start', game: 1 }, 3)
  assert.equal(s.game, 2)
  assert.equal(a.pending, 'EVICT')
  assert.equal(s.clock.kind, 'off')
  assert.equal(b.pending, '')
  assert.deepEqual(b.words, [])
  assert.throws(() => act(s, a, { type: 'start', game: 1 }, 4))
  guess(s, 1, 'CRANE', 5)
  assert.deepEqual(a.words, ['EVICT'])
  assert.deepEqual(b.words, ['CRANE'])
  advance(s, 5002)
  assert.equal(s.game, 2)
})
test('everyone sees a solved row immediately but only the solver unlocks letters', () => {
  const s = create(2),
    [me] = s.players
  guess(s, 0, 'LEMON')
  guess(s, 1, 'CRANE')
  guess(s, 0, 'EVICT')
  const waiting = view(s, me, 5)
  assert.equal(waiting.players[0].pending, '')
  assert.equal(waiting.players[0].solved, true)
  assert.equal(waiting.players[0].rows.at(-1), 'ggggg')
  assert.deepEqual(waiting.players[1].words, ['CRANE'])
  assert.equal(render(390, 664, waiting, 5).message, 'GOD MODE')
  const guest = view(s, s.players[1], 5)
  const peer = guest.players[1]
  assert.equal(peer.solved, true)
  assert.equal(peer.pending, false)
  assert.equal(peer.words, undefined)
  assert.equal(peer.rows.length, 2)
  assert.equal(peer.rows[1], 'ggggg')
  assert(!JSON.stringify(guest).includes('EVICT'))
  const board = render(390, 664, guest, 5)
  assert.equal(board.message, 'Your turn')
  assert.match(board.descriptions[1], /correct, correct, correct, correct, correct/)
  assert.doesNotMatch(board.descriptions[1], /submitted/)
  assert.equal(s.round, 1)
  guess(s, 1, 'STUNG')
  assert.deepEqual(view(s, s.players[1], 6).players[1].rows, peer.rows)
  const revealed = view(s, me, 6)
  assert.equal(revealed.players[0].rows.at(-1), 'ggggg')
  assert.equal(revealed.players[0].solved, true)
  assert.deepEqual(revealed.players[1].words, ['CRANE', 'STUNG'])
  assert.equal(render(390, 664, revealed, 6).message, 'GOD MODE')
})

test('scoreboard counts ties, misses and solves and resets for another room', () => {
  const s = create(3)
  const [a, b, c] = s.players
  guess(s, 0, 'EVICT')
  guess(s, 1, 'EVICT')
  assert.equal(view(s, c, 2).standings, undefined)
  for (let i = 0; i < 6; i++) guess(s, 2, 'CRANE')
  const stats = (p) => s.standings.find((entry) => entry.id === p.id)
  assert.equal(stats(a).wins, 1)
  assert.equal(stats(b).wins, 1)
  assert.equal(stats(c).wins, 0)
  assert.equal(stats(c).solved, 0)
  act(s, b, { type: 'start', game: 1 }, 3)
  assert.equal(view(s, a, 4).standings, undefined)
  s.answer = 'STONE'
  guess(s, 0, 'CRANE', 5)
  guess(s, 1, 'CRANE', 5)
  guess(s, 2, 'STONE', 5)
  guess(s, 0, 'STONE', 6)
  guess(s, 1, 'STONE', 6)
  assert.equal(stats(a).guesses / stats(a).solved, 2)
  assert.equal(stats(c).guesses / stats(c).solved, 2)
  assert.equal(stats(c).played, 2)
  assert.equal(stats(c).wins, 1)
  assert.equal(create(1).standings, undefined)
})

test('difficulty follows the selected opener and only manual second guesses earn awards at game end', () => {
  const s = create(3)
  const [a, b, c] = s.players
  const screen = (watching) => render(390, 664, { ...view(s, a, 10), watching }, 10)
  guess(s, 0, 'CRANE')
  guess(s, 1, 'STONE')
  guess(s, 2, 'CRANE')
  guess(s, 0, 'EVICT')
  guess(s, 1, 'STONE')
  guess(s, 2, 'EVICT')
  assert.equal(view(s, a, 4).recap, undefined)
  assert.equal(view(s, b, 4).recap, undefined)
  guess(s, 1, 'EVICT')
  const result = view(s, b, 5)
  const count = (word) => answers.filter((w) => score(word, w) === score(word, s.answer)).length
  assert.deepEqual(result.recap.openings, {
    [a.id]: count('CRANE'),
    [b.id]: count('STONE'),
    [c.id]: count('CRANE'),
  })
  assert.equal(screen().subline, 'Very easy · 20 left after CRANE')
  assert.equal(screen(b.id).subline, 'Medium · 106 left after STONE')
  assert.deepEqual(
    result.recap.best.map((g) => g.id),
    [a.id, c.id]
  )
  assert.equal(result.recap.best[0].bits, Math.log2(count('CRANE')))
  assert.deepEqual(result.recap.worst, [{ id: b.id, word: 'STONE', bits: 0 }])
  assert.match(secondGuesses(result)[0], /Friend 0 and Friend 2 · EVICT/)
  assert.deepEqual([1, 29, 30, 87, 88, 178, 179, 377, 378].map(difficulty), [
    'Very easy',
    'Very easy',
    'Easy',
    'Easy',
    'Medium',
    'Medium',
    'Hard',
    'Hard',
    'Very hard',
  ])
  act(s, a, { type: 'start' }, 11)
  assert.equal(view(s, a, 11).recap, undefined)
  for (let i = 0; i < 3; i++) guess(s, i, s.answer, 12)
  assert.equal(view(s, b, 12).recap.openings[b.id], count('EVICT'))
  const sweep = view(s, b, 12)
  assert.equal(sweep.recap.best.length, 3)
  assert.deepEqual(sweep.recap.worst, [])
  assert.equal(secondGuesses(sweep).length, 1)
})

test('a timeout on row two stays ineligible after another timeout, rejoin and checkpoint', () => {
  let s = create(3)
  for (let i = 0; i < 3; i++) guess(s, i, 'STONE')
  guess(s, 0, 'EVICT', 2)
  guess(s, 1, 'CLOUD', 2)
  advance(s, s.clock.deadline)
  guess(s, 1, 'EVICT', 70000)
  advance(s, s.clock.deadline)
  assert.equal(s.players[2].auto, 2)
  act(s, s.players[2], { type: 'leave' }, 140000)
  s = upgradeRoom(structuredClone(checkpoint(s, 0)))
  const back = join(s, 'token2', 'Back', 140001)
  assert.equal(back.autoSecond, true)
  const { best, worst } = view(s, back, 140002).recap
  assert.deepEqual(
    best.map((g) => g.word),
    ['EVICT']
  )
  assert.deepEqual(
    worst.map((g) => g.word),
    ['CLOUD']
  )
  act(s, back, { type: 'start' }, 140003)
  assert.equal(back.autoSecond, false)
})

test('second-guess solves share Best even when a miss gained more bits', () => {
  const s = create(3)
  const [a, b, c] = s.players
  guess(s, 0, 'ELECT')
  guess(s, 1, 'CRANE')
  guess(s, 2, 'FLUFF')
  guess(s, 0, 'EVICT')
  guess(s, 1, 'EVICT')
  guess(s, 2, 'SLATE')
  guess(s, 2, 'EVICT')
  const result = view(s, c, 10)
  const { best, worst } = result.recap
  assert.deepEqual(
    best.map((g) => g.id),
    [a.id, b.id]
  )
  assert.deepEqual(
    worst.map((g) => g.id),
    [c.id]
  )
  assert(best[0].bits < best[1].bits)
  assert(best[1].bits < worst[0].bits)
  assert.equal(secondGuesses(result, true)[0], 'Best · Friend 0 and Friend 1 · EVICT 🎯')
})

test('without a row-two solve, compare manual guesses by bits and skip an all-miss tie', () => {
  for (const tie of [true, false]) {
    const s = create(2)
    guess(s, 0, 'STONE')
    guess(s, 1, 'STONE')
    guess(s, 0, 'CLOUD')
    guess(s, 1, tie ? 'CLOUD' : 'STONE')
    guess(s, 0, 'EVICT')
    guess(s, 1, 'EVICT')
    const result = view(s, s.players[0], 10)
    if (tie) assert.deepEqual(secondGuesses(result), [])
    else {
      assert.equal(result.recap.best[0].word, 'CLOUD')
      assert.equal(result.recap.worst[0].word, 'STONE')
    }
  }
})
