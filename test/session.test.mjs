import assert from 'node:assert/strict'
import test from 'node:test'
import { RoomSession } from '../server/session.mjs'
import { RoomConnection } from '../client/connection.mjs'
import { render } from '../client/board.mjs'

async function fixture(n = 3, notify) {
  const sockets = [],
    db = {
      writes: 0,
      alarms: 0,
      get() {
        return structuredClone(this.saved)
      },
      put(k, s) {
        this.writes++
        this.saved = structuredClone(s)
      },
      getAlarm() {
        return this.at
      },
      setAlarm(at) {
        this.at = at
        this.alarms++
      },
      deleteAll() {
        this.saved = null
        this.at = null
      },
    }
  const tasks = []
  const ctx = { storage: db, getWebSockets: () => sockets, waitUntil: (task) => tasks.push(task) }
  const events = []
  const record = (event) => events.push(event)
  let room = new RoomSession(ctx, 'buffered', record, notify)
  await room.create('HERD', 1)
  const f = {
    events,
    flush: () => Promise.all(tasks.splice(0)),
    sockets,
    db,
    get state() {
      return room.room
    },
    async wake(mode) {
      room = new RoomSession(ctx, mode, record, notify)
      await room.load()
    },
    async alarm(t) {
      db.at = null
      await room.alarm(t)
    },
    async open(i, t, extra = {}) {
      const ws = {
        readyState: 1,
        serializeAttachment(v) {
          if (this.fail) throw Error('failed')
          this.auth = structuredClone(v)
        },
        deserializeAttachment() {
          return structuredClone(this.auth)
        },
        close(code) {
          this.readyState = 3
          this.code = code
        },
        send(data) {
          this.data = JSON.parse(data)
          if (this.data.players) this.snapshot = this.data
        },
      }
      sockets.push(ws)
      await f.send(
        ws,
        { type: 'join', token: String(i).padStart(36, '0'), name: 'P' + i, ...extra },
        t
      )
      return ws
    },
    async close(ws, t) {
      sockets.splice(sockets.indexOf(ws), 1)
      ws.readyState = 3
      await room.close(ws, t)
    },
    send(ws, msg, t = 100) {
      return room.message(ws, JSON.stringify(msg), t)
    },
    guess(ws, word, t) {
      return f.send(
        ws,
        { type: 'guess', word, game: f.state.game, round: ws.snapshot.players[0].words.length },
        t
      )
    },
  }
  for (let i = 1; i <= n; i++) await f.open(i, 5 + i)
  f.state.answer = db.saved.answer = 'EVICT'
  return f
}

test('only dictionary and On rails rejections mark an invalid guess', async () => {
  const f = await fixture(1)
  const [a] = f.sockets
  await f.guess(a, 'ELECT')
  const guess = { type: 'guess', game: f.state.game, round: 1, hard: true }
  await f.send(a, { ...guess, word: 'ZZZZZ' })
  assert.equal(a.data.invalidGuess, 'dictionary')
  await f.send(a, { ...guess, word: 'PIVOT' })
  assert.equal(a.data.invalidGuess, 'clue')
  assert.equal(a.data.error, 'Keep E in slot 1')
  await f.send(a, { ...guess, word: 'PIVOT', round: 0 })
  assert.equal(a.data.invalidGuess, undefined)
  assert.deepEqual(f.state.players[0].words, ['ELECT'])
})

async function afterOpener(n = 3) {
  const f = await fixture(n)
  for (const ws of f.sockets) await f.guess(ws, 'AALII', 20)
  return f
}

