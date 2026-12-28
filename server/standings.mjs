import { rankedScores } from '../shared/ranking.mjs'

// Called only on the playing -> over transition. Save the totals alongside
// the final row, never on a reconnect or when rendering the results.
export function finishGame(room) {
  room.stage = 'over'
  room.standings ??= []
  for (const { id, rank } of rankedScores(room.standings, room.players)) {
    if (rank) room.standings.find((entry) => entry.id === id).previousRank = rank
  }
  // Sitting out a whole game breaks the streak, but keeps the room totals.
  for (const entry of room.standings) {
    if (!room.players.some((p) => p.id === entry.id)) entry.streak = 0
  }
  const results = room.players.map((player) => ({
    player,
    guesses: player.words.includes(room.answer) ? player.words.length : null,
  }))
  const best = Math.min(...results.map((r) => r.guesses ?? Infinity))
  const count = results.filter((r) => r.guesses === best).length
  room.photoFinish = count > 1 ? { count, guesses: best } : null
  for (const { player, guesses } of results) {
    let entry = room.standings.find((row) => row.id === player.id)
    if (!entry) {
      entry = { id: player.id, name: player.name, wins: 0, solved: 0, played: 0, guesses: 0 }
      room.standings.push(entry)
    }
    entry.played++
    entry.streak = guesses === best ? (entry.streak ?? 0) + 1 : 0
    if (guesses !== null) {
      entry.solved++
      entry.guesses += guesses
      if (guesses === best) entry.wins++
    }
  }
}
