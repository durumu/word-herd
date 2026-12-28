import { gameRecap } from './recap.mjs'
import { subscription } from './push.mjs'
import { reactions } from '../shared/reactions.mjs'
import {
  act,
  advance,
  checkpoint,
  disconnect,
  disconnectSeats,
  emptyRoom,
  isAway,
  seatGrace,
  join,
  upgradeRoom,
  view,
} from './room.mjs'

// Old connections may only have a token. A modern attachment must match
// the seat ID too, including after a player leaves and rejoins the same room.
function seatFor(room, auth) {
  if (!auth) return
  return room.players.find((p) => p.token === auth.token && (!auth.id || p.id === auth.id))
}

function wakeTime(s) {
  const away = s.players.filter(isAway).map((p) => p.connection.until)
  // With nobody watching, prune all seats together. Any earlier join also prunes.
  const seatExpiry =
    away.length && away.length === s.players.length ? Math.max(...away) : Math.min(...away)
  return Math.min(s.expires, s.clock.deadline || Infinity, seatExpiry)
}

// Only pending guesses and post-game departures can be ahead of the checkpoint.
// Each authenticated socket holds a copy. Clients receive only their own view.
function overlay(s) {
  const { revision, game, round, expires, clock } = s
  return {
    revision,
    game,
    round,
    expires,
    clock,
    away: s.players.filter(isAway).map((p) => [p.id, p.connection.until]),
    guesses: s.players.filter((p) => p.pending).map((p) => [p.id, p.pending]),
  }
}