test('no opening countdown, even after inactivity, a wake or a stale alarm', async () => {
  const f = await fixture()
  const [a, b, c] = f.sockets
  assert.equal(f.state.clock.kind, 'off')
  await f.guess(a, 'CRANE', 100)
  await f.alarm(200000)
  assert.equal(f.state.round, 0)
  assert(!b.data.players[0].pending)
  await f.guess(b, 'STONE', 200001)
  assert.equal(render(390, 664, c.data, 200002).remaining, null)
  assert.equal(f.state.clock.kind, 'off')
  // An attachment from an older deployment may still carry an opening deadline.
  for (const ws of f.sockets) ws.auth.row.clock = { kind: 'last', id: c.auth.id, deadline: 260001 }
  await f.wake()
  await f.alarm(260001)
  assert.equal(f.state.clock.kind, 'off')
  assert.equal(f.state.round, 0)
  assert.equal(f.state.players[2].auto, -1)
  await f.guess(c, 'LEMON', 260005)
  assert.equal(f.state.round, 1)
  assert.equal(f.state.clock.startsAt, 320005)
})

test('one durable write per revealed row, hibernation restores deadline, names and private guesses', async () => {
  const f = await fixture(),
    [a, b, c] = f.sockets
  const initial = f.db.writes
  await f.guess(a, 'EVICT')
  assert.equal(render(390, 664, a.data).message, 'GOD MODE')
  assert.equal(render(390, 664, a.data).waiting, 'Waiting for P2 and P3')
  await f.wake()
  await f.guess(b, 'STUNG', 120)
  assert.equal(f.db.writes, initial)
  assert(!JSON.stringify(c.data).includes('STUNG'))
  assert.deepEqual(c.data.players[1].rows, ['ggggg'])
  assert.equal(c.data.players[1].words, undefined)
  assert.equal(c.data.players[2].pending, true)
  assert.deepEqual(c.data.players[2].rows, [])
  await f.wake()
  assert.equal(f.state.clock.kind, 'off')
  assert.equal(f.state.players[0].pending, 'EVICT')
  await f.guess(c, 'STONE', 130)
  assert.equal(f.db.writes, initial + 1)
  const art = render(390, 664, a.data)
  assert.equal(art.message, 'GOD MODE')
  assert.match(art.svg, /Waiting for P2 and P3/)
  await f.wake()
  assert(f.state.players.every((p) => !p.pending))
  await f.guess(c, 'CRANE', 140)
  assert.equal(a.data.players[2].pending, 'CRANE')
  assert.equal(b.data.players[2].pending, true)
  await f.wake()
  assert.equal(f.state.clock.deadline, 60140)
  assert.equal(f.db.at, 60140)
  assert.equal(f.db.writes, initial + 1)
  await f.alarm(60140)
  assert.equal(f.db.writes, initial + 2)
  assert.equal(f.state.round, 2)
})
test('TLC partial-copy trace: failed attachment forces storage before sole good copy vanishes', async () => {
  const f = await fixture(),
    [a, b, c] = f.sockets
  await f.close(a, 50)
  b.fail = true
  await f.guess(b, 'AAHED')
  f.sockets.pop()
  await f.wake()
  assert.equal(f.state.players[1].pending, 'AAHED')
})
test('sudden total loss restores by receipt only for the same game, seat and row', async () => {
  const f = await fixture(),
    [a, b] = f.sockets
  await f.guess(a, 'AAHED')
  const receipt = { id: a.auth.id, game: 1, round: 0, word: 'AAHED' }
  f.sockets.length = 0
  await f.wake()
  const other = await f.open(2, 200, { receipt, resume: true })
  assert.equal(other.data.players[0].pending, '')
  const me = await f.open(1, 201, { receipt, resume: true })
  assert.equal(me.data.players[0].pending, 'AAHED')
  assert.equal(other.data.players[1].pending, true)
  await f.open(3, 202, { resume: true })
  await f.guess(other, 'AALII', 203)
  await f.guess(f.sockets[2], 'STONE', 204)
  for (const stale of [receipt, { ...receipt, round: 1, game: 0 }]) {
    const tab = await f.open(1, 205, { receipt: stale })
    assert.equal(tab.data.players[0].pending, '')
    await f.close(tab, 206)
    assert.equal(me.data.players[0].offline, 0)
  }
  assert.equal(b.data.game, 1)
})
test('a close during play saves pending guesses, 30 minute seat expiry and reconnect are exclusive', async () => {
  const f = await fixture(),
    [a] = f.sockets
  await f.guess(a, 'CRANE')
  await f.close(a, 200)
  assert.equal(f.db.saved.players[0].pending, 'CRANE')
  assert.equal(f.db.saved.players[0].offline, 1800200)
  await f.wake()
  const back = await f.open(1, 1800199, { resume: true })
  assert.deepEqual(back.data.players[0].words, [])
  assert.equal(back.data.players[0].pending, 'CRANE')
  assert.equal(back.data.clock.kind, 'off')
  await f.close(back, 1800200)
  const late = await f.open(1, 3600200, { resume: true })
  assert.equal(late.code, 4001)
  assert.equal(f.state.players.length, 2)
})
test('end-of-game departures survive wake, preserve full results, and only a guest button starts the rematch', async () => {
  const f = await fixture(),
    [a, b, c] = f.sockets
  for (let i = 0; i < 6; i++) for (const ws of f.sockets) await f.guess(ws, 'AAHED', 100 + i)
  const writes = f.db.writes
  await f.close(c, 200)
  assert.equal(f.db.writes, writes)
  await f.wake()
  await f.alarm(120000)
  assert.equal(f.state.stage, 'over')
  assert.equal(f.state.players[2].connection.until, 1800200)
  assert(a.data.players.every((p) => p.words.length === 6))
  await f.send(b, { type: 'start', game: 1 }, 120001)
  assert.equal(f.state.game, 2)
  assert.equal(a.data.players[1].words, undefined)
})
test('legacy seats migrate, stale rematch alarms cannot start a new game', async () => {
  const f = await fixture(2)
  for (const ws of f.sockets) await f.guess(ws, 'EVICT')
  f.db.saved.nextGameAt = 5100
  for (const p of f.db.saved.players) {
    delete p.connection
    p.offline = 0
  }
  await f.wake()
  await f.alarm(5100)
  assert.equal(f.state.game, 1)
  assert.equal(f.state.stage, 'over')
})
test('connecting, joining, online, retry, suspend, resume and removal guard against stale callbacks', (t) => {
  const old = globalThis.WebSocket
  globalThis.WebSocket = class {
    readyState = 1
    send(msg) {
      this.last = JSON.parse(msg)
    }
    close() {
      this.readyState = 3
    }
  }
  t.after(() => (globalThis.WebSocket = old))
  let failure
  const c = new RoomConnection({
    url: 'ws://test',
    join: () => ({ type: 'join', resume: true }),
    receive: () => {},
    retrying: () => {},
    fail: (e) => (failure = e),
  })
  t.after(() => c.stop())
  c.connect()
  const first = c.socket
  assert.equal(c.state, 'connecting')
  first.onopen()
  assert.equal(c.state, 'joining')
  assert(!c.send({ type: 'guess' }))
  first.onmessage({ data: '{"players":[]}' })
  assert.equal(c.state, 'online')
  first.onclose({ code: 1006 })
  assert.equal(c.state, 'retrying')
  c.suspend()
  assert.equal(c.state, 'suspended')
  c.resume()
  c.connect()
  assert.equal(c.state, 'connecting')
  first.onclose({ code: 4003 })
  assert.equal(c.state, 'connecting')
  c.socket.onopen()
  c.socket.onclose({ code: 4003, reason: 'Removed' })
  assert.equal(c.state, 'idle')
  assert.equal(failure, 'Removed')
})
test('only the silent minute resets, then the first visible deadline survives guesses and wake', async () => {
  const f = await afterOpener(4)
  const [a, b, c, d] = f.sockets
  await f.guess(a, 'CRANE', 1000)
  assert.equal(f.state.clock.startsAt, 61000)
  assert.equal(f.state.clock.deadline, 121000)
  assert.equal(render(390, 664, a.data, 60999).remaining, null)
  await f.guess(b, 'STONE', 60999)
  assert.equal(f.state.clock.startsAt, 120999)
  assert.equal(f.state.clock.deadline, 180999)
  await f.wake()
  await f.alarm(120020)
  assert.equal(f.db.at, 180999)
  assert.equal(render(390, 664, c.data, 120998).remaining, null)
  assert.equal(render(390, 664, c.data, 120999).remaining, 60)
  await f.guess(c, 'LEMON', 157999)
  assert.equal(render(390, 664, d.data, 157999).remaining, 23)
  await f.wake()
  assert.equal(f.state.clock.deadline, 180999)
  await f.alarm(180998)
  assert.equal(f.state.round, 1)
  await f.alarm(180999)
  assert.equal(f.state.round, 2)
  assert.deepEqual(
    f.state.players.map((p) => p.auto),
    [-1, -1, -1, 1]
  )
  assert.equal(f.state.clock.deadline, 300999)
})

