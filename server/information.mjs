import { answers } from './words.mjs'

// A row of feedback is fixed by the green slots and the number of matches
// of each letter, capped at how many copies were guessed. The remaining
// yellow copies are assigned from left to right, just as in score().
// Index those facts in bit sets so a timer can try thousands of guesses
// without rescoring each against all 2,315 solutions.
const blocks = Math.ceil(answers.length / 32)
const index = () =>
  Array.from({ length: 5 }, () => Array.from({ length: 26 }, () => new Uint32Array(blocks)))
const slots = index()
const copies = index()
const all = new Uint32Array(blocks)
const letter = (word, i) => word.charCodeAt(i) - 65
const occurrence = (word, i) => {
  let n = 0
  for (let j = 0; j < i; j++) if (word[j] === word[i]) n++
  return n
}
for (const [id, word] of answers.entries()) {
  const block = id >>> 5,
    bit = 1 << (id & 31)
  all[block] |= bit
  for (let i = 0; i < 5; i++) {
    const ch = letter(word, i)
    slots[i][ch][block] |= bit
    copies[occurrence(word, i)][ch][block] |= bit
  }
}

function countBits(n) {
  n -= (n >>> 1) & 0x55555555
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}

export function answerPool(answer, words) {
  const counts = new Uint8Array(26)
  for (let i = 0; i < 5; i++) counts[letter(answer, i)]++
  const possible = all.slice()
  const scratch = new Uint32Array(blocks)

  function survivors(guess, commit = false) {
    scratch.set(possible)
    for (let i = 0; i < 5; i++) {
      const ch = letter(guess, i),
        n = occurrence(guess, i)
      const slot = slots[i][ch],
        copy = copies[n][ch]
      const wrongSlot = guess[i] === answer[i] ? 0 : -1
      const missing = counts[ch] > n ? 0 : -1
      for (let j = 0; j < blocks; j++) scratch[j] &= (slot[j] ^ wrongSlot) & (copy[j] ^ missing)
    }
    if (commit) possible.set(scratch)
    let size = 0
    for (let j = 0; j < blocks; j++) size += countBits(scratch[j])
    return size
  }
  let size = answers.length
  for (const word of words) size = survivors(word, true)
  return {
    size,
    includes: (id) => !!(possible[id >>> 5] & (1 << (id & 31))),
    gain: (guess) => Math.log2(size / survivors(guess)),
  }
}
