# Word Herd game rules

## On rails

A manual guess must reproduce the colors of **every** earlier row when treated as the answer. This includes gray letters, forbidden positions and upper bounds from repeated letters. A timer pick can conflict with old clues, but later manual guesses must respect the feedback it produces. Run `node scripts/check-rails.mjs` locally for an exhaustive comparison against an independent scorer.

## Last player

Each player’s first guess is untimed, including when joining mid-game. An automatically submitted opener counts as the first guess. Starting with guess two, the default last-player timer is 60 seconds. A timeout spends one guess and never selects the answer.

Measure the information revealed on each board as `log2(possible answers before / possible answers after)` using the 2,315 equally weighted answers and that player's previous feedback. Aim below the least informative human submission on the current row. Never exceed it. A zero-bit submission forces zero bits, even if the only way to do that is to reuse a guess. Without a human submission there is no ceiling.

Target 0.65 bits before catch-up help. Among ranked players the target ranges from 0.4 bits for first place to 0.9 for last, with the same target for ties. Unranked players and fully tied rooms stay neutral. Add up to one bit based on the greater of the fraction of opponents who have revealed solves and the number of rows behind divided by three.

For simultaneous timeouts, average the targets and aim for at most 80% of the human ceiling before rounding to a feasible number of remaining answers. Pick distinct words of equal information where possible. Different histories can make exact equality impossible. Prefer consistent guesses and possible answers among close matches, with random selection within each tier.

## Finished games

The difficulty under the selected board is based on the number of answers matching the first row, including automatic openers. Very easy, easy, medium, hard and very hard are quintiles over the 2,315 × 2,314 distinct opener–answer pairs. The first four buckets end at 29, 87, 178 and 377 possibilities.

Every manual second-guess solve shares Best, regardless of the starting word. Rank manual misses by actual information gained from each player's first row. Skip awards if all eligible guesses are misses with equal gain. Tap the results to dismiss them locally. A new game clears them for everyone. The leaderboard shows all tied names and words until the next game.

A flame marks three or more consecutive room wins, including ties. A loss or sitting out a whole game breaks the streak. Neither the awards nor difficulty change the standings.

## Disconnections

Hold disconnected seats for 30 minutes. After 15 continuous seconds offline, disconnected boards show the time away and a **Remove?** button anyone can use. If every player eligible for the running countdown is away, pause it and resume with the remaining time when someone eligible returns.

## Word lists

The two lists in `data/` are the source for `server/words.mjs`. Draw a random target from the 2,315 answers, excluding the last 100 answers in that room. Accept guesses from the union of the 10,638 extra guesses and the answers. The two files have no entries in common, giving 12,953 distinct legal guesses.

## Consecutive games

Start on first join. At the end of every game, reveal all guesses to everyone until someone taps Next game. Any connected player can start that rematch in the same room. Players with “Start with the last answer” enabled automatically submit the previous answer as their first guess.

## Shared countdown

The host sets **Inactivity timer** to limit the time between accepted guesses when multiple players still need to submit. The default is two minutes total. Only the final 60 seconds are visible. Shorter timers appear immediately. An accepted guess restarts only the silent period. Once either countdown appears, its deadline stays fixed for the row, even if another player submits, joins, or the host changes the settings. At zero, online players still waiting to submit spend one guess unless they’re on their first word.

If one player remains before the shared countdown appears, **Last player timer** starts immediately with its own duration. Either timer can be turned off independently. Players who still need to guess see the same one-second translucent overlay at 60 and 10 seconds. The clock pulses in the last ten seconds unless reduced motion is enabled. Solo play is untimed.

## Presence and turns

The browser goes from idle through connecting and joining to online only after the first room snapshot. Transport loss enters retrying, page hide suspends the socket, and restoration opens a fresh one. Intentional departure and terminal errors stop retries. A seat is online while any tab is connected. The last disconnect makes it away. Rejoining restores the seat until expiry or removal.

A confirmed solver can inspect other boards, including pending words, while only scored rows get colors. Tap another board to enlarge it, then tap the center or your own miniature to restore your board. Results unlock inspection for everyone. See formal/README.md for verification scope.

## Room scores

A correct guess turns green for everyone immediately. Only solvers can see other players’ letters during play. Other guesses reveal their colors when everyone submits. When play ends, the fewest guesses wins. Tied solvers each earn a win. If nobody solves, no win is awarded. The trophy opens the room scoreboard. Rank is by ascending average turns, with a miss worth seven turns. If averages tie, more wins rank higher. If wins also tie, more games played rank higher. Players tied on all three share a rank and any medal for that rank. Only current seats, including Away players, are ranked. Leaving, removal or seat expiry hides a score until that player returns. The scoreboard shows movement since the previous game. Scores follow the private room token saved by the browser, even after leaving and rejoining. Tap your name to rename yourself. Matching a name alone never recovers a score. If the last player leaves a scored room, the room stays available for 30 minutes.

When someone else solves, their board briefly shows their guess count. Anyone in a multiplayer room can send a reaction with the smile button, even before solving. Reactions appear on the sender’s board and aren’t saved. At game end a trophy banner says “You won!” to an outright winner and names them for everyone else. A tie lists all the winners for everyone. No trophy appears if nobody solved. At game end, 👯‍♂️ Same Brain! groups players whose full guess histories match in order, and 🚀 Big Move! highlights players who climbed at least two leaderboard places.