test('the visible deadline wins even at the exact threshold and after timer changes', async () => {
  const f = await afterOpener(3)
  const [a, b, c] = f.sockets
  await f.guess(a, 'CRANE', 60020)
  await f.send(a, { type: 'inactivity', seconds: 300 }, 70000)
  await f.send(a, { type: 'timer', seconds: 15 }, 80000)
  await f.guess(b, 'STONE', 119020)
  assert.equal(render(390, 664, c.data, 119020).remaining, 1)
  await f.alarm(120020)
  assert.equal(f.state.round, 2)
  assert.equal(f.state.players[2].auto, 1)
  assert.equal(f.state.clock.deadline, 420020)
})

test('a last-player countdown is locked across settings changes, late joins and catch-up', async () => {
  const f = await afterOpener(2)
  const [a, b] = f.sockets
  await f.guess(a, 'CRANE', 1000)
  assert.equal(f.state.clock.kind, 'last')
  await f.send(a, { type: 'timer', seconds: 120 }, 20000)
  assert.equal(f.state.clock.deadline, 61000)
  const late = await f.open(3, 30000)
  assert.equal(render(390, 664, late.data, 30000).remaining, null)
  await f.guess(late, 'STONE', 40000)
  assert.equal(render(390, 664, b.data, 40000).remaining, 21)
  await f.guess(b, 'LEMON', 60000)
  assert.equal(render(390, 664, late.data, 60000).remaining, 1)
  await f.alarm(61000)
  assert.equal(f.state.round, 2)
  assert.equal(f.state.players[2].auto, 1)
})

