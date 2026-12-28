# Word Herd

Up to eleven people try to solve the same five-letter word in six guesses. Create a room, copy the invite link, and start playing. Friends can join mid-game and catch up from row one.

Correct guesses turn green immediately for everyone. Other guesses reveal together. As soon as the server confirms your solution, **GOD MODE** lets you inspect other boards, including newly submitted guesses. Everyone can see all boards at the end. The trophy opens the room scoreboard. Lowest average turns ranks first, with misses counting as seven. Ties favor more wins, then more games played. Any player can start the next game.

## Run locally

Install Node.js 24 and npm, then run these commands from the checkout.

```sh
npm ci
npm run dev
```

Open [the game](http://localhost:8787/wordherd) and use a separate browser profile to try the invite link as a second player. Local development uses Wrangler's local Durable Objects and requires no Cloudflare login.

## Checks

| Command                | What it checks                                                     |
| ---------------------- | ------------------------------------------------------------------ |
| `npm run check`        | Formatting, Node tests, and a dry-run Worker build                 |
| `npm test`             | Scoring, room transitions, visibility, board layout, and recovery  |
| `npm run measure -- 2` | Storage calls over five games with two seconds between submissions |
| `npm run check:models` | Bounded TLA+ models, with Java and a local TLC jar                 |

The storage comparison runs the same submission schedule in both modes. It counts calls to `put`, `setAlarm`, and `deleteAll`. Cloudflare reports actual SQLite rows written separately. See [verification notes](formal/README.md) for model setup and limits.

Run `npx playwright install chromium --only-shell` once, then `npm run test:browser` to play a two-player game in phone-sized Chromium viewports. The test starts a local Worker on port 8792.

## How it works

- [The Worker](server/worker.mjs) serves the game and invite previews, creates room codes, and routes WebSockets to one SQLite-backed Durable Object per room.
- [Room rules](server/room.mjs) control joins, timers, guesses, rematches, and the information each player receives. [Scoring](server/rules.mjs) handles repeated letters, the “On rails” setting, and clue validation. [Timeout picks](server/timeout.mjs) balance [information gain](server/information.mjs) across players.
- [The session](server/session.mjs) checkpoints completed rows and durable changes. In buffered mode, pending guesses are copied to authenticated WebSocket attachments. If all connections disappear before a checkpoint, returning browsers can replay their own receipts. Losing those receipts too can require resubmitting an unrevealed guess.
- [The browser](client/main.mjs) manages controls and local preferences. [Connection handling](client/connection.mjs) tracks reconnects. [The board](client/board.mjs) renders the game as SVG.

See [game rules](feature-notes.md) for the timers, Away seats, and rematch opener.

## Generated assets

Run `npm run build:words` after editing the word lists in `data/`. Run `npm run build:art` after editing `public/flock.svg`. Commit the generated module and PNGs with any source changes so the Worker can deploy directly from a checkout.

## Deployment

[Wrangler](wrangler.jsonc) targets the `word-herd` Worker. The landing page lives at [presley.dev](https://presley.dev/), the game at [/wordherd](https://presley.dev/wordherd), and invites at `/wordherd/j/abcd`. The www hostname redirects those pages to the bare domain. Other paths pass through to the origin.

Wrangler builds the browser bundle from `client/` automatically. See [deployment and rollback](ROLLBACK.md) for local deploys, GitHub Actions, and measuring writes.
