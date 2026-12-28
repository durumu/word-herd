// The server supplies the confirmed solve flag. The browser never infers it from a draft.
export function turnState(room, player, solved = player.solved) {
  if (solved) return 'solved'
  if (room.stage !== 'playing') return 'finished'
  if (player.pending) return 'submitted'
  return player.words.length < room.round ? 'catching-up' : 'guessing'
}

export const canGuess = (turn) => turn === 'guessing' || turn === 'catching-up'
export const defaultCountdown = 60
export const defaultIdleSeconds = 120
export const inactivityOptions = [0, 10, 15, 30, 45, 60, 90, 120, 180, 300, 600]
export const timerOptions = [0, 10, 15, 20, 30, 45, 60, 90, 120, 300]

// Quiet and visible group timers share a deadline. Crossing startsAt needs no storage write.
export function clockPhase(clock, now) {
  if (!clock || clock.kind === 'off') return 'off'
  if (clock.kind === 'paused') return 'paused'
  if (now >= clock.deadline) return 'expired'
  if (clock.kind === 'last') return 'last'
  return now < clock.startsAt ? 'quiet' : 'group'
}