test('away seats pause the visible countdown without replenishing time on reconnect', async () => {
  const f = await afterOpener(2)
  const [a, b] = f.sockets
  await f.guess(a, 'CRANE', 1000)
  await f.close(b, 51000)
  assert.deepEqual(f.state.clock, { kind: 'paused', remainingMs: 10000 })
  assert.equal(a.data.clock.kind, 'off')
  await f.wake()
  await f.alarm(61000)
  const back = await f.open(2, 80000, { resume: true })
  assert.equal(render(390, 664, back.data, 80000).remaining, 10)
  await f.alarm(90000)
  assert.equal(f.state.round, 2)
  assert.equal(back.data.players[0].auto, 1)
})

test('an existing group countdown skips a new player’s opener', async () => {
  const f = await afterOpener(2)
  const deadline = f.state.clock.deadline
  const late = await f.open(3, deadline - 5000)
  assert.equal(render(390, 664, late.data, deadline - 1000).remaining, null)
  assert.equal(render(390, 664, f.sockets[0].data, deadline - 1000).remaining, 1)
  await f.alarm(deadline)
  assert.equal(f.state.players[0].auto, 1)
  assert.equal(f.state.players[1].auto, 1)
  assert.equal(f.state.players[2].auto, -1)
  assert.equal(f.state.clock.kind, 'off')
  await f.guess(late, 'CRANE', deadline + 1)
  assert.equal(f.state.clock.deadline, deadline + 60001)
})

