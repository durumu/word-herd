// A solve is a transition, not a property of the first snapshot after joining.
export function newlySolved(before, after) {
  if (before?.game !== after.game) return []
  return after.players.filter(
    (p) => p.solved && before.players.find((old) => old.id === p.id)?.solved === false
  )
}

// Celebrate all tied winners together, including anyone who solved earlier.
export function tiedWinners(before, after) {
  if (
    before?.game !== after.game ||
    before.stage !== 'playing' ||
    after.stage !== 'over' ||
    !after.photoFinish
  )
    return []
  return after.players.filter((p) => p.solved && p.rows.length === after.photoFinish.guesses)
}

// Keep effects separate from the SVG, which is repainted on every timer tick.
// Follow the player if a viewer switches boards during the animation.
export class BoardEffects {
  active = new Map()
  constructor(container) {
    this.container = container
  }
  clear() {
    for (const id of this.active.keys()) this.remove(id)
  }
  remove(id) {
    const item = this.active.get(id)
    if (!item) return
    clearTimeout(item.timer)
    item.node.remove()
    this.active.delete(id)
  }
  show(player, { emoji, tied } = {}) {
    this.remove(player.id)
    const node = document.createElement('span')
    node.className = emoji ? 'reaction' : 'got-it'
    node.textContent = emoji || (tied ? 'TIED!' : 'GOT IT!')
    node.setAttribute(
      'aria-label',
      player.name + (emoji ? ' reacted ' + emoji : tied ? ' tied for first!' : ' got it!')
    )
    this.container.append(node)
    const timer = setTimeout(() => this.remove(player.id), 1800)
    this.active.set(player.id, { node, timer })
  }
  place(stats) {
    for (const [id, { node }] of this.active) {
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
