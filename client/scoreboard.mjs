import { rankedScores } from '../shared/ranking.mjs'
export { rankedScores }

const medals = ['🥇', '🥈', '🥉']
export function medalSuffix(rank) {
  const medal = medals[rank - 1]
  return medal ? '\u00a0' + medal : ''
}

export function showScores(dialog, room) {
  const body = dialog.querySelector('tbody')
  const rows = rankedScores(room.standings, room.players).map((entry) => {
    const row = document.createElement('tr')
    if (entry.id === room.players[0].id) row.setAttribute('aria-current', 'true')
    for (const value of [
      entry.rank ?? '—',
      entry.name + medalSuffix(entry.rank),
      entry.played,
      entry.wins,
      entry.average?.toFixed(2) ?? '—',
    ]) {
      row.insertCell().textContent = value
    }
    if (entry.movement) {
      const change = document.createElement('span')
      const up = entry.movement > 0
      change.className = up ? 'rise' : 'fall'
      change.textContent = (up ? '▲' : '▼') + Math.abs(entry.movement)
      change.setAttribute('aria-label', (up ? 'Up ' : 'Down ') + Math.abs(entry.movement))
      row.cells[0].append(change)
    }
    return row
  })
  body.replaceChildren(...rows)
  if (!dialog.open) dialog.showModal()
}
