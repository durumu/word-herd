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
  guesses.sort((a, b) => b.bits - a.bits)
  const best = guesses[0]?.bits
  const worst = guesses.at(-1)?.bits
  if (best === worst) return { openings }
  return {
    openings,
    best: guesses.filter((g) => g.bits === best),
    worst: guesses.filter((g) => g.bits === worst && g.word !== room.answer),
  }
}
