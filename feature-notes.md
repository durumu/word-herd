# Word Herd game rules

## Last player

Each player’s first guess is untimed, including when joining mid-game. An automatically submitted opener counts as the first guess. Starting with guess two, the default last-player timer is 60 seconds. A timeout spends one guess on an unused legal word and never selects the answer. Players who time out together get the same word, chosen using their combined guess histories and average catch-up help. Prefer guesses consistent with prior feedback. If the answer is the only consistent option, minimize conflicts. When clue consistency and hint quality tie, prefer a word from the possible-answer list. Break remaining ties randomly.

Use the greater of the fraction of opponents who have solved and the number of rounds behind divided by three, capped at one. Timeout assistance counts only solves revealed to the group. At zero assistance, target no new hits 60% of the time and one new yellow 40% of the time. At full assistance, target one new green 50% of the time, two new yellows 25%, and one new yellow 25%. Interpolate between these rates. Prefer testing at most three previously untried letters. These are preferences, since the dictionary and prior clues can rule out a target.

## Disconnections

Hold disconnected seats for 30 minutes. After 15 continuous seconds offline, disconnected boards show the time away and a **Remove?** button anyone can use. If every player eligible for the running countdown is away, pause it and resume with the remaining time when someone eligible returns.

## Word lists

The two lists in `data/` are the source for `server/words.mjs`. Draw a random target from the 2,315 answers, excluding the last 100 answers in that room. Accept guesses from the union of the 10,638 extra guesses and the answers. The two files have no entries in common, giving 12,953 distinct legal guesses.

## Consecutive games

Start on first join. At the end of every game, reveal all guesses to everyone until someone taps Next game. Any connected player can start that rematch in the same room. Players with “Start with the last answer” enabled automatically submit the previous answer as their first guess.

## Shared countdown

The host sets **Inactivity timer** to limit the time between accepted guesses when multiple players still need to submit. The default is two minutes total. Only the final 60 seconds are visible. Shorter timers appear immediately. An accepted guess restarts only the silent period. Once either countdown appears, its deadline stays fixed for the row, even if another player submits, joins, or the host changes the settings. At zero, online players still waiting to submit spend one guess unless they’re on their first word.

If one player remains before the shared countdown appears, **Last player timer** starts immediately with its own duration. Either timer can be turned off independently. Solo play is untimed.

## Presence and turns

The browser goes from idle through connecting and joining to online only after the first room snapshot. Transport loss enters retrying, page hide suspends the socket, and restoration opens a fresh one. Intentional departure and terminal errors stop retries. A seat is online while any tab is connected. The last disconnect makes it away. Rejoining restores the seat until expiry or removal.

A confirmed solver can inspect other boards, including pending words, while only scored rows get colors. Tap another board to enlarge it, then tap the center or your own miniature to restore your board. Results unlock inspection for everyone. See formal/README.md for verification scope.

## Room scores

A correct guess turns green for everyone immediately. Only solvers can see other players’ letters during play. Other guesses reveal their colors when everyone submits. When play ends, the fewest guesses wins. Tied solvers each earn a win. If nobody solves, no win is awarded. The trophy opens the room scoreboard. Rank is by ascending average turns, with a miss worth seven turns. If averages tie, more wins rank higher. If wins also tie, more games played rank higher. Players tied on all three share a rank and any medal for that rank. The scoreboard shows movement since the previous game. Scores follow the private room token saved by the browser, even after leaving and rejoining. Tap your name to rename yourself. Matching a name alone never recovers a score. If the last player leaves a scored room, the room stays available for 30 minutes.

When someone else solves, their board briefly shows GOT IT! Anyone in a multiplayer room can send a reaction with the smile button, even before solving. Reactions appear on the sender’s board and aren’t saved. If players tie for the fewest guesses, their boards briefly show TIED! together.
