# Word Herd verification

From the project root run `scripts/check-models.sh` with a Java runtime and `~/Downloads/tla2tools.jar`. Override either location with `JAVA_HOME` or `TLA_JAR`. Run `node --test test/*.mjs` for the implementation tests and `node scripts/measure-writes.mjs 2` for a five-game simulation with two seconds between submissions. These are counts of calls to the model storage adapter. Production usage depends on pace, room reuse and disconnects.

## What the models check

- **Checkpoint** explores a single row with five seats. Each seat has one possible immutable word. A server event completes atomically. Successful socket copies stand for the highest valid revision for this game and row. Failed copies, disconnections with and without close events, hibernation, loss of all sockets and returns with a receipt are nondeterministic. The model checks preservation for live seats, no fabricated submissions, recoverability when everyone returns with their receipts and a durable checkpoint before a reveal. Duplicate tabs are collapsed to one seat in the model and tested separately in JavaScript.
- **Game** explores three seats, two games and six rows. Each word can be a hit or a miss. It checks privacy until a confirmed solve, complete results, no rematch without a player action, turn eligibility, Away exclusion and progress of the last-player timer under weak fairness. The quiet threshold and timeout are separate events. Wall-clock accuracy, dictionary choices, the prefilled opener, late joins and catch-up rows are covered separately in JavaScript. The model assumes the timer is enabled.
- The checks exhaust these finite abstractions. They do not prove the JavaScript implementation or the runtime. A network partition, browser storage loss and arbitrary process failure mid-handler are outside the guarantee.

## Fault injection

To reproduce the partial-copy bug, use a temporary copy of Checkpoint.cfg with RequireAll set to FALSE. If only a different socket saves a player's submission, losing that socket followed by hibernation violates NoLostLiveSubmit. The server now checkpoints on any failed copy. The corresponding regression test is in test/session.test.mjs.

Adding AllAcksDurable as an invariant deliberately fails. If all sockets vanish without a close event, a guess can be newer than durable storage. The returning tab can replay its own receipt only for its seat, game and unfilled row. If the receipt is also lost, an unrevealed guess may need resubmission. Committed rows do not need replay.
