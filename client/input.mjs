import { turnState, canGuess } from '../shared/turn.mjs'

// Only local input is mutable here. The room snapshot owns all accepted guesses.
// Editing -> sending -> submitted/solved/finished or a new editable row.
// A rejected guess restores the draft. Reconnect can only retry the exact same turn.
export class GuessInput {
  state = { kind: 'inactive' }

  get draft() {
    return this.state.word ?? ''
  }

  get editable() {
    return this.state.kind === 'editing'
  }

  edit(key) {
    if (!this.editable) return
    if (key === 'Reset') this.state.word = ''
    else if (key === 'Backspace') this.state.word = this.draft.slice(0, -1)
    else if (/^[A-Z]$/.test(key) && this.draft.length < 5) this.state.word += key
  }

  submit(hard) {
    if (!this.editable || this.draft.length !== 5) return
    this.state = { ...this.state, kind: 'sending', hard }
    return this.request()
  }

  request() {
    if (this.state.kind !== 'sending') return
    const { game, round, word, hard } = this.state
    return { type: 'guess', game, round, word, hard }
  }

  reject() {
    if (this.state.kind === 'sending') this.state.kind = 'editing'
  }

  observe(room) {
    const me = room.players[0]
    const turn = turnState(room, me)
    const row = { id: me.id, game: room.game, round: me.words.length }
    const sameRow =
      this.state.id === row.id && this.state.game === row.game && this.state.round === row.round
    if (!canGuess(turn)) this.state = { kind: turn, ...row }
    else if (!sameRow || (!this.editable && this.state.kind !== 'sending')) {
      this.state = { kind: 'editing', ...row, word: '' }
    }
  }
}

// An immediate solve is displayed as a scored row before the shared
// checkpoint. Keep its receipt until the room catches up as well.
export function receiptFor(room, previous, submitted) {
  const me = room.players[0]
  const word = me.pending || me.words[room.round]
  if (!word || room.stage !== 'playing') return null
  if (
    previous?.id === me.id &&
    previous.room === room.room &&
    previous.game === room.game &&
    previous.round === room.round &&
    previous.word === word
  )
    return previous
  return {
    room: room.room,
    id: me.id,
    game: room.game,
    round: room.round,
    word,
    hard: submitted?.hard ?? false,
  }
}
