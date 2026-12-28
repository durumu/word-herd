// Local exhaustive check, deliberately outside the per-push CI suite.
// Letter names don't matter. Enumerate the 52 equality patterns of an old
// guess. For feedback from that guess, letters outside it are equivalent.
// For each old guess, try every candidate against every reachable feedback.
import assert from 'node:assert/strict'
import { score, clueError } from '../server/rules.mjs'

function* shapes(prefix = '', used = 0) {
  if (prefix.length === 5) return yield prefix
  for (let i = 0; i <= used; i++) yield* shapes(prefix + 'ABCDE'[i], Math.max(used, i + 1))
}
function* strings(letters, prefix = '') {
  if (prefix.length === 5) return yield prefix
  for (const letter of letters) yield* strings(letters, prefix + letter)
}

// Independent oracle: reserve every exact copy, then compare the ordinal
// of each non-exact occurrence to the answer's remaining letter count.
function reference(word, answer) {
  const exact = [...word].map((ch, i) => ch === answer[i])
  const available = [...answer].filter((_, i) => !exact[i])
  const used = {}
  return [...word]
    .map((ch, i) => {
      if (exact[i]) return 'g'
      used[ch] = (used[ch] || 0) + 1
      return used[ch] <= available.filter((x) => x === ch).length ? 'y' : 'n'
    })
    .join('')
}

let patterns = 0,
  outcomes = 0,
  checks = 0,
  replays = 0
for (const prior of shapes()) {
  patterns++
  const classes = new Map()
  for (const candidate of strings([...new Set(prior + 'X')])) {
    const colors = reference(prior, candidate)
    assert.equal(score(prior, candidate), colors)
    if (!classes.has(colors)) classes.set(colors, [])
    classes.get(colors).push(candidate)
    replays++
  }
  outcomes += classes.size
  for (const [expected, [answer]] of classes) {
    for (const [actual, candidates] of classes) {
      for (const candidate of candidates) {
        const reason = clueError([prior], candidate, answer)
        if (Boolean(reason) !== (expected !== actual) || reason === 'Match the clues from ' + prior)
          throw Error(JSON.stringify({ prior, answer, candidate, expected, actual, reason }))
        checks++
      }
    }
  }
}
assert.equal(patterns, 52)
console.log({ patterns, outcomes, replays, checks })
