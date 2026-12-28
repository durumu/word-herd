import { Clock, createElement } from 'lucide'
import { rankedScores, secondGuesses } from './scoreboard.mjs'

// A solve is a transition, not a property of the first snapshot after joining.
export function newlySolved(before, after) {
  if (before?.game !== after.game) return []
  return after.players.filter(
    (p) => p.solved && before.players.find((old) => old.id === p.id)?.solved === false
  )
}

// A solve can happen long before the last player finishes. Announce the
// result just once, when this game transitions from playing to over.
export function gameResults(before, after) {
  if (before?.game !== after.game || before.stage !== 'playing' || after.stage !== 'over')
    return null
  // Each viewer comes first in their own board list. Use the shared
  // standings order so everyone sees the same names in the same order.
  const standings = after.standings ?? []
  const order = standings.map((p) => p.id)
  const players = after.players.slice().sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  const solved = players.filter((p) => p.solved)
  const best = Math.min(...solved.map((p) => p.rows.length))
  const winners = solved.filter((p) => p.rows.length === best)
  const bigMoves = rankedScores(standings, players).filter((entry) => entry.movement >= 2)

  // Only the finished snapshot exposes everyone's complete word history.
  // Never infer a match from tile colors or a shared prefix.
  const histories = new Map()
  for (const p of players) {
    if (!p.words?.length || p.words.length !== p.rows.length) continue
    const key = p.words.join(',')
    if (!histories.has(key)) histories.set(key, [])
    histories.get(key).push(p)
  }
  const sameBrains = [...histories.values()].filter((group) => group.length > 1)
  return { winners, bigMoves, sameBrains, guesses: secondGuesses(after, true) }
}

const names = (players) => new Intl.ListFormat('en-US').format(players.map((p) => p.name))
export function winnerMessage(winners, me) {
  if (winners.length === 1 && winners[0].id === me.id) return '🏆 You won!'
  return '🏆 ' + names(winners) + ' won!'
}

const resultBanner = Symbol('results')
const clueToast = Symbol('clue')
const timerWarning = Symbol('timer')
const solveEmoji = ['🤯', '🔥', '🎯', '😎', '😅', '😮‍💨']
export const solveBadge = (count) => `IN ${count}! ${solveEmoji[count - 1]}`

// Keep effects separate from the SVG, which is repainted on every timer tick.
// Follow the player if a viewer switches boards during the animation.
export class BoardEffects {
  active = new Map()
  constructor(container) {
    this.container = container
  }
  clear() {
    this.warningDeadline = null
    for (const id of this.active.keys()) this.remove(id)
  }
  remove(id) {
    const item = this.active.get(id)
    if (!item) return
    clearTimeout(item.timer)
    item.node.remove()
    this.active.delete(id)
  }
  add(id, node, duration) {
    this.remove(id)
    const item = { node }
    if (duration !== undefined) {
      node.style.animationDuration = duration + 'ms'
      item.timer = setTimeout(() => this.remove(id), duration)
    }
    this.container.append(node)
    this.active.set(id, item)
  }
  updateTimer(deadline, remaining) {
    if (deadline !== this.warningDeadline) {
      this.remove(timerWarning)
      this.warningDeadline = deadline
      this.lastWarning = Infinity
    }
    if (!deadline || !remaining) return this.remove(timerWarning)
    // Allow a delayed first tick when the silent portion of a group timer ends.
    const threshold = remaining === 60 || remaining === 59 ? 60 : remaining === 10 ? 10 : 0
    if (!threshold || threshold >= this.lastWarning) return
    this.lastWarning = threshold
    if (this.active.has(clueToast)) return
    const node = document.createElement('div')
    node.className = 'timer-warning'
    node.append(
      createElement(Clock, { 'aria-hidden': 'true' }),
      threshold === 60 ? '1 Minute Warning' : '10 Second Warning'
    )
    this.add(timerWarning, node, 1000)
  }
  showClue(message) {
    this.remove(timerWarning)
    const node = document.createElement('span')
    node.className = 'clue-toast'
    node.textContent = message
    this.add(clueToast, node, 2700)
  }
  clearClue() {
    this.remove(clueToast)
  }
  showResults({ winners, bigMoves, sameBrains, guesses }, me) {
    const stack = document.createElement('button')
    stack.type = 'button'
    stack.className = 'game-results'
    stack.title = 'Dismiss results'
    stack.onclick = () => this.remove(resultBanner)
    function banner(kind, title, lines = []) {
      const node = document.createElement('span')
      node.className = kind
      node.textContent = title
      for (const line of lines) {
        const detail = document.createElement('small')
        detail.textContent = line
        node.append(detail)
      }
      stack.append(node)
    }
    if (winners.length) banner('winner-banner', winnerMessage(winners, me))
    if (sameBrains.length) banner('same-brain', '👯‍♂️ Same Brain!', sameBrains.map(names))
    if (bigMoves.length)
      banner('big-move', '🚀 Big Move!', [
        bigMoves.map((p) => p.name + ' ▲' + p.movement).join(' · '),
      ])
    if (guesses.length) banner('guess-awards', 'Second guesses', guesses)
    if (!stack.childElementCount) return
    this.add(resultBanner, stack)
  }
  show(player, { emoji } = {}) {
    const node = document.createElement('span')
    node.className = emoji ? 'reaction' : 'got-it'
    const count = player.rows.length
    node.textContent = emoji || solveBadge(count)
    node.setAttribute(
      'aria-label',
      player.name +
        (emoji ? ' reacted ' + emoji : ` solved in ${count} ${count === 1 ? 'guess' : 'guesses'}!`)
    )
    this.add(player.id, node, 1800)
  }
  place(stats) {
    for (const [id, { node }] of this.active) {
      if (id === resultBanner || id === timerWarning) continue
      if (id === clueToast) {
        const { x, y, bw, nameH } = stats[0]
        node.style.left = x + bw / 2 + 'px'
        node.style.top = y + nameH / 2 + 'px'
        node.style.maxWidth = bw + 'px'
        continue
      }
      const board = stats.find((b) => b.id === id)
      if (!board) {
        this.remove(id)
        continue
      }
      const { x, y, bw, bh, nameH } = board
      Object.assign(node.style, {
        left: x + bw / 2 + 'px',
        top: y + (bh + nameH) / 2 + 'px',
        fontSize:
          Math.min(
            node.className === 'reaction' ? 36 : 24,
            bw / (node.className === 'reaction' ? 2.2 : 5.3),
            (bh - nameH) * 0.62
          ) + 'px',
      })
    }
  }
}
