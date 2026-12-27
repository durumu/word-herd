// Five consecutive games per room. Count storage API calls, including alarms
// and eventual cleanup. Pass a different number of seconds between guesses
// as the first argument to compare slower and faster groups.
import assert from 'node:assert/strict'
import { RoomSession } from '../server/session.mjs'
import { seatGrace } from '../server/room.mjs'
const pace = Number(process.argv[2] || 2) * 1000
assert(pace > 0 && pace < 60000)
async function simulate(turns, mode) {
  let t = 100000,
    puts = 0,
    alarms = 0,
    deletes = 0,
    alarm = null
  const sockets = []
  const storage = {
    put() {
      puts++
    },
    setAlarm(time) {
      alarm = time
      alarms++
    },
    deleteAll() {
      deletes++
      alarm = null
    },
  }
  const room = new RoomSession({ storage, getWebSockets: () => sockets }, mode)
  async function advanceTo(until) {
    while (alarm && alarm <= until) {
      t = alarm
      alarm = null
      await room.alarm(t)
    }
    t = until
  }
  await room.create('DEMO', t)
  for (const i of turns.keys()) {
    const ws = {
      readyState: 1,
      serializeAttachment(v) {
        this.v = structuredClone(v)
      },
      deserializeAttachment() {
        return structuredClone(this.v)
      },
      send(v) {
        this.error = JSON.parse(v).error
      },
      close() {},
    }
    sockets.push(ws)
    await advanceTo(t + 1000)
    await room.message(
      ws,
      JSON.stringify({ type: 'join', token: crypto.randomUUID(), name: 'P' + i, prefill: true }),
      t
    )
  }
  for (let game = 1; game <= 5; game++) {
    const s = room.room
    assert.equal(s.game, game)
    while (s.stage === 'playing') {
      const r = s.round
      for (const [i, ws] of sockets.entries()) {
        if (turns[i] <= r) continue
        await advanceTo(t + pace)
        const word = turns[i] === r + 1 ? s.answer : 'AAHED'
        await room.message(ws, JSON.stringify({ type: 'guess', game, round: r, word }), t)
        assert.equal(ws.error, undefined)
      }
      assert(s.round > r && s.round <= 6)
    }
    await advanceTo(t + 5000)
    if (game < 5) await room.message(sockets[1], JSON.stringify({ type: 'start', game }), t)
  }
  for (const ws of [...sockets]) {
    await advanceTo(t + 2)
    sockets.shift()
    await room.close(ws, t)
  }
  await advanceTo(t + seatGrace + 1)
  assert.equal(room.room, null)
  const total = puts + alarms + deletes
  return { players: turns.length, mode, puts, alarms, deletes, total, perGame: total / 5 }
}

const results = []
for (const turns of [
  [4, 5],
  [3, 4, 5, 6],
  [3, 4, 4, 4, 5, 5, 6],
  [3, 3, 4, 4, 4, 4, 5, 5, 5, 6, 6],
]) {
  for (const mode of ['durable', 'buffered']) results.push(await simulate(turns, mode))
}
console.log('Storage API calls over five games per room, ' + pace / 1000 + 's between submissions')
console.table(results)
