import { finishGame } from './standings.mjs'
import {
  canGuess,
  turnState,
  timerOptions,
  inactivityOptions,
  defaultCountdown,
  defaultIdleSeconds,
  clockPhase,
} from '../shared/turn.mjs'
import { answers } from './words.mjs'
import { pick, score, clueError, timeoutWord, dictionary } from './rules.mjs'

// Other failures (a late packet, for example) aren't word validation errors.
class InvalidGuess extends Error {
  constructor(reason, message) {
    super(message)
    this.invalidGuess = reason
  }
}

export const seatGrace = 30 * 60 * 1000
const answerHistoryLimit = 100
const stopped = () => ({ kind: 'off' })
export const emptyRoom = (room, now) => ({
  room,
  players: [],
  stage: 'lobby',
  clock: stopped(),
  seconds: defaultCountdown,
  idleSeconds: defaultIdleSeconds,
  game: 0,
  round: 0,
  expires: now + 120000,
})
const solved = (s, p) => p.words.includes(s.answer)
const inGodMode = (s, p) => solved(s, p) || p.pending === s.answer
// A seat exists until it leaves, is removed, or its reconnect window expires.
// Turn state is derived from the accepted guesses, independent of connectivity.
export const isAway = (p) => p.connection.state === 'away'
const online = () => ({ state: 'online' })
const away = (until) => ({ state: 'away', until })
// Keep the old wire/storage fields so the prior deployment can read this row.
export function checkpoint(s, alarmAt) {
  const { clock, players, ...room } = s
  return {
    ...room,
    alarmAt,
    pausedClock: clock.kind === 'paused' ? clock : null,
    last: clock.kind === 'last' ? clock.id : null,
    deadline: clock.kind === 'last' ? clock.deadline : null,
    groupClock: clock.kind === 'group' ? { game: s.game, round: s.round, clock } : null,
    players: players.map(({ connection, ...p }) => ({ ...p, offline: connection.until || 0 })),
  }
}
export function upgradeRoom(s) {
  // Rooms that disabled the old combined timer should stay untimed.
  s.idleSeconds ??= s.seconds ? defaultIdleSeconds : 0
  delete s.nextGameAt
  delete s.alarmAt
  const group = s.groupClock
  s.clock = s.deadline
    ? { kind: 'last', id: s.last, deadline: s.deadline }
    : s.stage === 'playing' && group?.game === s.game && group.round === s.round
      ? group.clock
      : stopped()
  if (s.stage === 'playing' && s.pausedClock) s.clock = s.pausedClock
  delete s.pausedClock
  delete s.groupClock
  delete s.last
  delete s.deadline
  for (const p of s.players) {
    p.connection ??= p.offline ? away(p.offline) : online()
    delete p.offline
  }
  return s
}
// Mark the whole batch before advancing. Otherwise a wake after the deadline
// can charge a timeout to another seat that has also disconnected.
export function disconnectSeats(s, players, now) {
  for (const p of players) if (!isAway(p)) p.connection = away(now + seatGrace)
  advance(s, now)
}
export function disconnect(s, p, now) {
  disconnectSeats(s, [p], now)
}
const needsGuess = (s, p) => canGuess(turnState(s, p, solved(s, p)))
const missing = (s) => s.players.filter((p) => needsGuess(s, p))

