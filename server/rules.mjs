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
// The proposed word must reproduce every tile the player has seen.
// Explanations only use the revealed colors and never decide acceptance.
export function clueError(words, guess, answer) {
  for (const word of words) {
    const clues = score(word, answer)
    if (score(word, guess) === clues) continue
    for (let i = 0; i < word.length; i++) {
      if (clues[i] === 'g' && guess[i] !== word[i]) return 'Keep ' + word[i] + ' in slot ' + (i + 1)
    }
    for (const letter of new Set(word)) {
      const hits = [...word].filter((ch, i) => ch === letter && clues[i] !== 'n').length
      const copies = guess.split(letter).length - 1
      if (copies < hits)
        return hits === 1 ? 'Include ' + letter : 'Use at least ' + hits + ' copies of ' + letter
      if (copies > hits && word.split(letter).length - 1 > hits) {
        if (!hits) return 'Remove ' + letter
        return hits === 1 ? 'Use only one ' + letter : 'Use only ' + hits + ' copies of ' + letter
      }
    }
    const slot = [...word].findIndex((letter, i) => clues[i] !== 'g' && guess[i] === letter)
    if (slot >= 0) return 'Move ' + word[slot] + ' out of slot ' + (slot + 1)
    return 'Match the clues from ' + word
  }
  return ''
}
