import { answerPool } from './information.mjs'

// Compute once per finished broadcast. Each player may have a different
// opener, so compare the proportion eliminated from their own pool.
export function gameRecap(room) {
  if (room.stage !== 'over') return
  const openings = {}
  const guesses = []
  for (const { id, words, autoSecond, auto } of room.players) {
    const [first, second] = words
    if (!first) continue
    const pool = answerPool(room.answer, [first])
    openings[id] = pool.size
    // Older rooms recorded only the latest timeout. Skip uncertain rows.
    if (!second || (autoSecond ?? auto >= 1)) continue
    guesses.push({ id, word: second, bits: pool.gain(second) })
  }
  // A solve beats any amount of information, even with only one candidate left.
  const solves = guesses.filter((g) => g.word === room.answer)
  const misses = guesses.filter((g) => g.word !== room.answer)
  const bits = misses.map((g) => g.bits)
  const high = Math.max(...bits)
  const low = Math.min(...bits)
  if (!solves.length && (!misses.length || high === low)) return { openings }
  return {
    openings,
    best: solves.length ? solves : misses.filter((g) => g.bits === high),
    worst: misses.filter((g) => g.bits === low),
  }
}