test('a group timeout spends one guess per outstanding active player and skips disconnected seats', async () => {
  const f = await afterOpener(4),
    [a, b, c, d] = f.sockets
  await f.guess(a, 'EVICT', 1000)
  await f.close(d, 2000)
  await f.alarm(121000)
  assert.equal(a.data.players[0].solved, true)
  assert.equal(a.data.players[0].rows[1], 'ggggg')
  assert.equal(b.data.players[0].auto, 1)
  assert.equal(c.data.players[0].auto, 1)
  assert.equal(a.data.players[3].pending, '')
  assert.equal(f.state.clock.kind, 'off')
  await f.open(4, 121001, { resume: true })
  assert.equal(f.state.clock.kind, 'last')
  assert.equal(f.state.clock.deadline, 181001)
  await f.alarm(181001)
  assert.equal(f.state.round, 2)
  assert(f.state.players.every((p) => p.words.length === 2))
})
test('short inactivity timers are fully visible and independent, including after a wake', async () => {
  const f = await afterOpener(3)
  const [a, b, c] = f.sockets
  assert.equal(a.data.idleSeconds, 120)
  await f.send(b, { type: 'inactivity', seconds: 10 })
  assert.match(b.data.error, /host/)
  await f.send(a, { type: 'inactivity', seconds: -1 })
  assert.match(a.data.error, /Invalid timer/)
  assert.equal(f.state.idleSeconds, 120)
  await f.send(a, { type: 'inactivity', seconds: 30 }, 500)
  assert.equal(b.data.idleSeconds, 30)
  assert.equal(b.data.seconds, 60)
  await f.guess(b, 'STONE', 1000)
  await f.send(a, { type: 'timer', seconds: 15 }, 9000)
  assert.equal(c.data.clock.startsAt, 500)
  assert.equal(c.data.clock.deadline, 30500)
  await f.wake()
  assert.equal(f.state.idleSeconds, 30)
  assert.equal(render(390, 664, c.data, 1000).remaining, 30)
  assert.equal(render(390, 664, c.data, 30499).remaining, 1)
  await f.alarm(30500)
  assert.deepEqual(
    f.state.players.map((p) => p.auto),
    [1, -1, 1]
  )
  assert.equal(f.state.clock.deadline, 60500)
})

test('disabling one timer leaves the other enabled and preserves a running last-player clock', async () => {
  const f = await afterOpener(2)
  const [a, b] = f.sockets
  await f.send(a, { type: 'timer', seconds: 0 })
  assert.equal(f.state.clock.kind, 'group')
  assert.equal(f.state.clock.deadline, 120020)
  await f.guess(b, 'STONE', 1000)
  assert.equal(f.state.clock.kind, 'off')
  await f.send(a, { type: 'timer', seconds: 10 }, 2000)
  await f.send(a, { type: 'inactivity', seconds: 0 }, 3000)
  assert.equal(f.state.clock.deadline, 12000)
  await f.alarm(12000)
  assert.equal(f.state.round, 2)
  assert.equal(f.state.clock.kind, 'off')
  await f.guess(b, 'CRANE', 15000)
  assert.equal(f.state.clock.deadline, 25000)
})

test('legacy rooms with timers off stay untimed', async () => {
  const f = await fixture(2)
  delete f.db.saved.idleSeconds
  f.db.saved.seconds = 0
  await f.wake()
  for (const ws of f.sockets) await f.guess(ws, 'AAHED')
  assert.equal(f.state.idleSeconds, 0)
  assert.equal(f.state.clock.kind, 'off')
})

