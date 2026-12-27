// Names order tied players for display only.
const compareRank = (a, b) => a.average - b.average || b.wins - a.wins || b.played - a.played

// Historical entries store successful guesses only. Derive the penalty so old
// rooms and new rooms use exactly the same scoring rule.
export function rankedScores(standings, players) {
  const scores = standings.map(({ id, name, wins, played, solved, guesses, previousRank }) => ({
    id,
    name,
    wins,
    played,
    previousRank,
    average: (guesses + 7 * (played - solved)) / played,
  }))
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
