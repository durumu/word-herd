import { rankedScores } from '../shared/ranking.mjs'
export { rankedScores }

const medals = ['🥇', '🥈', '🥉']
export function medalSuffix(rank) {
  const medal = medals[rank - 1]
  return medal ? '\u00a0' + medal : ''
}

export function nameSuffix({ rank, streak }) {
  const medal = medalSuffix(rank)
  return streak >= 3 ? (medal || '\u00a0') + '🔥' : medal
}

export function secondGuesses(room, compact = false) {
  const lines = []
  for (const key of ['best', 'worst']) {
    const guesses = room.recap?.[key]
    if (!guesses?.length) continue
    const names = guesses.map(({ id }) => room.players.find((p) => p.id === id).name)
    if (guesses[0].word === room.answer) {
      lines.push(
        'Best · ' + new Intl.ListFormat('en-US').format(names) + ' · ' + room.answer + ' 🎯'
      )
      continue
    }
    const entries = guesses.map(({ word }, i) => names[i] + ' · ' + word)
    const title = key === 'best' ? 'Best' : 'Worst'
    const detail =
      compact && entries.length > 1 ? entries[0] + ' +' + (entries.length - 1) : entries.join(', ')
    lines.push(title + ' · ' + detail + ' · ' + guesses[0].bits.toFixed(2) + ' bits')
  }
  return lines
}

export function showScores(dialog, room) {
  const body = dialog.querySelector('tbody')
  const rows = rankedScores(room.standings, room.players).map((entry) => {
    const row = document.createElement('tr')
    if (entry.id === room.players[0].id) row.setAttribute('aria-current', 'true')
    for (const value of [
      entry.rank ?? '—',
      entry.name + nameSuffix(entry),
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
  const recap = dialog.querySelector('#second-guesses')
  const lines = secondGuesses(room)
  recap.hidden = !lines.length
  recap.querySelector('div').replaceChildren(
    ...lines.map((line) => {
      const p = document.createElement('p')
      p.textContent = line
      return p
    })
  )
  if (!dialog.open) dialog.showModal()
}