test('a disabled clock and solo rooms never auto-submit', async () => {
  for (const n of [1, 3]) {
    const f = await afterOpener(n)
    if (n === 3) {
      await f.send(f.sockets[0], { type: 'inactivity', seconds: 0 })
      await f.send(f.sockets[0], { type: 'timer', seconds: 0 })
    }
    await f.alarm(400000)
    assert.equal(f.state.clock.kind, 'off')
    assert(f.state.players.every((p) => !p.pending && p.words.length === 1))
  }
})
test('safe mode checkpoints the buffered row, writes each guess and supports switching back', async () => {
  const f = await fixture(),
    [a, b, c] = f.sockets
  for (const ws of f.sockets) await f.guess(ws, 'AALII', 20)
  await f.guess(a, 'AAHED')
  assert.equal(f.db.saved.players[0].pending, '')
  await f.wake('durable')
  assert.equal(f.db.saved.players[0].pending, 'AAHED')
  const count = f.db.writes
  await f.guess(b, 'STUNG', 250)
  assert.equal(f.db.writes, count + 1)
  assert.equal(f.db.saved.players[1].pending, 'STUNG')
  assert.equal(f.db.saved.deadline, 60250)
  assert.equal(f.db.saved.last, c.auth.id)
  assert.equal(f.db.saved.alarmAt, f.db.at)
  await f.wake('buffered')
  assert.equal(f.state.clock.deadline, 60250)
  await f.guess(c, 'CRANE', 300)
  assert.equal(f.state.round, 2)
  assert.deepEqual(a.data.players[0].words, ['AALII', 'AAHED'])
  assert.equal(b.data.players[0].pending, '')
})
test('Away shows elapsed seconds and then whole minutes without ticking the Worker', async () => {
  const f = await fixture(2),
    [a, b] = f.sockets
  await f.close(b, 1000)
  const writes = f.db.writes
  for (const [at, value] of [
    [16000, '15s'],
    [60999, '59s'],
    [61000, '1m'],
    [121000, '2m'],
    [1800999, '29m'],
  ]) {
    assert(render(390, 664, a.data, at).svg.includes('>Away ' + value + '<'))
  }
  assert.equal(writes, f.db.writes)
})

test('a brief reconnect cancels the Away overlay and a new disconnect restarts its delay', async () => {
  const f = await fixture(2)
  const [a, b] = f.sockets
  await f.close(b, 1000)
  const back = await f.open(2, 15999, { resume: true })
  const away = (t) => render(390, 664, a.data, t).controls.some((c) => c.action.startsWith('kick-'))
  assert(!away(16000))
  await f.close(back, 17000)
  assert(!away(31999))
  assert(away(32000))
})

test('wake marks all disconnected seats away before resolving an overdue group timer', async () => {
  const f = await afterOpener(3)
  const [a] = f.sockets
  await f.guess(a, 'CRANE')
  const deadline = f.state.clock.deadline
  f.sockets.splice(1)
  await f.wake()
  await f.alarm(deadline)
  assert.equal(f.state.round, 1)
  assert.equal(f.state.clock.kind, 'off')
  for (const player of f.state.players.slice(1)) {
    assert.equal(player.connection.state, 'away')
    assert.equal(player.pending, '')
    assert.equal(player.auto, -1)
  }
})

test('leaving after a solve cannot manufacture an extra scored round', async () => {
  const f = await fixture(2)
  const [a, b] = f.sockets
  await f.guess(a, 'EVICT')
  await f.guess(b, 'CRANE')
  await f.send(b, { type: 'leave' }, 200)
  assert.equal(f.state.stage, 'over')
  assert.equal(f.state.round, 1)
  assert.deepEqual(a.data.players[0].words, ['EVICT'])
})

test('one completion event per game, including rematches, without extra storage writes or player data', async () => {
  const f = await fixture(2)
  const [a, b] = f.sockets
  const writes = f.db.writes
  await f.guess(a, 'EVICT')
  assert.deepEqual(f.events, [])
  await f.guess(b, 'EVICT')
  assert.equal(f.db.writes, writes + 1)
  assert.deepEqual(f.events, [
    { event: 'game_completed', players: 2, rounds: 1, storageMode: 'buffered' },
  ])
  await f.wake()
  await f.close(b, 200)
  const back = await f.open(2, 300, { resume: true })
  assert.equal(f.events.length, 1)
  await f.send(back, { type: 'start', game: 1 }, 400)
  for (let i = 1; i < 6; i++) {
    await f.guess(a, 'AAHED', 500 + i)
    await f.guess(back, 'AAHED', 500 + i)
  }
  assert.equal(f.events.length, 2)
  assert.equal(f.events[1].rounds, 6)
})

