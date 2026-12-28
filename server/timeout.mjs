import { rankedScores } from '../shared/ranking.mjs'
import { answerPool } from './information.mjs'
import { answers, guesses } from './words.mjs'

export function timeoutHelp(s, p) {
  const others = s.players.filter((other) => other !== p)
  const finished = others.filter((other) => other.words.includes(s.answer)).length
  const behind = Math.min(1, (s.round - p.words.length) / 3)
  return Math.max(behind, finished / Math.max(1, others.length))
}

// Room rank adjusts the hint, not the scoreboard. No history or a completely
// tied room is neutral. The whole rank spread is half a bit.
export function targetBits(s, player, scores = rankedScores(s.standings ?? [], s.players)) {
  const rank = scores.find((row) => row.id === player.id)?.rank
  const last = scores.findLast((row) => row.rank)?.rank
  const position = rank && last > 1 ? (rank - 1) / (last - 1) : 0.5
  return 0.4 + 0.5 * position + timeoutHelp(s, player)
}

// Try guesses in random order within a preference tier. Return early once
// we're within a few hundredths of a bit of the best attainable count.
function* candidates(pool, random) {
  const consistent = [],
    other = []
  for (let i = 0; i < answers.length; i++) (pool.includes(i) ? consistent : other).push(answers[i])
  for (const list of [consistent, other, guesses]) {
    const remaining = list === guesses ? list.slice() : list
    while (remaining.length) {
      const i = Math.floor(random() * remaining.length)
      const word = remaining[i]
      remaining[i] = remaining[remaining.length - 1]
      remaining.pop()
      yield word
    }
  }
}

// With identical histories, pick distinct words from a single gain bucket.
// Otherwise each board aims at the nearest gain its own answer pool permits.
function choose(group, answer, target, ceiling, used, random) {
  const { pool, words, seats } = group
  const buckets = new Map()
  let best,
    distance = Infinity
  for (const word of candidates(pool, random)) {
    if (word === answer || used.has(word) || words.includes(word)) continue
    const gain = pool.gain(word)
    if (gain > ceiling) continue
    if (!buckets.has(gain)) buckets.set(gain, [])
    const batch = buckets.get(gain)
    if (batch.length >= seats.length) continue
    batch.push(word)
    if (batch.length < seats.length) continue
    const error = Math.abs(gain - target)
    if (gain === ceiling && ceiling > 0) continue
    if (error <= 0.035) return batch
    if (error < distance) {
      distance = error
      best = batch
    }
  }
  if (best) return best
  // A very tight cap can leave too few unused words at one gain. Prefer
  // distinct, below-cap guesses to a tie, and a previous word (zero bits)
  // to ever giving more information than a timely player received.
  const choices = [...buckets].sort(([a], [b]) => a - b).flatMap(([, batch]) => batch)
  if (choices.length < seats.length) choices.push(...words.filter((w) => !used.has(w)))
  return choices
}

export function timeoutGuesses(s, players, random = Math.random) {
  const scores = rankedScores(s.standings ?? [], s.players)
  const groups = new Map()
  players.forEach(({ words }, i) => {
    const key = words.join('')
    if (!groups.has(key)) groups.set(key, { words, pool: answerPool(s.answer, words), seats: [] })
    groups.get(key).seats.push(i)
  })
  // Compare only with human submissions for this live row. Earlier automatic
  // guesses may still be pending while someone else is catching up.
  let ceiling = Infinity
  for (const p of s.players) {
    if (!p.pending || p.auto === p.words.length) continue
    ceiling = Math.min(ceiling, answerPool(s.answer, p.words).gain(p.pending))
  }
  const mean = players.reduce((sum, p) => sum + targetBits(s, p, scores), 0) / players.length
  const desired = Math.min(mean, ceiling * 0.8)
  // A small pool has coarser steps. Anchor everyone's target to an
  // attainable number of survivors in the smallest pool.
  const size = Math.min(...Array.from(groups.values(), (g) => g.pool.size))
  let survivors = Math.max(1, Math.round(size / 2 ** desired))
  if (Math.log2(size / survivors) >= ceiling && survivors < size) survivors++
  const target = Math.log2(size / survivors)
  const used = new Set()
  const result = []
  for (const group of groups.values()) {
    const batch = choose(group, s.answer, target, ceiling, used, random)
    group.seats.forEach((seat, i) => {
      result[seat] = batch[i] ?? group.words[0]
      used.add(result[seat])
    })
  }
  return result
}