export function timeoutHelp(s, p) {
  // Only revealed solves count. A pending guess should give nothing away.
  const others = s.players.filter((other) => other !== p)
  const finished = others.filter((other) => solved(s, other)).length
  const behind = Math.min(1, (s.round - p.words.length) / 3)
  return Math.max(behind, finished / Math.max(1, others.length))
}
export const host = (s) => s.players.find((p) => !isAway(p))
function validName(s, name, me) {
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  if (!/^[\p{L}\p{N} ._’'-]{1,14}$/u.test(name))
    throw Error('Use 1–14 letters or numbers for your name.')
  if (s.players.some((p) => p !== me && p.name.toLowerCase() === name.toLowerCase()))
    throw Error('That name is taken.')
  return name
}

// The token stays private. A fresh seat ID keeps old sockets and receipts
// from writing to a new seat, even if it belongs to the same browser.
function removeSeat(s, player) {
  s.players = s.players.filter((p) => p !== player)
  const { id, token, words, pending, auto } = player
  if (s.standings?.some((row) => row.id === id) || words.length || pending) {
    s.returning ??= {}
    s.returning[token] = { id, words, pending, auto }
  }
}
export function join(s, token, name, now, prefill) {
  const existing = s.players.find((p) => p.token === token)
  // Older tabs omit this preference. Keep any explicit choice on reconnect.
  if (existing) {
    existing.connection = online()
    if (typeof prefill === 'boolean') existing.prefill = prefill
    return existing
  }
  if (s.players.length >= 11) throw Error('This room is full.')
  name = validName(s, name)
  const saved = s.returning?.[token]
  const player = {
    token,
    id: crypto.randomUUID(),
    name,
    words: [],
    pending: '',
    auto: -1,
    connection: online(),
    prefill: prefill !== false,
  }
  if (saved) {
    const score = s.standings?.find((row) => row.id === saved.id)
    if (score) Object.assign(score, { id: player.id, name })
    delete s.returning[token]
  }
  s.players.push(player)
  if (s.stage === 'lobby') startGame(s)
  else if (saved?.words) {
    player.words = saved.words
    player.auto = saved.auto
    if (saved.pending) {
      if (player.words.length < s.round || s.stage === 'over') player.words.push(saved.pending)
      else player.pending = saved.pending
    }
  } else if (s.stage === 'playing' && player.prefill && s.previous)
    submit(s, player, s.previous, now)
  return player
}
function startGame(s) {
  for (const [token, { id }] of Object.entries(s.returning ?? {})) {
    if (s.standings?.some((row) => row.id === id)) s.returning[token] = { id }
    else delete s.returning[token]
  }
  delete s.photoFinish
  // Old rooms only retained the previous answer and the current game.
  // The history stays in the existing checkpoint, never in player views.
  s.recentAnswers ??= s.previous ? [s.previous] : []
  s.previous = s.answer || ''
  if (s.previous) {
    s.recentAnswers.push(s.previous)
    if (s.recentAnswers.length > answerHistoryLimit) s.recentAnswers.shift()
  }
  const recent = new Set(s.recentAnswers)
  s.answer = pick(answers.filter((word) => !recent.has(word)))
  s.stage = 'playing'
  s.game++
  s.round = 0
  s.clock = stopped()
  for (const p of s.players) {
    p.words = []
    p.pending = p.prefill === false ? '' : s.previous
    p.auto = -1
  }
}
// Reveal guesses for completed rounds immediately. Only the live row waits
// for everyone else to submit.
function submit(s, p, word, now) {
  if (p.words.length < s.round) p.words.push(word)
  else p.pending = word
  // Only the invisible wait restarts. The first visible deadline owns this row.
  if (clockPhase(s.clock, now) === 'quiet') s.clock = stopped()
}

// Each player gets an untimed opener, even when joining a later row.
const canTimeOut = (p) => p.words.length > 0 && !isAway(p)
function updateClock(s, left, now) {
  const phase = clockPhase(s.clock, now)
  if (s.players.length < 2 || !left.some((p) => p.words.length > 0)) {
    s.clock = stopped()
    return
  }
  if (!left.some(canTimeOut)) {
    // Nobody eligible is online. Preserve the exact remaining time across
    // repeated disconnects and storage wakes instead of granting a new minute.
    if (phase === 'group' || phase === 'last')
      s.clock = { kind: 'paused', remainingMs: s.clock.deadline - now }
    else if (phase !== 'paused') s.clock = stopped()
    return
  }
  if (phase === 'paused') {
    const deadline = now + s.clock.remainingMs
    s.clock =
      left.length === 1
        ? { kind: 'last', id: left[0].id, deadline }
        : { kind: 'group', startsAt: now, deadline }
    return
  }
  if (phase === 'group') return
  if (phase === 'last') {
    // A late join can change who is outstanding without extending the row.
    if (left.length !== 1 || left[0].id !== s.clock.id)
      s.clock = { kind: 'group', startsAt: now, deadline: s.clock.deadline }
    return
  }
  if (left.length === 1) {
    s.clock = s.seconds
      ? { kind: 'last', id: left[0].id, deadline: now + s.seconds * 1000 }
      : stopped()
  } else if (s.idleSeconds && phase === 'off') {
    // The visible minute is part of the inactivity limit, never extra time.
    const deadline = now + s.idleSeconds * 1000
    const startsAt = Math.max(now, deadline - 60_000)
    s.clock = { kind: 'group', startsAt, deadline }
  }
}

export function advance(s, now) {
  for (const p of s.players) if (isAway(p) && p.connection.until <= now) removeSeat(s, p)
  if (!s.players.length) s.clock = stopped()
  if (s.stage !== 'playing' || !s.players.length) return
  let left = missing(s)
  const clock = s.clock
  if (clockPhase(clock, now) === 'expired') {
    const timedOut = left.filter(
      (p) => canTimeOut(p) && (clock.kind !== 'last' || clock.id === p.id)
    )
    if (timedOut.length) {
      // Choose once before advancing anyone, even if some are catching up.
      const words = timedOut.flatMap((p) => p.words)
      const help = timedOut.reduce((sum, p) => sum + timeoutHelp(s, p), 0) / timedOut.length
      const word = timeoutWord(words, s.answer, dictionary, help)
      for (const p of timedOut) {
        p.auto = p.words.length
        submit(s, p, word, now)
      }
    }
    s.clock = stopped()
    left = missing(s)
  }
  if (!left.length) {
    // When the last unsolved player leaves, no new row was played.
    const submitted = s.players.filter((p) => p.pending)
    for (const p of submitted) {
      p.words.push(p.pending)
      p.pending = ''
    }
    if (submitted.length) s.round++
    s.clock = stopped()
    left = missing(s)
    if (s.round === 6 || !left.length) {
      finishGame(s)
      return
    }
  }
  updateClock(s, left, now)
}
export function act(s, p, m, now) {
  if (!p || isAway(p)) throw Error('Reconnect to the room.')
  if (m.type === 'leave') removeSeat(s, p)
  else if (m.type === 'rename') {
    p.name = validName(s, m.name, p)
    const entry = s.standings?.find((row) => row.id === p.id)
    if (entry) entry.name = p.name
  } else if (m.type === 'kick') {
    const target = s.players.find((a) => a.id === m.id && isAway(a))
    if (!target) throw Error('Player is already back.')
    removeSeat(s, target)
  } else if (m.type === 'prefill') {
    p.prefill = m.enabled === true
  } else if (m.type === 'timer' || m.type === 'inactivity') {
    if (host(s) !== p) throw Error('Only the host can set the timer.')
    const idle = m.type === 'inactivity'
    const options = idle ? inactivityOptions : timerOptions
    if (!options.includes(m.seconds)) throw Error('Invalid timer setting.')
    const field = idle ? 'idleSeconds' : 'seconds'
    if (s[field] !== m.seconds) {
      s[field] = m.seconds
      // A new duration applies to future countdowns, never to one on screen.
      if (idle && clockPhase(s.clock, now) === 'quiet') s.clock = stopped()
    }
  } else if (m.type === 'start') {
    if (s.stage !== 'over' || (m.game !== undefined && m.game !== s.game))
      throw Error('Game already started.')
    startGame(s)
  } else if (m.type === 'guess') {
    if (!needsGuess(s, p) || s.game !== m.game || p.words.length !== m.round)
      throw Error('Guess already resolved.')
    if (!dictionary.has(m.word)) throw new InvalidGuess('dictionary', 'Word not in list')
    if (m.hard) {
      const error = clueError(p.words, m.word, s.answer)
      if (error) throw new InvalidGuess('clue', error)
    }
    submit(s, p, m.word, now)
  } else throw Error('Unknown action')
  advance(s, now)
}
// Everyone sees a confirmed solve immediately. Only authorized viewers get
// the letters. The shared row stays buffered until everyone submits.
function playerView(s, p, me, canSeeWords) {
  const visible = p === me || canSeeWords
  const hit = p.pending === s.answer
  const words = hit ? [...p.words, p.pending] : p.words
  return {
    name: p.name,
    id: p.id,
    offline: isAway(p) ? p.connection.until : 0,
    offlineSince: isAway(p) ? p.connection.until - seatGrace : undefined,
    rows: words.map((w) => score(w, s.answer)),
    solved: inGodMode(s, p),
    words: visible ? words : undefined,
    pending: visible ? (hit ? '' : p.pending) : !hit && Boolean(p.pending),
    auto: p.auto,
  }
}

export function view(s, me, now, joining = false) {
  // Hide a shared countdown while this player is still choosing an opener.
  const clock = (me.words.length || me.pending) && s.clock.kind !== 'paused' ? s.clock : stopped()
  const canSeeWords = s.stage === 'over' || inGodMode(s, me)
  return {
    room: s.room,
    stage: s.stage,
    game: s.game,
    round: s.round,
    serverNow: now,
    seconds: s.seconds,
    idleSeconds: s.idleSeconds,
    previous: s.previous,
    photoFinish: s.photoFinish,
    answer: s.stage === 'over' ? s.answer : undefined,
    standings: joining || s.stage === 'over' ? s.standings : undefined,
    host: host(s)?.id,
    clock,
    deadline: clock.kind === 'last' ? clock.deadline : null,
    players: [me, ...s.players.filter((a) => a !== me)].map((p) =>
      playerView(s, p, me, canSeeWords)
    ),
  }
}
