// Names order tied players for display only.
const compareRank = (a, b) => a.average - b.average || b.wins - a.wins || b.played - a.played

// Historical entries store successful guesses only. Derive the penalty so old
// rooms and new rooms use exactly the same scoring rule.
export function rankedScores(standings, players) {
  const scores = standings.map(({ id, name, wins, played, solved, guesses }) => ({
    id,
    name,
    wins,
    played,
    average: (guesses + 7 * (played - solved)) / played,
  }))
  scores.sort((a, b) => compareRank(a, b) || a.name.localeCompare(b.name))
  let rank
  for (const [i, row] of scores.entries()) {
    if (i === 0 || compareRank(row, scores[i - 1]) !== 0) rank = i + 1
    row.rank = rank
  }
  for (const { id, name } of players) {
    if (!scores.some((row) => row.id === id)) scores.push({ id, name, wins: 0, played: 0 })
  }
  return scores
}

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
    return row
  })
  body.replaceChildren(...rows)
  if (!dialog.open) dialog.showModal()
}
