import { answers, guesses } from './words.mjs'
export const dictionary = new Set([...answers, ...guesses])
export const pick = (list) => list[Math.floor(Math.random() * list.length)]

export function score(word, answer) {
  const left = [...answer],
    result = left.map((l, i) => (l === word[i] ? 'g' : 'n'))
  result.forEach((s, i) => {
    if (s === 'g') left[i] = ''
  })
  result.forEach((s, i) => {
    const j = left.indexOf(word[i])
    if (s === 'n' && j >= 0) {
      result[i] = 'y'
      left[j] = ''
    }
  })
  return result.join('')
}
export function clueError(words, guess, answer) {
  for (const word of words) {
    const clues = score(word, answer),
      counts = {}
    for (let i = 0; i < word.length; i++) {
      const letter = word[i]
      if (clues[i] === 'g' && guess[i] !== letter) return 'Keep ' + letter + ' in slot ' + (i + 1)
      if (clues[i] !== 'n') counts[letter] = (counts[letter] || 0) + 1
    }
    for (const [letter, n] of Object.entries(counts)) {
      if ([...guess].filter((ch) => ch === letter).length < n)
        return n === 1 ? 'Include ' + letter : 'Use ' + letter + ' ' + n + ' times'
    }
  }
  return ''
}
// Blend the ordinary timeout (60% blank, 40% one yellow) into a catch-up
// hint (25% one yellow, 25% two yellows, 50% one green).
function hintTarget(help, roll) {
  if (roll < 0.6 * (1 - help)) return { green: 0, yellow: 0 }
  if (roll < 1 - 0.75 * help) return { green: 0, yellow: 1 }
  if (roll < 1 - 0.5 * help) return { green: 0, yellow: 2 }
  return { green: 1, yellow: 0 }
}

function timeoutPenalty(word, answer, greens, known, seen, target) {
  const row = score(word, answer)
  const remaining = new Map(known)
  let exact = 0,
    misplaced = 0
  // Spend known copies on greens first, just as score() assigns exact hits first.
  for (let i = 0; i < 5; i++)
    if (row[i] === 'g') {
      if (!greens[i]) exact++
      remaining.set(word[i], (remaining.get(word[i]) || 0) - 1)
    }
  for (let i = 0; i < 5; i++)
    if (row[i] === 'y') {
      const count = remaining.get(word[i]) || 0
      if (count > 0) remaining.set(word[i], count - 1)
      else misplaced++
    }
  const fresh = new Set([...word].filter((letter) => !seen.has(letter))).size
  const yellows = target.green && !exact ? 2 : target.yellow
  return (
    Math.abs(exact - target.green) * 32 + Math.abs(misplaced - yellows) * 4 + Math.max(0, fresh - 3)
  )
}

// The first candidate wins a tie. Shuffle within each list, visiting possible
// answers first so a perfect match can still return early.
function* hintCandidates(pool, random) {
  let groups = [answers, guesses]
  if (pool !== dictionary) {
    const possible = new Set(answers)
    groups = [[], []]
    for (const word of pool) groups[possible.has(word) ? 0 : 1].push(word)
  }
  for (const group of groups) {
    const remaining = group.slice()
    while (remaining.length) {
      const i = Math.floor(random() * remaining.length)
      const word = remaining[i]
      remaining[i] = remaining[remaining.length - 1]
      remaining.pop()
      yield word
    }
  }
}

export function timeoutWord(words, answer, pool = dictionary, help = 0, random = Math.random) {
  const clues = words.map((w) => score(w, answer))
  const greens = Array.from({ length: 5 }, (_, i) => clues.some((row) => row[i] === 'g'))
  const target = hintTarget(help, random())
  const seen = new Set(words.join(''))
  // A previously confirmed letter (including a duplicate) is not a new hint.
  const known = new Map()
  for (let r = 0; r < words.length; r++) {
    const counts = new Map()
    for (let i = 0; i < 5; i++)
      if (clues[r][i] !== 'n') {
        const ch = words[r][i],
          count = (counts.get(ch) || 0) + 1
        counts.set(ch, count)
        known.set(ch, Math.max(known.get(ch) || 0, count))
      }
  }

  let bestCost = Infinity,
    bestRank = Infinity,
    fallback
  for (const word of hintCandidates(pool, random)) {
    if (word === answer || words.includes(word)) continue
    // Replaying clues accounts for upper bounds on repeated letters too.
    let cost = 0
    for (let r = 0; r < words.length && cost <= bestCost; r++) {
      const replay = score(words[r], word)
      for (let j = 0; j < 5; j++) if (clues[r][j] !== replay[j]) cost++
    }
    if (cost > bestCost) continue
    const rank = timeoutPenalty(word, answer, greens, known, seen, target)
    if (cost === 0 && rank === 0) return word
    if (cost < bestCost || rank < bestRank) {
      bestCost = cost
      bestRank = rank
      fallback = word
    }
  }
  return fallback
}