export class RoomSession {
  lastReaction = new WeakMap()
  constructor(ctx, storageMode = 'buffered', onComplete, notify) {
    this.notify = notify
    this.onComplete = onComplete
    this.ctx = ctx
    this.buffered = storageMode === 'buffered'
  }
  async load() {
    const [room, alarm] = await Promise.all([
      this.ctx.storage.get('room'),
      this.ctx.storage.getAlarm(),
    ])
    this.alarmAt = alarm
    if (!room) return
    this.room = upgradeRoom(room)
    this.published = { game: room.game, round: room.round }
    this.completedGame = room.stage === 'over' ? room.game : null
    const revision = room.revision
    for (const ws of this.ctx.getWebSockets()) this.restore(ws.deserializeAttachment())
    if (!this.buffered && room.revision !== revision)
      await this.ctx.storage.put('room', checkpoint(room, alarm))
    this.checkSeats = true
  }
  reconcile(now, closing) {
    // After a restart some connections may be gone without a close callback.
    if (!this.checkSeats) return false
    this.checkSeats = false
    const active = new Set(
      this.ctx
        .getWebSockets()
        .filter((ws) => ws !== closing && ws.readyState === 1)
        .map((ws) => seatFor(this.room, ws.deserializeAttachment()))
    )
    const missing = this.room.players.filter((p) => !isAway(p) && !active.has(p))
    if (missing.length) disconnectSeats(this.room, missing, now)
    return missing.length > 0
  }
  restore(auth) {
    const s = this.room,
      row = auth?.row
    if (
      !row ||
      !s ||
      row.revision <= (s.revision || 0) ||
      row.game !== s.game ||
      row.round !== s.round
    )
      return
    if (!s.players.some((p) => p.token === auth.token && p.id === auth.id)) return
    for (const [id, until] of row.away) {
      const p = s.players.find((a) => a.id === id)
      if (p) p.connection = { state: 'away', until }
    }
    for (const [id, word] of row.guesses) {
      const p = s.players.find((a) => a.id === id)
      if (p) p.pending = word
    }
    s.revision = row.revision
    s.clock = row.clock
    s.expires = row.expires
  }
  async create(code, now) {
    this.completedGame = null
    this.published = null
    this.room = emptyRoom(code, now)
    await this.publish(now)
  }
  schedule(now) {
    const next = wakeTime(this.room)
    if (this.alarmAt === next || (this.buffered && this.alarmAt > now && this.alarmAt < next))
      return
    this.alarmAt = next
    return this.ctx.storage.setAlarm(next)
  }
  async publish(now, { buffer = false, includeScores = false } = {}) {
    const s = this.room,
      sockets = this.ctx.getWebSockets()
    if (s.expires <= now) {
      this.room = null
      this.alarmAt = null
      for (const ws of sockets) ws.close(4004, 'Room expired')
      return this.ctx.storage.deleteAll()
    }
    s.revision = (s.revision || 0) + 1
    const row = this.buffered && buffer ? overlay(s) : null
    const recipients = []
    const visible = new Set()
    let copies = 0,
      failed = false
    for (const ws of sockets) {
      const auth = ws.deserializeAttachment()
      if (!auth) continue
      const me = seatFor(s, auth)
      if (!me) {
        ws.close(4003, 'You left the room.')
        continue
      }
      if (ws.readyState === 1 && !auth.hidden && !isAway(me)) visible.add(me)
      if (row && !isAway(me)) {
        try {
          if (ws.readyState !== 1) throw Error('Closing')
          ws.serializeAttachment({ ...auth, row })
          copies++
        } catch {
          failed = true
        }
      }
      recipients.push([ws, me])
    }
    // No safe attachment, or a permanent transition (reveal, seat, settings,
    // catch-up, timeout, rematch): write a full checkpoint before broadcasting.
    const jobs = [this.schedule(now)]
    if (!copies || failed) jobs.push(this.ctx.storage.put('room', checkpoint(s, this.alarmAt)))
    const recap = gameRecap(s)
    for (const [ws, me] of recipients) {
      try {
        ws.send(JSON.stringify(view(s, me, now, includeScores, recap)))
      } catch {
        /* close handler owns disconnect */
      }
    }
    // Mark before yielding so simultaneous callbacks cannot count the result twice.
    // Emit only after the checkpoint succeeds. Do not log names, guesses or room codes.
    const completed = s.stage === 'over' && this.completedGame !== s.game
    if (completed) this.completedGame = s.game
    const players = s.players.length
    const rounds = s.round
    // Only reveals and rematches open a turn. Both already checkpoint the
    // room, so hibernation and unrelated broadcasts cannot replay an alert.
    const previous = this.published
    this.published = { game: s.game, round: s.round }
    const rematch = previous && s.game !== previous.game
    const nextTurn = previous && s.round > previous.round
    const alerts = []
    if (this.notify && s.stage === 'playing' && (rematch || nextTurn)) {
      for (const p of s.players) {
        if (!p.push || visible.has(p) || p.words.includes(s.answer)) continue
        alerts.push({
          p,
          target: p.push,
          data: { room: s.room, event: rematch ? 'rematch' : 'turn' },
        })
      }
    }
    await Promise.all(jobs)
    for (const alert of alerts) this.ctx.waitUntil(this.sendAlert(alert))
    if (completed)
      this.onComplete?.({
        event: 'game_completed',
        players,
        rounds,
        storageMode: this.buffered ? 'buffered' : 'durable',
      })
  }
  async sendAlert({ p, target, data }) {
    if (p.push !== target || !this.room?.players.includes(p)) return
    try {
      const status = await this.notify(target, data)
      // Drop expired endpoints in the next checkpoint, never on a transient failure.
      if ((status === 404 || status === 410) && p.push === target) delete p.push
      else if (status >= 300) console.warn({ event: 'push_failed', status })
    } catch {
      console.warn({ event: 'push_failed' })
    }
  }
  joinSocket(ws, m, now) {
    const s = this.room
    if (m.type !== 'join' || typeof m.token !== 'string' || !/^[0-9a-f-]{36}$/.test(m.token))
      throw Error('Invalid session')
    if (m.resume && !s.players.some((p) => p.token === m.token))
      throw Error('Your seat expired. Join again.')
    const me = join(s, m.token, m.name, now, m.prefill)
    ws.serializeAttachment({
      token: m.token,
      id: me.id,
      reactions: m.reactions === true,
      hidden: m.hidden === true,
    })
    advance(s, now)
    // If every socket disappeared without a close event, a returning tab
    // can replay its own receipt. It still goes through normal guess checks.
    const r = m.receipt
    if (
      r &&
      r.id === me.id &&
      r.game === s.game &&
      r.round === s.round &&
      s.stage === 'playing' &&
      !me.pending &&
      me.words.length === s.round
    ) {
      try {
        act(s, me, { type: 'guess', game: r.game, round: r.round, word: r.word, hard: r.hard }, now)
      } catch {
        /* Invalid or obsolete receipts must never prevent rejoining. */
      }
    }
  }
  // Ephemeral events never change a checkpoint, deadline or room lifetime.
  // Older tabs only understand snapshots, so require explicit opt-in.
  react(me, m, now) {
    const s = this.room
    if (
      !me ||
      isAway(me) ||
      m.game !== s.game ||
      !reactions.some(([emoji]) => emoji === m.emoji) ||
      now - (this.lastReaction.get(me) ?? -Infinity) < 1500
    )
      return
    this.lastReaction.set(me, now)
    const event = JSON.stringify({ type: 'reaction', game: s.game, id: me.id, emoji: m.emoji })
    for (const ws of this.ctx.getWebSockets()) {
      const auth = ws.deserializeAttachment()
      const other = auth?.reactions && seatFor(s, auth)
      if (other && ws.readyState === 1 && !isAway(other)) {
        try {
          ws.send(event)
        } catch {
          /* Already closing */
        }
      }
    }
  }
  async message(ws, raw, now) {
    const s = this.room
    if (!s || s.expires <= now) return ws.close(4004, 'Room expired')
    if (typeof raw !== 'string' || raw.length > 1024) return ws.close(4000, 'Invalid request')
    const auth = ws.deserializeAttachment()
    const due =
      this.reconcile(now) ||
      (s.clock.deadline && s.clock.deadline <= now) ||
      s.players.some((p) => isAway(p) && p.connection.until <= now)
    if (due) advance(s, now)
    let buffer = false,
      action
    try {
      const m = JSON.parse(raw)
      action = m.type
      if (!auth) {
        this.joinSocket(ws, m, now)
      } else {
        const me = seatFor(s, auth)
        if (action === 'visibility' || action === 'notifications') {
          if (!me || isAway(me)) throw Error('Reconnect to the room.')
          // Visibility follows the socket, not the seat. Preserve buffered guesses.
          if (auth.hidden !== m.hidden)
            ws.serializeAttachment({ ...auth, hidden: m.hidden === true })
          let changed = false
          if (action === 'notifications') {
            const target = subscription(m.subscription)
            changed = JSON.stringify(me.push ?? null) !== JSON.stringify(target)
            if (target) me.push = target
            else delete me.push
          }
          if (changed || due) await this.publish(now)
          if (action === 'notifications')
            ws.send(JSON.stringify({ type: action, enabled: !!me.push }))
          return
        }
        if (action === 'reaction') {
          if (due) await this.publish(now)
          if (auth.reactions && this.room === s) this.react(me, m, now)
          return
        }
        act(s, me, m, now)
        buffer = !due && m.type === 'guess' && !!me.pending
      }
      s.expires = now + (s.players.length ? 12 * 3600000 : s.standings?.length ? seatGrace : 0)
    } catch (err) {
      if (!auth) ws.close(4001, String(err.message).slice(0, 90))
      else ws.send(JSON.stringify({ error: err.message, action, invalidGuess: err.invalidGuess }))
      if (!due) return
    }
    await this.publish(now, { buffer, includeScores: !auth || action === 'rename' })
  }
  async close(ws, now) {
    const auth = ws.deserializeAttachment()
    if (!this.room || !auth) return
    this.restore(auth)
    if (this.reconcile(now, ws)) return this.publish(now)
    const p = seatFor(this.room, auth)
    if (!p || isAway(p)) return
    if (
      this.ctx
        .getWebSockets()
        .some(
          (other) =>
            other !== ws &&
            other.readyState === 1 &&
            seatFor(this.room, other.deserializeAttachment()) === p
        )
    )
      return
    // During play a disconnect checkpoints even pending words. After a game
    // the results are already durable. The last departing socket saves again.
    const finished = this.room.stage === 'over'
    disconnect(this.room, p, now)
    await this.publish(now, { buffer: finished })
  }
  async alarm(now) {
    const s = this.room
    if (!s) return
    this.alarmAt = null
    // A previous deadline may have been cancelled or extended since scheduling.
    if (!this.reconcile(now) && wakeTime(s) > now) return this.schedule(now)
    advance(s, now)
    if (!s.players.length) s.expires = now
    await this.publish(now)
  }
}