test('rename and rejoin keep the same score and turn without sharing a token or accepting stale actions', async () => {
  const f = await fixture(2)
  const [a, b] = f.sockets
  await f.guess(a, 'EVICT', 20)
  await f.guess(b, 'EVICT', 30)
  assert.deepEqual(f.state.photoFinish, { count: 2, guesses: 1 })
  await f.send(a, { type: 'start', game: 1 }, 40)
  assert.equal(f.state.photoFinish, undefined)
  await f.guess(a, 'CRANE', 50)
  const old = a.auth.id
  for (const name of ['p2', '🥇', '   ']) {
    await f.send(a, { type: 'rename', name }, 55)
    assert(a.data.error)
    assert.equal(f.state.players[0].name, 'P1')
  }
  await f.send(a, { type: 'rename', name: '  New   name  ' }, 60)
  assert.equal(b.data.standings.find((r) => r.id === old).name, 'New name')
  assert.equal(a.data.players[0].pending, 'CRANE')
  await f.send(a, { type: 'leave' }, 65)
  assert(!JSON.stringify(b.data).includes(a.auth.token))
  await f.wake()
  const impostor = await f.open(3, 70, { name: 'New name' })
  assert(!impostor.data.standings.some((r) => r.id === impostor.auth.id))
  assert.deepEqual(
    impostor.data.standings.map((r) => r.id),
    [b.auth.id]
  )
  const back = await f.open(1, 75, { name: 'Returned' })
  assert.notEqual(back.auth.id, old)
  assert.equal(back.data.players[0].pending, 'CRANE')
  assert.equal(back.data.standings.length, 2)
  assert.deepEqual(
    b.data.standings.find((r) => r.id === back.auth.id),
    { id: back.auth.id, name: 'Returned', played: 1, wins: 1, solved: 1, guesses: 1, streak: 1 }
  )
  await f.send(a, { type: 'rename', name: 'Stale' }, 80)
  assert(a.data.error)
  await f.close(a, 85)
  assert.equal(f.state.players.find((p) => p.id === back.auth.id).name, 'Returned')
})
test('an empty scored room survives a manual leave and wake for thirty minutes', async () => {
  const f = await fixture(1)
  const [a] = f.sockets
  await f.guess(a, 'EVICT', 20)
  await f.send(a, { type: 'leave' }, 100)
  await f.wake()
  assert.equal(f.state.expires, 1800100)
  const back = await f.open(1, 1800099)
  assert.equal(back.data.players[0].solved, true)
  assert.equal(back.data.standings[0].played, 1)
  await f.send(back, { type: 'leave' }, 1800100)
  await f.alarm(3600100)
  assert.equal(f.state, null)
})
test('players can react before and after solving without exposing guesses or adding storage calls', async () => {
  const f = await fixture(0)
  delete f.state.answer
  const a = await f.open(1, 10, { reactions: true }),
    b = await f.open(2, 11, { reactions: true }),
    c = await f.open(3, 12, { reactions: true }),
    legacy = await f.open(4, 13)
  f.state.answer = 'EVICT'
  await f.guess(a, 'EVICT', 20)
  await f.guess(b, 'EVICT', 25)
  await f.guess(legacy, 'EVICT', 30)
  const { writes, alarms } = f.db
  const msg = { type: 'reaction', emoji: '👏', game: 1, id: c.auth.id }
  await f.send(legacy, msg, 100)
  await f.send(a, { ...msg, game: 0 }, 105)
  await f.send(a, { ...msg, emoji: 'other' }, 110)
  assert(!b.data.type)
  await f.send(a, msg, 120)
  assert.deepEqual(b.data, { ...msg, id: a.auth.id })
  assert.deepEqual(c.data, { ...msg, id: a.auth.id })
  assert(!legacy.data.type)
  await f.send(a, { ...msg, emoji: '🐑' }, 121)
  assert.equal(b.data.emoji, '👏')
  for (const [i, emoji] of ['🧠', '💀', '🔥', '⏰'].entries()) {
    await f.send(c, { ...msg, emoji, id: a.auth.id, word: 'CRANE' }, 200 + i * 1500)
    assert.deepEqual(a.data, { ...msg, emoji, id: c.auth.id })
    assert.deepEqual(b.data, a.data)
    assert(!legacy.data.type)
  }
  assert.equal(f.db.writes, writes)
  assert.equal(f.db.alarms, alarms)
})

