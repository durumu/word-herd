// Called only on the playing -> over transition. Save the totals alongside
// the final row, never on a reconnect or when rendering the results.
export function finishGame(room) {
  room.stage = 'over'
  room.standings ??= []
  const results = room.players.map((player) => ({
    player,
    guesses: player.words.includes(room.answer) ? player.words.length : null,
  }))
  const best = Math.min(...results.map((r) => r.guesses ?? Infinity))
  for (const { player, guesses } of results) {
    let entry = room.standings.find((row) => row.id === player.id)
    if (!entry) {
      entry = { id: player.id, name: player.name, wins: 0, solved: 0, played: 0, guesses: 0 }
      room.standings.push(entry)
    }
    entry.played++
    if (guesses !== null) {
      entry.solved++
      entry.guesses += guesses
      if (guesses === best) entry.wins++
    }
  }
  room.standings.sort(
    (a, b) => b.wins - a.wins || b.solved - a.solved || a.name.localeCompare(b.name)
  )
}
