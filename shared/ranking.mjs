// Names order tied players for display only.
const compareRank = (a, b) => a.average - b.average || b.wins - a.wins || b.played - a.played

// Scores survive departures. Only occupied seats, including temporarily
// disconnected ones, take a place in the current room.
export function activeStandings(standings, players) {
  const seated = new Set(players.map((p) => p.id))
  return standings.filter((entry) => seated.has(entry.id))
}

// Historical entries store successful guesses only. Derive the penalty so old
// rooms and new rooms use exactly the same scoring rule.
export function rankedScores(standings, players = standings) {
  const scores = activeStandings(standings, players).map(
    ({ id, name, wins, played, solved, guesses, streak, previousRank }) => ({
      id,
      name,
      wins,
      streak,
      played,
      previousRank,
      average: (guesses + 7 * (played - solved)) / played,
    })
  )
  scores.sort((a, b) => compareRank(a, b) || a.name.localeCompare(b.name))
  let rank
  for (const [i, row] of scores.entries()) {
    if (i === 0 || compareRank(row, scores[i - 1]) !== 0) rank = i + 1
    row.rank = rank
    row.movement = (row.previousRank ?? rank) - rank
  }
  for (const { id, name } of players) {
    if (!scores.some((row) => row.id === id)) scores.push({ id, name, wins: 0, played: 0 })
  }
  return scores
}
