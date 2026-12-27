import assert from 'node:assert/strict'
import test from 'node:test'
import { RoomSession } from '../server/session.mjs'
import { RoomConnection } from '../client/connection.mjs'
import { render } from '../client/board.mjs'

async function fixture(n = 3) {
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
  const ctx = { storage: db, getWebSockets: () => sockets }
  const events = []
  const record = (event) => events.push(event)
  let room = new RoomSession(ctx, 'buffered', record)
  await room.create('HERD', 1)
  const f = {
    events,
    sockets,
    db,
    get state() {
      return room.room
    },
    async wake(mode) {
      room = new RoomSession(ctx, mode, record)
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
        { type: 'guess', word, game: f.state.game, round: ws.data.players[0].words.length },
        t
      )
    },
  }
  for (let i = 1; i <= n; i++) await f.open(i, 5 + i)
  f.state.answer = db.saved.answer = 'EVICT'
  return f
}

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
  assert.equal(f.state.clock.deadline, 60120)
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
  assert.equal(f.db.at, 60120)
  await f.alarm(60120)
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
  assert.deepEqual(back.data.players[0].words, ['CRANE'])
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
test('quiet period resets on a valid submission, then one group deadline locks until reveal', async () => {
  const f = await fixture(4),
    [a, b, c, d] = f.sockets
  await f.guess(a, 'CRANE', 1000)
  assert.equal(f.state.clock.startsAt, 121000)
  await f.guess(b, 'STONE', 119000)
  assert.equal(f.state.clock.startsAt, 239000)
  assert.equal(f.state.clock.deadline, 299000)
  await f.wake()
  await f.alarm(120001)
  assert.equal(f.db.at, 299000)
  assert.equal(render(390, 664, a.data, 238999).remaining, null)
  assert.equal(render(390, 664, a.data, 239000).remaining, 60)
  await f.guess(c, 'LEMON', 250000)
  assert.equal(f.state.clock.deadline, 299000)
  assert.equal(render(390, 664, d.data, 250000).remaining, 49)
  await f.alarm(299000)
  assert.equal(f.state.round, 1)
  assert.equal(f.state.players[3].auto, 0)
  assert.equal(f.state.players[2].words[0], 'LEMON')
  assert.equal(f.state.clock.startsAt, 419000)
})
test('a group timeout spends one guess per outstanding active player and skips disconnected seats', async () => {
  const f = await fixture(4),
    [a, b, c, d] = f.sockets
  await f.guess(a, 'EVICT', 1000)
  await f.close(d, 2000)
  await f.alarm(181000)
  assert.equal(a.data.players[0].solved, true)
  assert.equal(a.data.players[0].rows[0], 'ggggg')
  assert.equal(b.data.players[0].auto, 0)
  assert.equal(c.data.players[0].auto, 0)
  assert.equal(a.data.players[3].pending, '')
  assert.equal(f.state.clock.kind, 'off')
  await f.open(4, 181001, { resume: true })
  assert.equal(f.state.clock.kind, 'last')
  assert.equal(f.state.clock.deadline, 241001)
  await f.alarm(241001)
  assert.equal(f.state.round, 1)
  assert(f.state.players.every((p) => p.words.length === 1))
})
test('a disabled clock and solo rooms never auto-submit', async () => {
  for (const n of [1, 3]) {
    const f = await fixture(n)
    if (n === 3) await f.send(f.sockets[0], { type: 'timer', seconds: 0 })
    await f.alarm(400000)
    assert.equal(f.state.clock.kind, 'off')
    assert(f.state.players.every((p) => !p.pending && !p.words.length))
  }
})
test('safe mode checkpoints the buffered row, writes each guess and supports switching back', async () => {
  const f = await fixture(),
    [a, b, c] = f.sockets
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
  assert.equal(f.state.round, 1)
  assert.deepEqual(a.data.players[0].words, ['AAHED'])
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
  const f = await fixture(3)
  const [a] = f.sockets
  await f.guess(a, 'CRANE')
  const deadline = f.state.clock.deadline
  f.sockets.splice(1)
  await f.wake()
  await f.alarm(deadline)
  assert.equal(f.state.round, 0)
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
