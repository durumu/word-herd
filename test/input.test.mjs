import assert from 'node:assert/strict'
import test from 'node:test'
import { GuessInput, receiptFor } from '../client/input.mjs'
import { clockPhase } from '../shared/turn.mjs'

function snapshot(player = {}, room = {}) {
  const me = { id: 'seat', words: [], pending: '', solved: false, ...player }
  return { stage: 'playing', game: 1, round: 0, players: [me], ...room }
}

function editing() {
  const input = new GuessInput()
  input.observe(snapshot())
  for (const key of 'CRANE') input.edit(key)
  return input
}

test('only one guess can be in flight, rejection restores the editable word', () => {
  const input = editing()
  const guess = input.submit(true)
  assert.deepEqual(guess, { type: 'guess', game: 1, round: 0, word: 'CRANE', hard: true })
  input.edit('Reset')
  assert.equal(input.submit(false), undefined)
  input.observe(snapshot())
  assert.deepEqual(input.request(), guess)
  input.reject()
  assert.equal(input.draft, 'CRANE')
  input.edit('Backspace')
  assert.equal(input.submit(false), undefined)
  input.edit('E')
  assert.equal(input.submit(false).hard, false)
})

test('reconnecting cannot replay a guess after a seat change, rematch, timeout or acknowledgement', () => {
  for (const next of [
    snapshot({ id: 'replacement' }),
    snapshot({}, { game: 2 }),
    snapshot({ words: ['CRATE'] }, { round: 1 }),
    snapshot({ pending: 'CRANE' }),
    snapshot({}, { stage: 'over' }),
  ]) {
    const input = editing()
    input.submit(false)
    input.observe(next)
    assert.equal(input.request(), undefined)
    assert.equal(input.draft, '')
  }
})

test('a submitted solution locks input until scored and a catch-up row accepts a new word', () => {
  const input = editing()
  input.submit(false)
  input.observe(snapshot({ pending: 'CRANE' }))
  assert.equal(input.state.kind, 'submitted')
  input.reject()
  assert.equal(input.editable, false)
  input.observe(snapshot({ words: ['CRANE'], solved: true }, { round: 1 }))
  assert.equal(input.state.kind, 'solved')
  input.observe(snapshot({ words: ['CRANE'] }, { game: 2, round: 3 }))
  assert(input.editable)
  assert.equal(input.draft, '')
})

test('clock transitions agree at both edges of the shared countdown', () => {
  const clock = { kind: 'group', startsAt: 120000, deadline: 180000 }
  assert.equal(clockPhase(clock, 119999), 'quiet')
  assert.equal(clockPhase(clock, 120000), 'group')
  assert.equal(clockPhase(clock, 180000), 'expired')
})

test('instant solution keeps its own receipt through reconnect until the group reveal', () => {
  const me = { words: ['CRANE'], solved: true }
  const room = { room: 'HERD' }
  const receipt = receiptFor(snapshot(me, room), null, { hard: true })
  assert.deepEqual(receipt, {
    room: 'HERD',
    id: 'seat',
    word: 'CRANE',
    game: 1,
    round: 0,
    hard: true,
  })
  assert.equal(receiptFor(snapshot(me, room), receipt), receipt)
  assert.equal(receiptFor(snapshot(me, { ...room, round: 1 }), receipt), null)
})