const subscribe = {
  type: 'notifications',
  subscription: {
    endpoint: 'https://web.push.apple.com/example',
    keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) },
  },
  hidden: false,
}
test('only a background player with a new turn gets a push, once across wakes', async () => {
  const alerts = []
  const f = await fixture(2, async (sub, data) => {
    assert.deepEqual(sub, subscribe.subscription)
    alerts.push(data)
    return 201
  })
  const [a, b] = f.sockets
  await f.send(a, subscribe)
  assert.equal(a.data.enabled, true)
  assert(!JSON.stringify(b.data).includes('apple.com'))
  await f.guess(a, 'STONE')
  await f.guess(b, 'CRATE')
  const writes = f.db.writes
  await f.send(a, subscribe)
  await f.send(a, { type: 'visibility', hidden: true })
  await f.guess(a, 'TRAIL')
  await f.wake()
  assert.equal(f.db.writes, writes)
  assert.deepEqual(alerts, [])
  await f.guess(b, 'STONE')
  assert.equal(f.db.writes, writes + 1)
  await f.wake()
  await f.send(b, { type: 'rename', name: 'Blue' })
  assert.deepEqual(alerts, [{ event: 'turn', room: 'HERD' }])
  await f.guess(a, 'EVICT')
  await f.guess(b, 'STONE')
  assert.equal(alerts.length, 1)
  await f.guess(b, 'EVICT')
  await f.close(a, 200)
  await f.wake()
  await f.send(b, { type: 'start', game: 1 }, 300)
  assert.deepEqual(alerts[1], { event: 'rematch', room: 'HERD' })
  assert.equal(alerts.length, 2)
})
test('a visible second tab, unsubscribing and an expired endpoint stop alerts', async () => {
  let sent = 0
  const f = await fixture(2, async () => {
    sent++
    return 410
  })
  const [a, b] = f.sockets
  await f.send(a, { ...subscribe, hidden: true })
  const tab = await f.open(1, 120)
  await f.guess(a, 'STONE', 150)
  await f.guess(b, 'CRATE', 155)
  assert.equal(sent, 0)
  await f.close(tab, 160)
  await f.send(a, { ...subscribe, subscription: null, hidden: true }, 165)
  assert.equal(a.data.enabled, false)
  await f.guess(a, 'STONE', 170)
  await f.guess(b, 'CRATE', 175)
  assert.equal(sent, 0)
  await f.send(a, { ...subscribe, hidden: true }, 180)
  await f.guess(a, 'STONE', 190)
  await f.close(a, 195)
  await f.guess(b, 'CRATE', 200)
  await f.flush()
  assert.equal(sent, 1)
  assert.equal(f.state.players[0].push, undefined)
})

test('Away keeps its rank until removed, then rejoining restores the score after a wake', async () => {
  const f = await fixture(2)
  const [a, b] = f.sockets
  await f.guess(a, 'EVICT', 20)
  await f.guess(b, 'STONE', 25)
  await f.guess(b, 'EVICT', 30)
  await f.close(a, 40)
  assert.equal(b.data.standings.length, 2)
  await f.send(b, { type: 'kick', id: a.auth.id }, 16000)
  assert.deepEqual(
    b.data.standings.map((r) => r.id),
    [b.auth.id]
  )
  assert.equal(f.state.standings.length, 2)
  await f.wake()
  const back = await f.open(1, 17000)
  assert.equal(b.data.standings.length, 2)
  assert.equal(b.data.standings.find((r) => r.id === back.auth.id).wins, 1)
})
